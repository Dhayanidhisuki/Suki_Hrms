// Learning & Development module guide — node docs/performance-learning-guide-src/learning.mjs
import { chart, spine, legend, sec, ex, table, chip, render } from './common.mjs';

const W = 700;

// ── Chart 1: the training loop ───────────────────────────────────────────
const c1 = chart({ width: W, height: 800, nodes: [
  { id: 'g', k: 'dec', t: 'Where a training need comes from', s: 'Skill Matrix gap · manager · employee\naudit finding · new joiner · promotion', x: 300, y: 0, h: 62 },
  { id: 't', k: 'hr', t: 'Training Need (TNA)', s: 'Operations → Training Needs · approval (chart 2)', x: 300, y: 82 },
  { id: 'p', k: 'hr', t: 'Yearly Training Plan', s: 'Program × month × headcount × cost\nchecked against the department budget', x: 300, y: 158, h: 62 },
  { id: 'bx', k: 'warn', t: 'Over budget', s: 'Line refused —\nadmin can override', x: 590, y: 158, w: 200, h: 62 },
  { id: 'm', k: 'hr', t: 'Monthly Training Plan', s: 'Dates, trainer and venue for the month', x: 300, y: 240 },
  { id: 's', k: 'hr', t: 'Session on the Training Calendar', s: 'Date · time · venue or link · trainer · seats', x: 300, y: 316 },
  { id: 'n', k: 'hr', t: 'Nominations', s: 'Seat and cut-off checks · approval (chart 3)', x: 300, y: 392 },
  { id: 'r', k: 'sys', t: 'Reminder the day before', s: 'To every approved nominee', x: 590, y: 392, w: 200 },
  { id: 'a', k: 'hr', t: 'Attendance · feedback · assessment', s: 'Trainer / HR marks · employee submits', x: 300, y: 468 },
  { id: 'c', k: 'sys', t: 'Session closed', s: 'History row per attendee · certificates\n(chart 4)', x: 300, y: 544, h: 62 },
  { id: 'e', k: 'hr', t: 'Effectiveness review', s: 'Day 30 / 60 / 90 · levels 1–4 (reaction → results)', x: 300, y: 626 },
  { id: 'l', k: 'sys', t: 'Skill level goes up', s: 'Assessment pass or manager rating ≥ 4 (chart 5)\n→ matching training need marked RESOLVED', x: 300, y: 702, h: 62 },
], edges: [
  { from: 'g', to: 't' }, { from: 't', to: 'p' }, { from: 'p', to: 'bx', type: 'r' }, { from: 'p', to: 'm' }, { from: 'm', to: 's' },
  { from: 's', to: 'n' }, { from: 'n', to: 'r', type: 'r' }, { from: 'n', to: 'a' }, { from: 'a', to: 'c' }, { from: 'c', to: 'e' }, { from: 'e', to: 'l' },
], notes: [{ y: 790, text: 'The new level shows in the Skill Matrix — the gap closes, or a new need is raised and the loop starts again' }] });

// ── Chart 2: one approval engine ─────────────────────────────────────────
const c2 = chart({ width: W, height: 420, nodes: [
  { id: 'sb', k: 'hr', t: 'Record submitted', s: 'Training need · yearly plan · nomination · external', x: 300, y: 0, w: 330 },
  { id: 'cf', k: 'dec', t: 'Approval chain set up for it?', s: 'Approval chain settings', x: 300, y: 76 },
  { id: 'one', k: 'sys', t: 'Single step', s: 'Any approver can approve,\nreject or return', x: 590, y: 76, w: 200 },
  { id: 'st', k: 'hr', t: 'Approver of the current stage acts', s: 'Reporting manager · HR · a role · a named user\nadmins can act at any stage', x: 300, y: 156, h: 62 },
  { id: 'dc', k: 'dec', t: 'Decision', x: 300, y: 238, h: 46 },
  { id: 'ap', k: 'sys', t: 'Approve', s: 'Next stage, or APPROVED\nafter the last one', x: 110, y: 318, w: 190, h: 62 },
  { id: 'rj', k: 'warn', t: 'Reject', s: 'REJECTED — final', x: 350, y: 318, w: 190, h: 62 },
  { id: 'rt', k: 'warn', t: 'Return', s: 'RETURNED — owner fixes\nand resubmits to stage 1', x: 590, y: 318, w: 190, h: 62 },
], edges: [
  { from: 'sb', to: 'cf' }, { from: 'cf', to: 'one', type: 'r', label: 'No' }, { from: 'cf', to: 'st', label: 'Yes' }, { from: 'st', to: 'dc' },
  { from: 'dc', to: 'ap', type: 'bd', y: 302 }, { from: 'dc', to: 'rj', type: 'bd', y: 302 }, { from: 'dc', to: 'rt', type: 'bd', y: 302 },
], notes: [{ y: 408, text: 'Demo company: no chains are set up for Learning, so every approval here is a single step' }] });

