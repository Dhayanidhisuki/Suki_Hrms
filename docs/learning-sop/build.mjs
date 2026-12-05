// Builds docs/LEARNING_SOP_2026-12-04.html and .pdf from content.mjs + img/.
//   node docs/learning-sop/build.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parts } from "./content.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const docs = path.resolve(here, "..");
const NAME = "LEARNING_SOP_2026-12-04";
const IMG = "learning-sop/img"; // relative to docs/

let n = 0;
for (const p of parts) p.screens = p.screens.filter((s) => {
  const ok = fs.existsSync(path.join(docs, IMG, s.file + ".png"));
  if (!ok) console.warn("skipped (no screenshot yet):", s.file);
  return ok;
});
const sec = parts.map((p) => {
  let k = 0;
  const screens = p.screens.map((s) => {
    n += 1; k += 1;
    s.no = n;
    const img = `${IMG}/${s.file}.png`;
    if (!fs.existsSync(path.join(docs, img))) console.warn("missing", img);
    return `
<article class="scr">
  <div class="scr-h"><span class="no">${p.id}${k}</span><h3>${s.title}</h3></div>
  <div class="path">${s.path}</div>
  <p class="why">${s.why}</p>
  <ol>${s.steps.map((t) => `<li>${t}</li>`).join("")}</ol>
  ${s.tip ? `<div class="tip"><b>Note</b> ${s.tip}</div>` : ""}
  <img src="${img}" alt="${s.title}">
</article>`;
  });
  return `
<section class="part" id="part-${p.id}">
  <div class="part-h"><span>Part ${p.id}</span><h2>${p.title}</h2></div>
  <div class="who">Done by: ${p.who}</div>
  <p class="intro">${p.intro}</p>
  ${screens.join("\n")}
</section>`;
});

const toc = parts
  .map((p) => `<tr><td class="pid">${p.id}</td><td><b>${p.title}</b><div class="tl">${p.screens.map((s) => s.title).join(" · ")}</div></td><td class="pw">${p.who}</td></tr>`)
  .join("");

