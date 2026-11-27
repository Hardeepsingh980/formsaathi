import { useEffect, useRef, useState } from 'react';
import { useSimHardware } from '../visit/useVisit.ts';

/** Simulated scanner: capture the card with the webcam or upload a photo of it. */
export function SimScannerModal() {
  const sim = useSimHardware();
  const request = sim.scanRequest;
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    if (!request) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    setCameraError(null);
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        if (videoRef.current) videoRef.current.srcObject = s;
      })
      .catch(() => setCameraError('Camera not available. Upload a photo of the card instead.'));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [request]);

  if (!request) return null;

  const finish = (blob: Blob) => {
    sim.scanRequest = null;
    sim.changed();
    request.resolve(blob);
  };

  const capture = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    canvas.toBlob((b) => b && finish(b), 'image/jpeg', 0.9);
  };

  return (
    <div className="modal" role="dialog" aria-label="Simulated scanner">
      <div className="modal__card">
        <div className="modal__head">
          <span className="modal__title">Simulated scanner</span>
          <span className="modal__sub">Hold the card up to the camera, or upload a photo of it. The image is read once and never saved.</span>
        </div>
        {cameraError ? <div className="modal__empty">{cameraError}</div> : <video ref={videoRef} className="modal__video" autoPlay playsInline muted />}
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) finish(file);
          }}
        />
        <div className="modal__actions">
          {!cameraError && (
            <button type="button" className="btn btn--primary" onClick={capture}>
              Capture card
            </button>
          )}
          <button type="button" className="btn btn--outline" onClick={() => fileRef.current?.click()}>
            Upload image
          </button>
        </div>
      </div>
    </div>
  );
}

/** Simulated printer output: the filled PDF. Holds the wipe countdown while open. */
export function PdfPreviewModal({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const sim = useSimHardware();
  const url = sim.printedUrl;
  const [dismissed, setDismissed] = useState<string | null>(null);
  const open = Boolean(url && dismissed !== url);

  useEffect(() => onOpenChange(open), [open, onOpenChange]);

  if (!open || !url) return null;
  return (
    <div className="modal" role="dialog" aria-label="Printed form preview">
      <div className="modal__card modal__card--tall">
        <div className="modal__head modal__head--row">
          <div>
            <span className="modal__title">Printed form (simulated printer)</span>
            <span className="modal__sub">On a real kiosk this comes out of the printer.</span>
          </div>
          <button type="button" className="btn btn--dark" onClick={() => setDismissed(url)}>
            Close
          </button>
        </div>
        <iframe className="modal__pdf" src={url} title="Printed form" />
      </div>
    </div>
  );
}
