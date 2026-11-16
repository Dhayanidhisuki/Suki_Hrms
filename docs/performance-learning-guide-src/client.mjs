// Client-facing one-glance overviews of Performance and Learning.
// Main points + simple flowcharts only — no internal detail, data or open issues.
//   node docs/performance-learning-guide-src/client.mjs
import { chart, sec, ex, render } from './common.mjs';

const W = 700;
const legend = `<div class="legend"><span><i class="hr"></i>Done by a person</span><span><i class="sys"></i>Done by the system</span><span><i class="dec"></i>Check or choice</span></div>`;
const KEYCSS = `<style>
.keys { background: #F6F5FD; border: 1px solid #DCD8F6; border-radius: 10px; padding: 12px 18px 10px; margin: 14px 0 6px }
.keys h3 { margin: 0 0 6px; font-size: 13px; color: #3D3591; letter-spacing: .4px; text-transform: uppercase }
.keys ul { margin: 0; padding-left: 18px; font-size: 13px; line-height: 1.65; color: #333 }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 8px }
.card { border: 1px solid #ddd; border-radius: 8px; padding: 9px 12px }
.card b { display: block; font-size: 13px; color: #1D5E44; margin-bottom: 2px }
.card span { font-size: 12px; color: #555; line-height: 1.45 }
table.bands { width: 100%; border-collapse: collapse; font-size: 12.5px; margin-top: 6px }
table.bands td { padding: 6px 10px; border-bottom: 1px solid #eee }
table.bands td:first-child { font-weight: 600; color: #3D3591; width: 60px }
table.bands td:last-child { text-align: right; color: #555; font-variant-numeric: tabular-nums }
</style>`;
// Compact vertical flow: rows every 64px, boxes 52px unless set.
const tight = (nodes) => nodes.map((n) => ({ h: 52, ...n, y: Math.round(n.y / 76) * 64 }));
const keys = (title, items) => `<div class="keys"><h3>${title}</h3><ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul></div>`;
const cards = (items) => `<div class="grid">${items.map(([t, s]) => `<div class="card"><b>${t}</b><span>${s}</span></div>`).join('')}</div>`;

// ════════════════════════ PERFORMANCE ════════════════════════
const BX = 330, BW = 360;
const p1 = chart({ width: W, height: 600, nodes: tight([
  { id: '1', k: 'hr', t: '1 · HR sets up the year', s: 'Review period · goal areas (KRAs) · measures (KPIs)', x: BX, y: 0, w: BW },
  { id: '2', k: 'hr', t: '2 · HR assigns goals', s: 'From templates by role or department', x: BX, y: 76, w: BW },
  { id: '3', k: 'dec', t: '3 · Employee reviews the goals', s: 'Accept, or send back with a comment', x: BX, y: 152, w: BW },
  { id: '3b', k: 'hr', t: 'Sent back', s: 'HR corrects and\nassigns again', x: 610, y: 152, w: 160 },
  { id: '4', k: 'sys', t: '4 · Goals locked for the year', s: 'Everyone works to the same targets', x: BX, y: 228, w: BW },
  { id: '5', k: 'hr', t: '5 · Self-assessment', s: 'Employee enters actual results and comments', x: BX, y: 304, w: BW },
  { id: '5b', k: 'dec', t: 'Not done in time?', s: 'Manager can\ncontinue without it', x: 610, y: 304, w: 160 },
  { id: '6', k: 'hr', t: '6 · Manager assessment', s: 'Manager confirms results and rates', x: BX, y: 380, w: BW },
  { id: '7', k: 'hr', t: '7 · Reviewer — optional', s: 'The manager’s manager adds a review', x: BX, y: 456, w: BW },
  { id: '8', k: 'hr', t: '8 · HR finalisation — optional', s: 'HR checks and confirms the rating', x: BX, y: 532, w: BW },
  { id: '9', k: 'sys', t: '9 · Final score and rating', s: 'Shown to the employee in My Performance', x: BX, y: 608, w: BW },
]), edges: [
  { from: '1', to: '2' }, { from: '2', to: '3' }, { from: '3', to: '3b', type: 'r' }, { from: '3', to: '4' },
  { from: '4', to: '5' }, { from: '5', to: '5b', type: 'r' }, { from: '5', to: '6' }, { from: '6', to: '7' }, { from: '7', to: '8' }, { from: '8', to: '9' },
], notes: [{ y: 588, x: BX, text: 'At any step the assessment can be sent back one step for correction' }] });