// ── Chart 3: nominating someone ──────────────────────────────────────────
const c3 = chart({ width: W, height: 400, nodes: [
  { id: 'nm', k: 'hr', t: 'Manager, HR or employee nominates', s: 'Session · reason · priority', x: 300, y: 0 },
  { id: 'fl', k: 'dec', t: 'Session already full?', s: 'Nominations ≥ maximum participants', x: 300, y: 76 },
  { id: 'fx', k: 'warn', t: 'Refused', s: 'Choose another batch', x: 590, y: 76, w: 200 },
  { id: 'co', k: 'dec', t: 'Too close to the session?', s: 'Policy: at least 3 days before', x: 300, y: 152 },
  { id: 'cx', k: 'warn', t: 'Refused', s: 'Admin can override', x: 590, y: 152, w: 200 },
  { id: 'pd', k: 'sys', t: 'PENDING', s: 'Approval (chart 2)', x: 300, y: 228 },
  { id: 'rr', k: 'warn', t: 'Rejected / Returned', s: 'or Cancelled — not on the\nattendance list', x: 590, y: 318, w: 200 },
  { id: 'ap', k: 'sys', t: 'APPROVED', s: 'Gets the reminder · on the attendance list', x: 300, y: 318 },
], edges: [
  { from: 'nm', to: 'fl' }, { from: 'fl', to: 'fx', type: 'r', label: 'Yes' }, { from: 'fl', to: 'co', label: 'No' },
  { from: 'co', to: 'cx', type: 'r', label: 'Yes' }, { from: 'co', to: 'pd', label: 'No' },
  { from: 'pd', to: 'ap' }, { from: 'pd', to: 'rr', type: 'rd' },
], notes: [{ y: 392, text: 'Fire Safety — Nov batch today: 4 approved · 2 pending · 1 rejected · 1 returned' }] });

// ── Chart 4: closing a session ───────────────────────────────────────────
const c4 = chart({ width: W, height: 760, nodes: [
  { id: 'cl', k: 'hr', t: 'HR closes the session', s: 'Training Calendar → Complete', x: 300, y: 0 },
  { id: 'a1', k: 'dec', t: 'Attendance marked?', x: 300, y: 76, h: 48 },
  { id: 'b1', k: 'warn', t: 'Cannot close', s: 'Mark attendance first', x: 590, y: 76, w: 200, h: 48 },
  { id: 'a2', k: 'dec', t: 'Assessment required?', s: 'Session, program or policy says so —\nhas every present attendee submitted?', x: 300, y: 144, h: 62 },
  { id: 'b2', k: 'warn', t: 'Cannot close', s: '“Only 4 of 6 have\nsubmitted”', x: 590, y: 144, w: 200, h: 62 },
  { id: 'a3', k: 'dec', t: 'Feedback required?', s: 'Session or policy says so —\nhas every present attendee given it?', x: 300, y: 226, h: 62 },
  { id: 'b3', k: 'warn', t: 'Cannot close', s: 'Collect the missing\nfeedback', x: 590, y: 226, w: 200, h: 62 },
  { id: 'ea', k: 'dec', t: 'For each attendee', s: 'Present or late, and attendance ≥ 80% (policy)?', x: 300, y: 308, w: 330 },
  { id: 'cm', k: 'sys', t: 'COMPLETED in history', s: 'Counts as trained and compliant', x: 175, y: 398, w: 270 },
  { id: 'in', k: 'warn', t: 'INCOMPLETE in history', s: 'Absent, excused or below 80%', x: 525, y: 398, w: 270 },
  { id: 'ce', k: 'dec', t: 'Program gives a certificate?', x: 175, y: 476, w: 270, h: 48 },
  { id: 'cn', k: 'sys', t: 'Certificate issued', s: 'CERT number · expiry = validity months', x: 175, y: 546, w: 270 },
  { id: 'dn', k: 'sys', t: 'Session COMPLETED', s: 'Cost per person = cost items ÷ attendees', x: 350, y: 640, w: 330 },
], edges: [
  { from: 'cl', to: 'a1' }, { from: 'a1', to: 'b1', type: 'r', label: 'No' }, { from: 'a1', to: 'a2', label: 'Yes' },
  { from: 'a2', to: 'b2', type: 'r', label: 'No' }, { from: 'a2', to: 'a3' },
  { from: 'a3', to: 'b3', type: 'r', label: 'No' }, { from: 'a3', to: 'ea' },
  { from: 'ea', to: 'cm', type: 'bd', y: 380 }, { from: 'ea', to: 'in', type: 'bd', y: 380 },
  { from: 'cm', to: 'ce' }, { from: 'ce', to: 'cn', label: 'Yes' }, { from: 'cn', to: 'dn', type: 'bl' }, { from: 'in', to: 'dn', type: 'br' },
], notes: [{ y: 740, text: 'Watch-out: the certificate depends on attendance only — someone who failed the assessment still gets one' }] });

