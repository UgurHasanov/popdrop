import React, { useEffect, useRef, useState } from 'react';
import { generateQRDataUrl, scanQRFromImageBlob } from '../engines/utilityEngine';

interface QrModalProps {
  open: boolean;
  onClose: () => void;
}

export const QrModal: React.FC<QrModalProps> = ({ open, onClose }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [qrInput, setQrInput] = useState('https://popdrop.local');
  const [qrImage, setQrImage] = useState('');
  const [scannedText, setScannedText] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    if (!qrInput.trim()) return;
    generateQRDataUrl(qrInput).then(setQrImage).catch(() => {});
  }, [qrInput]);

  const handleScanFile = async (file: File) => {
    setScanError(null);
    setScannedText(null);
    const decoded = await scanQRFromImageBlob(file);
    if (decoded) setScannedText(decoded);
    else setScanError('No QR code found in that image.');
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="qr-dialog-title"
      className="rounded-xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-6 max-w-lg w-[92vw]"
    >
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 id="qr-dialog-title" className="font-headline text-headline-md text-on-surface">
          QR Scanner &amp; Generator
        </h1>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close QR dialog"
          className="w-8 h-8 rounded-full bg-surface-muted flex items-center justify-center text-on-surface-variant hover:text-on-surface"
        >
          <span className="material-symbols-outlined text-title-md">close</span>
        </button>
      </div>

      <div className="flex flex-col gap-5">
        {/* Scan QR from Image */}
        <div className="rounded-lg bg-surface border border-outline-subtle p-4 flex flex-col gap-2">
          <span className="font-label text-label-md text-on-surface">
            Scan QR from Image / Screenshot
          </span>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleScanFile(f);
            }}
            className="text-body-md text-on-surface-variant"
          />
          {scannedText && (
            <div className="p-2.5 rounded-md bg-success-tint text-on-success-tint font-mono text-mono-sm break-all">
              Decoded: {scannedText}
            </div>
          )}
          {scanError && (
            <div className="p-2.5 rounded-md bg-error/10 text-error font-body text-body-md">
              {scanError}
            </div>
          )}
        </div>

        {/* Generate Custom QR */}
        <div className="rounded-lg bg-surface border border-outline-subtle p-4 flex flex-col gap-3">
          <label className="font-label text-label-md text-on-surface">
            Generate Custom QR Code
            <input
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              className="mt-1.5 w-full rounded-full bg-surface-card border border-outline-subtle px-4 py-2 text-body-md text-on-surface"
            />
          </label>
          {qrImage && (
            <div className="flex items-center gap-4">
              <img
                src={qrImage}
                alt="Generated QR code"
                className="w-28 h-28 rounded-md border border-outline-subtle bg-white p-1"
              />
              <a
                href={qrImage}
                download="popdrop-qr.png"
                className="px-4 py-2 rounded-full bg-primary text-on-primary font-label text-label-md"
              >
                Download QR PNG
              </a>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
};
