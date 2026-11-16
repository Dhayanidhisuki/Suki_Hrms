// Performance module guide — node docs/performance-learning-guide-src/performance.mjs
import { chart, spine, legend, sec, ex, table, chip, render } from './common.mjs';

const W = 700;

// ── Chart 1: setting goals ───────────────────────────────────────────────
const c1 = chart({ width: W, height: 770, nodes: [
  { id: 'cy', k: 'hr', t: 'HR opens the performance cycle', s: 'Masters → Performance Setup · status ACTIVE', x: 300, y: 0 },
  { id: 'kr', k: 'hr', t: 'KRA and KPI masters', s: 'Measurement type · target · weightage\nEffective from / to dates', x: 300, y: 76, h: 62 },
  { id: 'tp', k: 'hr', t: 'Goal template', s: 'KRAs total 100% · KPIs inside each KRA 100%', x: 300, y: 158 },
  { id: 'ck', k: 'dec', t: 'Can the template be assigned?', s: 'Cycle ACTIVE · template ACTIVE\nevery KRA effective at cycle start', x: 300, y: 234, h: 62 },
  { id: 'bl', k: 'warn', t: 'Blocked', s: 'Activate, or clone and\nreplace the expired KRA', x: 590, y: 234, w: 200, h: 62 },
  { id: 'as', k: 'hr', t: 'HR assigns goals to employees', s: 'Goal Assignment · KRAs/KPIs copied\nto each employee', x: 300, y: 316, h: 62 },
  { id: 'sk', k: 'warn', t: 'Skipped', s: 'Already has goals this cycle\n(Draft / Returned are re-issued)', x: 590, y: 316, w: 200, h: 62 },
  { id: 'pa', k: 'sys', t: 'PENDING ACCEPTANCE', s: 'Employee sees the goals in My Goals', x: 300, y: 398 },
  { id: 'ac', k: 'dec', t: 'Employee accepts the goals?', s: 'My Goals → Accept, or Return\nwith a remark', x: 300, y: 474, h: 62 },
  { id: 'rt', k: 'warn', t: 'RETURNED with a remark', s: 'HR corrects and assigns again\n→ back to Pending acceptance', x: 590, y: 474, w: 200, h: 62 },
  { id: 'ok', k: 'sys', t: 'ACCEPTED', s: 'Goals fixed for the year', x: 300, y: 554 },
  { id: 'rv', k: 'hr', t: 'Target revision — optional', s: 'Manager asks · HR approves (chart 5)', x: 300, y: 630 },
  { id: 'go', k: 'sys', t: 'Ready for assessment', s: 'Chart 2', x: 300, y: 706 },
], edges: [
  { from: 'cy', to: 'kr' }, { from: 'kr', to: 'tp' }, { from: 'tp', to: 'ck' },
  { from: 'ck', to: 'bl', type: 'r', label: 'No' }, { from: 'ck', to: 'as', label: 'Yes' },
  { from: 'as', to: 'sk', type: 'r' }, { from: 'as', to: 'pa' }, { from: 'pa', to: 'ac' },
  { from: 'ac', to: 'rt', type: 'r', label: 'No' }, { from: 'ac', to: 'ok', label: 'Yes' },
  { from: 'ok', to: 'rv' }, { from: 'rv', to: 'go' },
] });

