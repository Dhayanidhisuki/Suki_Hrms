/**
 * Inner HTML (and plain-text part) for the automatic attendance mails. The
 * company's branding shell — logo, heading, footer — is added by
 * brandedMail() in src/lib/email/branding.ts, so these build only the body:
 * KPI tiles, the day / week tables and the lists. Email-safe markup only:
 * tables and inline styles, no classes, no flex/grid.
 */

import { esc } from '@/lib/email/layout';
import { fmtDate, fmtDay, fmtMinutes, totalsOf, type DayCell, type EmpInfo, type RangeReport, type Totals } from './report';

export interface MailBody {
  subject: string;
  heading: string;
  html: string;
  text: string;
}

const FONT = 'Arial,Helvetica,sans-serif';
const C = {
  ink: '#1f2937', muted: '#6b7280', line: '#e5e7eb', head: '#f3f4f6',
  green: '#15803d', red: '#b91c1c', blue: '#1d4ed8', amber: '#b45309', violet: '#6d28d9', orange: '#c2410c', gray: '#374151',
};
const PILL: Record<DayCell['category'], { bg: string; fg: string }> = {
  PRESENT: { bg: '#dcfce7', fg: '#166534' },
  ABSENT: { bg: '#fee2e2', fg: '#991b1b' },
  LEAVE: { bg: '#dbeafe', fg: '#1e40af' },
  MISPUNCH: { bg: '#fef3c7', fg: '#92400e' },
  WEEKLY_OFF: { bg: '#e5e7eb', fg: '#374151' },
  HOLIDAY: { bg: '#ede9fe', fg: '#5b21b6' },
  NOT_STARTED: { bg: '#e5e7eb', fg: '#374151' },
  FUTURE: { bg: '#ffffff', fg: '#9ca3af' },
};
/** Most rows a list in the mail body shows; the rest are in the Excel attachment. */
export const LIST_LIMIT = 40;

const pill = (cell: DayCell) =>
  cell.category === 'FUTURE'
    ? `<span style="color:${C.muted}">—</span>`
    : `<span style="display:inline-block;padding:2px 8px;border-radius:999px;background:${PILL[cell.category].bg};color:${PILL[cell.category].fg};font:bold 11px ${FONT}">${esc(cell.label)}</span>`;

function tiles(items: { label: string; value: string; color: string }[]): string {
  const w = Math.floor(100 / items.length);
  const tds = items
    .map(
      (i) => `<td width="${w}%" style="padding:4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.line};border-radius:8px"><tr><td align="center" style="padding:10px 4px">
<div style="font:bold 20px ${FONT};color:${i.color}">${esc(i.value)}</div>
<div style="font:bold 10px ${FONT};color:${C.muted};letter-spacing:.5px;text-transform:uppercase;margin-top:2px">${esc(i.label)}</div>
</td></tr></table></td>`,
    )
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px"><tr>${tds}</tr></table>`;
}

function section(title: string, color: string, body: string): string {
  return `<div style="font:bold 12px ${FONT};color:${color};letter-spacing:.4px;text-transform:uppercase;margin:16px 0 6px">${esc(title)}</div>${body}`;
}

