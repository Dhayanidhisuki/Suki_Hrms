/**
 * Muster Report (Reports > Attendance, 2026-11-19) — the month as a muster
 * roll: employee names down the side, dates across the top, one letter per
 * day (P present, A absent, ½ half day, L leave, OD on duty, WO weekly off,
 * HO holiday, LOP, MP missing punch), totals per employee and a present count
 * per day. Read-only.
 *
 * Data: the same GET /api/workforce/attendance/monthly the Monthly Attendance
 * grid reads, classified by the same rules (src/lib/attendanceGrid.ts), so the
 * two never disagree. Excel and PDF are built in the browser with the company
 * letterhead and signature lines; they hold the rows shown after filtering.
 */

'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, EmptyState, PageHeader, PreviewButton, SectionCard, Spinner, toneColors, useToast, type BadgeTone } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';
import { useTableFilters } from '@/hooks/useTableFilters';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { orgFilterDefs } from '@/components/payroll/orgFilterDefs';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { saveBlob } from '@/lib/downloadUrl';
import {
  CODE_STYLE,
  attendanceGridFileName,
  attendanceGridPdfBlob,
  attendanceGridXlsxBlob,
  cellBucket,
  monthTitle,
  musterCode,
  type AttendanceGridSheet,
  type GridDay,
} from '@/lib/attendanceGrid';
import { cycleDates, cycleLabel, salaryCycle, type CycleRule } from '@/lib/salaryCycle';

interface EmployeeMonth {
  employeeId: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  department?: string | null;
  designation?: string | null;
  weeklyOffDates?: string[];
  days: GridDay[];
}

interface MusterRow {
  emp: EmployeeMonth;
  codes: string[];
  t: { present: number; absent: number; lop: number; mp: number; leave: number; od: number; wo: number; ho: number };
}

const LEGEND = ['P', 'A', '½', 'L', 'OD', 'WO', 'HO', 'LOP', 'MP'];
const TOTALS: { key: keyof MusterRow['t']; label: string; title: string }[] = [
  { key: 'present', label: 'Present', title: 'Present + on duty + half of each half day' },
  { key: 'absent', label: 'A', title: 'Absent' },
  { key: 'lop', label: 'LOP', title: 'Loss of pay' },
  { key: 'mp', label: 'MP', title: 'Missing punch' },
  { key: 'leave', label: 'L', title: 'Leave' },
  { key: 'od', label: 'OD', title: 'On duty' },
  { key: 'wo', label: 'WO', title: 'Weekly off' },
  { key: 'ho', label: 'HO', title: 'Holiday' },
];

/** Screen colour per code — the app's status tones, so it follows light / dark. */
const CODE_TONE: Record<string, BadgeTone | null> = {
  P: 'success', '½': 'warning', A: 'danger', LOP: 'danger', MP: 'danger', L: 'accent', OD: 'info', WO: null, HO: 'info',
};

const EMP_W = 220;
const DAY_W = 34;
const TOT_W = 52;

function todayParts() {
  const d = new Date();
  return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
}

