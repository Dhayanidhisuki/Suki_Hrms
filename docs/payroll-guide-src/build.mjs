import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { chart, spine } from './flow.mjs';
const require = createRequire('/Users/sukimacbook01/CascadeProjects/HRMS/package.json');
const OUT_HTML = '/Users/sukimacbook01/CascadeProjects/HRMS/docs/PAYROLL_GUIDE_2026-11-14.html';
const OUT_PDF = '/Users/sukimacbook01/CascadeProjects/HRMS/docs/PAYROLL_GUIDE_2026-11-14.pdf';
const W = 700, X = 350;

// ── Chart 1: one employee's monthly payroll ───────────────────────────────
const c1 = chart({ width: W, height: 756, nodes: [
  { id: 'a', k: 'dec', t: 'Attendance frozen and verified?', s: 'Monthly summary from Workforce', x: 300, y: 0, h: 50 },
  { id: 'h1', k: 'warn', t: 'Line put on HOLD', s: 'Pays ₹0 · reason shown', x: 590, y: 0, w: 200, h: 50 },
  { id: 'b', k: 'sys', t: 'Salary in force for the month', s: 'Salary revision (Employee → Salary)', x: 300, y: 70, h: 50 },
  { id: 'c', k: 'sys', t: 'Proration factor', s: 'Payable days ÷ days in the month', x: 300, y: 140, h: 50 },
  { id: 'd', k: 'sys', t: 'Gross earnings', s: '(Basic + HRA + Conv + Special) × factor', x: 300, y: 210, h: 50 },
  { id: 'e', k: 'sys', t: 'PF · ESI · Professional Tax', s: 'Statutory rules — chart 3', x: 300, y: 280, h: 50 },
  { id: 'f', k: 'sys', t: 'Other earnings', s: 'Allowances, bonus, OT, night — chart 4', x: 300, y: 350, h: 50 },
  { id: 'g', k: 'sys', t: 'Other deductions', s: 'Rates, LIC, health, LOM, LWF — chart 5', x: 300, y: 420, h: 50 },
  { id: 'n', k: 'sys', t: 'Net pay', s: 'Gross + other earnings − all deductions', x: 300, y: 490, h: 50 },
  { id: 'v', k: 'dec', t: 'Deductions above 60% of gross?', s: 'Payroll validation rule', x: 300, y: 560, h: 50 },
  { id: 'h2', k: 'warn', t: 'Line put on HOLD', s: 'HR reviews before paying', x: 590, y: 560, w: 200, h: 50 },
  { id: 'ap', k: 'hr', t: 'HR approves and locks the run', s: 'Status APPROVED → LOCKED', x: 300, y: 630, h: 50 },
  { id: 'po', k: 'hr', t: 'Post the month', s: 'Reports are now final — Part B', x: 300, y: 700, h: 50 },
], edges: [
  { from: 'a', to: 'h1', type: 'r', label: 'No' }, { from: 'a', to: 'b', label: 'Yes' },
  { from: 'b', to: 'c' }, { from: 'c', to: 'd' }, { from: 'd', to: 'e' }, { from: 'e', to: 'f' }, { from: 'f', to: 'g' }, { from: 'g', to: 'n' }, { from: 'n', to: 'v' },
  { from: 'v', to: 'h2', type: 'r', label: 'Yes' }, { from: 'v', to: 'ap', label: 'No' }, { from: 'ap', to: 'po' },
] });

// ── Chart 2: attendance → payable days ───────────────────────────────────
const c2 = spine({ width: W, leftW: 270, rightW: 290, rowH: 48, gap: 10,
  head: { t: 'Status of each day', s: 'Daily attendance (punches, leave, OT)' },
  rows: [
    { l: 'Present · On duty', r: 'Paid · 1 day' },
    { l: 'Weekly off · Holiday', r: 'Paid · 1 day' },
    { l: 'Approved paid leave', ls: 'CL · SL · EL · comp-off', r: 'Paid · counted as leave' },
    { l: 'Half day', r: '0.5 paid · 0.5 absent' },
    { l: 'Absent · Missing punch', r: 'Unpaid · counted as ABSENT', rk: 'warn', rs: 'Not shown as LOP in reports' },
    { l: 'LOP · unpaid leave', r: 'Unpaid · counted as LOP' },
    { l: 'Leave still pending at freeze', r: 'Unpaid (absent / LOP)', rk: 'warn', rs: 'Approve or reject before freezing' },
  ] });