// ── Chart 2: the assessment chain ────────────────────────────────────────
const c2 = chart({ width: W, height: 772, nodes: [
  { id: 'st', k: 'hr', t: 'Manager or HR starts the assessment', s: 'From ACCEPTED · copies the cycle’s chain type', x: 300, y: 0 },
  { id: 'sa', k: 'sys', t: 'SELF ASSESSMENT', s: 'Due 7 days after start\n(cycle setting)', x: 300, y: 76, h: 62 },
  { id: 'dd', k: 'dec', t: 'Due date passed?', s: 'Manager may skip the\nself-assessment', x: 590, y: 76, w: 200, h: 62 },
  { id: 'se', k: 'hr', t: 'Employee enters actuals + self rating', s: 'My Assessment · every KPI needed to submit', x: 300, y: 158 },
  { id: 'ma', k: 'sys', t: 'MANAGER ASSESSMENT', s: 'Team Assessment queue', x: 300, y: 234 },
  { id: 'me', k: 'hr', t: 'Manager confirms actuals + rating', s: 'May correct the actual · score worked out (chart 3)', x: 300, y: 310 },
  { id: 'ch', k: 'dec', t: 'Which chain does this goal set follow?', s: 'Set on the cycle', x: 300, y: 386, w: 320 },
  { id: 'c1', k: 'sys', t: 'Self → Manager', s: 'Completed at once\nband picked from score', x: 110, y: 476, w: 190, h: 62 },
  { id: 'c2', k: 'sys', t: 'Self → Manager → HR', s: 'Goes to HR finalisation', x: 350, y: 476, w: 210, h: 62 },
  { id: 'c3', k: 'hr', t: '… → Reviewer → HR', s: 'Level-2 manager rates\nthen HR finalisation', x: 590, y: 476, w: 190, h: 62 },
  { id: 'hr', k: 'hr', t: 'HR finalises', s: 'HR Finalisation · may change the band', x: 350, y: 578 },
  { id: 'dn', k: 'sys', t: 'COMPLETED', s: 'Overall score + rating band · My Performance', x: 350, y: 668 },
], edges: [
  { from: 'st', to: 'sa' }, { from: 'sa', to: 'dd', type: 'r' }, { from: 'sa', to: 'se' }, { from: 'se', to: 'ma' },
  { from: 'dd', to: 'ma', type: 'br', label: 'Yes' }, { from: 'ma', to: 'me' }, { from: 'me', to: 'ch' },
  { from: 'ch', to: 'c1', type: 'bd', y: 456 }, { from: 'ch', to: 'c2', type: 'bd', y: 456 }, { from: 'ch', to: 'c3', type: 'bd', y: 456 },
  { from: 'c1', to: 'dn', type: 'bl' }, { from: 'c2', to: 'hr' }, { from: 'c3', to: 'hr', type: 'br' }, { from: 'hr', to: 'dn' },
], notes: [{ y: 742, text: 'Send back at any step: manager → employee · reviewer → manager · HR → manager' }, { y: 758, text: 'Status shows ASSESSMENT RETURNED and the set resumes at the step that sent it back' }] });

// ── Chart 3: how the score is worked out ─────────────────────────────────
const c3 = spine({ width: W, leftW: 260, rightW: 300, rowH: 50, gap: 9,
  head: { k: 'sys', t: 'Score for one goal set', s: 'Worked out from the actual values only' },
  rows: [
    { l: 'Higher is better', ls: 'Revenue, on-time %, hours', r: 'actual ÷ target × 100', rs: '96.9 ÷ 95 = 102%' },
    { l: 'Lower is better', ls: 'Defects, incidents, scrap', r: 'target ÷ actual × 100', rs: '2 ÷ 2.1 = 95.24%' },
    { l: 'Rating 1–5', ls: 'Customer satisfaction', r: 'rating ÷ target × 100', rs: '4.5 ÷ 4 = 112.5%' },
    { l: 'Cap (cycle setting)', r: 'Kept between 0% and 120%', rs: 'A 150% result counts as 120%' },
    { l: 'KPI weighted score', r: 'achievement × KPI weight', rs: '102% × 50% = 51' },
    { l: 'KRA score', r: 'Sum of its KPIs’ weighted scores', rs: '47.62 + 51 = 98.62' },
    { l: 'Overall score', r: 'Σ (KRA score × KRA weight) ÷ 100', rs: 'A KRA with a missing actual is left out' },
    { l: 'Self / manager / reviewer ratings', r: 'Recorded, not used in the score', rk: 'warn', rs: 'Shown for discussion only' },
  ] });

// ── Chart 4: rating bands ────────────────────────────────────────────────
const c4 = spine({ width: W, leftW: 260, rightW: 300, rowH: 44, gap: 8,
  head: { k: 'dec', t: 'Overall score → rating band', s: 'Rating scale · 5 bands' },
  rows: [
    { l: 'A+ · Outstanding', ls: '90 – 120', r: 'FY 2025-26: 15 employees', rs: 'FY 2026-27 so far: 4' },
    { l: 'A · Exceeds Expectations', ls: '75 – 89.99', r: 'FY 2025-26: 8 employees', rs: 'FY 2026-27 so far: 2' },
    { l: 'B · Meets Expectations', ls: '60 – 74.99', r: 'FY 2025-26: 4 employees', rs: 'FY 2026-27 so far: 0' },
    { l: 'C · Needs Improvement', ls: '40 – 59.99', r: 'FY 2025-26: 1 employee', rs: 'FY 2026-27 so far: 1 (DEMO026)' },
    { l: 'D · Unsatisfactory', ls: '0 – 39.99', r: 'Nobody yet', rs: '' },
  ], note: 'Bands have no screen in the app yet — they can only be changed in the database' });

