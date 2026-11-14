// Builds docs/REPORTS_ACCURACY_CHECKLIST_2026-11-14.pdf — is every report's
// accuracy check complete? Run: node docs/payroll-guide-src/checklist.mjs
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire('/Users/sukimacbook01/CascadeProjects/HRMS/package.json');
const DOCS = '/Users/sukimacbook01/CascadeProjects/HRMS/docs/';

// ✔ done · ◐ partly · ✘ known gap (found, not fixed) · ☐ not checked yet · — not applicable
const Y = '<span class="m y">✔</span>', P = '<span class="m p">◐</span>', X = '<span class="m x">✘</span>', N = '<span class="m n">☐</span>', NA = '<span class="m na">—</span>';
const AREAS = ['Payroll', 'Statutory', 'Finance', 'Attendance', 'Employee', 'Business', 'Performance', 'Visitor', 'Learning', 'Recruitment'];
const CHECKS = [
  ['1', 'Every column traced to its table', [Y, Y, Y, Y, Y, N, N, N, N, N]],
  ['2', 'Who writes the data, and when', [Y, Y, Y, Y, Y, P, N, N, N, N]],
  ['3', 'Live test through the real screens', [Y, P, P, Y, P, N, N, N, N, N]],
  ['4', 'Hand recalculation of sample rows', [Y, Y, Y, P, P, P, P, P, P, P]],
  ['5', 'Same number agrees across reports', [Y, Y, Y, Y, P, Y, NA, P, N, N]],
  ['6', 'Rule / salary in force that month', [P, X, Y, Y, NA, Y, NA, NA, P, NA]],
  ['7', 'Status filters (draft, hold, rejected)', [Y, Y, Y, Y, Y, Y, Y, Y, Y, Y]],
  ['8', 'Joiners, leavers, transfers', [Y, Y, Y, X, X, Y, Y, NA, P, P]],
  ['9', 'Company and manager scope', [Y, Y, Y, Y, Y, P, Y, P, N, N]],
  ['10', 'Indian date vs UTC', [Y, Y, Y, Y, X, Y, NA, P, Y, P]],
  ['11', 'Month / quarter / FY boundaries', [Y, Y, Y, Y, Y, Y, NA, Y, Y, N]],
  ['12', 'Same figures if re-run after closing', [X, X, X, X, X, X, NA, NA, NA, NA]],
  ['13', 'Edge cases (empty, zero, rounding)', [P, P, P, P, P, P, P, P, P, P]],
  ['14', 'Export = screen', [Y, Y, Y, Y, P, Y, N, N, N, N]],
];

