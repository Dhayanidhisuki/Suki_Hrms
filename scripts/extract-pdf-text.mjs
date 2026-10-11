// One-off: dump every text item + position from a PDF (PDF user space, y up).
// Usage: node scripts/extract-pdf-text.mjs <path-to.pdf>
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const data = new Uint8Array(readFileSync(file));
const doc = await getDocument({ data, useWorkerFetch: false, isEvalSupported: false }).promise;

for (let p = 1; p <= doc.numPages; p++) {
  const page = await doc.getPage(p);
  const viewport = page.getViewport({ scale: 1 });
  console.log(`--- page ${p}  w=${viewport.width} h=${viewport.height}`);
  const tc = await page.getTextContent();
  const items = tc.items
    .filter((it) => it.str && it.str.trim())
    .map((it) => {
      // transform → viewport coords (top-left origin); convert to user space (bottom-left)
      const [, , , , ex, ey] = it.transform;
      const x = ex;
      const y = viewport.height - ey;
      return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, w: Math.round(it.width * 10) / 10, h: Math.round(it.height * 10) / 10, str: it.str };
    })
    .sort((a, b) => b.y - a.y || a.x - b.x);
  for (const it of items) {
    console.log(`y=${String(it.y).padStart(6)}  x=${String(it.x).padStart(6)}  w=${String(it.w).padStart(6)}  "${it.str}"`);
  }
}