// ── Chart 5: KPI target revision ─────────────────────────────────────────
const c5 = chart({ width: W, height: 360, nodes: [
  { id: 'rq', k: 'hr', t: 'Manager asks for a new target', s: 'Reason + date · only before self-assessment is in', x: X(), y: 0, w: 330 },
  { id: 'pd', k: 'sys', t: 'Pending', s: 'Waiting for HR', x: X(), y: 76 },
  { id: 'dc', k: 'dec', t: 'HR decision', x: X(), y: 152, h: 48 },
  { id: 'ap', k: 'sys', t: 'Approved', s: 'The KPI target is replaced\nDEMO003, DEMO013: revenue 100 → 85', x: 175, y: 240, w: 270, h: 64 },
  { id: 'rj', k: 'warn', t: 'Rejected', s: 'Target unchanged\nDEMO011, DEMO022', x: 525, y: 240, w: 270, h: 64 },
], edges: [
  { from: 'rq', to: 'pd' }, { from: 'pd', to: 'dc' },
  { from: 'dc', to: 'ap', type: 'bd', y: 220 }, { from: 'dc', to: 'rj', type: 'bd', y: 220 },
], notes: [{ y: 338, text: 'Pending today: DEMO001, DEMO002, DEMO020 · No screen calls this yet — the 7 requests exist only in the database' }] });
function X() { return 350; }

// ── Chart 6: every status, with real people ──────────────────────────────
const c6 = spine({ width: W, leftW: 250, rightW: 310, rowH: 44, gap: 8,
  head: { t: 'FY 2026-27 · 39 goal sets', s: 'Demo company · status as of 14 Nov 2026' },
  rows: [
    { l: 'Draft', ls: 'Not issued yet', r: 'DEMO010 Anitha Murthy', rs: 'HR can still change it' },
    { l: 'Pending acceptance', ls: '4 sets', r: 'DEMO009 · DEMO021 · DEMO027 · DEMO047', rs: 'Waiting in each person’s My Goals' },
    { l: 'Returned by employee', ls: '1 set', rk: 'warn', r: 'DEMO012 Kavitha Menon', rs: '“Scrap 3% not achievable on old press”' },
    { l: 'Accepted', ls: '6 sets', r: 'DEMO001 · 002 · 011 · 022 · 041 · 042', rs: 'Assessment not started' },
    { l: 'Self assessment', ls: '6 sets', r: 'DEMO003 · 013 · 020 · 025 · 043 · 051', rs: 'Due 20 Oct' },
    { l: 'Manager assessment', ls: '6 sets', r: 'DEMO004 · 014 · 015 · 028 · 044 · 052', rs: 'In the manager’s Team Assessment' },
    { l: 'Sent back', ls: '2 sets', rk: 'warn', r: 'DEMO005 · DEMO040', rs: '“Re-check the revenue figure”' },
    { l: 'Reviewer assessment', ls: '2 sets', r: 'DEMO007 · DEMO019', rs: 'Level-2 manager to rate' },
    { l: 'HR finalisation', ls: '4 sets', r: 'DEMO006 94.47 · DEMO016 95.75', rs: 'DEMO023 86.51 · DEMO046 104.43' },
    { l: 'Completed', ls: '7 sets', r: 'A+ ×4 · A ×2 · C ×1', rs: 'DEMO017 101.42 A+ · DEMO026 53.11 C' },
    { l: 'FY 2025-26 (closed)', ls: '28 sets', r: 'All completed and rated', rs: 'History in My Performance' },
  ] });