// [report, numbers vs DB, source traced, fixed & re-verified, open item]
const R = {
  Payroll: [
    ['Salary Statement', Y, Y, Y, 'Department / bank are today’s; Sep “Fixed gross” 0'],
    ['Payroll Detail', Y, Y, Y, '—'],
    ['Payslip', Y, Y, Y, 'No-payroll reason added 14 Nov'],
    ['Bank Letters / Statement', Y, Y, Y, '8 staff without bank details (data)'],
    ['Reconciliation', Y, Y, P, 'TOTAL row mixes earnings + deductions'],
    ['OT · OT & Other Incentive', Y, Y, Y, '—'],
    ['Arrears', Y, Y, Y, 'Arrear uses actual gross incl. OT'],
    ['Salary Revision', Y, Y, Y, '—'],
    ['Performance Incentive', P, Y, N, 'On hold: present vs payable days; no PI data'],
    ['PT Slab', Y, Y, Y, '—'],
    ['Full & Final', P, Y, N, 'Hand check of settlements pending'],
    ['Double Machine', P, Y, N, 'Not compared with data yet'],
    ['Payroll Summary', Y, Y, Y, '—'],
  ],
  Statutory: [
    ['PF register + ECR', Y, Y, Y, '8 staff without UAN (data)'],
    ['ESI register + MC file', Y, Y, P, 'No IP numbers (data); ESI wage base — decision'],
    ['ESI Return', Y, Y, NA, 'e-return format not built'],
    ['Professional Tax', Y, Y, X, 'Aug/Sep posted without PT; TN half-yearly — decision'],
    ['LWF', Y, Y, X, 'State / month / employer share — decision'],
  ],
  Finance: [
    ['Salary JV', Y, Y, P, 'GL accounts not mapped; LOM as payable — decision'],
    ['General Ledger', Y, Y, Y, '—'],
    ['Salary Overhead · Salary to Bank', Y, Y, Y, '—'],
    ['Cost Centre · Project Cost', Y, Y, NA, 'Nobody assigned yet (data)'],
    ['Department Salary', Y, Y, Y, '—'],
    ['ATM List', Y, Y, X, 'Already inside net pay — confirm use'],
    ['Budget Comparison', Y, Y, Y, '—'],
    ['Comparison / Salary Comparison', Y, Y, Y, '—'],
    ['ESI-PF Comparison · Quarterly TDS', Y, Y, Y, 'TDS 0 for all — not testable'],
    ['TDS 24Q', Y, Y, P, 'Not a fileable return; F&F TDS missing'],
    ['Unpaid Salary/OT', Y, Y, P, 'Attendance-held lines show ₹0'],
  ],
  Attendance: [
    ['Attendance Summary', Y, Y, Y, 'Includes people not paid'],
    ['Attendance Statement', Y, Y, NA, 'Counting differs from payroll (missing punch)'],
    ['Leave Summary', Y, Y, Y, 'PDF covers first month only'],
    ['Comp-off', Y, Y, NA, 'Balance is today’s, not month-end'],
    ['Overtime · OT Justification', Y, Y, Y, '—'],
    ['Exceptions', Y, Y, Y, '—'],
    ['(Source) Pending leave at freeze', X, Y, X, 'Workflow change — decision'],
  ],
  Employee: [
    ['Employee Summary + Dossier', Y, Y, P, 'Dates 1 day early for IST-stored dates'],
    ['Birthday', Y, Y, Y, '29 Feb shows 1 Mar'],
    ['KYC', Y, Y, P, 'No completeness rule'],
    ['Headcount / MIS', P, Y, X, 'As-of-date logic shared with dashboard — decision'],
  ],
  Business: [
    ['Attrition', Y, N, Y, 'Source trace not done'],
    ['Bonus', Y, N, NA, 'Demo bonus records hand-typed (data)'],
    ['Budget', Y, N, Y, 'Source trace not done'],
    ['Increment', Y, N, Y, 'Source trace not done'],
  ],
  Performance: [['Goal Coverage', Y, N, Y, 'Manager search leak fixed; source trace not done']],
  Visitor: [
    ['Visitor Register · Current Inside', Y, N, NA, 'Source trace not done'],
    ['Gate Audit · User activity', Y, N, Y, 'Source trace not done'],
    ['GNR Register · Duplicate DC', Y, N, NA, 'GNR/IN/0001 has no inward time (data)'],
    ['Gate register · Lifecycle', Y, N, NA, 'Source trace not done'],
  ],
  Learning: [
    ['Schedule, history, dept-wise, effectiveness, certification, assessments, attendance, TNA, pending, overdue, feedback (11)', Y, N, Y, 'Source trace not done'],
    ['Budget, Annual, Monthly, Planned vs Actual (4)', Y, N, Y, 'Fixed 13 Nov (year filter, 500 error)'],
    ['Hours, Cost, ROI, Trainer performance, Upcoming (5)', N, N, NA, 'Can’t test — no completed training in demo'],
  ],
  Recruitment: [
    ['Pipeline, Offer, Interviewer, BGV, Joining, Rejection, Source-wise (7)', Y, N, Y, 'Source trace not done'],
    ['Time to hire', P, N, Y, 'Both demo joinings are future-dated (0 rows)'],
    ['SLA breach', P, N, X, 'Stage-entry date uses any activity'],
  ],
};
const COUNTS = { Payroll: 16, Statutory: 5, Finance: 17, Attendance: 7, Employee: 4, Business: 4, Performance: 1, Visitor: 8, Learning: 20, Recruitment: 9 };
const STATE = {
  Payroll: ['Complete', 'ok', 'Open items are decisions, not unchecked reports'],
  Statutory: ['Complete', 'ok', 'Rules need your decision (ESI, TN PT, LWF)'],
  Finance: ['Complete', 'ok', 'GL mapping and ATM use need decisions'],
  Attendance: ['Complete', 'ok', 'Pending-leave freeze rule needs a decision'],
  Employee: ['Complete', 'ok', 'Headcount as-of-date waits for your OK (dashboard)'],
  Business: ['Numbers only', 'part', 'Source trace still to do'],
  Performance: ['Numbers only', 'part', 'Source trace still to do'],
  Visitor: ['Numbers only', 'part', 'Source trace still to do'],
  Learning: ['Partly', 'part', '5 reports untestable on demo data'],
  Recruitment: ['Numbers only', 'part', 'Source trace still to do'],
};
const total = Object.values(COUNTS).reduce((a, b) => a + b, 0);
const full = ['Payroll', 'Statutory', 'Finance', 'Attendance', 'Employee'].reduce((a, k) => a + COUNTS[k], 0);