const flow = [
  ["Masters", "Levels, skills, role requirements, catalogue, score bands, roles"],
  ["Skill Matrix", "Rate levels; gaps show where people are below the role"],
  ["Assign training", "Online course, classroom need, OJT / external / IDP"],
  ["Learn & test", "Employee in ESS: lessons, tests, sessions"],
  ["Review", "Test Review, practical sign-off, session close"],
  ["Level raised", "Score band → new level; gap closed; certificate"],
]
  .map(([h, t], i) => `<div class="fb"><div class="fn">${i + 1}</div><b>${h}</b><span>${t}</span></div>`)
  .join('<div class="fa">→</div>');

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Learning SOP</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 14mm 12mm 14mm 12mm }
* { box-sizing: border-box }
body { margin: 0; font-family: Inter, 'Segoe UI', Helvetica, Arial, sans-serif; color: #1f2330; font-size: 12.5px; line-height: 1.5; background: #fff }
.wrap { max-width: 820px; margin: 0 auto; padding: 24px 0 }
.cover { }
.eyebrow { font-size: 12px; color: #2563eb; font-weight: 600; letter-spacing: .5px; text-transform: uppercase }
h1 { font-size: 28px; margin: 6px 0 4px; letter-spacing: -.3px }
.sub { color: #555; margin: 0 0 18px; font-size: 13.5px }
.meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 14px 0 20px }
.meta div { border: 1px solid #e3e7ef; border-radius: 8px; padding: 8px 10px; font-size: 11.5px; color: #555 }
.meta b { display: block; color: #1f2330; font-size: 12.5px }
h2 { font-size: 19px; margin: 0 }
.flow { display: flex; align-items: stretch; gap: 4px; margin: 10px 0 22px }
.fb { flex: 1; border: 1px solid #c7d6fb; background: #f3f7ff; border-radius: 8px; padding: 8px; font-size: 10.5px; color: #555; display: flex; flex-direction: column; gap: 3px }
.fb b { font-size: 12px; color: #1d3f9b }
.fn { width: 18px; height: 18px; border-radius: 50%; background: #2563eb; color: #fff; font-size: 10.5px; font-weight: 700; display: flex; align-items: center; justify-content: center }
.fa { align-self: center; color: #8aa3df; font-weight: 700 }
table.toc { width: 100%; border-collapse: collapse; font-size: 12px }
table.toc td { border-top: 1px solid #e6e9f0; padding: 7px 8px; vertical-align: top }
td.pid { font-weight: 700; color: #2563eb; width: 28px } td.pw { color: #666; width: 190px; font-size: 11.5px }
.tl { color: #666; font-size: 11px; margin-top: 2px }
.rules { margin-top: 18px; border: 1px solid #f0d9b5; background: #fff9f0; border-radius: 8px; padding: 10px 14px; font-size: 12px }
.rules ul { margin: 4px 0 0; padding-left: 18px }
.part-h { display: flex; align-items: baseline; gap: 10px; border-bottom: 2px solid #2563eb; padding-bottom: 6px }
.part-h span { font-size: 12px; font-weight: 700; color: #fff; background: #2563eb; border-radius: 5px; padding: 2px 8px }
.part { page-break-before: always }
.who { color: #666; font-size: 11.5px; margin: 6px 0 2px }
.intro { margin: 4px 0 12px; color: #333 }
.scr { border: 1px solid #e3e7ef; border-radius: 10px; padding: 12px 14px; margin: 0 0 14px; break-inside: avoid; page-break-inside: avoid }
.scr-h { display: flex; align-items: center; gap: 8px }
.scr-h h3 { margin: 0; font-size: 15px }
.no { font-size: 11px; font-weight: 700; color: #1d3f9b; background: #e8efff; border-radius: 5px; padding: 1px 7px }
.path { font-size: 11px; color: #2563eb; margin: 3px 0 4px; font-weight: 600 }
.why { margin: 2px 0 6px; color: #333 }
ol { margin: 0 0 8px; padding-left: 20px } ol li { margin: 2px 0 }
.tip { background: #fff9f0; border-left: 3px solid #e0a040; padding: 5px 10px; font-size: 11.5px; margin: 0 0 8px; border-radius: 0 6px 6px 0 }
.tip b { color: #8a5a12; margin-right: 4px }
.scr img { display: block; width: 100%; border: 1px solid #dfe3ea; border-radius: 6px }
@media screen { .part { margin-top: 36px } }
</style></head><body><div class="wrap">
<section class="cover">
  <div class="eyebrow">Suki HRMS · Standard Operating Procedure</div>
  <h1>Learning &amp; Development — SOP</h1>
  <p class="sub">Step by step, from setting up the Learning masters to the employee's own Learning screens in Services (ESS).</p>
  <div class="meta">
    <div>Module<b>Learning &amp; Development</b></div>
    <div>Version<b>1.0 · 04 Dec 2026</b></div>
    <div>Screens<b>${n} screenshots</b></div>
    <div>Users<b>HR, managers, employees</b></div>
  </div>
  <h2>How the module works</h2>
  <div class="flow">${flow}</div>
  <h2>Contents</h2>
  <table class="toc">${toc}</table>
  <div class="rules"><b>Rules to remember</b>
    <ul>
      <li>Set the masters in Part A in order — levels → skills → role requirements → catalogue → assessment setup → roles.</li>
      <li>A gap exists only where a role has a requirement. No requirement, no gap, no training suggestion.</li>
      <li>An online course raises the skill only after its final test is <b>accepted</b> in Test Review.</li>
      <li>Closing a classroom session raises the level only for people who attended and passed. A failed test or a manager rating below 3 raises a retraining need.</li>
      <li>Skills marked "practical sign-off" wait for the supervisor's checklist before the level goes up.</li>
    </ul>
  </div>
</section>
${sec.join("\n")}
</div></body></html>`;

const out = path.join(docs, `${NAME}.html`);
fs.writeFileSync(out, html);
console.log("html", out, n, "screens");

if (!process.argv.includes("--no-pdf")) {
  const { chromium } = await import(pathToFileURL(path.resolve(docs, "../node_modules/playwright/index.mjs")).href);
  const b = await chromium.launch();
  const pg = await b.newPage();
  await pg.goto(pathToFileURL(out).href, { waitUntil: "networkidle" });
  await pg.pdf({
    path: path.join(docs, `${NAME}.pdf`),
    format: "A4",
    printBackground: true,
    margin: { top: "14mm", bottom: "16mm", left: "12mm", right: "12mm" },
    displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="font-size:8px;color:#888;width:100%;padding:0 12mm;display:flex;justify-content:space-between;font-family:Helvetica"><span>Suki HRMS · Learning SOP · v1.0</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`,
  });
  await b.close();
  console.log("pdf done");
}