// ── Chart 7: who does what ───────────────────────────────────────────────
const c7 = spine({ width: W, leftW: 230, rightW: 330, rowH: 50, gap: 10,
  head: { k: 'dec', t: 'Who can do what', s: 'Checked on every action' },
  rows: [
    { l: 'Employee', lk: 'hr', r: 'Accept / return own goals', rs: 'Self-assessment · sees own results' },
    { l: 'Reporting manager', ls: '1st or 2nd manager', lk: 'hr', r: 'Start assessment · manager rating', rs: 'Skip late self-assessment · send back · ask for revision' },
    { l: 'Reviewer', ls: 'Level-2 (2nd) manager', lk: 'hr', r: 'Reviewer rating on each KPI', rs: 'Only on the reviewer chain' },
    { l: 'HR', lk: 'hr', r: 'Templates · assign · approve revisions', rs: 'Finalise and change the band · act at any step' },
    { l: 'Closed cycle', lk: 'warn', r: 'Read-only for everyone', rk: 'warn', rs: 'No accept, return or assessment' },
  ] });

// ── Chart 8: pages and reports ───────────────────────────────────────────
const c8 = spine({ width: W, leftW: 280, rightW: 280, rowH: 54, gap: 10,
  head: { k: 'sys', t: 'Goal sets (one per employee per cycle)', s: 'Every Performance page reads these' },
  rows: [
    { l: 'Cycle Overview', ls: 'Performance → Overview', r: 'Count of sets per status', rs: 'For the chosen cycle' },
    { l: 'Goal Assignment', ls: 'HR list + assign', r: 'Every set in HR’s scope', rs: 'Filter by cycle, department, status' },
    { l: 'My Goals · My Assessment', ls: 'My Performance', r: 'Only the employee’s own sets', rs: 'Current and past cycles' },
    { l: 'Team Assessment', ls: 'Managers only', r: 'Direct reports’ sets', rs: 'At manager or reviewer step' },
    { l: 'HR Finalisation', r: 'Sets waiting for HR', rs: 'Score and suggested band shown' },
    { l: 'Goal Assignment Coverage', ls: 'Reports → Performance', r: 'Who has goals, who has none', rs: 'Joined after cycle end → counted apart' },
    { l: 'Team Incentive / Perf. Incentive', lk: 'warn', r: 'Separate — manager enters %', rk: 'warn', rs: 'Does not use the performance score' },
  ] });

// ── Worked examples ──────────────────────────────────────────────────────
const examples = [
  ex('DEMO017 Suresh Iyer · FY 2026-27', 'Quality Assurance template · completed', [
    ['Quality & Delivery · 50%', 'Defects 2 ÷ 2.1 = 95.24% × 50 = 47.62 · On-time 96.9 ÷ 95 = 102% × 50 = 51', '98.62'],
    ['Safety & Compliance · 30%', 'Incidents 1 ÷ 0.9 = 111.11% × 50 = 55.55 · Audit 91.2 ÷ 95 = 96% × 50 = 48', '103.55'],
    ['Learning & Development · 20%', 'Hours 24.5 ÷ 24 = 102.08% × 60 = 61.25 · Certs 2.2 ÷ 2 = 110% × 40 = 44', '105.25'],
  ], ['Overall', '98.62 × 50% + 103.55 × 30% + 105.25 × 20%', '101.42 → A+']),
  ex('DEMO045 Divya Lakshmi · FY 2026-27', 'Production template · completed', [
    ['Quality & Delivery · 40%', 'Defects 2 ÷ 2.9 = 68.97% · On-time 71.3 ÷ 95 = 75.05%', '72.00'],
    ['Safety & Compliance · 30%', 'Incidents 1 ÷ 1.2 = 83.33% · Audit 65.5 ÷ 95 = 68.95%', '76.14'],
    ['Cost Optimisation · 30%', 'Savings 7.5 ÷ 10 = 75% · Scrap 3 ÷ 3.7 = 81.08%', '78.04'],
  ], ['Overall', '72.00 × 40% + 76.14 × 30% + 78.04 × 30%', '75.05 → A']),
  ex('DEMO026 Nandini Krishnan · FY 2026-27', 'Standard template · completed', [
    ['Sales Growth · 50%', 'Revenue 49% × 60 = 29.40 · New clients 5.5 ÷ 10 = 55% × 40 = 22', '51.40'],
    ['Quality & Delivery · 50%', 'Defects 2 ÷ 3.3 = 60.61% × 50 = 30.30 · On-time 46.6 ÷ 95 = 49.05% × 50 = 24.52', '54.82'],
  ], ['Overall', '51.40 × 50% + 54.82 × 50%', '53.11 → C']),
].join('');