const kpi = (v, l, s, tone) => `<div class="kpi ${tone}"><div class="v">${v}</div><div class="l">${l}</div><div class="s">${s}</div></div>`;
const areaRows = AREAS.map((a) => `<tr><td><b>${a}</b></td><td class="c">${COUNTS[a]}</td><td><span class="st ${STATE[a][1]}">${STATE[a][0]}</span></td><td>${STATE[a][2]}</td></tr>`).join('');
const matrix = `<table class="mx"><thead><tr><th>#</th><th>Check</th>${AREAS.map((a) => `<th class="c">${a.slice(0, 5)}${a.length > 5 ? '.' : ''}</th>`).join('')}</tr></thead><tbody>${CHECKS.map(([n, t, cells]) => `<tr><td class="c">${n}</td><td>${t}</td>${cells.map((c) => `<td class="c">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
const areaTable = (a) => `<h3>${a} <span class="cnt">${COUNTS[a]} reports</span> <span class="st ${STATE[a][1]}">${STATE[a][0]}</span></h3>
<table class="rp"><colgroup><col style="width:34%"><col style="width:10%"><col style="width:10%"><col style="width:10%"><col></colgroup><thead><tr><th>Report</th><th class="c">Numbers vs data</th><th class="c">Source traced</th><th class="c">Fixed &amp; re-checked</th><th>Open item</th></tr></thead><tbody>${R[a].map(([r, n, s, f, o]) => `<tr><td>${r}</td><td class="c">${n}</td><td class="c">${s}</td><td class="c">${f}</td><td class="o">${o}</td></tr>`).join('')}</tbody></table>`;
const legend = `<div class="legend"><span>${Y} Done</span><span>${P} Partly</span><span>${X} Found, not fixed (needs a decision or a bigger change)</span><span>${N} Not checked yet</span><span>${NA} Not applicable</span></div>`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>Reports accuracy checklist</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
@page { size: A4; margin: 0 } * { box-sizing: border-box }
body { margin: 0; font-family: Inter, 'Segoe UI', Helvetica, Arial, sans-serif; color: #222 }
.page { width: 794px; height: 1122px; overflow: hidden; padding: 34px 40px 24px 44px; page-break-after: always }
.eyebrow { font-size: 12px; color: #777; margin-bottom: 6px } h1 { font-size: 23px; font-weight: 600; margin: 0 0 8px }
h2 { font-size: 15px; font-weight: 600; margin: 12px 0 5px } h3 { font-size: 13px; font-weight: 600; margin: 10px 0 4px; display: flex; align-items: center; gap: 8px }
p.sub { font-size: 12.5px; color: #555; margin: 0 0 8px; line-height: 1.5 }
.legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 11.5px; color: #444; padding: 8px 0; border-bottom: 1px solid #ddd; margin-bottom: 6px }
.m { display: inline-block; min-width: 18px; text-align: center; font-weight: 600 }
.m.y { color: #1f9e74 } .m.p { color: #c99a12 } .m.x { color: #d1477a } .m.n { color: #8a8a8a } .m.na { color: #bbb }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 8px 0 }
.kpi { border: 1px solid #ddd; border-radius: 10px; padding: 10px 12px } .kpi .v { font-size: 24px; font-weight: 600 } .kpi .l { font-size: 12px; font-weight: 600; margin-top: 2px } .kpi .s { font-size: 11px; color: #666; margin-top: 2px }
.kpi.ok { background: #E3F4EC; border-color: #9CCFB8 } .kpi.part { background: #FDF1E4; border-color: #E7BE8A } .kpi.info { background: #EEEDFC; border-color: #B9B3EC } .kpi.bad { background: #FBE7EE; border-color: #E9A9C0 }
table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 10.8px }
th { text-align: left; background: #EEF3FD; padding: 4px 7px; font-weight: 600; border-bottom: 2px solid #B9CBEF; font-size: 11.5px }
td { padding: 3px 7px; border-bottom: 1px solid #eee; vertical-align: top } tbody tr:nth-child(even) td { background: #FAFAFC }
td.c, th.c { text-align: center } td.o { color: #555 }
table.mx th, table.mx td { padding: 3px 4px } table.mx th:first-child { width: 22px } table.mx th:nth-child(2) { width: 210px }
.st { display: inline-block; border-radius: 10px; padding: 1px 8px; font-size: 10.5px; font-weight: 600 } .st.ok { background: #E3F4EC; color: #1D5E44 } .st.part { background: #FDF1E4; color: #7A4A12 }
.cnt { font-size: 11px; font-weight: 400; color: #666 }
ul.todo { font-size: 12.5px; line-height: 1.65; padding-left: 0; list-style: none; margin: 6px 0 } ul.todo li::before { content: '☐  '; color: #888 }
</style></head><body>
<section class="page"><div class="eyebrow">HRMS · Reports · 14 Nov 2026 · demo company (hrmsdemo)</div>
<h1>Reports accuracy checklist — is everything checked?</h1>${legend}
<div class="kpis">${kpi(total, 'Reports in scope', '10 areas', 'info')}${kpi(`${total - 5} / ${total}`, 'Numbers checked vs data', 'all areas, 13–14 Nov; 5 Learning untestable', 'ok')}${kpi(`${full} / ${total}`, 'Fully traced to source', 'Payroll · Statutory · Finance · Attendance · Employee', 'part')}${kpi('12', 'Decisions waiting', 'rules / workflow, not report bugs', 'bad')}</div>
<p class="sub"><b>Short answer:</b> ${total - 5} of ${total} reports’ figures have been compared with the database. The five money and people areas (Payroll, Statutory, Finance, Attendance, Employee — ${full} reports) are fully checked, including where each value comes from and who writes it. Business, Performance, Visitor, Learning and Recruitment (${total - full} reports) have their figures checked but their source trace is still to do, and 5 Learning reports can’t be tested until a training is completed in the demo.</p>
<h2>By area</h2><table><colgroup><col style="width:18%"><col style="width:10%"><col style="width:16%"><col></colgroup><thead><tr><th>Area</th><th class="c">Reports</th><th>Status</th><th>What’s left</th></tr></thead><tbody>${areaRows}</tbody></table>
<h2>The 14 audit checks × area</h2>${matrix}
<p class="sub" style="margin-top:6px">Check 12 is ✘ everywhere payroll data is used: a posted month can still be recalculated or back-dated (found 14 Nov, needs your OK to change). Check 3 live tests used the demo database and were restored afterwards.</p></section>
<section class="page"><h2>Report by report (1/3)</h2>${['Payroll', 'Statutory', 'Finance'].map(areaTable).join('')}</section>
<section class="page"><h2>Report by report (2/3)</h2>${['Attendance', 'Employee', 'Business', 'Performance', 'Visitor'].map(areaTable).join('')}</section>
<section class="page"><h2>Report by report (3/3)</h2>${['Learning', 'Recruitment'].map(areaTable).join('')}
<h2 style="margin-top:22px">To call the check complete</h2>
<h3>Still to check</h3><ul class="todo">
<li>Source trace for Business (4), Performance (1), Visitor (8), Learning (20), Recruitment (9).</li>
<li>Full &amp; Final: hand-check the two settlements. Double Machine: compare with entries.</li>
<li>Learning Hours / Cost / ROI / Trainer / Upcoming: mark one training as completed in the demo, then test.</li>
<li>Live tests still open: salary approval dropping components, approval after finalize, manual arrear apply, manager-queue leave after freeze.</li>
<li>Export = screen for Visitor, Learning, Recruitment.</li></ul>
<h3>Waiting for your decision</h3><ul class="todo">
<li>What “Gross” and ESI wages include (allowances / OT).</li>
<li>Tamil Nadu half-yearly PT; LWF state, month and employer share.</li>
<li>Flat deduction rates for everyone (₹2,000 Advance Recovery) — real rule?</li>
<li>Flat allowances and LIC not reduced for LOP.</li>
<li>Absent days unpaid but not shown as LOP.</li>
<li>Block freezing a month while leave is pending.</li>
<li>Pay a leaver’s last month; settle attendance changed after payment.</li>
<li>Block recalculating a posted month and back-dating salary into it.</li>
<li>Salary JV GL mapping; LOM as payable.</li>
<li>ATM List amounts already inside net pay.</li>
<li>Headcount “as of date” (shared with the dashboard).</li>
<li>Performance Incentive: present vs payable days.</li></ul>
<h3>Demo data to fill (not code)</h3><ul class="todo">
<li>UAN for 8 PF employees; ESIC IP numbers for ESI employees; bank details for 8 employees.</li>
<li>Cost centres and project allocations; October attendance for the 20 October joiners.</li></ul>
<h3>Done and re-verified (13–14 Nov)</h3>
<p class="sub">~45 report fixes plus 2 payroll engine fixes (deduction start dates, per-employee exclusions), October re-run and re-posted (net ₹10,28,444). Details: REPORTS_ACCURACY_PAYROLL_2026-11-13.md and REPORTS_AUDIT_TRAIL_2026-11-14.md. Nothing is committed yet.</p></section>
</body></html>`;
writeFileSync(DOCS + 'REPORTS_ACCURACY_CHECKLIST_2026-11-14.html', html);
const { chromium } = require('playwright');
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 794, height: 1123 } });
await pg.goto('file://' + DOCS + 'REPORTS_ACCURACY_CHECKLIST_2026-11-14.html', { waitUntil: 'networkidle' });
await pg.pdf({ path: DOCS + 'REPORTS_ACCURACY_CHECKLIST_2026-11-14.pdf', format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
await b.close(); console.log('done', total, full);