function table(headers: string[], rows: string[][], emptyText = 'None'): string {
  const th = headers.map((h) => `<th align="left" style="padding:7px 8px;background:${C.head};font:bold 10px ${FONT};color:${C.muted};letter-spacing:.4px;text-transform:uppercase">${esc(h)}</th>`).join('');
  const body = rows.length
    ? rows.map((r) => `<tr>${r.map((c) => `<td style="padding:7px 8px;border-top:1px solid ${C.line};font:12px ${FONT};color:${C.ink}">${c}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${headers.length}" align="center" style="padding:10px;border-top:1px solid ${C.line};font:12px ${FONT};color:${C.muted}">${esc(emptyText)}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${C.line};border-radius:8px;border-collapse:separate">${`<tr>${th}</tr>`}${body}</table>`;
}

function darkBand(title: string, items: { label: string; value: string; color: string }[]): string {
  const tds = items
    .map((i) => `<td align="center" style="padding:6px 2px"><div style="font:bold 16px ${FONT};color:${i.color}">${esc(i.value)}</div><div style="font:10px ${FONT};color:#9ca3af;text-transform:uppercase;letter-spacing:.4px">${esc(i.label)}</div></td>`)
    .join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;border-radius:10px;margin:18px 0 6px"><tr><td style="padding:12px 14px">
<div style="font:bold 11px ${FONT};color:#cbd5e1;margin-bottom:6px">${esc(title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${tds}</tr></table></td></tr></table>`;
}

const note = (html: string) => `<p style="margin:14px 0 0;padding:9px 12px;background:#fef3c7;border-radius:8px;font:12px ${FONT};color:#78350f">${html}</p>`;
const intro = (html: string) => `<p style="margin:0 0 14px;font:13px ${FONT};color:${C.ink}">${html}</p>`;
const v = (s: string | null) => (s ? esc(s) : `<span style="color:${C.muted}">—</span>`);
const missing = `<span style="color:${C.red};font-weight:bold">missing</span>`;
const statusText = (s: string | null) =>
  s ? ({ approved: 'Approved', rejected: 'Rejected', pending: 'Pending', pending_manager: 'Pending manager', pending_hr: 'Pending HR' } as Record<string, string>)[s] ?? s : '—';

/* ───────────────────────── Employee — daily ───────────────────────── */

export function employeeDailyMail(emp: EmpInfo, day: DayCell, month: Totals, sentAt: string): MailBody {
  const date = fmtDate(day.date);
  const inT = day.inTime ?? (day.category === 'MISPUNCH' ? 'missing' : '—');
  const outT = day.outTime ?? (day.category === 'MISPUNCH' ? 'missing' : '—');
  let html = intro(`Dear ${esc(emp.name)}, here is your attendance for <b>${esc(date)}</b> (Emp ID ${esc(emp.code)}${emp.department ? ` · ${esc(emp.department)}` : ''}).`);
  html += tiles([
    { label: 'Punch in', value: inT, color: day.inTime ? C.blue : C.red },
    { label: 'Punch out', value: outT, color: day.outTime ? C.blue : C.red },
    { label: 'Worked', value: fmtMinutes(day.workedMinutes), color: C.green },
    { label: 'OT payable', value: fmtMinutes(day.otPayableMinutes), color: C.violet },
    { label: 'LOM', value: fmtMinutes(day.lomMinutes), color: C.orange },
  ]);
  html += section('Day status', C.gray, table(
    ['Status', 'Shift', 'Late in', 'Early out', 'OT status', 'LOM status'],
    [[pill(day), v(day.shift), fmtMinutes(day.lateMinutes), fmtMinutes(day.earlyOutMinutes), esc(day.otPayableMinutes ? statusText(day.otStatus) : '—'), esc(day.lomMinutes ? statusText(day.lomStatus) : '—')]],
  ));
  if (day.category === 'MISPUNCH' || day.category === 'ABSENT') {
    html += note('Something not right? Raise a mispunch, permission or leave request in Self Service before the month is closed.');
  }
  html += darkBand('This month so far', [
    { label: 'Present', value: String(month.present), color: '#6ee7b7' },
    { label: 'Absent', value: String(month.absent), color: '#fca5a5' },
    { label: 'Leave', value: String(month.leave), color: '#93c5fd' },
    { label: 'Mispunch', value: String(month.mispunch), color: '#fcd34d' },
    { label: 'OT payable', value: fmtMinutes(month.otPayableMinutes), color: '#c4b5fd' },
    { label: 'LOM', value: fmtMinutes(month.lomMinutes), color: '#fdba74' },
  ]);
  html += `<p style="margin:12px 0 0;font:11px ${FONT};color:${C.muted};text-align:center">Automated report · figures up to ${esc(sentAt)} · please don't reply to this mail</p>`;

  const text = [
    `Dear ${emp.name}, your attendance for ${date}:`,
    `Status: ${day.label}`,
    `Punch in: ${inT}   Punch out: ${outT}`,
    `Worked: ${fmtMinutes(day.workedMinutes)}   OT payable: ${fmtMinutes(day.otPayableMinutes)}   LOM: ${fmtMinutes(day.lomMinutes)}`,
    `Late in: ${fmtMinutes(day.lateMinutes)}   Early out: ${fmtMinutes(day.earlyOutMinutes)}`,
    '',
    `This month: present ${month.present}, absent ${month.absent}, leave ${month.leave}, mispunch ${month.mispunch}, OT ${fmtMinutes(month.otPayableMinutes)}, LOM ${fmtMinutes(month.lomMinutes)}`,
  ].join('\n');
  return { subject: `Your attendance — ${date} · ${day.label}`, heading: 'Your attendance today', html, text };
}

/* ───────────────────────── HR / Admin — daily ───────────────────────── */

export function hrDailyMail(report: RangeReport, companyName: string, sentAt: string, attached: boolean): MailBody {
  const iso = report.dates[0];
  const date = fmtDate(iso);
  const day = (id: number) => report.cells.get(id)![0];
  const by = (cat: DayCell['category']) => report.employees.filter((e) => day(e.id).category === cat);
  const present = by('PRESENT'), absent = by('ABSENT'), leave = by('LEAVE'), mispunch = by('MISPUNCH'), notStarted = by('NOT_STARTED');
  const off = by('WEEKLY_OFF').length + by('HOLIDAY').length;

  const more = (n: number) => (n > LIST_LIMIT ? [[`<span style="color:${C.muted}">+ ${n - LIST_LIMIT} more${attached ? ' — see the Excel attachment' : ''}</span>`, '', '', '', '']] : []);
  const head = (list: EmpInfo[]) => list.slice(0, LIST_LIMIT);

  let html = intro(`Attendance for <b>${esc(companyName)}</b> on <b>${esc(date)}</b>, as of ${esc(sentAt)}.`);
  html += tiles([
    { label: 'Headcount', value: String(report.employees.length), color: C.gray },
    { label: 'Present', value: String(present.length), color: C.green },
    { label: 'Absent', value: String(absent.length), color: C.red },
    { label: 'On leave', value: String(leave.length), color: C.blue },
    { label: 'Mispunch', value: String(mispunch.length), color: C.amber },
  ]);
  if (off || notStarted.length) {
    html += `<p style="margin:-6px 0 8px;font:11px ${FONT};color:${C.muted}">${[off ? `${off} on weekly off / holiday` : '', notStarted.length ? `${notStarted.length} whose shift hasn't started yet` : ''].filter(Boolean).join(' · ')} — not counted as absent.</p>`;
  }
  html += section(`Absent (${absent.length}) — no punch, no approved leave`, C.red, table(
    ['Emp ID', 'Name', 'Department', 'Shift', 'Manager'],
    [...head(absent).map((e) => [esc(e.code), esc(e.name), v(e.department), v(day(e.id).shift), v(e.managerName)]), ...more(absent.length)],
    'Nobody absent',
  ));
  html += section(`Mispunch (${mispunch.length}) — in or out punch missing`, C.amber, table(
    ['Emp ID', 'Name', 'Department', 'In', 'Out'],
    [...head(mispunch).map((e) => [esc(e.code), esc(e.name), v(e.department), day(e.id).inTime ? esc(day(e.id).inTime!) : missing, day(e.id).outTime ? esc(day(e.id).outTime!) : missing]), ...more(mispunch.length)],
    'No mispunches',
  ));
  html += section(`On leave (${leave.length}) — approved leave`, C.blue, table(
    ['Emp ID', 'Name', 'Department', 'Leave type', 'Manager'],
    [...head(leave).map((e) => [esc(e.code), esc(e.name), v(e.department), esc(day(e.id).label), v(e.managerName)]), ...more(leave.length)],
    'Nobody on leave',
  ));
  html += `<p style="margin:14px 0 0;font:11px ${FONT};color:${C.muted};text-align:center">${attached ? 'Full lists attached as Excel · ' : ''}Open HRMS → Workforce → Daily Attendance for details · automated report</p>`;

  const lines = (title: string, list: EmpInfo[]) => [`${title} (${list.length})`, ...list.slice(0, LIST_LIMIT).map((e) => `  ${e.code}  ${e.name}${e.department ? ` — ${e.department}` : ''}`)];
  const text = [
    `Attendance for ${companyName} on ${date} (as of ${sentAt})`,
    `Headcount ${report.employees.length} · Present ${present.length} · Absent ${absent.length} · Leave ${leave.length} · Mispunch ${mispunch.length}`,
    '',
    ...lines('Absent', absent), '',
    ...lines('Mispunch', mispunch), '',
    ...lines('On leave', leave),
  ].join('\n');
  return {
    subject: `Attendance ${date} — ${present.length} present, ${absent.length} absent, ${leave.length} leave, ${mispunch.length} mispunch`,
    heading: 'Daily attendance summary',
    html,
    text,
  };
}

/* ───────────────────────── Employee — weekly ───────────────────────── */

export function employeeWeeklyMail(emp: EmpInfo, days: DayCell[], from: string, to: string): MailBody {
  const t = totalsOf(days);
  const range = `${fmtDate(from)} – ${fmtDate(to)}`;
  let html = intro(`Dear ${esc(emp.name)}, here is your attendance for the week <b>${esc(range)}</b>.`);
  html += tiles([
    { label: 'Present', value: String(t.present), color: C.green },
    { label: 'Absent', value: String(t.absent), color: C.red },
    { label: 'Leave', value: String(t.leave), color: C.blue },
    { label: 'Mispunch', value: String(t.mispunch), color: C.amber },
    { label: 'OT payable', value: fmtMinutes(t.otPayableMinutes), color: C.violet },
    { label: 'LOM', value: fmtMinutes(t.lomMinutes), color: C.orange },
  ]);
  html += section('Day by day', C.blue, table(
    ['Day', 'Status', 'In', 'Out', 'Worked', 'OT', 'LOM'],
    days.map((d) => {
      const blank = d.category === 'FUTURE';
      return [
        esc(fmtDay(d.date)), pill(d),
        d.inTime ? esc(d.inTime) : d.category === 'MISPUNCH' ? missing : v(null),
        d.outTime ? esc(d.outTime) : d.category === 'MISPUNCH' ? missing : v(null),
        blank ? v(null) : fmtMinutes(d.workedMinutes), blank ? v(null) : fmtMinutes(d.otPayableMinutes), blank ? v(null) : fmtMinutes(d.lomMinutes),
      ];
    }),
  ));
  if (t.mispunch || t.absent) html += note('Something not right? Raise a mispunch, permission or leave request in Self Service before the month is closed.');
  html += `<p style="margin:12px 0 0;font:11px ${FONT};color:${C.muted};text-align:center">Automated report · please don't reply to this mail</p>`;
  const text = [
    `Dear ${emp.name}, your attendance for ${range}:`,
    `Present ${t.present} · Absent ${t.absent} · Leave ${t.leave} · Mispunch ${t.mispunch} · OT ${fmtMinutes(t.otPayableMinutes)} · LOM ${fmtMinutes(t.lomMinutes)}`,
    '',
    ...days.map((d) => `${fmtDay(d.date)}: ${d.label || '—'}  in ${d.inTime ?? '—'}  out ${d.outTime ?? '—'}  worked ${fmtMinutes(d.workedMinutes)}  OT ${fmtMinutes(d.otPayableMinutes)}  LOM ${fmtMinutes(d.lomMinutes)}`),
  ].join('\n');
  return { subject: `Your attendance this week — ${range}`, heading: 'Your week', html, text };
}

/* ─────────────────── HR / Admin / Manager — weekly ─────────────────── */

export function hrWeeklyMail(report: RangeReport, scopeLabel: string, attached: boolean): MailBody {
  const range = `${fmtDate(report.from)} – ${fmtDate(report.to)}`;
  const all = report.employees.flatMap((e) => report.cells.get(e.id) ?? []);
  const t = totalsOf(all);
  const working = t.present + t.absent + t.leave + t.mispunch;
  const pct = working ? `${((t.present / working) * 100).toFixed(1)}%` : '—';

  let html = intro(`Weekly attendance for <b>${esc(scopeLabel)}</b>, <b>${esc(range)}</b>.`);
  html += tiles([
    { label: 'Headcount', value: String(report.employees.length), color: C.gray },
    { label: 'Attendance', value: pct, color: C.green },
    { label: 'Absent days', value: String(t.absent), color: C.red },
    { label: 'Leave days', value: String(t.leave), color: C.blue },
    { label: 'Mispunch', value: String(t.mispunch), color: C.amber },
    { label: 'OT payable', value: fmtMinutes(t.otPayableMinutes), color: C.violet },
  ]);

  const dayRows = report.dates
    .map((iso, idx) => ({ iso, idx }))
    .filter(({ iso }) => iso <= report.today)
    .map(({ iso, idx }) => {
      const dt = totalsOf(report.employees.map((e) => report.cells.get(e.id)![idx]));
      return [esc(fmtDay(iso)), String(dt.present), String(dt.absent), String(dt.leave), String(dt.mispunch), String(dt.weeklyOff + dt.holiday)];
    });
  html += section('Day-wise', C.gray, table(['Day', 'Present', 'Absent', 'Leave', 'Mispunch', 'Off / holiday'], dayRows));

  const flagged = report.employees
    .map((e) => ({ e, t: totalsOf(report.cells.get(e.id) ?? []) }))
    .filter((x) => x.t.absent >= 2 || x.t.mispunch >= 1)
    .sort((a, b) => b.t.absent - a.t.absent || b.t.mispunch - a.t.mispunch);
  html += section(`Needs attention (${flagged.length}) — absent 2+ days or a mispunch`, C.red, table(
    ['Emp ID', 'Name', 'Department', 'Absent', 'Mispunch'],
    [
      ...flagged.slice(0, LIST_LIMIT).map(({ e, t: et }) => [esc(e.code), esc(e.name), v(e.department), String(et.absent), String(et.mispunch)]),
      ...(flagged.length > LIST_LIMIT ? [[`<span style="color:${C.muted}">+ ${flagged.length - LIST_LIMIT} more${attached ? ' — see the Excel attachment' : ''}</span>`, '', '', '', '']] : []),
    ],
    'Nobody to follow up',
  ));

  const depts = new Map<string, DayCell[]>();
  for (const e of report.employees) {
    const k = e.department ?? 'No department';
    depts.set(k, [...(depts.get(k) ?? []), ...(report.cells.get(e.id) ?? [])]);
  }
  const deptRows = [...depts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, cells]) => {
      const dt = totalsOf(cells);
      const w = dt.present + dt.absent + dt.leave + dt.mispunch;
      return [esc(name), w ? `${((dt.present / w) * 100).toFixed(1)}%` : '—', String(dt.absent), fmtMinutes(dt.otPayableMinutes), fmtMinutes(dt.lomMinutes)];
    });
  html += section('Department-wise', C.gray, table(['Department', 'Attendance', 'Absent days', 'OT payable', 'LOM'], deptRows));
  html += `<p style="margin:14px 0 0;font:11px ${FONT};color:${C.muted};text-align:center">${attached ? 'Full week attached as Excel · ' : ''}automated report · please don't reply</p>`;

  const text = [
    `Weekly attendance for ${scopeLabel}, ${range}`,
    `Headcount ${report.employees.length} · Attendance ${pct} · Absent days ${t.absent} · Leave days ${t.leave} · Mispunch ${t.mispunch} · OT ${fmtMinutes(t.otPayableMinutes)}`,
    '',
    'Needs attention:',
    ...flagged.slice(0, LIST_LIMIT).map(({ e, t: et }) => `  ${e.code}  ${e.name} — absent ${et.absent}, mispunch ${et.mispunch}`),
  ].join('\n');
  return { subject: `Weekly attendance — ${scopeLabel} — ${range}`, heading: 'Weekly attendance summary', html, text };
}
