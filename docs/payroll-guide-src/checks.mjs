// Builds docs/PAYROLL_CHECK_STEPS_2026-11-14.pdf — how to check each payroll
// scenario through the application. Run: node docs/payroll-guide-src/checks.mjs
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/Users/sukimacbook01/CascadeProjects/HRMS/package.json');
const DOCS = '/Users/sukimacbook01/CascadeProjects/HRMS/docs/';
const SHOT = 'screenshots/payroll-check-guide/';

const screens = [
  ['A', 'Payroll → Salary Processing → View', 'The main check. Pick the month, find the employee, click <b>View</b>. One panel shows the attendance counts, every earning, every deduction and the net pay.', 'A-crop.png'],
  ['B', 'Workforce → Daily &amp; Monthly → Monthly Attendance', 'Use ◀ to reach the month, type the name in Search. The row shows each day (P, HD, LOP, WO, HO…) and, at the right end, the Present / Absent / LOP / Leave / MP / OT totals (the screenshot shows October, the month arrows and the search box; the employee rows are below it).', 'B-crop.png'],
  ['C', 'Employees → (employee) → Salary Details → View', 'The salary in force: Basic, HRA, Conveyance, Special, and the deductions that apply to this employee (excluded ones are left out).', 'C-crop.png'],
  ['D', 'Masters → Statutory &amp; Tax / Payroll / Time &amp; Attendance', 'The rules: PF, ESI, LWF and Deduction Rates; Professional Tax slabs; Benefit Components; Attendance Bonus; LOM Config; OT Plans; Shifts.', 'D-crop.png'],
];

// [ #, scenario, employee (as shown in the app), month, where to look, what you should see, check it by hand ]
const S = [
  [1, 'Full month, PF at ceiling, attendance bonus', 'Ganesh Shankar · DEMO022', 'October',
    'A, then C',
    'Present 26 · LOP 0 · Payable 31/31. Earnings incl. Attendance Bonus 500. Deductions: PF 1,800 · PT 208 · Health 398 · LIC 1,500 · LOM 249 · Other Auto 2,150. Gross 53,000 · Other 4,000 · Net <b>50,695</b>',
    'C shows Basic 21,200 → PF = 15,000 (ceiling) × 12% = 1,800. Net = 53,000 + 4,000 − 6,305'],
  [2, 'Salary raised from 1 Oct + 3 LOP days', 'Arun Kumar · 101', 'October',
    'C (two revisions), then A',
    'C: 30,500 until 30-09-2026, 1,20,000 from 01-10-2026. A: Payable 28/31 · LOP 3 · no Attendance Bonus · Gross 1,08,387 · Net <b>1,05,584</b>',
    '1,20,000 × 28 ÷ 31 = 1,08,387'],
  [3, 'Half-day absences — unpaid, not shown as LOP', 'Karthik Pillai · 109', 'October',
    'B, then A',
    'B: HD days and 1 LOP. A: Absent 1.5 · LOP 1 · Payable 28.5/31 · Net <b>43,694</b>',
    '31 − 1.5 absent − 1 LOP = 28.5. The 1.5 absent days are unpaid although LOP shows 1'],
  [4, '4 absent days — LOP shows 0', 'Priya Raman · 102', 'August',
    'B, then A',
    'B: 3 MP (missing punch) + 2 HD. A: Absent 4 · LOP 0 · Payable 27/31 · PT 0 · Net <b>26,658</b>',
    '33,000 × 27 ÷ 31 = 28,742 gross. PT is 0 because PT was off on the August run'],
  [5, 'Low wage — ESI applies', 'Rajesh Reddy · DEMO024', 'October',
    'A, then Reports → Statutory → ESI',
    'A: PF 822 · ESI 128 · PT 0 · Net <b>15,759</b>. ESI register: employee 128, employer 557, plus a warning that the IP number is missing',
    '17,129 × 0.75% = 128.47 → 128; × 3.25% = 557'],
  [6, 'Overtime + ESI', 'Nandini Krishnan · DEMO026', 'October',
    'A, then Reports → Attendance → Overtime',
    'A: Overtime 138 in earnings · ESI 103 · Net <b>12,744</b>. Overtime report: 13 Oct, 91 min approved, ₹138',
    '91 min = 1.52 h × (15,000 ÷ 31 ÷ 8 = 60.48) × 1.5 = 138'],
  [7, 'Overtime + night shift', 'Ashwin Varma · DEMO027', 'October',
    'A, B, then Masters → Shifts → DEMO-NIGHT',
    'A: Overtime 387 · Other earnings 8,577 · Net <b>32,956</b>. B: 24 present days on the night shift',
    'Other earnings = 3,390 allowances + OT 387 + night 24 × 200 = 4,800. The night allowance has no line of its own in A — only the total shows it'],
  [8, 'Late coming (LOM)', 'Meena Raman · 115', 'October',
    'A, Reports → Attendance → Summary, then Masters → Payroll Settings → LOM',
    'A: LOM (Loss of Minutes) 420 · Net <b>31,047</b>. Attendance Summary (October): late and early-out minutes',
    'About 185 chargeable minutes (after the 10-minute daily grace) × (33,782 ÷ 31 ÷ 8 ÷ 60 = 2.27) = 420'],
  [9, 'Attendance bonus with a half-day absent', 'Prakash Pillai · 116', 'October',
    'A, then Masters → Bonus → Attendance Bonus Config',
    'A: Absent 0.5 · LOP 0 · Attendance Bonus 492 · Net <b>35,366</b>',
    '500 × 30.5 ÷ 31 = 492 (needs 0 LOP and ≥ 95% days)'],
  [10, 'Deduction excluded for one employee', 'Swathi Balan · DEMO028', 'October',
    'C, then A',
    'C: Advance Recovery is not listed (excluded). A: Other Auto Deductions 150 (Uniform only) · Net <b>19,541</b>',
    'Others pay 2,150 (Uniform 150 + Advance 2,000); DEMO028 pays 150'],
  [11, 'LWF month', 'Arun Kumar · 101', 'June',
    'A, then Masters → Statutory Rates → LWF',
    'A: Labour Welfare Fund (LWF) 12 · Net <b>27,746</b>',
    'LWF half-yearly rate, deducted in June'],
  [12, 'Paid days differ from attendance today', 'Senthil Kumar · 114', 'September',
    'A, then B, then Reports → Exceptions',
    'A: Payable 23.5/26 · Net <b>27,812</b>. B (September): 28.5 payable of 30. Exceptions: PAID_DAYS_MISMATCH',
    'Attendance changed after the month was paid; the 5-day difference was never paid'],
  [13, 'HOLD — deductions above 60%', 'Vikram Shetty · DEMO025', 'November',
    'A → On Hold tab',
    'Status On Hold · reason “Total deductions 90.8% exceed max 60%” · Payable 10/30',
    'Gross 5,500, but flat deductions (2,150 + LIC 1,500 + …) are not cut for the 20 LOP days'],
  [14, 'Left mid-month', 'Harish Chandran · DEMO029', 'October',
    'A, then Reports → Exceptions',
    'A: no row for this employee in October. Exceptions (October): LEAVER_NOT_PAID — left on 22 Oct',
    'The last month is not paid through payroll — settle it in Full &amp; Final'],
];