const c2b = chart({ width: W, height: 230, nodes: [
  { id: 's', k: 'sys', t: 'Monthly summary', s: 'Payable = days − absent − LOP', x: X, y: 0 },
  { id: 'f', k: 'hr', t: 'HR verifies and freezes the month', s: 'Workforce → Monthly attendance', x: X, y: 80 },
  { id: 'p', k: 'sys', t: 'Payroll reads payable days', s: 'Chart 1 · proration factor', x: X, y: 160 },
], edges: [{ from: 's', to: 'f' }, { from: 'f', to: 'p' }] });

// ── Chart 3: statutory deductions (three columns) ───────────────────────
const col = (x, id, items) => items.map((it, i) => ({ id: id + i, x, y: i * 82, w: 214, h: 60, ...it }));
const pf = col(115, 'p', [
  { k: 'dec', t: 'PF applicable?', s: 'Flag on the payroll line' },
  { k: 'sys', t: 'PF wage', s: 'Basic × proration factor' },
  { k: 'sys', t: 'Cap at ₹15,000', s: 'Masters → PF rate ceiling' },
  { k: 'sys', t: 'Employee 12%', s: '15,000 → ₹1,800' },
  { k: 'sys', t: 'Employer 12%', s: 'EPS 8.33% ₹1,250\n+ EPF the rest ₹550' },
]);
const esi = col(350, 'e', [
  { k: 'dec', t: 'ESI applicable?', s: 'Flag on · salary ≤ ₹21,000' },
  { k: 'sys', t: 'ESI wage = gross', s: 'Basic+HRA+Conv+Special' },
  { k: 'sys', t: 'Employee 0.75%', s: '17,129 → ₹128' },
  { k: 'sys', t: 'Employer 3.25%', s: '17,129 → ₹557' },
  { k: 'warn', t: 'Nearest rupee', s: 'ESIC rounds up (₹129)\nAllowances not in base' },
]);
const pt = col(585, 't', [
  { k: 'dec', t: 'PT applicable?', s: 'Employee and run flag' },
  { k: 'dec', t: 'Gross above ₹21,000?', s: 'Professional Tax slab' },
  { k: 'sys', t: 'Yes → ₹208 a month', s: 'No → ₹0' },
  { k: 'warn', t: 'Monthly slab', s: 'Tamil Nadu PT is half-yearly\n— slab needs review' },
]);
const c3 = chart({ width: W, height: 410, nodes: [...pf, ...esi, ...pt], edges: [
  ...[0, 1, 2, 3].map((i) => ({ from: 'p' + i, to: 'p' + (i + 1), label: i === 0 ? 'Yes' : undefined })),
  ...[0, 1, 2, 3].map((i) => ({ from: 'e' + i, to: 'e' + (i + 1), label: i === 0 ? 'Yes' : undefined })),
  ...[0, 1, 2].map((i) => ({ from: 't' + i, to: 't' + (i + 1), label: i === 0 ? 'Yes' : undefined })),
], notes: [{ y: 402, text: 'Any “No” → that deduction is ₹0 for the month' }] });

// ── Chart 4: other earnings ──────────────────────────────────────────────
const c4 = spine({ width: W, leftW: 270, rightW: 290, rowH: 50, gap: 10,
  head: { k: 'sys', t: 'Other earnings = sum of', s: 'Added on top of gross' },
  rows: [
    { l: 'Canteen ₹800 + Petrol ₹1,000', ls: 'By employee type', r: 'Flat — not cut for LOP', rk: 'warn', rs: '₹1,800 even for 10 days worked' },
    { l: 'Heat ₹500 · Wash ₹200', ls: 'Education ₹1,000', r: '× proration factor', rs: '29/31 days → ₹468 · ₹187 · ₹935' },
    { l: 'Attendance bonus ₹500', ls: '0 LOP and ≥ 95% days', r: '₹500 × factor', rs: '30.5/31 → ₹492' },
    { l: 'Overtime', ls: 'Approved OT days only', r: 'Hours × (salary ÷ days ÷ 8) × 1.5', rs: '×1.5 more weekly off · ×2 holiday' },
    { l: 'Night allowance', ls: 'From the night shift master', r: '₹200 per night shift worked', rs: 'No salary component — not itemised', rk: 'warn' },
  ] });

