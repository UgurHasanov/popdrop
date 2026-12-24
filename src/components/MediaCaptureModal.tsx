import React, { useEffect, useRef, useState } from 'react';

export type CaptureMode = 'voice' | 'camera' | 'screen';

interface MediaCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onCaptured: (file: File) => void;
}

export const MediaCaptureModal: React.FC<MediaCaptureModalProps> = ({
  open,
  onClose,
  onCaptured,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const meterCanvasRef = useRef<HTMLCanvasElement>(null);

  const [mode, setMode] = useState<CaptureMode>('voice');
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<number>(0);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  const stopStreams = () => {
    cancelAnimationFrame(rafRef.current);
    clearInterval(timerRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
  };

  useEffect(() => {
    if (!open) stopStreams();
    return () => stopStreams();
  }, [open]);

  const drawWaveform = (stream: MediaStream) => {
    const canvas = meterCanvasRef.current;
    if (!canvas || stream.getAudioTracks().length === 0) return;
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    source.connect(analyser);
    const data = new Uint8Array(analyser.frequencyBinCount);

    const draw = () => {
      analyser.getByteFrequencyData(data);
      const c = canvas.getContext('2d');
      if (c) {
        c.clearRect(0, 0, canvas.width, canvas.height);
        const barW = canvas.width / data.length;
        for (let i = 0; i < data.length; i++) {
          const h = Math.max(3, (data[i] / 255) * canvas.height);
          c.fillStyle = mode === 'voice' ? '#10B981' : '#8B5CF6';
          c.fillRect(i * barW + 1, (canvas.height - h) / 2, Math.max(2, barW - 2), h);
        }
      }
      rafRef.current = requestAnimationFrame(draw);
    };
    draw();
  };

  const startRecording = async () => {
    setError(null);
    chunksRef.current = [];
    setElapsedSec(0);

    try {
      let stream: MediaStream;
      if (mode === 'screen') {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
        });
      } else if (mode === 'camera') {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: true,
        });
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      streamRef.current = stream;
      if (videoPreviewRef.current && mode !== 'voice') {
        videoPreviewRef.current.srcObject = stream;
      }
      drawWaveform(stream);

      const mimeType =
        mode === 'voice'
          ? MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : ''
          : MediaRecorder.isTypeSupported('video/webm')
            ? 'video/webm'
            : '';

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blobType = mode === 'voice' ? 'audio/webm' : 'video/webm';
        const blob = new Blob(chunksRef.current, { type: blobType });
        const ext = 'webm';
        const file = new File([blob], `popdrop-${mode}-${Date.now()}.${ext}`, {
          type: blobType,
        });
        stopStreams();
        setIsRecording(false);
        onCaptured(file);
        onClose();
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    } catch (err) {
      setError(`Could not access ${mode}: ${String(err)}`);
      stopStreams();
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={() => {
        stopStreams();
        setIsRecording(false);
        onClose();
      }}
      aria-labelledby="capture-dialog-title"
      className="rounded-xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-6 max-w-lg w-[92vw]"
    >
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 id="capture-dialog-title" className="font-headline text-headline-md text-on-surface">
          Record Media
        </h1>
        <button
          type="button"
          onClick={() => {
            stopStreams();
            setIsRecording(false);
            onClose();
          }}
          aria-label="Close recorder"
          className="w-8 h-8 rounded-full bg-surface-muted flex items-center justify-center text-on-surface-variant"
        >
          <span className="material-symbols-outlined text-title-md">close</span>
        </button>
      </div>

      {/* Mode Switcher */}
      <div className="flex items-center gap-2 mb-4">
        {(
          [
            ['voice', 'Voice Memo', 'mic'],
            ['camera', 'Camera Clip', 'videocam'],
            ['screen', 'Screen Capture', 'screen_share'],
          ] as [CaptureMode, string, string][]
        ).map(([m, label, icon]) => (
          <button
            key={m}
            type="button"
            disabled={isRecording}
            onClick={() => setMode(m)}
            className={`flex-1 py-2 px-3 rounded-full border font-label text-label-md flex items-center justify-center gap-1.5 transition-colors ${
              mode === m
                ? 'bg-coral-tint border-coral-tangerine text-on-coral-tint'
                : 'bg-surface border-outline-subtle text-on-surface-variant'
            }`}
          >
            <span className="material-symbols-outlined text-title-md">{icon}</span>
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="mb-3 rounded-lg bg-error/10 border border-error/30 p-3 text-error text-body-md">
          {error}
        </div>
      )}

      {mode !== 'voice' && (
        <video
          ref={videoPreviewRef}
          autoPlay
          muted
          playsInline
          className="w-full h-44 rounded-lg bg-black object-cover mb-3 border border-outline-subtle"
        />
      )}

      {/* Live Audio Waveform Meter */}
      <div className="rounded-lg bg-surface-muted border border-outline-subtle p-3 mb-4 flex items-center justify-between gap-3">
        <canvas ref={meterCanvasRef} width={280} height={42} className="flex-1 h-10" />
        <span className="font-mono text-mono-md text-on-surface tabular-nums">
          {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:
          {String(elapsedSec % 60).padStart(2, '0')}
        </span>
      </div>

      <div className="flex items-center justify-end gap-2">
        {!isRecording ? (
          <button
            type="button"
            onClick={startRecording}
            className="w-full py-3 rounded-full bg-primary text-on-primary font-label text-label-lg flex items-center justify-center gap-2 hover:opacity-90"
          >
            <span className="material-symbols-outlined text-title-lg">fiber_manual_record</span>
            Start {mode === 'voice' ? 'Voice Memo' : mode === 'camera' ? 'Camera' : 'Screen'} Recording
          </button>
        ) : (
          <button
            type="button"
            onClick={stopRecording}
            className="w-full py-3 rounded-full bg-error text-on-error font-label text-label-lg flex items-center justify-center gap-2 hover:opacity-90"
          >
            <span className="material-symbols-outlined text-title-lg">stop_circle</span>
            Stop &amp; Pop Into Wheel
          </button>
        )}
      </div>
    </dialog>
  );
};
