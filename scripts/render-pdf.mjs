// One-off: rasterize PDF page 1 to PNG (pdfjs + @napi-rs/canvas, both
// installed with --no-save). Usage: node scripts/render-pdf.mjs <in.pdf> <out.png> [scale]
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { readFileSync, writeFileSync } from 'node:fs';

globalThis.Path2D = Path2D; // pdfjs calls ctx.fill(Path2D) for stroked text

const [inPath, outPath, scaleArg] = process.argv.slice(2);
const scale = Number(scaleArg || 2);
const data = new Uint8Array(readFileSync(inPath));
const doc = await getDocument({ data, standardFontDataUrl: 'node_modules/pdfjs-dist/standard_fonts/', useWorkerFetch: false, isEvalSupported: false }).promise;
const page = await doc.getPage(1);
const viewport = page.getViewport({ scale });
const canvas = createCanvas(viewport.width, viewport.height);
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#ffffff';
ctx.fillRect(0, 0, viewport.width, viewport.height);
await page.render({ canvasContext: ctx, canvas, viewport }).promise;
writeFileSync(outPath, canvas.toBuffer('image/png'));
console.log(`wrote ${outPath} ${viewport.width}x${viewport.height}`);