const legend = `<div class="legend"><span><i class="sys"></i>Screen to open</span><span><i class="hr"></i>What you should see</span><span><i class="dec"></i>Check it by hand</span></div>`;
const screenCards = screens.map(([k, t, d, img]) => `<div class="scr"><div class="scr-h"><span class="k">${k}</span>${t}</div><p>${d}</p><img src="${SHOT}${img}"></div>`).join('');
const card = ([n, title, emp, month, where, see, hand]) => `<div class="card"><div class="card-h"><span class="n">${n}</span>${title}<span class="emp">${emp} · ${month}</span></div>
<div class="row"><div class="lab sys">Open</div><div>${where}</div></div>
<div class="row"><div class="lab hr">You should see</div><div>${see}</div></div>
<div class="row"><div class="lab dec">Check by hand</div><div>${hand}</div></div></div>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Payroll scenario checks</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 0 } * { box-sizing: border-box }
body { margin: 0; font-family: Inter, 'Segoe UI', Helvetica, Arial, sans-serif; color: #222 }
.page { width: 794px; min-height: 1123px; padding: 48px 46px 36px 50px; page-break-after: always }
.eyebrow { font-size: 12px; color: #777; margin-bottom: 6px } h1 { font-size: 23px; font-weight: 600; margin: 0 0 10px }
h2 { font-size: 16.5px; font-weight: 600; margin: 16px 0 4px } p.sub { font-size: 12.5px; color: #555; margin: 0 0 10px; line-height: 1.5 }
.legend { display: flex; gap: 18px; font-size: 12px; color: #444; padding-bottom: 10px; border-bottom: 1px solid #ddd }
.legend i { display: inline-block; width: 11px; height: 11px; border-radius: 3px; margin-right: 6px; vertical-align: -1px }
.sys { background: #EEEDFC; border: 1px solid #6B5FD3; color: #3D3591 } .hr { background: #E3F4EC; border: 1px solid #2F8F68; color: #1D5E44 } .dec { background: #F1EFEA; border: 1px solid #9A958C; color: #2B2B2B }
.steps { font-size: 12.5px; line-height: 1.6; margin: 6px 0 0; padding-left: 18px }
.scr { border: 1px solid #ddd; border-radius: 8px; padding: 10px 12px; margin: 10px 0 }
.scr-h { font-weight: 600; font-size: 13.5px } .scr p { font-size: 12px; color: #555; margin: 4px 0 8px }
.scr img { max-width: 100%; max-height: 400px; display: block; margin: 0 auto; border: 1px solid #eee; border-radius: 6px }
.k { display: inline-block; width: 22px; height: 22px; line-height: 22px; text-align: center; border-radius: 6px; background: #EEEDFC; border: 1px solid #6B5FD3; color: #3D3591; margin-right: 8px; font-size: 12px }
.card { border: 1px solid #ddd; border-radius: 8px; margin: 9px 0; overflow: hidden; break-inside: avoid }
.card-h { background: #F6F5FD; padding: 7px 12px; font-weight: 600; font-size: 13px }
.card-h .n { display: inline-block; min-width: 20px; color: #6B5FD3 } .card-h .emp { float: right; font-weight: 400; color: #555; font-size: 12px }
.row { display: flex; font-size: 11.8px; border-top: 1px solid #eee } .row > div:last-child { padding: 5px 10px; line-height: 1.45 }
.lab { flex: 0 0 104px; padding: 5px 8px; font-size: 11px; font-weight: 600; border: none !important; border-right: 1px solid #eee !important }
.note { font-size: 12px; background: #FDF1E4; border: 1px solid #E7BE8A; border-radius: 8px; padding: 8px 12px; color: #7A4A12; margin-top: 10px; line-height: 1.5 }
</style></head><body>
<section class="page"><div class="eyebrow">HRMS · Payroll · 14 Nov 2026 · demo company (hrmsdemo)</div>
<h1>How to check each payroll scenario in the application</h1>${legend}
<h2>Before you start</h2><p class="sub">Log in to the demo with an HR or payroll login. Every scenario uses the same four screens, A to D below. In the screens, an employee shows by name and old code (e.g. <b>Arun Kumar · 101</b>), or by system code when there is no old code (e.g. <b>DEMO022</b>).</p>
<ol class="steps"><li><b>Open screen A</b> for the month and employee and read the result.</li><li><b>Open B and C</b> to see the inputs: days worked and the salary.</li><li><b>Do the hand check</b> written on each scenario card. The numbers should match screen A to the rupee.</li></ol>
${screenCards.split('<div class="scr">').slice(0, 2).join('<div class="scr">')}</section>
<section class="page">${screenCards.split('<div class="scr">').slice(2, 4).map((s) => '<div class="scr">' + s).join('')}</section>
<section class="page">${screenCards.split('<div class="scr">').slice(4).map((s) => '<div class="scr">' + s).join('')}
<div class="note">Screen D (Masters) shows the rates used. Health insurance (0.75%), LIC (₹1,500) and the Heat / Wash / Education allowances have no Masters screen yet — they can only be seen in the result on screen A.</div></section>
<section class="page"><h2>The 14 scenarios — step by step (1 to 7)</h2><p class="sub">October figures are as posted after the 14 Nov re-run.</p>${S.slice(0, 7).map(card).join('')}</section>
<section class="page"><h2>The 14 scenarios — step by step (8 to 14)</h2>${S.slice(7).map(card).join('')}
<div class="note">In screen A, lines of a posted month show the status “Pending”. That is the line’s label, not the run’s; the run itself is Posted (shown at the top of the screen).</div></section>
</body></html>`;
writeFileSync(DOCS + 'PAYROLL_CHECK_STEPS_2026-11-14.html', html);
const { chromium } = require('playwright');
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 794, height: 1123 } });
await pg.goto('file://' + DOCS + 'PAYROLL_CHECK_STEPS_2026-11-14.html', { waitUntil: 'networkidle' });
await pg.pdf({ path: DOCS + 'PAYROLL_CHECK_STEPS_2026-11-14.pdf', format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
await b.close(); console.log('done');
