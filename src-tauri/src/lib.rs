use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::net::{IpAddr, ToSocketAddrs};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Manager, RunEvent, State};
use url::Url;

const ALLOWED_OUT_FORMATS: &[&str] = &[
    "mp4", "mov", "webm", "mkv", "mp3", "wav", "aac", "flac", "ogg", "m4a", "opus", "gif", "png",
    "jpg", "webp",
];

const ALLOWED_IN_EXTS: &[&str] = &[
    "mp4", "mov", "webm", "mkv", "avi", "m4v", "mp3", "wav", "aac", "flac", "ogg", "m4a", "opus",
    "gif", "heic", "heif", "png", "jpg", "jpeg", "webp",
];

#[derive(Default)]
struct AppState {
    active_jobs: Arc<Mutex<HashMap<String, (u32, Option<PathBuf>)>>>,
    custom_binaries: Arc<Mutex<BinaryConfig>>,
}

#[derive(Default, Clone, Serialize, Deserialize)]
struct BinaryConfig {
    ffmpeg_path: Option<String>,
    yt_dlp_path: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GpuEncoders {
    nvenc: bool,
    videotoolbox: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ToolHealth {
    ok: bool,
    port: u16,
    bind: String,
    yt_dlp_available: bool,
    yt_dlp_version: Option<String>,
    ffmpeg_available: bool,
    ffmpeg_version: Option<String>,
    ffprobe_available: bool,
    ffprobe_version: Option<String>,
    gpu_encoders: GpuEncoders,
    libre_office_available: bool,
    libre_office_version: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InspectResult {
    ok: bool,
    url: String,
    title: String,
    thumbnail: Option<String>,
    duration: Option<f64>,
    uploader: Option<String>,
    extractor: Option<String>,
    available_heights: Vec<i64>,
    subtitles_available: bool,
    subtitle_langs: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GrabResult {
    file_path: String,
    file_name: String,
    mime_type: String,
    bytes_base64: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TranscodeResult {
    file_name: String,
    mime_type: String,
    encoder: String,
    bytes_base64: String,
}

#[derive(Serialize)]
struct UpdateResult {
    ok: bool,
    output: String,
}

fn config_file_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|d| d.join("binaries.json"))
}

fn load_binary_config(app: &AppHandle) -> BinaryConfig {
    let Some(path) = config_file_path(app) else {
        return BinaryConfig::default();
    };
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_binary_config(app: &AppHandle, cfg: &BinaryConfig) -> Result<(), String> {
    let path = config_file_path(app).ok_or_else(|| "Could not resolve app config directory".to_string())?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| e.to_string())
}

fn is_private_or_loopback_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, _, _] = v4.octets();
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || (a == 100 && (64..=127).contains(&b))
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_private_or_loopback_ip(IpAddr::V4(v4));
            }
            let seg0 = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || (seg0 & 0xfe00) == 0xfc00 // fc00::/7 ULA
                || (seg0 & 0xffc0) == 0xfe80 // fe80::/10 link-local
        }
    }
}

fn validate_public_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.starts_with('-') {
        return Err("Please enter a valid http:// or https:// URL.".into());
    }
    let parsed = Url::parse(trimmed).map_err(|_| "Please enter a valid http:// or https:// URL.".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("Only http:// and https:// URLs are allowed.".into());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "URL is missing a valid hostname.".to_string())?
        .to_lowercase();
    if host == "localhost" || host.ends_with(".localhost") || host == "0.0.0.0" || host == "::1" {
        return Err("Localhost and private network URLs are blocked for security.".into());
    }
    if let Ok(ip) = host.trim_matches(|c| c == '[' || c == ']').parse::<IpAddr>() {
        if is_private_or_loopback_ip(ip) {
            return Err("Private or loopback IP addresses are blocked for security.".into());
        }
        return Ok(parsed.to_string());
    }
    let port = parsed.port_or_known_default().unwrap_or(80);
    let addrs = (host.as_str(), port)
        .to_socket_addrs()
        .map_err(|_| format!("Could not resolve hostname: {host}"))?;
    let mut saw_any = false;
    for sock in addrs {
        saw_any = true;
        if is_private_or_loopback_ip(sock.ip()) {
            return Err("URL resolves to a private or loopback IP address and was blocked.".into());
        }
    }
    if !saw_any {
        return Err(format!("Could not resolve hostname: {host}"));
    }
    Ok(parsed.to_string())
}