// ── Chart 5: assessment → skill level ────────────────────────────────────
const c5 = chart({ width: W, height: 560, nodes: [
  { id: 'at', k: 'hr', t: 'Employee takes the assessment', s: 'Pre · post · periodic — within the attempt limit', x: 300, y: 0 },
  { id: 'sc', k: 'sys', t: 'Marked automatically', s: 'Multiple choice and true/false scored ·\nshort answers wait for the trainer', x: 300, y: 76, h: 62 },
  { id: 'ps', k: 'dec', t: 'Score ≥ pass mark?', s: 'e.g. 70% for Fire Safety', x: 300, y: 158 },
  { id: 'fl', k: 'warn', t: 'FAIL', s: 'Can retry while attempts\nare left', x: 590, y: 158, w: 200 },
  { id: 'pr', k: 'dec', t: '“Promote on pass” switched on?', s: 'Set on the assessment', x: 300, y: 234 },
  { id: 'np', k: 'sys', t: 'PASS recorded', s: 'Level unchanged', x: 590, y: 234, w: 200 },
  { id: 'up', k: 'sys', t: 'Skill / competency level updated', s: 'To the level set on the assessment', x: 300, y: 318 },
  { id: 'ef', k: 'hr', t: 'Effectiveness review', s: 'Manager average ≥ 4 / 5 → +1 level', x: 590, y: 318, w: 200 },
  { id: 'gp', k: 'dec', t: 'Now at the level the role needs?', s: 'Department / designation / grade requirement', x: 300, y: 398 },
  { id: 'rs', k: 'sys', t: 'Open training needs → RESOLVED', s: 'For that competency', x: 300, y: 478 },
], edges: [
  { from: 'at', to: 'sc' }, { from: 'sc', to: 'ps' }, { from: 'ps', to: 'fl', type: 'r', label: 'No' }, { from: 'ps', to: 'pr', label: 'Yes' },
  { from: 'pr', to: 'np', type: 'r', label: 'No' }, { from: 'pr', to: 'up', label: 'Yes' }, { from: 'ef', to: 'up', type: 'l' },
  { from: 'up', to: 'gp' }, { from: 'gp', to: 'rs', label: 'Yes' },
], notes: [{ y: 552, text: 'Needs are linked to competencies only — closing a skill gap does not resolve a need' }] });

// ── Chart 6: the other processes ─────────────────────────────────────────
const c6 = spine({ width: W, leftW: 250, rightW: 310, rowH: 54, gap: 9,
  head: { t: 'Other Learning processes', s: 'Learning → Operations tabs' },
  rows: [
    { l: 'Induction', ls: 'New joiner', lk: 'hr', r: 'Program by department · topic checklist', rs: 'Employee confirms → COMPLETED · 13 assigned' },
    { l: 'On-the-job training', ls: 'Mentor + trainer', lk: 'hr', r: 'Skills covered · observation · sign-off', rs: 'Score at sign-off · 7 assignments' },
    { l: 'Development plan (IDP)', lk: 'hr', r: 'Current → target level · mentor · program', rs: 'Active · on hold · completed · 9 plans' },
    { l: 'External training', ls: 'Vendor-run', lk: 'hr', r: 'Planned → submitted → approved → done', rs: 'PO → invoice → unpaid / partial / paid' },
    { l: 'Compliance', ls: 'Mandatory nominations', r: 'Compliant · overdue · not started', rs: 'Rejected / cancelled = exempted' },
    { l: 'Budget', ls: 'Department, else company-wide', r: 'Plan lines, cost items, external POs', rs: 'Over the approved amount → refused' },
    { l: 'Certificate expiry', ls: '30 and 7 days before', r: 'Reminder to the employee', rk: 'warn', rs: 'Only competency certificates, not training ones' },
  ] });

