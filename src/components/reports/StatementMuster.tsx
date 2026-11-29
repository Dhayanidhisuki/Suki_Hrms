/**
 * Attendance Statement, muster form (2026-11-29): dates across the top, one
 * block of lines per employee (Status, In, Out, Hrs, Late, Early, OT …) and
 * the statement's totals after the days. The employee and line-name columns
 * stay in place while the days scroll sideways. Read-only.
 *
 * Values and letters come from src/lib/attendanceStatementMuster.ts, which the
 * Excel file uses too.
 */

'use client';

import { Fragment, type CSSProperties } from 'react';
import { StatusBadge, toneColors, type BadgeTone } from '@/components/ui';
import { empId } from '@/lib/employeeId';
import {
  STATEMENT_CODE_STYLE,
  STATEMENT_TOTALS,
  dayNote,
  lineValue,
  shownLines,
  weekdayOf,
  type StatementLineKey,
  type StatementRow,
} from '@/lib/attendanceStatementMuster';

/** Screen colour per letter — the app's status tones, so it follows light / dark. */
export const STATEMENT_CODE_TONE: Record<string, BadgeTone | null> = {
  P: 'success', '½': 'warning', PR: 'warning', A: 'danger', LOP: 'danger', MP: 'danger', L: 'accent', OD: 'info', WO: null, HO: 'info',
};

const EMP_W = 210;
const LINE_W = 54;
const DAY_W = 46;
const TOT_W = 58;

interface Props {
  rows: StatementRow[];
  /** The day columns, "YYYY-MM-DD". */
  dates: string[];
  /** Optional lines switched on; Status always shows. */
  lines: readonly StatementLineKey[];
}