fn sanitize_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("output");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "output".into()
    } else {
        cleaned
    }
}

fn remove_dir_with_retries(path: &Path) {
    for _ in 0..6 {
        if !path.exists() {
            return;
        }
        if fs::remove_dir_all(path).is_ok() {
            return;
        }
        thread::sleep(Duration::from_millis(120));
    }
}

fn kill_pid_tree(pid: u32) {
    #[cfg(target_os = "windows")]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }
}

fn run_version_cmd(bin: &str, args: &[&str]) -> Option<String> {
    let out = Command::new(bin)
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let first = text.lines().next()?.trim().to_string();
    if first.is_empty() {
        None
    } else {
        Some(first.chars().take(80).collect())
    }
}

fn resolve_tool(configured: &Option<String>, fallback: &str) -> String {
    if let Some(p) = configured {
        if Path::new(p).is_file() {
            return p.clone();
        }
    }
    fallback.to_string()
}

fn mime_for_ext(ext: &str) -> &'static str {
    match ext {
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        "aac" => "audio/aac",
        "flac" => "audio/flac",
        "ogg" => "audio/ogg",
        "m4a" => "audio/mp4",
        "opus" => "audio/ogg; codecs=opus",
        "gif" => "image/gif",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        _ => "application/octet-stream",
    }
}

fn wait_child_tracked(
    mut child: Child,
    job_id: &str,
    tmp_dir: Option<PathBuf>,
    state: &State<'_, AppState>,
) -> Result<std::process::ExitStatus, String> {
    let pid = child.id();
    if let Ok(mut map) = state.active_jobs.lock() {
        map.insert(job_id.to_string(), (pid, tmp_dir));
    }
    let res = child.wait().map_err(|e| e.to_string());
    if let Ok(mut map) = state.active_jobs.lock() {
        map.remove(job_id);
    }
    res
}

#[tauri::command]
fn probe_tools(state: State<'_, AppState>) -> ToolHealth {
    let cfg = state
        .custom_binaries
        .lock()
        .map(|c| c.clone())
        .unwrap_or_default();
    let ffmpeg_bin = resolve_tool(&cfg.ffmpeg_path, "ffmpeg");
    let ytdlp_bin = resolve_tool(&cfg.yt_dlp_path, "yt-dlp");

    let ffmpeg_version = run_version_cmd(&ffmpeg_bin, &["-version"]);
    let ffprobe_version = run_version_cmd("ffprobe", &["-version"]);
    let yt_dlp_version = run_version_cmd(&ytdlp_bin, &["--version"]);
    let libre_office_version = run_version_cmd("soffice", &["--version"]);

    let (nvenc, videotoolbox) = if ffmpeg_version.is_some() {
        let enc_out = Command::new(&ffmpeg_bin)
            .args(["-hide_banner", "-encoders"])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .output()
            .ok()
            .map(|o| String::from_utf8_lossy(&o.stdout).to_string())
            .unwrap_or_default();
        (
            enc_out.contains("h264_nvenc"),
            enc_out.contains("h264_videotoolbox"),
        )
    } else {
        (false, false)
    };

    ToolHealth {
        ok: true,
        port: 0,
        bind: "tauri-native".into(),
        yt_dlp_available: yt_dlp_version.is_some(),
        yt_dlp_version,
        ffmpeg_available: ffmpeg_version.is_some(),
        ffmpeg_version,
        ffprobe_available: ffprobe_version.is_some(),
        ffprobe_version,
        gpu_encoders: GpuEncoders { nvenc, videotoolbox },
        libre_office_available: libre_office_version.is_some(),
        libre_office_version,
    }
}