// ── Chart 7: real demo data ──────────────────────────────────────────────
const c7 = spine({ width: W, leftW: 260, rightW: 300, rowH: 44, gap: 8,
  head: { t: 'Demo company · 14 Nov 2026', s: 'One line per situation the screens should show' },
  rows: [
    { l: 'Completed, some failed', ls: 'Fire Safety — Aug batch', r: '4 pass · 2 fail · 1 absent · 1 excused', rs: '4 certificates, valid 12 months' },
    { l: 'Large online session', ls: 'POSH — 28 Oct', r: '16 nominated · 10 present · 2 late', rs: '2 absent · 2 on leave' },
    { l: 'Running today', ls: 'Advanced Excel — 14 Nov', r: '6 present', rs: 'Not closed yet' },
    { l: 'Upcoming, mixed approvals', ls: 'Fire Safety — Nov batch', r: '4 approved · 2 pending', rs: '1 rejected · 1 returned' },
    { l: 'Cancelled session', ls: '5S — Stores', r: '3 nominations cancelled', rs: '' },
    { l: 'Past but never closed', ls: 'Safety Induction — 15 Oct', rk: 'warn', r: 'Still PENDING a month later', rs: 'Attendance marked but never closed' },
    { l: 'Training needs', ls: '14 requests', r: '6 approved · 3 submitted', rs: 'Pending · draft · returned · rejected · resolved' },
    { l: 'Yearly plans', ls: '6 plans', r: 'Approved · under review · submitted', rs: 'Draft · returned (IT — split by module)' },
    { l: 'Budget use 2026-27', ls: 'Production', r: '₹1,42,500 of ₹3,20,000 (45%)', rs: 'Last year 96% used' },
    { l: 'External trainings', ls: '7', r: 'ISO auditor — done and paid', rs: 'Negotiation — part paid · Excel webinar rejected' },
    { l: 'Effectiveness reviews', ls: '27', r: '17 excellent · 3 good · 7 average', rs: 'Average ones flagged for a buddy' },
  ] });

// ── Chart 8: reports ─────────────────────────────────────────────────────
const c8 = spine({ width: W, leftW: 280, rightW: 280, rowH: 56, gap: 10,
  head: { k: 'sys', t: 'Training Reports (20) + dashboard', s: 'Learning → Training Reports' },
  rows: [
    { l: 'Calendar and attendance', ls: 'Schedule list · attendance\nupcoming · pending · overdue', r: 'Sessions + attendance + nominations', rs: 'Live — changes as people mark' },
    { l: 'People', ls: 'Employee history · department-wise · hours', r: 'History rows + nominations', rs: 'History is written only when a session closes' },
    { l: 'Money', ls: 'Cost · budget · ROI', r: 'Cost items + budgets', rs: 'ROI also uses effectiveness ratings' },
    { l: 'Quality', ls: 'Assessment results · effectiveness\nfeedback · trainer performance', r: 'Attempts, reviews, feedback forms', rs: 'Per session and per trainer' },
    { l: 'Planning', ls: 'Annual · monthly · planned vs actual · TNA', r: 'Plans + sessions + training needs', rs: 'Planned lines vs sessions held' },
    { l: 'Certification · Compliance', r: 'Certificates · mandatory nominations', rs: 'Expiry dates from the certificate' },
    { l: 'Audit Trail', ls: 'Learning → Audit', r: 'Every create, approve, reject, promote', rs: 'Pick a record type, then search' },
  ] });

// ── Worked example ───────────────────────────────────────────────────────
const fire = ex('Fire Safety & First Aid — Aug batch · 20 Aug 2026', 'Pass mark 70% · certificate valid 12 months · 6 h session', [
  ['DEMO040 Suresh Babu', 'Present 100% · post-test 100% · PASS', 'CERT-TP-002-0101'],
  ['DEMO041 Rajesh Pandian', 'Present 100% · 80% · PASS', 'CERT-TP-002-0102'],
  ['DEMO042 Vignesh Kumar', 'Present 100% · 60% · FAIL', 'none in demo*'],
  ['DEMO043 Prakash Raj', 'Late, 85% attended (≥ 80%) · 90% · PASS', 'CERT-TP-002-0103'],
  ['DEMO044 Manoj Kumar', 'Present 100% · 50% · FAIL', 'none in demo*'],
  ['DEMO045 Divya Lakshmi', 'Absent → INCOMPLETE', '—'],
  ['DEMO046 Saravanan Murugan', 'Present 100% · 100% · PASS', 'CERT-TP-002-0104'],
  ['DEMO047 Karthikeyan Selvam', 'Excused (on leave) → INCOMPLETE', '—'],
], ['Cost', 'Trainer ₹10,800 + material ₹2,700 + food ₹2,700 + venue ₹1,800 = ₹18,000 ÷ 8', '₹2,250 each']);