// ── Chart 5: other deductions ────────────────────────────────────────────
const c5 = chart({ width: W, height: 470, nodes: [
  { id: 'a', k: 'dec', t: 'Deduction rate in force this month?', s: 'Masters → Deduction rates (start / end)', x: 300, y: 0, w: 320 },
  { id: 'no', k: 'sys', t: 'Not deducted', s: 'e.g. Nov rates in Oct', x: 600, y: 0, w: 180 },
  { id: 'b', k: 'dec', t: 'Excluded or overridden for this employee?', s: 'Employee → Salary → Deductions', x: 300, y: 90, w: 320 },
  { id: 'x', k: 'hr', t: 'Excluded', s: '₹0', x: 110, y: 190, w: 180 },
  { id: 'r', k: 'sys', t: 'Neither', s: 'Rate as configured', x: 350, y: 190, w: 180 },
  { id: 'o', k: 'hr', t: 'Override', s: 'Fixed amount HR set', x: 590, y: 190, w: 180 },
  { id: 'sum', k: 'sys', t: 'Other deductions total', s: 'Rates + LIC ₹1,500 + health 0.75% of gross\n+ LOM (late minutes) + LWF (Jun ₹12 · Dec ₹10)', x: 350, y: 300, w: 420, h: 66 },
  { id: 'eg', k: 'dec', t: 'Example DEMO022 · Oct', s: 'Rates ₹2,150 + health ₹398 + LIC ₹1,500 + LOM ₹249 = ₹4,297', x: 350, y: 400, w: 520 },
], edges: [
  { from: 'a', to: 'no', type: 'r', label: 'No' }, { from: 'a', to: 'b', label: 'Yes' },
  { from: 'b', to: 'x', type: 'bd', y: 160 }, { from: 'b', to: 'r', type: 'bd', y: 160 }, { from: 'b', to: 'o', type: 'bd', y: 160 },
  { from: 'x', to: 'sum', type: 'bd', y: 278 }, { from: 'r', to: 'sum' }, { from: 'o', to: 'sum', type: 'bd', y: 278 },
], notes: [{ y: 466, text: 'Fixed 14 Nov: start dates and per-employee exclusions are now applied (October re-run and re-posted)' }] });

// ── Chart 6: scenarios ───────────────────────────────────────────────────
const c6 = spine({ width: W, leftW: 260, rightW: 300, rowH: 44, gap: 8,
  head: { t: '14 real employees', s: 'Demo company · figures as posted today' },
  rows: [
    { l: 'Full month, PF at ceiling', ls: 'DEMO022 · Oct', r: 'Net ₹50,695', rs: '31/31 days · bonus ₹500 · PF ₹1,800' },
    { l: 'Raise from 1 Oct + 3 LOP', ls: '101 · Oct', r: 'Net ₹1,05,584', rs: '₹1,20,000 × 28/31 = ₹1,08,387 gross' },
    { l: 'Half-day absences', ls: '109 · Oct', r: 'Net ₹43,694', rs: '1.5 absent unpaid · LOP shows 1' },
    { l: '4 absent days', ls: '102 · Aug', r: 'Net ₹26,658', rk: 'warn', rs: 'LOP shows 0 · no PT taken in Aug' },
    { l: 'Low wage — ESI', ls: 'DEMO024 · Oct', r: 'Net ₹15,759', rs: 'ESI ₹128 + ₹557 · PF ₹822 · no PT' },
    { l: 'Overtime + ESI', ls: 'DEMO026 · Oct', r: 'Net ₹12,744', rs: 'OT 1.52 h × ₹60.48 × 1.5 = ₹138' },
    { l: 'Overtime + night shift', ls: 'DEMO027 · Oct', r: 'Net ₹32,956', rs: 'OT ₹387 · night 24 × ₹200 = ₹4,800' },
    { l: 'Late coming (LOM)', ls: '115 · Oct', r: 'Net ₹31,047', rs: '≈185 min × ₹2.27 = ₹420' },
    { l: 'Bonus with half-day absent', ls: '116 · Oct', r: 'Net ₹35,366', rs: '₹500 × 30.5/31 = ₹492' },
    { l: 'Deduction excluded', ls: 'DEMO028 · Oct', r: 'Net ₹19,541', rs: 'No Advance Recovery (₹2,000 saved)' },
    { l: 'LWF month', ls: '101 · Jun', r: 'Net ₹27,746', rs: 'LWF ₹12 deducted' },
    { l: 'Paid days ≠ attendance now', ls: '114 · Sep', r: 'Net ₹27,812', rk: 'warn', rs: 'Paid 23.5/26 · attendance now 28.5/30' },
    { l: 'Deductions above 60%', ls: 'DEMO025 · Nov', r: 'HOLD', rk: 'warn', rs: '10 days worked · flat items not cut' },
    { l: 'Left on 22 Oct', ls: 'DEMO029', r: 'No October line', rk: 'warn', rs: 'Settle through Full & Final' },
  ] });