#[tauri::command]
fn pick_binary_path(app: AppHandle, state: State<'_, AppState>, tool: String, path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.is_file() {
        return Err("Selected path is not a file.".into());
    }
    let mut cfg = state
        .custom_binaries
        .lock()
        .map_err(|_| "Lock poisoned".to_string())?;
    match tool.as_str() {
        "ffmpeg" => cfg.ffmpeg_path = Some(path),
        "yt-dlp" => cfg.yt_dlp_path = Some(path),
        _ => return Err(format!("Unsupported tool name: {tool}")),
    }
    save_binary_config(&app, &cfg)
}

#[tauri::command]
fn inspect_media_url(state: State<'_, AppState>, url: String, playlist: bool) -> Result<InspectResult, String> {
    let safe_url = validate_public_http_url(&url)?;
    let cfg = state
        .custom_binaries
        .lock()
        .map(|c| c.clone())
        .unwrap_or_default();
    let ytdlp_bin = resolve_tool(&cfg.yt_dlp_path, "yt-dlp");

    let mut args = vec!["--dump-single-json", "--skip-download", "--no-warnings"];
    if !playlist {
        args.push("--no-playlist");
    }
    args.push("--");
    args.push(&safe_url);

    let out = Command::new(&ytdlp_bin)
        .args(&args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| format!("Could not launch yt-dlp: {e}"))?;

    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr);
        return Err(err.lines().last().unwrap_or("yt-dlp inspection failed").to_string());
    }
    let info: serde_json::Value =
        serde_json::from_slice(&out.stdout).map_err(|e| format!("Invalid yt-dlp JSON: {e}"))?;

    let mut heights: Vec<i64> = info
        .get("formats")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|f| f.get("vcodec").and_then(|c| c.as_str()) != Some("none"))
                .filter_map(|f| f.get("height").and_then(|h| h.as_i64()))
                .filter(|h| *h > 0)
                .collect()
        })
        .unwrap_or_default();
    heights.sort_unstable_by(|a, b| b.cmp(a));
    heights.dedup();
    heights.truncate(8);

    let sub_langs: Vec<String> = info
        .get("subtitles")
        .and_then(|v| v.as_object())
        .map(|m| m.keys().take(12).cloned().collect())
        .unwrap_or_default();

    let thumbnail = info
        .get("thumbnail")
        .and_then(|v| v.as_str())
        .filter(|s| s.starts_with("http://") || s.starts_with("https://"))
        .map(|s| s.to_string());

    Ok(InspectResult {
        ok: true,
        url: safe_url,
        title: info
            .get("title")
            .and_then(|v| v.as_str())
            .unwrap_or("Untitled Media")
            .chars()
            .take(180)
            .collect(),
        thumbnail,
        duration: info.get("duration").and_then(|v| v.as_f64()),
        uploader: info
            .get("channel")
            .or_else(|| info.get("uploader"))
            .and_then(|v| v.as_str())
            .map(|s| s.chars().take(120).collect()),
        extractor: info
            .get("extractor_key")
            .or_else(|| info.get("extractor"))
            .and_then(|v| v.as_str())
            .map(|s| s.chars().take(60).collect()),
        available_heights: heights,
        subtitles_available: !sub_langs.is_empty(),
        subtitle_langs: sub_langs,
    })
}

