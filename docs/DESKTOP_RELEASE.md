# PopDrop Desktop Release & Signing Guide (Tauri 2)

PopDrop's web app deploys independently via Vercel (`npm run build` is pure Vite and never requires Rust or `src-tauri/`). Desktop installers for **Windows (`x64`)** and **macOS (`aarch64` & `x86_64`)** are built with **Tauri 2** via `.github/workflows/desktop-release.yml` or locally once prerequisites are installed.

## 1. Local Dev Prerequisites

### Windows (PowerShell 5.1+)
1. Install Rust (`rustup`): https://rustup.rs
2. Install **Visual Studio Build Tools** with the **Desktop development with C++** workload (MSVC + Windows SDK).
3. WebView2 Runtime is built into Windows 11 (and auto-bootstrapped via `downloadBootstrapper` on Windows 10).
4. Run locally:
   ```powershell
   npm install
   npm run tauri:dev
   ```

### macOS
1. Install Xcode Command Line Tools:
   ```bash
   xcode-select --install
   ```
2. Install Rust (`rustup`), then run `npm install && npm run tauri:dev`.

## 2. Generate Ed25519 Updater Signing Keys (Never Commit Private Keys!)

Run once on your machine:
```powershell
npx tauri signer generate -w "$HOME\.tauri\popdrop.key"
```

Store the generated keys in **GitHub Repository → Settings → Secrets and variables → Actions**:
- `TAURI_UPDATER_PUBLIC_KEY` — contents of `popdrop.key.pub` (starts with `dW50cnVzdGVk...`).
- `TAURI_SIGNING_PRIVATE_KEY` — contents of `popdrop.key` (**secret**).
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — passphrase used during generation (if set).

### Optional Code Signing & Notarization Secrets
- **macOS (Developer ID):** `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`.
- **Windows:** Optional EV/OV certificate secrets can be added when ready.

## 3. Running the First Unsigned CI Dry Run

1. Push branch `feat/nashi-parity` to GitHub.
2. Go to **Actions → Desktop Release (Tauri 2) → Run workflow**, choose `feat/nashi-parity`, keep `dry_run: true`, and click **Run workflow**.
3. The workflow builds **Windows x64** (`NSIS`/`MSI`) and **macOS `arm64` + `x64`** (`DMG`/`app`) artifacts without requiring signing secrets yet.

## 4. CRITICAL macOS `WKWebView` Verification Check

When running the first macOS artifact from CI:
- Open DevTools (or log on startup) and verify **`window.crossOriginIsolated === true`**.
- `tauri.conf.json` currently sets:
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Cross-Origin-Embedder-Policy: credentialless`
- If macOS `WKWebView` reports `false`, switch `Cross-Origin-Embedder-Policy` to `require-corp` and ensure every external CDN resource either sends `Cross-Origin-Resource-Policy: cross-origin` or is bundled locally.

## 5. Publishing a Signed Release

Once secrets are configured:
```powershell
git tag v1.0.0
git push origin v1.0.0
```
GitHub Actions injects `TAURI_UPDATER_PUBLIC_KEY`, sets `createUpdaterArtifacts: true`, signs installers with ed25519, generates `latest.json`, and creates a **draft** GitHub Release ready to publish.

> Note: App binary auto-updates (`@tauri-apps/plugin-updater`) are completely separate from `yt-dlp` updates (`Update yt-dlp` inside Desktop Setup Wizard).
