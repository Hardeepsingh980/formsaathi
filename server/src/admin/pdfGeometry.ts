// Finds where values can be written on a blank form PDF, from its vector drawing:
// tick boxes, rows of digit cells, boxed text fields (with their character cells), and
// "Label: ________" areas inside table rows. Gemini then decides what each one means;
// positions always come from here, never from the model's guess.
//
// Coordinates are PDF points with the origin at the bottom-left (what pdf-lib draws with).

import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

export type CandidateKind = 'checkbox' | 'cells' | 'box' | 'value_area';

export interface Candidate {
  id: string;
  kind: CandidateKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Character cells inside (digit rows, boxed text with separators). */
  cells?: number;
  /** Text printed next to it, to help the model understand it. */
  near: string;
}

export interface TextPhrase {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PageGeometry {
  page: number;
  width: number;
  height: number;
  candidates: Candidate[];
  phrases: TextPhrase[];
}

type Matrix = [number, number, number, number, number, number];
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DRAW = { moveTo: 0, lineTo: 1, curveTo: 2, quadraticCurveTo: 3, closePath: 4 } as const;

function mul(a: Matrix, b: Matrix): Matrix {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[4] * b[0] + a[5] * b[2] + b[4],
    a[4] * b[1] + a[5] * b[3] + b[5],
  ];
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Bounding boxes of every straight-edged subpath that is painted (not clip-only). */
function pathBoxes(fnArray: number[], argsArray: unknown[][]): Rect[] {
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const boxes: Rect[] = [];

  for (let i = 0; i < fnArray.length; i++) {
    const fn = fnArray[i];
    const args = argsArray[i] ?? [];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(args as Matrix, ctm);
    else if (fn === OPS.constructPath) {
      const paintOp = args[0] as number;
      if (paintOp === OPS.endPath) continue; // clip paths
      const data = (args[1] as ArrayLike<number>[] | undefined)?.[0];
      if (!data) continue;
      let pts: [number, number][] = [];
      let curved = false;
      const flush = () => {
        if (pts.length >= 2 && !curved) {
          const xs = pts.map((p) => p[0]);
          const ys = pts.map((p) => p[1]);
          const x = Math.min(...xs);
          const y = Math.min(...ys);
          boxes.push({ x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y });
        }
        pts = [];
        curved = false;
      };
      const tx = (x: number, y: number): [number, number] => [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
      for (let k = 0; k < data.length; ) {
        const op = data[k++];
        if (op === DRAW.moveTo) {
          flush();
          pts.push(tx(data[k]!, data[k + 1]!));
          k += 2;
        } else if (op === DRAW.lineTo) {
          pts.push(tx(data[k]!, data[k + 1]!));
          k += 2;
        } else if (op === DRAW.curveTo) {
          curved = true;
          k += 6;
        } else if (op === DRAW.quadraticCurveTo) {
          curved = true;
          k += 4;
        } else if (op === DRAW.closePath) {
          flush();
        } else break;
      }
      flush();
    }
  }
  return boxes;
}

function dedupe<T extends Rect>(rects: T[], tol = 0.8): T[] {
  const out: T[] = [];
  for (const r of rects) {
    if (!out.some((o) => Math.abs(o.x - r.x) < tol && Math.abs(o.y - r.y) < tol && Math.abs(o.w - r.w) < tol && Math.abs(o.h - r.h) < tol)) out.push(r);
  }
  return out;
}

/** Merge text items on the same baseline that touch into readable phrases. */
function phrasesFrom(items: { str: string; transform: number[]; width: number; height: number }[]): TextPhrase[] {
  const raw = items
    .filter((it) => it.str.trim() !== '')
    .map((it) => ({ str: it.str, x: it.transform[4]!, y: it.transform[5]!, w: it.width, h: it.height || 8 }))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const out: TextPhrase[] = [];
  for (const it of raw) {
    const last = out.at(-1);
    if (last && Math.abs(last.y - it.y) < 1.5 && it.x - (last.x + last.w) < 4 && it.x >= last.x) {
      const gap = it.x - (last.x + last.w);
      last.str += (gap > 1 && !last.str.endsWith(' ') ? ' ' : '') + it.str;
      last.w = it.x + it.w - last.x;
      last.h = Math.max(last.h, it.h);
    } else out.push({ ...it });
  }
  return out.map((p) => ({ ...p, str: p.str.replace(/\s+/g, ' ').trim(), x: round(p.x), y: round(p.y), w: round(p.w), h: round(p.h) }));
}

export async function pageGeometry(pdf: Uint8Array, pageIndex = 0): Promise<PageGeometry> {
  const task = getDocument({ data: pdf.slice(), disableFontFace: true, useSystemFonts: false });
  const doc = await task.promise;
  try {
    const page = await doc.getPage(pageIndex + 1);
    const view = page.view; // [x0, y0, x1, y1]
    const width = view[2]! - view[0]!;
    const height = view[3]! - view[1]!;
    const ops = await page.getOperatorList();
    const text = await page.getTextContent();
    const phrases = phrasesFrom(text.items as { str: string; transform: number[]; width: number; height: number }[]);

    const boxes = pathBoxes(ops.fnArray, ops.argsArray as unknown[][]);
    const hlines = boxes.filter((b) => b.h <= 1.6 && b.w > 3);
    const vlines = boxes.filter((b) => b.w <= 1.6 && b.h > 3);
    const rects = dedupe(boxes.filter((b) => b.w > 4 && b.h > 4 && b.w < width * 0.97));

    const candidates: Omit<Candidate, 'id'>[] = [];
    const used = new Set<Rect>();

    // Rows of equal small boxes touching each other → one digit-cell candidate.
    const small = rects.filter((r) => r.w <= 26 && r.h <= 26 && r.w >= 6 && r.h >= 6).sort((a, b) => b.y - a.y || a.x - b.x);
    for (const r of small) {
      if (used.has(r)) continue;
      const run = [r];
      for (;;) {
        const last = run.at(-1)!;
        const next = small.find((o) => !used.has(o) && !run.includes(o) && Math.abs(o.y - last.y) < 1 && Math.abs(o.h - last.h) < 1.5 && o.x - (last.x + last.w) > -1 && o.x - (last.x + last.w) < 1.6);
        if (!next) break;
        run.push(next);
      }
      if (run.length >= 2) {
        run.forEach((o) => used.add(o));
        const x = run[0]!.x;
        const end = run.at(-1)!;
        candidates.push({ kind: 'cells', x, y: r.y, w: end.x + end.w - x, h: r.h, cells: run.length, near: '' });
      }
    }
    for (const r of small) {
      if (used.has(r)) continue;
      const square = r.w / r.h > 0.5 && r.w / r.h < 2.1; // tick boxes are often a bit wide (15 × 8.6 pt)
      if (square) {
        used.add(r);
        candidates.push({ kind: 'checkbox', ...r, near: '' });
      }
    }

    // Bigger boxes: text boxes (count the dashed separators inside as cells), photo/signature areas.
    const sameAs = (a: Rect, b: Rect) => Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.w - b.w) < 1.5 && Math.abs(a.h - b.h) < 1.5;
    for (const r of rects) {
      if (used.has(r) || (r.w <= 26 && r.h <= 26)) continue;
      if (candidates.some((c) => sameAs(c, r))) continue; // outline around a row of cells already found
      if (r.h > 140 && r.w > width * 0.6) continue; // page frames / big tables
      const inner = vlines.filter((v) => v.x > r.x + 1 && v.x < r.x + r.w - 1 && v.y >= r.y - 1 && v.y + v.h <= r.y + r.h + 1);
      const xs = [...new Set(inner.map((v) => Math.round(v.x)))].sort((a, b) => a - b);
      const distinct = xs.filter((x, i) => i === 0 || x - xs[i - 1]! > 2);
      const cells = distinct.length >= 1 && r.h < 40 ? distinct.length + 1 : undefined;
      candidates.push({ kind: 'box', ...r, ...(cells ? { cells } : {}), near: '' });
    }

    // "Label: ______" areas inside table rows (forms drawn as tables, like UIDAI Form 1).
    const rightEdge = Math.max(...hlines.map((l) => l.x + l.w), ...rects.map((r) => r.x + r.w), width * 0.9);
    for (const p of phrases) {
      if (!/:\s*$/.test(p.str) && !/:\s*\(/.test(p.str)) continue;
      const startX = p.x + p.w + 3;
      const rowTop = p.y + p.h + 4;
      const rowBottom = p.y - 4;
      // A line or box only ends this area if it really spans this row (not one clipping its corner).
      const onRow = (top: number, bottom: number) => Math.min(top, rowTop) - Math.max(bottom, rowBottom) >= 0.6 * (rowTop - rowBottom);
      const textStops = phrases.filter((q) => q !== p && Math.abs(q.y - p.y) < 3 && q.x > startX).map((q) => q.x);
      const lineStops = vlines.filter((v) => v.x > startX + 2 && onRow(v.y + v.h, v.y)).map((v) => v.x);
      const boxOnRow = (c: { y: number; h: number }) => Math.min(c.y + c.h, rowTop) - Math.max(c.y, rowBottom) >= 0.5 * c.h;
      const boxStops = candidates.filter((c) => c.x > startX - 2 && boxOnRow(c)).map((c) => c.x);
      const firstText = Math.min(rightEdge, ...textStops, ...lineStops);
      const firstBox = Math.min(Infinity, ...boxStops);
      // The label belongs to the box right after it (e.g. "PIN Code:" then digit cells): no free-text area.
      if (firstBox <= firstText + 2) continue;
      const endX = firstText - 3;
      if (endX - startX < 18) continue;
      const below = hlines.filter((l) => l.y < p.y + 1 && l.y > p.y - 9 && l.x < startX && l.x + l.w > startX).map((l) => l.y);
      const above = hlines.filter((l) => l.y > p.y + 2 && l.y < p.y + 20 && l.x < startX && l.x + l.w > startX).map((l) => l.y);
      const y0 = below.length ? Math.max(...below) + 1 : p.y - 3;
      const y1 = above.length ? Math.min(...above) - 1 : p.y + p.h + 2;
      candidates.push({ kind: 'value_area', x: startX, y: y0, w: endX - startX, h: Math.max(8, y1 - y0), near: p.str });
    }

    // Describe each candidate by the text around it.
    for (const c of candidates) {
      if (c.near) continue;
      const midY = c.y + c.h / 2;
      const sameLine = phrases.filter((p) => Math.abs(p.y + p.h / 3 - midY) < Math.max(6, c.h / 2));
      const right = sameLine.filter((p) => p.x >= c.x + c.w - 1).sort((a, b) => a.x - b.x)[0];
      const left = sameLine.filter((p) => p.x + p.w <= c.x + 2).sort((a, b) => b.x + b.w - (a.x + a.w))[0];
      const above = phrases
        .filter((p) => p.y > c.y + c.h && p.y < c.y + c.h + 30 && p.x < c.x + c.w && p.x + p.w > c.x)
        .sort((a, b) => a.y - b.y)[0];
      const parts =
        c.kind === 'checkbox'
          ? [right && right.x - (c.x + c.w) < 60 ? `option: ${right.str}` : '', left ? `row: ${left.str}` : '']
          : [left ? `label: ${left.str}` : '', !left && above ? `above: ${above.str}` : '', c.h > 40 && above ? `above: ${above.str}` : ''];
      c.near = parts.filter(Boolean).join(' | ').slice(0, 160);
    }

    const sorted = candidates
      .map((c) => ({ ...c, x: round(c.x), y: round(c.y), w: round(c.w), h: round(c.h) }))
      .sort((a, b) => b.y + b.h - (a.y + a.h) || a.x - b.x);
    return {
      page: pageIndex,
      width: round(width),
      height: round(height),
      candidates: sorted.map((c, i) => ({ id: `c${i + 1}`, ...c })),
      phrases,
    };
  } finally {
    await task.destroy();
  }
}

export async function pageCount(pdf: Uint8Array): Promise<number> {
  const task = getDocument({ data: pdf.slice(), disableFontFace: true, useSystemFonts: false });
  const n = (await task.promise).numPages;
  await task.destroy();
  return n;
}