#[tauri::command]
fn grab_media_url(
    state: State<'_, AppState>,
    job_id: String,
    url: String,
    quality: Option<String>,
    audio_only: Option<bool>,
    subtitles: Option<bool>,
) -> Result<GrabResult, String> {
    let safe_url = validate_public_http_url(&url)?;
    let cfg = state
        .custom_binaries
        .lock()
        .map(|c| c.clone())
        .unwrap_or_default();
    let ytdlp_bin = resolve_tool(&cfg.yt_dlp_path, "yt-dlp");

    let tmp = tempfile::Builder::new()
        .prefix("popdrop-grab-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    let tmp_path = tmp.path().to_path_buf();
    let out_tmpl = tmp_path.join("%(title).60s.%(ext)s");

    let q = quality.unwrap_or_default().to_lowercase();
    let is_audio = audio_only.unwrap_or(false) || q == "mp3" || q == "m4a";
    let audio_fmt = if q == "m4a" { "m4a" } else { "mp3" };

    let mut args: Vec<String> = vec![
        "--no-playlist".into(),
        "--no-part".into(),
        "--restrict-filenames".into(),
        "-o".into(),
        out_tmpl.to_string_lossy().to_string(),
    ];
    if subtitles.unwrap_or(false) && !is_audio {
        args.extend(["--write-subs", "--sub-langs", "en.*", "--embed-subs"].into_iter().map(String::from));
    }
    if is_audio {
        args.extend(["-x", "--audio-format", audio_fmt, "--audio-quality", "0"].into_iter().map(String::from));
    } else {
        let fmt = match q.as_str() {
            "720" => "bv*[height<=720][ext=mp4]+ba[ext=m4a]/bv*[height<=720]+ba/b[height<=720]/b",
            "1080" => "bv*[height<=1080][ext=mp4]+ba[ext=m4a]/bv*[height<=1080]+ba/b[height<=1080]/b",
            _ => "bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b",
        };
        args.extend(["-f", fmt, "--merge-output-format", "mp4"].into_iter().map(String::from));
    }
    args.push("--".into());
    args.push(safe_url);

    let child = Command::new(&ytdlp_bin)
        .args(&args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to spawn yt-dlp: {e}"))?;

    let status = wait_child_tracked(child, &job_id, Some(tmp_path.clone()), &state)?;
    if !status.success() {
        remove_dir_with_retries(&tmp_path);
        return Err("yt-dlp download failed or was cancelled.".into());
    }

    let entry = fs::read_dir(&tmp_path)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok())
        .find(|e| e.path().is_file())
        .ok_or_else(|| "yt-dlp produced no output file.".to_string())?;

    let out_file = entry.path();
    let file_name = sanitize_filename(
        out_file
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("media.mp4"),
    );
    let ext = out_file
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("mp4")
        .to_lowercase();
    let bytes = fs::read(&out_file).map_err(|e| e.to_string())?;
    let mime_type = mime_for_ext(&ext).to_string();
    drop(tmp);
    remove_dir_with_retries(&tmp_path);

    Ok(GrabResult {
        file_path: String::new(),
        file_name,
        mime_type,
        bytes_base64: BASE64.encode(bytes),
    })
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
fn transcode_media(
    state: State<'_, AppState>,
    job_id: String,
    input_bytes_base64: String,
    input_name: String,
    format: String,
    start_sec: Option<f64>,
    end_sec: Option<f64>,
    bitrate: Option<String>,
    sample_rate: Option<u32>,
    channels: Option<u8>,
    max_width: Option<u32>,
    fps: Option<u32>,
    gif_loop: Option<u32>,
    gif_palette: Option<bool>,
    voice_clean: Option<bool>,
    mute: Option<bool>,
    lossless_copy: Option<bool>,
    use_gpu: Option<bool>,
) -> Result<TranscodeResult, String> {
    let target_fmt = format.to_lowercase();
    if !ALLOWED_OUT_FORMATS.contains(&target_fmt.as_str()) {
        return Err(format!("Unsupported output format: {target_fmt}"));
    }
    let clean_name = sanitize_filename(&input_name);
    let in_ext = Path::new(&clean_name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("mp4")
        .to_lowercase();
    if !ALLOWED_IN_EXTS.contains(&in_ext.as_str()) {
        return Err(format!("Unsupported input extension: {in_ext}"));
    }

    let cfg = state
        .custom_binaries
        .lock()
        .map(|c| c.clone())
        .unwrap_or_default();
    let ffmpeg_bin = resolve_tool(&cfg.ffmpeg_path, "ffmpeg");

    let tmp = tempfile::Builder::new()
        .prefix("popdrop-tx-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    let tmp_path = tmp.path().to_path_buf();
    let in_path = tmp_path.join(format!("in.{in_ext}"));
    let out_path = tmp_path.join(format!("out.{target_fmt}"));

    let input_bytes = BASE64
        .decode(input_bytes_base64)
        .map_err(|e| format!("Invalid input payload: {e}"))?;
    fs::write(&in_path, input_bytes).map_err(|e| e.to_string())?;

    let is_audio_out = ["mp3", "wav", "aac", "flac", "ogg", "m4a", "opus"].contains(&target_fmt.as_str());
    let is_img_out = ["png", "jpg", "webp"].contains(&target_fmt.as_str());
    let copy_mode = lossless_copy.unwrap_or(false) && !is_audio_out && !is_img_out && target_fmt != "gif";

    let mut args: Vec<String> = vec!["-hide_banner".into(), "-loglevel".into(), "error".into()];
    if let Some(s) = start_sec {
        if s > 0.0 && s.is_finite() {
            args.extend(["-ss".into(), format!("{s:.3}")]);
        }
    }
    args.extend(["-i".into(), in_path.to_string_lossy().to_string()]);
    if let Some(e) = end_sec {
        let s = start_sec.unwrap_or(0.0).max(0.0);
        if e.is_finite() && e > s {
            args.extend(["-t".into(), format!("{:.3}", e - s)]);
        }
    }

    let mut encoder = "cpu".to_string();
    if is_img_out {
        args.extend(["-frames:v".into(), "1".into()]);
        if let Some(w) = max_width {
            if (64..=4096).contains(&w) {
                args.extend(["-vf".into(), format!("scale='min({w},iw)':-1")]);
            }
        }
    } else if copy_mode {
        args.extend(["-c".into(), "copy".into()]);
        encoder = "copy".into();
        if mute.unwrap_or(false) {
            args.push("-an".into());
        }
    } else if target_fmt == "gif" {
        let w = max_width.filter(|v| (120..=1920).contains(v)).unwrap_or(480);
        let f = fps.filter(|v| (5..=30).contains(v)).unwrap_or(12);
        let vf = if gif_palette.unwrap_or(true) {
            format!("fps={f},scale={w}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse")
        } else {
            format!("fps={f},scale={w}:-1:flags=lanczos")
        };
        args.extend([
            "-vf".into(),
            vf,
            "-loop".into(),
            if gif_loop.unwrap_or(0) == 1 { "1" } else { "0" }.into(),
        ]);
    } else if is_audio_out {
        args.push("-vn".into());
        if voice_clean.unwrap_or(false) {
            args.extend(["-af".into(), "loudnorm=I=-16:TP=-1.5:LRA=11".into()]);
        }
        if target_fmt == "opus" {
            args.extend(["-c:a".into(), "libopus".into()]);
        }
        if let Some(b) = bitrate {
            let safe_b: String = b.chars().filter(|c| c.is_ascii_alphanumeric()).collect();
            if !safe_b.is_empty() {
                args.extend(["-b:a".into(), safe_b]);
            }
        }
        if let Some(sr) = sample_rate {
            if (8000..=96000).contains(&sr) {
                args.extend(["-ar".into(), sr.to_string()]);
            }
        }
        if let Some(ch) = channels {
            if ch == 1 || ch == 2 {
                args.extend(["-ac".into(), ch.to_string()]);
            }
        }
    } else {
        if use_gpu.unwrap_or(false) && cfg!(target_os = "macos") {
            args.extend(["-c:v".into(), "h264_videotoolbox".into(), "-q:v".into(), "62".into()]);
            encoder = "h264_videotoolbox".into();
        } else if target_fmt == "webm" {
            args.extend(["-c:v".into(), "libvpx-vp9".into(), "-crf".into(), "32".into(), "-b:v".into(), "0".into()]);
        } else {
            args.extend(["-c:v".into(), "libx264".into(), "-preset".into(), "fast".into(), "-crf".into(), "23".into()]);
        }
        if let Some(w) = max_width {
            if (240..=3840).contains(&w) {
                args.extend(["-vf".into(), format!("scale='min({w},iw)':-2")]);
            }
        }
        if mute.unwrap_or(false) {
            args.push("-an".into());
        } else if voice_clean.unwrap_or(false) {
            args.extend(["-af".into(), "loudnorm=I=-16:TP=-1.5:LRA=11".into()]);
        }
    }
    args.extend(["-y".into(), out_path.to_string_lossy().to_string()]);

    let child = Command::new(&ffmpeg_bin)
        .args(&args)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed to launch ffmpeg: {e}"))?;

    let status = wait_child_tracked(child, &job_id, Some(tmp_path.clone()), &state)?;
    if !status.success() {
        remove_dir_with_retries(&tmp_path);
        return Err("ffmpeg transcode failed or was cancelled.".into());
    }

    let out_bytes = fs::read(&out_path).map_err(|e| e.to_string())?;
    let stem = Path::new(&clean_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("output");
    let file_name = format!("{stem}.{target_fmt}");
    drop(tmp);
    remove_dir_with_retries(&tmp_path);

    Ok(TranscodeResult {
        file_name,
        mime_type: mime_for_ext(&target_fmt).to_string(),
        encoder,
        bytes_base64: BASE64.encode(out_bytes),
    })
}

#[tauri::command]
fn cancel_job(state: State<'_, AppState>, job_id: String) {
    let entry = state.active_jobs.lock().ok().and_then(|mut m| m.remove(&job_id));
    if let Some((pid, tmp_dir)) = entry {
        kill_pid_tree(pid);
        if let Some(dir) = tmp_dir {
            thread::spawn(move || remove_dir_with_retries(&dir));
        }
    }
}

#[tauri::command]
fn update_ytdlp(state: State<'_, AppState>) -> Result<UpdateResult, String> {
    let cfg = state
        .custom_binaries
        .lock()
        .map(|c| c.clone())
        .unwrap_or_default();
    let ytdlp_bin = resolve_tool(&cfg.yt_dlp_path, "yt-dlp");
    let out = Command::new(&ytdlp_bin)
        .arg("-U")
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|e| format!("Could not launch yt-dlp -U: {e}"))?;
    let combined = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    )
    .trim()
    .to_string();
    Ok(UpdateResult {
        ok: out.status.success(),
        output: combined,
    })
}

#[tauri::command]
fn reveal_in_folder(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err("File path does not exist.".into());
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .args(["/select,", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        if let Some(parent) = p.parent() {
            Command::new("xdg-open")
                .arg(parent)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(AppState::default())
        .setup(|app| {
            let loaded = load_binary_config(app.handle());
            if let Ok(mut cfg) = app.state::<AppState>().custom_binaries.lock() {
                *cfg = loaded;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            probe_tools,
            pick_binary_path,
            inspect_media_url,
            grab_media_url,
            transcode_media,
            cancel_job,
            update_ytdlp,
            reveal_in_folder,
        ])
        .build(tauri::generate_context!())
        .expect("error while building PopDrop desktop");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Ok(mut jobs) = handle.state::<AppState>().active_jobs.lock() {
                for (_, (pid, tmp_dir)) in jobs.drain() {
                    kill_pid_tree(pid);
                    if let Some(dir) = tmp_dir {
                        remove_dir_with_retries(&dir);
                    }
                }
            }
        }
    });
}