// ── Chart 7: payroll → reports ───────────────────────────────────────────
const c7 = spine({ width: W, leftW: 290, rightW: 270, rowH: 56, gap: 12,
  head: { k: 'sys', t: 'Posted payroll lines', s: 'One line per employee per month' },
  rows: [
    { l: 'Pay registers', ls: 'Salary Statement · Payroll Detail\nPayroll Summary · Payslip', r: 'Days, gross, deductions, net', rs: 'Read straight from the line' },
    { l: 'Payment', ls: 'Bank Letters · Salary to Bank · ATM List', r: 'Net pay grouped by bank', rs: 'Held lines left out' },
    { l: 'Statutory', ls: 'PF · ESI · PT · LWF registers', r: 'ECR and ESI MC files', rs: 'Need UAN / ESIC IP number' },
    { l: 'Accounting', ls: 'Salary JV · GL · Overhead · Budget', r: 'Expense and payables', rs: 'JV debit must equal credit' },
    { l: 'Year view', ls: 'Comparison Statement · Quarterly TDS · 24Q', r: 'Approved months, Apr–Mar', rs: 'Full-year totals per employee' },
    { l: 'Movement and OT', ls: 'Reconciliation · OT · Arrears · Revisions', r: 'Changes month to month', rs: 'OT = paid OT only (fixed 14 Nov)' },
  ], note: 'Department, bank, UAN, PAN and employee code come from today’s employee record, not the month’s' });

// ── Chart 8: is the report final? ────────────────────────────────────────
const c8 = chart({ width: W, height: 330, nodes: [
  { id: 's', k: 'dec', t: 'Payroll run status?', s: 'Shown on every payroll report', x: X, y: 0 },
  { id: 'n', k: 'warn', t: 'Not approved yet', s: 'Draft · Calculated\nYellow warning on the report', x: 140, y: 100, w: 250, h: 64 },
  { id: 'f', k: 'sys', t: 'Final', s: 'Approved · Locked · Posted', x: 540, y: 100, w: 250, h: 64 },
  { id: 'h', k: 'dec', t: 'Is the line on HOLD?', x: 540, y: 200, w: 250, h: 48 },
  { id: 'y', k: 'warn', t: 'Yes — held', s: 'Not in bank, PF, ESI, JV\nListed in Unpaid and Exceptions', x: 420, y: 270, w: 230, h: 58 },
  { id: 'p', k: 'sys', t: 'No — paid', s: 'In every report', x: 630, y: 270, w: 140, h: 58 },
], edges: [
  { from: 's', to: 'n', type: 'ld' }, { from: 's', to: 'f', type: 'rd' }, { from: 'f', to: 'h' },
  { from: 'h', to: 'y', type: 'bd', y: 259 }, { from: 'h', to: 'p', type: 'bd', y: 259 },
] });

// ── Chart 9: guided monthly check ────────────────────────────────────────
const c9 = chart({ width: W, height: 640, nodes: [
  { id: '1', k: 'hr', t: '1 · Payroll Summary', s: 'Note headcount and total net', x: 300, y: 0 },
  { id: '2', k: 'hr', t: '2 · Bank Letters / Salary to Bank', s: 'Total = Summary net (Oct ₹10,28,444)', x: 300, y: 76 },
  { id: '3', k: 'hr', t: '3 · Salary Statement and Detail', s: 'No ⚠ “attendance now differs” rows', x: 300, y: 152 },
  { id: '4', k: 'hr', t: '4 · PF and ESI registers', s: 'No missing UAN / IP warning', x: 300, y: 228 },
  { id: '5', k: 'hr', t: '5 · Salary JV and General Ledger', s: 'Debit = credit · GL net = JV net', x: 300, y: 304 },
  { id: '6', k: 'hr', t: '6 · Exceptions report', s: 'No pending leave, mismatch, leaver errors', x: 300, y: 380 },
  { id: 'q', k: 'dec', t: 'All six checks pass?', x: 300, y: 456 },
  { id: 'fx', k: 'warn', t: 'Fix the source', s: 'Attendance / salary / masters\nthen recalculate', x: 600, y: 456, w: 190, h: 64 },
  { id: 'ok', k: 'hr', t: 'Approve, lock and post', s: 'Then file ECR / MC, send bank letters', x: 300, y: 548 },
], edges: [
  { from: '1', to: '2' }, { from: '2', to: '3' }, { from: '3', to: '4' }, { from: '4', to: '5' }, { from: '5', to: '6' }, { from: '6', to: 'q' },
  { from: 'q', to: 'fx', type: 'r', label: 'No' }, { from: 'q', to: 'ok', label: 'Yes' },
], notes: [{ y: 630, text: 'Do the checks before approving — after posting, a month should not change' }] });

