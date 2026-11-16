// Shared page shell + PDF render for the Performance and Learning guides —
// same look as docs/payroll-guide-src/build.mjs (A4, Inter, four box colours).
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
export { chart, spine } from '../payroll-guide-src/flow.mjs';

const require = createRequire('/Users/sukimacbook01/CascadeProjects/HRMS/package.json');

export const legend = `<div class="legend"><span><i class="sys"></i>System does it automatically</span><span><i class="hr"></i>Person’s action</span><span><i class="dec"></i>Trigger, check or decision</span><span><i class="warn"></i>Watch-out</span></div>`;
export const sec = (t, s, body) => `<h2>${t}</h2><p class="sub">${s}</p><div class="chart">${body}</div>`;
export const page = (inner) => `<section class="page">${inner}</section>`;

/** Worked-example card: rows of [label, how, value], last row highlighted. */
export const ex = (title, sub, lines, total) => `<div class="ex"><div class="ex-h">${title}<span>${sub}</span></div><table>${lines
  .map(([a, b, c]) => `<tr><td>${a}</td><td class="how">${b}</td><td class="v">${c}</td></tr>`).join('')}<tr class="net"><td>${total[0]}</td><td class="how">${total[1]}</td><td class="v">${total[2]}</td></tr></table></div>`;

/** Simple table: header row + body rows (cells may hold HTML). */
export const table = (head, rows) => `<table class="acc"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows
  .map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

export const chip = { ok: (t) => `<span class="chip ok">${t}</span>`, info: (t) => `<span class="chip fix">${t}</span>`, warn: (t) => `<span class="chip warn">${t}</span>` };

const CSS = `
@page { size: A4; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; font-family: Inter, 'Segoe UI', Helvetica, Arial, sans-serif; color: #222; background: #fff }
.page { width: 794px; min-height: 1123px; padding: 52px 46px 40px 50px; page-break-after: always; position: relative }
.eyebrow { font-size: 12px; color: #777; margin-bottom: 6px }
h1 { font-size: 24px; font-weight: 600; margin: 0 0 10px; letter-spacing: -.2px }
h2 { font-size: 17px; font-weight: 600; margin: 18px 0 4px }
p.sub { font-size: 12.5px; color: #555; margin: 0 0 12px }
.legend { display: flex; flex-wrap: wrap; gap: 18px; font-size: 12px; color: #444; padding-bottom: 10px; border-bottom: 1px solid #ddd }
.legend i { display: inline-block; width: 11px; height: 11px; border-radius: 3px; margin-right: 6px; vertical-align: -1px }
i.sys { background: #EEEDFC; border: 1px solid #6B5FD3 } i.hr { background: #E3F4EC; border: 1px solid #2F8F68 }
i.dec { background: #F1EFEA; border: 1px solid #9A958C } i.warn { background: #FDF1E4; border: 1px solid #C9822B }
.chart { display: flex; justify-content: center; margin-top: 8px }
.part { font-size: 12px; font-weight: 600; color: #6B5FD3; letter-spacing: .6px; text-transform: uppercase; margin-top: 14px }
.intro { font-size: 13px; line-height: 1.55; color: #333 }
.intro b { font-weight: 600 }
.ex { border: 1px solid #ddd; border-radius: 8px; margin: 10px 0; overflow: hidden }
.ex-h { background: #F6F5FD; padding: 7px 12px; font-weight: 600; font-size: 13.5px; color: #3D3591 }
.ex-h span { font-weight: 400; color: #666; margin-left: 10px; font-size: 12px }
.ex table { width: 100%; border-collapse: collapse; font-size: 12px }
.ex td { padding: 4px 12px; border-top: 1px solid #eee }
.ex td:first-child { white-space: nowrap }
.ex td.how { color: #555 } .ex td.v { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums }
.ex tr.net td { font-weight: 600; background: #E3F4EC; color: #1D5E44 }
table.acc { width: 100%; border-collapse: collapse; font-size: 11px; margin-top: 6px }
table.acc th { text-align: left; background: #F1EFEA; padding: 6px 7px; font-weight: 600; border-bottom: 1px solid #ccc }
table.acc td { padding: 5px 7px; border-bottom: 1px solid #eee; vertical-align: top }
table.acc td:first-child { color: #777; white-space: nowrap }
.chip { display: inline-block; border-radius: 10px; padding: 1px 7px; font-size: 10px; margin: 1px 3px 1px 0; white-space: nowrap }
.chip.ok { background: #E3F4EC; color: #1D5E44; border: 1px solid #9CCFB8 }
.chip.fix { background: #EEEDFC; color: #3D3591; border: 1px solid #B9B3EC }
.chip.warn { background: #FDF1E4; color: #7A4A12; border: 1px solid #E7BE8A }
ul.open { font-size: 12.5px; line-height: 1.6; padding-left: 18px; margin: 6px 0 }
`;

export async function render({ title, pages, outHtml, outPdf }) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
${pages.map(page).join('\n')}
</body></html>`;
  writeFileSync(outHtml, html);
  const { chromium } = require('playwright');
  const b = await chromium.launch();
  const pg = await b.newPage({ viewport: { width: 794, height: 1123 } });
  await pg.setContent(html, { waitUntil: 'networkidle' }).catch(() => pg.setContent(html));
  await pg.pdf({ path: outPdf, format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  // Flag any page whose content spills past one A4 sheet.
  const tall = await pg.evaluate(() => [...document.querySelectorAll('.page')].map((p, i) => [i + 1, p.scrollHeight]).filter(([, h]) => h > 1123));
  if (process.env.SHOTS) {
    const n = await pg.evaluate(() => document.querySelectorAll('.page').length);
    for (let i = 0; i < n; i++) {
      const el = (await pg.$$('.page'))[i];
      await el.screenshot({ path: `${process.env.SHOTS}/${title.replace(/\W+/g, '-')}-p${i + 1}.png` });
    }
  }
  await b.close();
  console.log(title, '→', outPdf, tall.length ? `OVERFLOW pages ${JSON.stringify(tall)}` : 'all pages fit');
}