const pages = [
  `<div class="eyebrow">HRMS · Learning & Development · 14 Nov 2026 · demo company (hrmsdemo)</div>
<h1>How training is planned, delivered and turned into skills</h1>${legend}
<div class="part">Part A — The training loop</div>
${sec('Chart 1 — From skill gap back to skill matrix', 'The full cycle. Each step has its own screen; the system writes the history and levels.', c1)}`,

  `<div class="part">Part B — Approvals and nominations</div>
${sec('Chart 2 — One approval engine for Learning', 'Training needs, yearly plans, nominations and external trainings all use the same steps.', c2)}
${sec('Chart 3 — Nominating someone for a session', 'Two checks run before a nomination is accepted.', c3)}`,

  `<div class="part">Part C — Delivering a session</div>
${sec('Chart 4 — Closing a session', 'What HR needs before a session can be closed, and what the system writes when it is.', c4)}`,

  `${sec('Chart 5 — From assessment to skill level', 'The only two ways a level goes up by itself. HR can also change a level by hand in the Skill Matrix.', c5)}
<h2>Rules in one place</h2><div class="intro">
<b>Policy in force</b> the newest active Learning policy (today: “Learning & Development Policy 2026” — 80% attendance, 3-day cut-off) ·
<b>Seats</b> nominations stop at the session’s maximum · <b>Completed</b> present or late and attendance ≥ the policy minimum ·
<b>Certificate</b> issued on closing when the program needs one; expiry = validity months · <b>Pass</b> score ≥ the assessment’s pass mark ·
<b>Level up</b> pass with “promote on pass”, or manager rating average ≥ 4 / 5 · <b>Budget</b> department budget first, else company-wide; over the approved amount is refused ·
<b>Requirement</b> the most specific match (department → designation → grade → job title) sets the required level.</div>`,

  `<h2>Worked example</h2><p class="sub">One real session from the demo data, attendee by attendee.</p>${fire}
<p class="sub">* Demo data gives certificates to passers only. If HR closed this session in the app today, Vignesh and Manoj would get one too (chart 4).</p>
${sec('Chart 6 — The other Learning processes', 'Side flows that feed the same history, levels and budgets.', c6)}`,

  `${sec('Chart 7 — The situations in the demo data', 'Real records, so every Learning screen has something to show.', c7)}`,

  `<div class="part">Part D — Reports</div>
${sec('Chart 8 — Where each report gets its numbers', 'Reports read the stored records — nothing is recalculated.', c8)}`,

  `<div class="part">Part E — Watch-outs</div>
<h2>Gaps found while tracing the module</h2>
${table(['Area', 'What happens today', 'Effect', 'Status'], [
    ['Policy', 'The newest active policy is used — its approval status and dates are ignored', 'A draft or future-dated policy takes over the moment it is saved as active', chip.warn('Decision')],
    ['Certificates', 'Issued on attendance alone when a session closes', 'An attendee who failed the assessment still gets a certificate', chip.warn('Decision')],
    ['Role requirements', 'A requirement with a Job Role only matches the employee’s job title', 'Demo employees have no job title, so role-only requirements never apply', chip.info('Data')],
    ['Training needs', 'Closed automatically only for competency gaps', 'A skill gap that closes leaves its need open', chip.info('By design?')],
    ['Expiry reminders', 'Sent for competency certificates', 'Training certificates (Fire Safety, POSH) get no reminder before expiry', chip.warn('Decision')],
    ['Unclosed sessions', 'History is written only when HR closes the session', 'Safety Induction (15 Oct) is still PENDING a month after its date — closing it is what writes history', chip.info('Action')],
    ['Documents', 'Records point to files on the server', 'The 10 demo documents have no file behind them — preview shows “not found”', chip.info('Demo data')],
    ['Reports', 'Learning reports read the tables above', 'Not yet traced in the reports audit', chip.info('To check')],
  ])}
<h2>Still open — needs a decision</h2><ul class="open">
<li>Should only an APPROVED policy, inside its dates, be the one in force?</li>
<li>Should a certificate need a pass in the assessment as well as attendance?</li>
<li>Should training certificates get the 30 / 7-day expiry reminder too?</li>
<li>Should closing a skill gap also resolve its training need?</li></ul>`,
];

await render({
  title: 'Learning guide',
  pages,
  outHtml: '/Users/sukimacbook01/CascadeProjects/HRMS/docs/LEARNING_GUIDE_2026-11-14.html',
  outPdf: '/Users/sukimacbook01/CascadeProjects/HRMS/docs/LEARNING_GUIDE_2026-11-14.pdf',
});