const p2 = chart({ width: W, height: 362, nodes: [
  { id: 'a', k: 'hr', t: 'Actual result for each measure', s: 'Entered by the employee, confirmed by the manager', x: BX, y: 0, w: BW, h: 50 },
  { id: 'b', k: 'sys', t: 'Achievement %', s: 'Higher is better: actual ÷ target · Lower is better: target ÷ actual\nCapped at 120% so one measure can’t dominate', x: BX, y: 66, w: 460, h: 60 },
  { id: 'c', k: 'sys', t: 'Goal-area score', s: 'Each measure × its weight (measures add up to 100%)', x: BX, y: 142, w: BW, h: 50 },
  { id: 'd', k: 'sys', t: 'Overall score', s: 'Each goal area × its weight (areas add up to 100%)', x: BX, y: 208, w: BW, h: 50 },
  { id: 'e', k: 'dec', t: 'Rating band', s: 'Picked from the score · HR can confirm or adjust', x: BX, y: 274, w: BW, h: 50 },
], edges: [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' }, { from: 'd', to: 'e' }],
  notes: [{ y: 350, x: BX, text: 'Ratings and comments are kept for the review discussion — the score comes from results' }] });

const bands = `<table class="bands">
<tr><td>A+</td><td>Outstanding</td><td>90 and above</td></tr>
<tr><td>A</td><td>Exceeds expectations</td><td>75 – 89.99</td></tr>
<tr><td>B</td><td>Meets expectations</td><td>60 – 74.99</td></tr>
<tr><td>C</td><td>Needs improvement</td><td>40 – 59.99</td></tr>
<tr><td>D</td><td>Unsatisfactory</td><td>below 40</td></tr></table>`;

const perfExample = ex('Example — Quality Engineer', 'three goal areas', [
  ['Quality & Delivery · 50%', 'Defect rate 2.1% vs target 2% → 95% · On-time delivery 96.9% vs 95% → 102%', '98.62'],
  ['Safety & Compliance · 30%', 'Incidents 0.9 vs target 1 → 111% · Audit 91.2% vs 95% → 96%', '103.55'],
  ['Learning · 20%', 'Training hours 24.5 vs 24 → 102% · Certifications 2.2 vs 2 → 110%', '105.25'],
], ['Overall', '98.62 × 50% + 103.55 × 30% + 105.25 × 20%', '101.42 → A+']);

const perfPages = [
  `${KEYCSS}<div class="eyebrow">SUKI HRMS · Performance Management</div>
<h1>Performance Management — how it works</h1>${legend}
${keys('Main points', [
    'Goals are set at the start of each review period from <b>ready templates</b> for each role or department.',
    'Every employee <b>accepts their goals</b> — or sends them back — before the year starts.',
    'Assessment flows <b>Employee → Manager → Reviewer → HR</b>; the company chooses which steps it uses.',
    'The <b>score is calculated automatically</b> from actual results against targets.',
    'Everyone sees only what they need: <b>own goals, their team, or the whole company</b>.',
  ])}
${sec('The yearly cycle', 'Nine steps from setting goals to the final rating.', p1)}`,

  `${KEYCSS}${sec('How the score is calculated', 'The same rule for everyone — no manual arithmetic.', p2)}
<h2>Worked example</h2>${perfExample}
<h2>Rating bands</h2>${bands}
<h2>Who does what</h2>${cards([
    ['Employee', 'Accepts goals · self-assessment · sees own results and history'],
    ['Manager', 'Assesses the team · can send back for correction'],
    ['Reviewer (optional)', 'The manager’s manager reviews the assessment'],
    ['HR', 'Templates · assigns goals · finalises ratings · company-wide view'],
  ])}`,
];

// ════════════════════════ LEARNING ════════════════════════
const l1 = chart({ width: W, height: 664, nodes: tight([
  { id: '1', k: 'dec', t: '1 · Find the skill gap', s: 'Skill Matrix · manager · employee · audit · new joiner', x: BX, y: 0, w: BW },
  { id: '2', k: 'hr', t: '2 · Raise a training need', s: 'Approved by manager / HR', x: BX, y: 76, w: BW },
  { id: '3', k: 'hr', t: '3 · Yearly training plan', s: 'Programs, months, headcount, cost', x: BX, y: 152, w: BW },
  { id: '3b', k: 'sys', t: 'Budget check', s: 'Stops spending above\nthe approved budget', x: 610, y: 152, w: 160 },
  { id: '4', k: 'hr', t: '4 · Monthly plan', s: 'Dates, trainer and venue for the month', x: BX, y: 228, w: BW },
  { id: '5', k: 'hr', t: '5 · Schedule the session', s: 'Training calendar · classroom or online', x: BX, y: 304, w: BW },
  { id: '6', k: 'hr', t: '6 · Nominate and approve', s: 'Seat limit and nomination cut-off applied', x: BX, y: 380, w: BW },
  { id: '6b', k: 'sys', t: 'Reminder', s: 'Sent the day before', x: 610, y: 380, w: 160 },
  { id: '7', k: 'hr', t: '7 · Attend · feedback · test', s: 'Attendance, trainer feedback, pre / post test', x: BX, y: 456, w: BW },
  { id: '8', k: 'sys', t: '8 · Training history and certificate', s: 'Written when the session is closed', x: BX, y: 532, w: BW },
  { id: '9', k: 'hr', t: '9 · Effectiveness review', s: 'After 30 / 60 / 90 days', x: BX, y: 608, w: BW },
  { id: '10', k: 'sys', t: '10 · Skill level updated', s: 'The gap closes in the Skill Matrix', x: BX, y: 684, w: BW },
]), edges: [
  { from: '1', to: '2' }, { from: '2', to: '3' }, { from: '3', to: '3b', type: 'r' }, { from: '3', to: '4' }, { from: '4', to: '5' },
  { from: '5', to: '6' }, { from: '6', to: '6b', type: 'r' }, { from: '6', to: '7' }, { from: '7', to: '8' }, { from: '8', to: '9' }, { from: '9', to: '10' },
], notes: [{ y: 652, x: BX, text: 'A new gap starts the cycle again — training is always tied to real skill needs' }] });

const l2 = chart({ width: W, height: 392, nodes: tight([
  { id: 'n', k: 'hr', t: 'Nominated', s: 'By the manager, HR or the employee', x: BX, y: 0, w: BW },
  { id: 'a', k: 'hr', t: 'Approved', s: 'Manager / HR approval', x: BX, y: 76, w: BW },
  { id: 'r', k: 'sys', t: 'Reminder the day before', s: 'Date, time, venue or meeting link', x: BX, y: 152, w: BW },
  { id: 't', k: 'dec', t: 'Attends the session', s: 'Attendance must meet the policy minimum', x: BX, y: 228, w: BW },
  { id: 'f', k: 'hr', t: 'Feedback and test', s: 'Rates the trainer and content · takes the test', x: BX, y: 304, w: BW },
  { id: 'p', k: 'sys', t: 'Test passed', s: 'Skill level\ncan move up', x: 610, y: 304, w: 160 },
  { id: 'c', k: 'sys', t: 'Completed', s: 'Added to training history · certificate\nwhere the program gives one', h: 62, x: BX, y: 380, w: BW },
]), edges: [
  { from: 'n', to: 'a' }, { from: 'a', to: 'r' }, { from: 'r', to: 't' }, { from: 't', to: 'f' }, { from: 'f', to: 'p', type: 'r' }, { from: 'f', to: 'c' },
] });

const learnPages = [
  `${KEYCSS}<div class="eyebrow">SUKI HRMS · Learning & Development</div>
<h1>Learning & Development — how it works</h1>${legend}
${keys('Main points', [
    'Training starts from <b>real skill gaps</b> — the Skill Matrix compares each person’s level with what the role needs.',
    '<b>Yearly and monthly plans</b> are approved and checked against department budgets.',
    '<b>Nominations</b> go through approval, with seat limits, a cut-off date and automatic reminders.',
    'Attendance, feedback and tests are recorded for every session; <b>certificates are issued automatically</b> where the program gives one.',
    'Training is <b>followed up after 30 / 60 / 90 days</b>, and skill levels update to close the gap.',
  ])}
${sec('The training cycle', 'Ten steps from finding a gap to closing it.', l1)}`,

  `${KEYCSS}${sec('A training session from the employee’s side', 'What an employee sees, from nomination to certificate.', l2)}
<h2>Also included</h2>${cards([
    ['Induction', 'Department-wise programs and checklists for new joiners'],
    ['On-the-job training', 'Mentor-led, with sign-off and a score'],
    ['Development plans', 'Personal plans from current to target skill level'],
    ['External training', 'Vendor courses with PO, invoice and payment tracking'],
    ['Mandatory training', 'Compliance status for every required program'],
    ['Budgets', 'Department budgets, tracked as money is spent'],
    ['Question bank and tests', 'Pre, post and periodic tests — multiple choice marked automatically'],
    ['Dashboard, reports and audit', '20 reports and a full history of every change'],
  ])}`,
];

await render({ title: 'Performance overview', pages: perfPages,
  outHtml: '/Users/sukimacbook01/CascadeProjects/HRMS/docs/CLIENT_PERFORMANCE_OVERVIEW.html',
  outPdf: '/Users/sukimacbook01/CascadeProjects/HRMS/docs/CLIENT_PERFORMANCE_OVERVIEW.pdf' });
await render({ title: 'Learning overview', pages: learnPages,
  outHtml: '/Users/sukimacbook01/CascadeProjects/HRMS/docs/CLIENT_LEARNING_OVERVIEW.html',
  outPdf: '/Users/sukimacbook01/CascadeProjects/HRMS/docs/CLIENT_LEARNING_OVERVIEW.pdf' });