const pages = [
  `<div class="eyebrow">HRMS · Performance · 14 Nov 2026 · demo company (hrmsdemo)</div>
<h1>How performance goals are set, assessed and scored</h1>${legend}
<div class="part">Part A — Goal setting</div>
${sec('Chart 1 — From cycle to accepted goals', 'What has to be in place before an employee can accept goals, and what happens if they don’t.', c1)}`,

  `<div class="part">Part B — Assessment</div>
${sec('Chart 2 — The assessment chain', 'Each goal set moves through these steps. The cycle decides whether a reviewer and HR are in the chain.', c2)}`,

  `<div class="part">Part C — Scoring</div>
${sec('Chart 3 — How the score is worked out', 'The same formula runs when the employee, the manager and HR save — the result is stored on each KPI.', c3)}
<h2>Rules in one place</h2><div class="intro">
<b>Weightage</b> KRAs in a template total 100%; KPIs inside each KRA total 100% · <b>Assign</b> only an ACTIVE template into an ACTIVE cycle, KRAs effective at cycle start ·
<b>Achievement</b> higher = actual ÷ target, lower = target ÷ actual, rating = rating ÷ target, then capped 0–120% ·
<b>KPI score</b> achievement × KPI weight · <b>KRA score</b> sum of its KPIs · <b>Overall</b> Σ KRA score × KRA weight ·
<b>Band</b> from the rating scale, HR may override · <b>Self-assessment</b> due 7 days after start; after that the manager can skip it ·
<b>Ratings</b> (self, manager, reviewer) are kept for discussion and do not change the score.</div>`,

  `${sec('Chart 4 — Rating bands', 'The overall score picks the band. HR can choose a different band at finalisation.', c4)}
<h2>Worked examples</h2><p class="sub">Real demo employees. Every value below is what the system stored — recalculated by hand and matched.</p>${examples}
`,

  `${sec('Chart 5 — Changing a KPI target mid-year', 'For a real change in circumstances — the old target is kept on the request for history.', c5)}
${sec('Chart 6 — Who can do what', 'The system checks the person’s link to the employee, not only their role.', c7)}`,

  `${sec('Chart 7 — Every status, with real people', 'One line per status in the demo data, so each screen has something to show.', c6)}`,

  `<div class="part">Part D — Pages and reports</div>
${sec('Chart 8 — Where each page and report gets its data', 'Nothing is recalculated on the screen — pages read the stored goal sets.', c8)}`,

  `<div class="part">Part E — Watch-outs</div>
<h2>Gaps found while tracing the module</h2>
${table(['Area', 'What happens today', 'Effect', 'Status'], [
    ['Scoring', 'Self, manager and reviewer ratings are saved but not used', 'Two people with the same actuals get the same score whatever the ratings say', chip.warn('Decision')],
    ['Incentive', 'Team / Performance Incentive % is typed by the manager', 'The performance score and band do not feed pay', chip.warn('Decision')],
    ['Target revision', 'Request / approve / reject work in the back end', 'No screen calls them — managers cannot ask for a revision yet', chip.warn('Missing screen')],
    ['Rating bands', 'Five bands exist (A+ to D)', 'No screen to edit them', chip.warn('Missing screen')],
    ['Manager step', 'The manager may overwrite the employee’s actual value', 'No record of the employee’s original figure', chip.info('By design?')],
    ['Closed cycle', 'All actions blocked once the cycle is CLOSED', 'Unfinished sets stay where they are', chip.ok('Expected')],
    ['Goal Coverage report', 'Reads goal sets + active employees', 'Not yet traced in the reports audit', chip.info('To check')],
  ])}
<h2>Still open — needs a decision</h2><ul class="open">
<li>Should manager / reviewer ratings count in the score, or stay as comments?</li>
<li>Should the band or score set the Performance Incentive %, instead of the manager typing it?</li>
<li>Build screens for KPI target revisions and rating bands, or keep them HR-database tasks?</li>
<li>Keep the employee’s own actual value when the manager changes it?</li></ul>`,
];

await render({
  title: 'Performance guide',
  pages,
  outHtml: '/Users/sukimacbook01/CascadeProjects/HRMS/docs/PERFORMANCE_GUIDE_2026-11-14.html',
  outPdf: '/Users/sukimacbook01/CascadeProjects/HRMS/docs/PERFORMANCE_GUIDE_2026-11-14.pdf',
});
