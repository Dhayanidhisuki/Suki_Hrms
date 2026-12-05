// Usage: node docs/learning-sop/shoot.mjs docs/learning-sop/img docs/learning-sop/pages.json
// Opens a visible Chromium on the dev server, waits for a manual login,
// then screenshots every Learning page (Masters → Learning → Approvals → ESS).
import { chromium } from "../../node_modules/playwright/index.mjs";
import fs from "node:fs";

const BASE = process.env.BASE || "http://localhost:3000";
const OUT = process.argv[2];
const STATE = "/nonexistent"; // login is manual every run; no session is stored
fs.mkdirSync(OUT, { recursive: true });

const pages = JSON.parse(fs.readFileSync(process.argv[3], "utf8"));

const browser = await chromium.launch({ headless: !!process.env.HEADLESS });
let ctx;
if (fs.existsSync(STATE)) {
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: STATE });
} else {
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
}
const page = await ctx.newPage();
await page.goto(BASE + "/learning/dashboard", { waitUntil: "domcontentloaded" });
// wait for a manual login (up to 10 min)
await page.waitForLoadState("networkidle").catch(()=>{}); await page.waitForTimeout(4000);
const deadline = Date.now() + 60 * 60 * 1000;
const onLogin = async () => /\/login/.test(page.url()) || await page.locator('input[type="password"]').count() > 0;
while ((await onLogin()) && Date.now() < deadline) await page.waitForTimeout(1500);
if (/\/login/.test(page.url())) { console.log("NO LOGIN"); process.exit(2); }
await page.waitForTimeout(2000);

console.log("logged in");

const HIDE = `.assistant-launcher,.assistant-teaser,nextjs-portal,[data-nextjs-toast],[class*="toast"],[data-sonner-toaster]{display:none!important}`;
async function clean(){ await page.addStyleTag({content: HIDE}).catch(()=>{}); await page.evaluate(()=>{for(const el of document.querySelectorAll("body *")){ if(el.children.length<4 && /All caught up/.test(el.textContent||"") && getComputedStyle(el).position==="fixed") el.style.display="none";}}).catch(()=>{}); }
async function settle(ms){ await page.waitForLoadState("networkidle",{timeout:30000}).catch(()=>{}); for(let i=0;i<20;i++){const busy=await page.evaluate(()=>/Loading…|Loading\.\.\./.test(document.body.innerText)||!!document.querySelector('[aria-busy="true"], .animate-spin')); if(!busy)break; await page.waitForTimeout(1000);} await page.waitForTimeout(ms??1500); await clean(); await page.waitForTimeout(300); }
for (const p of pages) {
  try {
    await page.goto(BASE + p.url, { waitUntil: "domcontentloaded", timeout: 90000 });
    await settle(p.wait);
    if (/\/login/.test(page.url())) { console.log("FAIL", p.file, "on login page"); continue; }
    if (p.clickJs) { const ok = await page.evaluate(p.clickJs); if (!ok) { console.log("FAIL", p.file, "click target not found"); continue; } await settle(2000); }
    await page.screenshot({ path: `${OUT}/${p.file}.png` });
    const h1 = await page.evaluate(() => (document.querySelector("h1")?.innerText || "").slice(0, 80));
    console.log("ok", p.file, page.url().replace(BASE, ""), "|", h1);
  } catch (e) {
    console.log("FAIL", p.file, String(e).slice(0, 150));
  }
}
await browser.close();