// ── Accuracy table ───────────────────────────────────────────────────────
const ok = '<span class="chip ok">Matches payroll</span>', fixed = (d) => `<span class="chip fix">Fixed ${d}</span>`, watch = '<span class="chip warn">Watch</span>';
const rows = [
  ['Payroll', 'Salary Statement', 'Payroll lines', ok, 'Join date one day early for ~half staff; department is today’s'],
  ['Payroll', 'Payroll Detail', 'Payroll lines', ok + fixed('14 Nov'), 'Now shows days paid, ⚠ when attendance changed later'],
  ['Payroll', 'Payroll Summary', 'Payroll lines', ok, 'CSV has totals only'],
  ['Payroll', 'Payslip', 'Lines + template', ok + fixed('14 Nov'), 'Leavers now listed; “Actual” = month’s salary'],
  ['Payroll', 'Bank Letters / Statement', 'Net of paid lines', ok, '8 staff have no bank details in Oct; cash/cheque not separated'],
  ['Payroll', 'Reconciliation', 'Line components', watch, 'TOTAL row mixes earnings and deductions; held lines look like leavers'],
  ['Payroll', 'OT · OT & Other Incentive', 'Paid OT on the line', ok + fixed('14 Nov'), 'Hours and amount now the paid ones'],
  ['Payroll', 'Arrears', 'Arrear records', fixed('14 Nov'), 'Totals were text-joined (₹80 crore); now ₹16,000'],
  ['Payroll', 'Salary Revision', 'Requests + Salary-tab raises', fixed('14 Nov'), 'Export columns aligned; direct raises included'],
  ['Payroll', 'Performance Incentive', 'PMS + own formula', watch, 'May differ from what payroll pays — on hold'],
  ['Payroll', 'PT Slab · Full & Final · Double Machine', 'Lines / settlements', ok, 'F&F totals include all statuses'],
  ['Statutory', 'PF register + ECR', 'PF on the line + UAN', ok + fixed('14 Nov'), 'ECR 2.0 layout and NCP days fixed; no-UAN staff listed'],
  ['Statutory', 'ESI register + MC file', 'ESI on the line + IP no.', ok, 'MC file empty until IP numbers are entered; ESI base excludes allowances'],
  ['Statutory', 'Professional Tax · LWF', 'Lines', ok, 'Aug/Sep posted with no PT; TN half-yearly rule and LWF employer share open'],
  ['Finance', 'Salary JV', 'Lines + GL master', ok, 'Balances; 3 buckets have no GL account mapped'],
  ['Finance', 'General Ledger', 'Paid lines', ok + fixed('14 Nov'), 'Now ties to JV (held lines out)'],
  ['Finance', 'Salary Overhead · Salary to Bank', 'Lines', ok, '—'],
  ['Finance', 'Budget Comparison', 'Budget + lines', fixed('14 Nov'), 'Actual now full cost (Oct ₹12,26,433)'],
  ['Finance', 'Salary Comparison', 'Two months', fixed('14 Nov'), 'Only approved months'],
  ['Finance', 'TDS 24Q · Quarterly TDS', 'TDS on the line', ok, 'Listing only — not a fileable return; F&F TDS missing'],
  ['Finance', 'ATM List', 'OT + incentives', watch, 'Already inside net pay — don’t pay twice'],
  ['Finance', 'Cost Centre · Project Cost', 'Lines + assignments', ok, 'Nobody assigned yet in demo'],
];
const table = `<table class="acc"><thead><tr><th>Area</th><th>Report</th><th>Built from</th><th>Accuracy</th><th>What to know</th></tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

const ex = (title, sub, lines, net) => `<div class="ex"><div class="ex-h">${title}<span>${sub}</span></div><table>${lines.map(([a, b, c]) => `<tr><td>${a}</td><td class="how">${b}</td><td class="v">${c}</td></tr>`).join('')}<tr class="net"><td>Net pay</td><td class="how">${net[0]}</td><td class="v">${net[1]}</td></tr></table></div>`;
const examples = [
  ex('DEMO022 · October', 'Full month · salary ₹53,000', [
    ['Days', '31 − 0 absent − 0 LOP', '31 / 31'], ['Gross', '21,200 + 10,600 + 1,600 + 19,600', '₹53,000'],
    ['PF', '15,000 (capped) × 12%', '₹1,800'], ['PT', 'gross above ₹21,000', '₹208'],
    ['Other earnings', '800 + 1,000 + bonus 500 + 500 + 200 + 1,000', '₹4,000'],
    ['Other deductions', 'rates 2,150 + health 398 + LIC 1,500 + LOM 249', '₹4,297']],
    ['53,000 + 4,000 − 1,800 − 208 − 4,297', '₹50,695']),
  ex('DEMO024 · October', 'Low wage · ESI · salary ₹18,000', [
    ['Days', '31 − 0.5 absent − 1 LOP', '29.5 / 31'], ['Gross', '18,000 × 29.5 ÷ 31', '₹17,129'],
    ['PF', 'Basic 7,200 × 0.9516 = 6,852 × 12%', '₹822'], ['ESI', '17,129 × 0.75% (employer 3.25% = ₹557)', '₹128'],
    ['PT', 'gross ≤ ₹21,000', '₹0'], ['Other earnings', '1,800 + 476 + 190 + 952', '₹3,418'],
    ['Other deductions', '2,150 + 128 + 1,500 + LOM 60', '₹3,838']],
    ['17,129 + 3,418 − 822 − 128 − 3,838', '₹15,759']),
  ex('DEMO026 · October', 'Overtime · ESI · salary ₹15,000', [
    ['Days', '31 − 0.5 − 2', '28.5 / 31'], ['Gross', '15,000 × 28.5 ÷ 31', '₹13,790'],
    ['OT', '91 min = 1.52 h × (15,000 ÷ 31 ÷ 8 = ₹60.48) × 1.5', '₹138'],
    ['PF · ESI', '5,516 × 12% · 13,790 × 0.75%', '₹662 · ₹103'], ['Other earnings', '1,800 + 460 + 184 + 919 + OT 138', '₹3,501'],
    ['Other deductions', '2,150 + 103 + 1,500 + LOM 29', '₹3,782']],
    ['13,790 + 3,501 − 662 − 103 − 3,782', '₹12,744']),
].join('');

const legend = `<div class="legend"><span><i class="sys"></i>System does it automatically</span><span><i class="hr"></i>HR action</span><span><i class="dec"></i>Trigger, check or decision</span><span><i class="warn"></i>Watch-out</span></div>`;
const sec = (t, s, body) => `<h2>${t}</h2><p class="sub">${s}</p><div class="chart">${body}</div>`;
const page = (inner) => `<section class="page">${inner}</section>`;
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Payroll guide</title>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap" rel="stylesheet">
<style>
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
.ex { border: 1px solid #ddd; border-radius: 8px; margin: 12px 0; overflow: hidden }
.ex-h { background: #F6F5FD; padding: 8px 12px; font-weight: 600; font-size: 13.5px; color: #3D3591 }
.ex-h span { font-weight: 400; color: #666; margin-left: 10px; font-size: 12px }
.ex table { width: 100%; border-collapse: collapse; font-size: 12px }
.ex td { padding: 5px 12px; border-top: 1px solid #eee }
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
.foot { position: absolute; bottom: 22px; left: 50px; right: 46px; font-size: 10.5px; color: #999; display: flex; justify-content: space-between }
</style></head><body>
${page(`<div class="eyebrow">HRMS · Payroll · 14 Nov 2026 · demo company (hrmsdemo)</div>
<h1>How payroll is calculated and how the reports come from it</h1>${legend}
<div class="part">Part A — Payroll calculation</div>
${sec('Chart 1 — One employee’s monthly payroll', 'The order payroll follows for every employee, every month. Each result is stored on the payroll line.', c1)}`)}
${page(`${sec('Chart 2 — Attendance to payable days', 'Every day of the month gets a status; the frozen monthly summary turns them into payable days.', c2)}
<div class="chart">${c2b}</div><p class="sub" style="text-align:center">Example: 109 (DEMO009), October — 31 days − 1.5 absent − 1 LOP = <b>28.5 payable</b>; factor 28.5 ÷ 31 = 0.9194</p>`)}
${page(`${sec('Chart 3 — Statutory deductions', 'PF, ESI and Professional Tax, with the rates in demo Masters.', c3)}
${sec('Chart 4 — Other earnings', 'Added on top of gross. Some are flat, some follow the days paid.', c4)}`)}
${page(`${sec('Chart 5 — Other deductions', 'Company deduction rates, then each employee’s exclusions, then the fixed items.', c5)}
<h2>Worked example</h2><p class="sub">Every value recalculated from the inputs matches what payroll stored.</p>${examples.split('</div><div class="ex">')[0]}</div>`)}
${page(`<h2>Two more worked examples</h2>${examples.split('<div class="ex">').slice(2).map((e) => '<div class="ex">' + e).join('')}
<h2>Rules in one place</h2><div class="intro">
<b>Payable days</b> = days − absent − LOP · <b>Factor</b> = payable ÷ days in month · <b>Gross</b> = Basic + HRA + Conveyance + Special × factor ·
<b>PF</b> 12% of Basic × factor, capped at ₹15,000 (employer: EPS 8.33% + EPF the rest) ·
<b>ESI</b> 0.75% / 3.25% of gross when salary ≤ ₹21,000 · <b>PT</b> ₹208 above ₹21,000 gross ·
<b>OT</b> hours × salary ÷ days ÷ 8 × 1.5 · <b>Health</b> 0.75% of gross · <b>LIC</b> ₹1,500 · <b>LWF</b> ₹12 June, ₹10 December ·
<b>Flat rates</b> Uniform ₹150 + Advance Recovery ₹2,000 (Food ₹500 and canteen ₹500 from 6 Nov) · <b>TDS</b> new regime — ₹0 for everyone this year ·
<b>Net</b> = gross + other earnings − PF − ESI − PT − TDS − other deductions.</div>`)}
${page(`${sec('Chart 6 — The scenarios checked', 'Real demo employees, one situation each. Orange = a result that needs attention.', c6)}`)}
${page(`<div class="part">Part B — From payroll to reports</div>
${sec('Chart 7 — Where each report gets its numbers', 'All payroll, statutory and finance reports read the posted payroll lines — nothing is recalculated.', c7)}
${sec('Chart 8 — Can I trust this report yet?', 'Two questions decide whether a figure is final.', c8)}`)}
${page(`<div class="part">Part C — How accurate the reports are</div>
<h2>Report accuracy (checked against the database, Jun–Nov 2026)</h2>
<p class="sub">Every money total below was compared line by line with the payroll lines. “Fixed” = corrected on 13–14 Nov and re-checked.</p>${table}`)}
${page(`${sec('Chart 9 — Guided check before closing a month', 'Six reports, in this order. Each one confirms the one before it.', c9)}
<h2>Still open — needs a decision</h2><ul class="open">
<li>What “Gross” and ESI wages should include (allowances and OT are outside today).</li>
<li>Tamil Nadu half-yearly Professional Tax; LWF state, month and employer share.</li>
<li>Flat deduction rates for everyone (₹2,000 Advance Recovery) — real rule or demo set-up.</li>
<li>Flat allowances and LIC are not reduced for LOP.</li>
<li>Absent days are unpaid but not shown as LOP.</li>
<li>A leaver’s last month and attendance changed after payment are not paid automatically.</li>
<li>ATM List amounts are already inside net pay.</li></ul>`)}
</body></html>`;
writeFileSync(OUT_HTML, html);
const { chromium } = require('playwright');
const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 794, height: 1123 } });
await pg.setContent(html, { waitUntil: 'networkidle' }).catch(() => pg.setContent(html));
await pg.pdf({ path: OUT_PDF, format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
const n = await pg.evaluate(() => document.querySelectorAll('.page').length);
for (let i = 0; i < n; i++) { await pg.evaluate((i) => document.querySelectorAll('.page')[i].scrollIntoView(), i); }
await b.close(); console.log('pages', n, OUT_PDF);
