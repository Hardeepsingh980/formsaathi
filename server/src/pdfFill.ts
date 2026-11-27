import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { evalWhen } from '../../shared/when.ts';
import { templatePdfPath, type Box, type FormTemplate, type TemplateField } from './templates.ts';

const INK = rgb(0.09, 0.2, 0.62); // dark blue, like a ballpoint pen
const MAX_CELL_FONT = 12;

/** Today's date in India as DD-MM-YYYY (the certificate's issue date). */
export function todayIST(): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date());
  return parts.replace(/\//g, '-');
}

/** Text in a box: one character per printed cell, or one fitted line for plain areas. */
function drawInBox(page: PDFPage, font: PDFFont, box: Box, text: string) {
  if (!text) return;

  if (box.cells && text.length <= box.cells) {
    const pitch = box.w / box.cells;
    const size = Math.min(MAX_CELL_FONT, box.h * 0.75, pitch * 1.1);
    const capHeight = font.heightAtSize(size, { descender: false });
    const baseline = box.y + (box.h - capHeight) / 2 + 0.5;
    [...text].forEach((ch, i) => {
      if (ch === ' ') return;
      const w = font.widthOfTextAtSize(ch, size);
      page.drawText(ch, { x: box.x + pitch * i + (pitch - w) / 2, y: baseline, size, font, color: INK });
    });
    return;
  }

  // A plain area (or text too long for its cells): one line, shrunk to fit.
  const pad = 3;
  let size = Math.min(box.cells ? MAX_CELL_FONT : 10, box.h * 0.78);
  while (size > 5 && font.widthOfTextAtSize(text, size) > box.w - pad * 2) size -= 0.25;
  const h = font.heightAtSize(size, { descender: false });
  page.drawText(text, { x: box.x + pad, y: box.y + (box.h - h) / 2 + 0.5, size, font, color: INK });
}

/** Text over several boxes (e.g. two lines for a long name), breaking at spaces. */
function splitAcrossBoxes(text: string, boxes: Box[]): string[] {
  const lines: string[] = [];
  let rest = text;
  boxes.forEach((box, i) => {
    const cap = box.cells ?? Infinity;
    if (i === boxes.length - 1 || rest.length <= cap) {
      lines.push(rest);
      rest = '';
      return;
    }
    let cut = rest.lastIndexOf(' ', cap);
    if (cut <= 0) cut = cap;
    lines.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  });
  return lines;
}

/** Digits over groups of cells (e.g. Aadhaar as 4+4+4), filling cell by cell. */
function splitByCells(text: string, boxes: Box[]): string[] {
  let rest = text;
  return boxes.map((box, i) => {
    const take = i === boxes.length - 1 ? rest.length : (box.cells ?? rest.length);
    const part = rest.slice(0, take);
    rest = rest.slice(take);
    return part;
  });
}

function drawTick(page: PDFPage, box: Box) {
  // SVG path coordinates run downwards from (x, y).
  const s = Math.min(box.w, box.h) / 16;
  page.drawSvgPath(`M ${3 * s} ${8.5 * s} L ${7 * s} ${12.5 * s} L ${14 * s} ${3 * s}`, {
    x: box.x + (box.w - 16 * s) / 2,
    y: box.y + box.h - (box.h - 16 * s) / 2,
    borderColor: INK,
    borderWidth: Math.max(1.2, 1.8 * s),
  });
}

function drawField(page: PDFPage, font: PDFFont, field: TemplateField, value: string) {
  const boxes = field.boxes ?? [];
  if (field.type === 'choice') {
    const chosen = field.multi ? value.split(',').map((v) => v.trim()) : [value];
    for (const option of field.options ?? []) if (chosen.includes(option.value)) drawTick(page, option.box);
    return;
  }
  if (field.type === 'date') {
    const [dd, mm, yyyy] = value.split('-');
    if (boxes.length >= 3) [dd, mm, yyyy].forEach((part, i) => boxes[i] && part && drawInBox(page, font, boxes[i]!, part));
    else if (boxes[0]) drawInBox(page, font, boxes[0], boxes[0].cells === 8 ? `${dd}${mm}${yyyy}` : value);
    return;
  }
  const parts = field.type === 'digits' ? splitByCells(value, boxes) : splitAcrossBoxes(value, boxes);
  parts.forEach((line, i) => boxes[i] && drawInBox(page, font, boxes[i]!, line));
}

/**
 * Writes the values onto the original blank form. Paper-only parts (photo, signatures,
 * certifier/verifier sections) are left empty. Values exist only in memory for this call.
 * `pdf` lets the admin preview a draft whose PDF isn't published yet.
 */
export async function fillPdf(template: FormTemplate, values: Record<string, string>, pdf?: Uint8Array): Promise<Uint8Array> {
  const source = await PDFDocument.load(pdf ?? (await readFile(templatePdfPath(template))));
  const doc = await PDFDocument.create();
  const [page] = await doc.copyPages(source, [template.pdfPage]);
  doc.addPage(page!);
  doc.setTitle(template.title);
  doc.setCreator('FormSaathi kiosk');
  const font = await doc.embedFont(StandardFonts.CourierBold);

  for (const field of template.fields) {
    if (field.source === 'paper') continue;
    let value = values[field.id];
    if (!value && field.auto === 'today') value = todayIST();
    if (!value || !evalWhen(field.when, values)) continue;
    drawField(page!, font, field, value);
  }
  return doc.save();
}
