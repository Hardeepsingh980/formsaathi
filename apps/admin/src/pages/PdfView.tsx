import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import type { Box, Candidate } from '../api.ts';

GlobalWorkerOptions.workerSrc = workerUrl;

export type Tone = 'scan' | 'ask' | 'choice' | 'auto' | 'paper' | 'review';

export interface OverlayItem {
  key: string;
  fieldId: string;
  box: Box;
  tone: Tone;
  title: string;
}

interface PdfViewProps {
  pdf: Blob;
  pageIndex: number;
  pageSize: { width: number; height: number };
  items: OverlayItem[];
  selected: string | null;
  onSelect: (fieldId: string) => void;
  /** When set, the admin is placing a box: candidates can be clicked, or a new box dragged. */
  placing: null | { label: string };
  candidates: Candidate[];
  onPlace: (box: Box) => void;
  scanning?: boolean;
}

/** The blank form, with the kiosk's fields drawn on top (PDF points → screen pixels). */
export function PdfView({ pdf, pageIndex, pageSize, items, selected, onSelect, placing, candidates, onPlace, scanning }: PdfViewProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<null | { x0: number; y0: number; x1: number; y1: number }>(null);
  const scale = width / pageSize.width;
  const height = pageSize.height * scale;

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof getDocument> | null = null;
    void pdf.arrayBuffer().then(async (buf) => {
      if (cancelled) return;
      task = getDocument({ data: new Uint8Array(buf) });
      const d = await task.promise;
      if (!cancelled) setDoc(d);
    });
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [pdf]);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!doc || !width || !canvasRef.current) return;
    let task: { cancel: () => void } | null = null;
    void doc.getPage(pageIndex + 1).then((page) => {
      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: scale * dpr });
      const canvas = canvasRef.current!;
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const render = page.render({ canvas, viewport });
      task = render;
      render.promise.catch(() => undefined);
    });
    return () => task?.cancel();
  }, [doc, width, pageIndex, scale, height]);

  const toScreen = (b: Box) => ({ left: b.x * scale, top: (pageSize.height - b.y - b.h) * scale, width: b.w * scale, height: b.h * scale });

  const local = (e: PointerEvent) => {
    const r = wrapRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const finishDrag = () => {
    if (!drag) return;
    const left = Math.min(drag.x0, drag.x1);
    const top = Math.min(drag.y0, drag.y1);
    const w = Math.abs(drag.x1 - drag.x0);
    const h = Math.abs(drag.y1 - drag.y0);
    setDrag(null);
    if (w < 6 || h < 6) return;
    const r = (n: number) => Math.round(n * 100) / 100;
    onPlace({ x: r(left / scale), y: r(pageSize.height - (top + h) / scale), w: r(w / scale), h: r(h / scale) });
  };

  return (
    <div
      ref={wrapRef}
      className={`pdf ${placing ? 'pdf--placing' : ''}`}
      style={{ height: height || undefined }}
      onPointerDown={(e) => {
        if (!placing || (e.target as HTMLElement).dataset.candidate) return;
        const p = local(e);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, ...{ x1: local(e).x, y1: local(e).y } })}
      onPointerUp={finishDrag}
    >
      <canvas ref={canvasRef} className="pdf__canvas" />
      {scanning && <div className="pdf__beam" aria-hidden="true" />}

      {!placing &&
        items.map((it, i) => (
          <button
            key={it.key}
            type="button"
            title={it.title}
            className={`ov ov--${it.tone} ${selected === it.fieldId ? 'ov--selected' : ''}`}
            style={{ ...toScreen(it.box), animationDelay: `${Math.min(i * 18, 900)}ms` }}
            onClick={() => onSelect(it.fieldId)}
          />
        ))}

      {placing &&
        candidates.map((c) => (
          <button
            key={c.id}
            type="button"
            data-candidate="1"
            title={`${c.kind}${c.cells ? ` · ${c.cells} cells` : ''}${c.near ? ` · ${c.near}` : ''}`}
            className="ov ov--candidate"
            style={toScreen(c)}
            onClick={() => onPlace({ x: c.x, y: c.y, w: c.w, h: c.h, ...(c.cells ? { cells: c.cells } : {}) })}
          />
        ))}

      {drag && (
        <div
          className="ov ov--drawing"
          style={{ left: Math.min(drag.x0, drag.x1), top: Math.min(drag.y0, drag.y1), width: Math.abs(drag.x1 - drag.x0), height: Math.abs(drag.y1 - drag.y0) }}
        />
      )}
      {placing && <div className="pdf__hint">Placing “{placing.label}”: click a dashed box, or drag a new one</div>}
    </div>
  );
}