export default function MusterReportPage() {
  const toast = useToast();
  const [year, setYear] = usePersistedState('year', new Date().getFullYear());
  const [month, setMonth] = usePersistedState('month', new Date().getMonth() + 1);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<EmployeeMonth[]>([]);
  const [holidays, setHolidays] = useState<Set<string>>(new Set());
  /** "Salary cycle ends on day" from Masters > Payroll Workflow Config; null = calendar month. */
  const [cycleRule, setCycleRule] = useState<CycleRule | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'' | 'xlsx' | 'pdf'>('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/workforce/attendance/monthly?year=${year}&month=${month}&cycle=1`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not load attendance');
      setCycleRule(json.cycleRule ?? null);
      setData(json.data ?? []);
      setHolidays(new Set<string>(json.holidays ?? []));
    } catch (err) {
      setData([]);
      toast.error(err instanceof Error ? err.message : 'Could not load attendance');
    } finally {
      setLoading(false);
    }
  }, [year, month, toast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const cycle = useMemo(() => salaryCycle(year, month, cycleRule), [year, month, cycleRule]);
  /** The month's dates in column order; a "day" below is a 1-based position in this list. */
  const dates = useMemo(() => cycleDates(cycle), [cycle]);
  const n = cycle.days;
  const isCalendarMonth = dates[0].endsWith('-01') && dates[n - 1].slice(0, 7) === dates[0].slice(0, 7);
  const dayList = useMemo(() => Array.from({ length: n }, (_, i) => i + 1), [n]);
  const today = todayParts();
  const isFuture = year > today.y || (year === today.y && month > today.m);
  const atLatest = year === today.y && month === today.m;
  const goMonth = (delta: number) => {
    const d = new Date(year, month - 1 + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth() + 1);
  };

  const rows = useMemo<MusterRow[]>(() => {
    return data.map((emp) => {
      const byDay = new Map<number, GridDay>();
      for (const d of emp.days) byDay.set(dates.indexOf(d.date.slice(0, 10)) + 1, d);
      const t = { present: 0, absent: 0, lop: 0, mp: 0, leave: 0, od: 0, wo: 0, ho: 0 };
      const codes = dayList.map((d) => {
        const iso = dates[d - 1];
        const rec = byDay.get(d);
        const weeklyOff = emp.weeklyOffDates ? emp.weeklyOffDates.includes(iso) : new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;
        const code = musterCode(rec, cellBucket(rec, { holiday: holidays.has(iso), weeklyOff }));
        if (code === 'P') t.present += 1;
        else if (code === 'OD') { t.present += 1; t.od += 1; }
        else if (code === '½') t.present += 0.5;
        else if (code === 'A') t.absent += 1;
        else if (code === 'LOP') t.lop += 1;
        else if (code === 'MP') t.mp += 1;
        else if (code === 'L') t.leave += 1;
        else if (code === 'WO') t.wo += 1;
        else if (code === 'HO') t.ho += 1;
        return code;
      });
      return { emp, codes, t };
    });
  }, [data, dayList, holidays, dates]);

  const dir = useEmployeeDirectory();
  const filterDefs = useMemo(
    () => orgFilterDefs<MusterRow>(dir, (r) => dir.byId.get(r.emp.employeeId), ['unit', 'department', 'designation', 'employeeType']),
    [dir],
  );
  const searched = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(({ emp }) => `${emp.employeeCode} ${emp.oldEmployeeCode ?? ''} ${emp.name}`.toLowerCase().includes(q));
  }, [rows, search]);
  const f = useTableFilters(searched, filterDefs);
  const shown = f.filtered;

  const perDay = useMemo(
    () => dayList.map((_, i) => shown.reduce((a, r) => a + (r.codes[i] === 'P' || r.codes[i] === 'OD' ? 1 : r.codes[i] === '½' ? 0.5 : 0), 0)),
    [shown, dayList],
  );

  const label = monthTitle(year, month);
  const sheet = (): AttendanceGridSheet => ({
    title: `Muster Report — ${label}`,
    filters: [...(search.trim() ? [{ label: 'Search', value: search.trim() }] : []), ...f.active],
    year,
    month,
    dates,
    subtitle: isCalendarMonth ? undefined : cycleLabel(cycle),
    lead: [{ header: '#', width: 5 }, { header: EMP_ID_LABEL, width: 11 }, { header: 'Name', width: 24 }, { header: 'Department', width: 16 }],
    tail: TOTALS.map((c) => ({ header: c.label, width: c.key === 'present' ? 8.5 : 6 })),
    rows: shown.map((r, i) => ({
      lead: [i + 1, empId(r.emp), r.emp.name, r.emp.department ?? ''],
      days: r.codes,
      tail: TOTALS.map((c) => r.t[c.key]),
    })),
    dayTotals: { label: 'Total present', values: perDay },
    legend: LEGEND,
  });

  const save = async (kind: 'xlsx' | 'pdf') => {
    if (!shown.length) {
      toast.error('There is nothing to export for this selection.');
      return;
    }
    setBusy(kind);
    try {
      const s = sheet();
      const blob = kind === 'xlsx' ? await attendanceGridXlsxBlob(s) : await attendanceGridPdfBlob(s);
      saveBlob(blob, attendanceGridFileName(s, kind));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Export failed');
    } finally {
      setBusy('');
    }
  };

  const th: CSSProperties = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' };
  const stickyEmp: CSSProperties = { position: 'sticky', left: 0, zIndex: 1, minWidth: EMP_W, maxWidth: EMP_W, boxShadow: '8px 0 10px -8px rgba(0,0,0,.18)' };

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Attendance Reports"
        title="Muster Report"
        description="The month as a muster roll — one letter per employee per day, with totals."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Month" className="flex items-center overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
              <button type="button" aria-label="Previous month" onClick={() => goMonth(-1)} className="px-2.5 py-2 transition-colors hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-secondary)' }}>
                <ChevronLeft size={16} />
              </button>
              <span className="min-w-[150px] border-x px-3 py-1.5 text-center text-sm font-medium" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                {label}
                {!isCalendarMonth && <span className="block text-xs font-normal" style={{ color: 'var(--text-secondary)' }}>{cycleLabel(cycle)} · {n} days</span>}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => goMonth(1)}
                disabled={atLatest || isFuture}
                className="px-2.5 py-2 transition-colors hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent"
                style={{ color: 'var(--text-secondary)' }}
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <PreviewButton size="md" disabled={!shown.length} source={() => attendanceGridPdfBlob(sheet())} title={`Muster Report — ${label}`} fileName={`Muster Report - ${label}.pdf`} />
            <Button loading={busy === 'pdf'} disabled={loading || !shown.length} onClick={() => void save('pdf')}>
              PDF
            </Button>
            <Button variant="primary" loading={busy === 'xlsx'} disabled={loading || !shown.length} onClick={() => void save('xlsx')}>
              Export Excel
            </Button>
          </div>
        }
      />

      <SectionCard flush title="Muster roll" count={shown.length}>
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Search name or ${EMP_ID_LABEL}`}
            aria-label="Search employees"
            className="h-9 w-56 rounded-lg border px-3 text-sm focus:outline-none"
            style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}
          />
          {f.controls}
          <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
            {LEGEND.map((c) => (
              <span key={c}>
                <b style={{ color: CODE_TONE[c] ? toneColors(CODE_TONE[c]!).fg : 'var(--text-muted)' }}>{c}</b> {CODE_STYLE[c].label}
              </span>
            ))}
          </span>
        </div>

        {loading ? (
          <div className="flex justify-center p-10"><Spinner /></div>
        ) : !shown.length ? (
          <EmptyState title={rows.length ? 'No employees match these filters' : 'No attendance for this month'} description={rows.length ? 'Clear the search or filters to see everyone.' : 'Pick another month, or sync attendance first.'} />
        ) : (
          <div className="overflow-x-auto">
            <table className="border-separate border-spacing-0 text-[12px]" style={{ minWidth: EMP_W + n * DAY_W + TOTALS.length * TOT_W }}>
              <thead>
                <tr>
                  <th className="border-b border-r px-3 py-2 text-left font-semibold" style={{ ...th, ...stickyEmp, zIndex: 2 }}>Employee</th>
                  {dayList.map((d) => {
                    const wd = new Date(`${dates[d - 1]}T00:00:00Z`).getUTCDay();
                    return (
                      <th key={d} className="border-b border-r py-1 text-center font-semibold" style={{ ...th, minWidth: DAY_W, width: DAY_W }}>
                        <span className="block" style={{ color: 'var(--text-primary)' }}>{Number(dates[d - 1].slice(8, 10))}</span>
                        <span className="block text-[10px] font-normal" style={{ color: wd === 0 ? 'var(--color-danger)' : 'var(--text-muted)' }}>{'SMTWTFS'[wd]}</span>
                      </th>
                    );
                  })}
                  {TOTALS.map((c) => (
                    <th key={c.key} title={c.title} className="border-b border-r px-1 py-2 text-center font-semibold" style={{ ...th, minWidth: TOT_W }}>{c.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.emp.employeeId}>
                    <td className="border-b border-r px-3 py-1.5" style={{ ...stickyEmp, borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                      <span className="block truncate font-medium" style={{ color: 'var(--text-primary)' }}>{r.emp.name}</span>
                      <span className="block truncate text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        {empId(r.emp)}{r.emp.department ? ` · ${r.emp.department}` : ''}
                      </span>
                    </td>
                    {r.codes.map((c, i) => {
                      const tone = CODE_TONE[c];
                      const bad = c === 'A' || c === 'LOP' || c === 'MP';
                      return (
                        <td
                          key={i}
                          title={c ? `${dates[i]}: ${CODE_STYLE[c]?.label ?? c}` : undefined}
                          className="border-b border-r text-center tabular-nums"
                          style={{
                            borderColor: 'var(--border-main)',
                            color: tone ? toneColors(tone).fg : 'var(--text-muted)',
                            backgroundColor: bad ? toneColors('danger').bg : undefined,
                            fontWeight: bad ? 700 : c === 'WO' || c === 'HO' ? 400 : 600,
                          }}
                        >
                          {c}
                        </td>
                      );
                    })}
                    {TOTALS.map((c) => (
                      <td key={c.key} className="border-b border-r px-1 text-center tabular-nums" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)', fontWeight: c.key === 'present' ? 600 : 400 }}>
                        {r.t[c.key]}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr>
                  <td className="border-r px-3 py-2 text-left font-semibold" style={{ ...th, ...stickyEmp }}>Total present</td>
                  {perDay.map((v, i) => (
                    <td key={i} className="border-r text-center font-semibold tabular-nums" style={th}>{v || ''}</td>
                  ))}
                  {TOTALS.map((c) => (
                    <td key={c.key} className="border-r" style={th} />
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