export default function StatementMuster({ rows, dates, lines }: Props) {
  const shown = shownLines(lines);
  const span = shown.length;
  const border = 'var(--border-main)';
  const th: CSSProperties = { borderColor: border, backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' };
  const stickyEmp: CSSProperties = { position: 'sticky', left: 0, zIndex: 1, minWidth: EMP_W, maxWidth: EMP_W };
  const stickyLine: CSSProperties = { position: 'sticky', left: EMP_W, zIndex: 1, minWidth: LINE_W, maxWidth: LINE_W, boxShadow: '8px 0 10px -8px rgba(0,0,0,.18)' };
  /** A stronger line where one employee's block ends and the next begins. */
  const blockTop = '2px solid var(--border-main)';

  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-0 text-[12px]" style={{ minWidth: EMP_W + LINE_W + dates.length * DAY_W + STATEMENT_TOTALS.length * TOT_W }}>
        <thead>
          <tr>
            <th className="border-b border-r px-3 py-2 text-left font-semibold" style={{ ...th, ...stickyEmp, zIndex: 2 }}>Employee</th>
            <th className="border-b border-r px-2 py-2 text-left font-semibold" style={{ ...th, ...stickyLine, zIndex: 2 }}>Line</th>
            {dates.map((iso) => {
              const wd = weekdayOf(iso);
              return (
                <th key={iso} title={iso} className="border-b border-r py-1 text-center font-semibold" style={{ ...th, minWidth: DAY_W, width: DAY_W }}>
                  <span className="block" style={{ color: 'var(--text-primary)' }}>{Number(iso.slice(8, 10))}</span>
                  <span className="block text-[10px] font-normal" style={{ color: wd === 0 ? 'var(--color-danger)' : 'var(--text-muted)' }}>{'SMTWTFS'[wd]}</span>
                </th>
              );
            })}
            {STATEMENT_TOTALS.map((t) => (
              <th key={t.key} className="border-b border-r px-1 py-2 text-center font-semibold" style={{ ...th, minWidth: TOT_W }}>{t.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => {
            const byDate = new Map(r.dailyBreakdown.map((d) => [d.date, d]));
            const days = dates.map((iso) => byDate.get(iso));
            const top = ri > 0 ? blockTop : undefined;
            return (
              <Fragment key={r.id}>
                {shown.map((line, li) => {
                  const first = li === 0;
                  const rowTop = first ? top : undefined;
                  return (
                    <tr key={line.key}>
                      {first && (
                        <td rowSpan={span} className="border-b border-r px-3 py-1.5 align-top" style={{ ...stickyEmp, borderColor: border, borderTop: rowTop, backgroundColor: 'var(--bg-card)' }}>
                          <span className="block truncate font-medium" style={{ color: 'var(--text-primary)' }} title={r.employeeName}>{r.employeeName}</span>
                          <span className="block truncate text-[11px]" style={{ color: 'var(--text-secondary)' }} title={r.department}>
                            {empId(r)}{r.department && r.department !== '—' ? ` · ${r.department}` : ''}
                          </span>
                          {r.summary && (
                            <span className="mt-1 block">
                              <StatusBadge tone={r.summary.status === 'FINALIZED' ? 'success' : r.summary.status === 'FROZEN' ? 'danger' : 'warning'} dot>
                                {r.summary.status}
                              </StatusBadge>
                            </span>
                          )}
                        </td>
                      )}
                      <td title={line.title} className="border-b border-r px-2 py-1 text-left text-[11px]" style={{ ...stickyLine, borderColor: border, borderTop: rowTop, backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)', fontWeight: first ? 600 : 400 }}>
                        {line.label}
                      </td>
                      {days.map((d, i) => {
                        const v = lineValue(d, line.key);
                        const off = d?.status === 'WeeklyOff' || d?.status === 'Holiday';
                        const style: CSSProperties = { borderColor: border, borderTop: rowTop, backgroundColor: off ? 'var(--bg-subtle)' : undefined, color: 'var(--text-primary)' };
                        if (line.key === 'status') {
                          const code = String(v);
                          const tone = STATEMENT_CODE_TONE[code];
                          const bad = code === 'A' || code === 'LOP' || code === 'MP';
                          style.color = tone ? toneColors(tone).fg : 'var(--text-muted)';
                          style.fontWeight = bad ? 700 : code === 'WO' || code === 'HO' ? 400 : 600;
                          if (bad) style.backgroundColor = toneColors('danger').bg;
                        } else if (line.key === 'late' || line.key === 'early') {
                          style.color = toneColors('danger').fg;
                        } else if (line.key === 'ot') {
                          style.color = toneColors('success').fg;
                        } else if (line.key === 'shift') {
                          style.color = 'var(--text-secondary)';
                        }
                        return (
                          <td key={dates[i]} title={d ? dayNote(d) : undefined} className="border-b border-r py-1 text-center tabular-nums" style={style}>
                            {line.key === 'hrs' && typeof v === 'number' ? v.toFixed(2) : v}
                          </td>
                        );
                      })}
                      {first && STATEMENT_TOTALS.map((t) => {
                        const n = t.get(r);
                        return (
                          <td
                            key={t.key}
                            rowSpan={span}
                            className="border-b border-r px-1 text-center align-middle text-[13px] tabular-nums"
                            style={{
                              borderColor: border,
                              borderTop: rowTop,
                              color: t.tone === 'good' ? toneColors('success').fg : t.tone === 'bad' && n > 0 ? toneColors('danger').fg : 'var(--text-primary)',
                              fontWeight: t.tone === 'good' ? 600 : 400,
                            }}
                          >
                            {n}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** The letters explained, for the bar above the grid. */
export function StatementLegend({ codes }: { codes: string[] }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
      {codes.map((c) => (
        <span key={c}>
          <b style={{ color: STATEMENT_CODE_TONE[c] ? toneColors(STATEMENT_CODE_TONE[c]!).fg : 'var(--text-muted)' }}>{c}</b> {STATEMENT_CODE_STYLE[c]?.label ?? c}
        </span>
      ))}
    </span>
  );
}
