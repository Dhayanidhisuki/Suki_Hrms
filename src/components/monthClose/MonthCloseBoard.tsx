/**
 * Month Close — where a salary month is, desk by desk (the desks and rules come
 * from Masters > Payroll Settings > Month Close). Summary and track on top, the
 * selected unit with its checklist and hand-over buttons, every unit, history.
 * Moving it is always by hand; the desks do the actual work with the usual
 * buttons on Monthly Attendance and Salary Processing, linked from here.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, ChevronLeft, ChevronRight, CircleCheck, Clock, ExternalLink, Inbox, Undo2 } from 'lucide-react';
import { Alert, Button, EmptyState, OverlayModal, PageHeader, SectionCard, Spinner, StatusBadge, useToast } from '@/components/ui';
import type { ChecklistItem } from '@/lib/monthClose/rules';
import { kindIcon } from './kindIcons';

interface DeskInfo { id: number; name: string; kind: string; buttonLabel: string; who: string; due: string | null; mine: boolean }
interface Part {
  unitKey: number;
  name: string;
  employees: number;
  version: number;
  deskId: number | null;
  closed: boolean;
  openItems: string[];
  checklist: ChecklistItem[];
  canMove: boolean;
  canReturn: boolean;
  returnedNote: string | null;
  returnedBy: string | null;
}
interface EventRow { id: number; part: string; action: string; fromDesk: string; toDesk: string | null; note: string | null; by: string; at: string }
interface Payload {
  cycle: { year: number; month: number; from: string; to: string; days: number; label: string };
  returnNeedsReason: boolean;
  desks: DeskInfo[];
  parts: Part[];
  events: EventRow[];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const shortDate = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const mix = (token: string, amount: number) => `color-mix(in srgb, var(${token}) ${amount}%, transparent)`;

const GOOD = 'var(--color-success)';
const BAD = 'var(--color-danger)';
const NOW = 'var(--primary)';
const TRACK = 'var(--border-main)';
/** Late is hatched as well as red, so it reads without colour. */
const LATE_FILL = `repeating-linear-gradient(45deg, ${BAD} 0 5px, color-mix(in srgb, var(--color-danger) 45%, var(--bg-card)) 5px 8px)`;

/** The page where a desk does its work. */
function workLink(kind: string, year: number, month: number): { href: string; label: string } | null {
  if (kind === 'SUBMIT' || kind === 'LOCK') return { href: '/workforce/attendance/monthly', label: 'Monthly Attendance' };
  if (kind === 'SALARY' || kind === 'APPROVE' || kind === 'PAY' || kind === 'PUBLISH') return { href: `/payroll/processing/salary?year=${year}&month=${month}`, label: 'Salary Processing' };
  return null;
}

function Summary({ icon, label, value, danger = false, title }: { icon: ReactNode; label: string; value: string; danger?: boolean; title?: string }) {
  return (
    <div
      title={title}
      className="flex min-w-0 flex-col items-start gap-1.5 rounded-xl border p-3 sm:flex-row sm:items-center sm:gap-3"
      style={{ borderColor: danger ? mix('--color-danger', 35) : 'var(--border-main)', backgroundColor: danger ? mix('--color-danger', 9) : 'var(--bg-card)' }}
    >
      {icon}
      <span className="min-w-0">
        <span className="block text-xs" style={{ color: danger ? BAD : 'var(--text-secondary)' }}>{label}</span>
        <span className="block text-xl font-semibold leading-tight" style={{ color: danger ? BAD : 'var(--text-primary)' }}>{value}</span>
      </span>
    </div>
  );
}

function Ring({ percent }: { percent: number }) {
  const length = 113.1;
  return (
    <svg width="44" height="44" viewBox="0 0 44 44" role="img" aria-label={`${percent} percent done`} className="flex-none">
      <circle cx="22" cy="22" r="18" fill="none" stroke={TRACK} strokeWidth="6" />
      {percent > 0 && (
        <circle cx="22" cy="22" r="18" fill="none" stroke={NOW} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(percent / 100) * length} ${length}`} transform="rotate(-90 22 22)" />
      )}
    </svg>
  );
}

function IconBox({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return (
    <span className="grid h-10 w-10 flex-none place-items-center rounded-xl" style={{ backgroundColor: danger ? 'var(--bg-card)' : mix('--primary', 11), color: danger ? BAD : NOW }}>
      {children}
    </span>
  );
}

export function MonthCloseBoard() {
  const toast = useToast();
  const [period, setPeriod] = useState<{ year: number; month: number } | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedKey, setSelectedKey] = useState<number | null>(null);
  const [moving, setMoving] = useState<{ part: Part; action: 'FORWARD' | 'RETURN' } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    setLoading(true);
    try {
      const res = await fetch(`/api/month-close${period ? `?year=${period.year}&month=${period.month}` : ''}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not load Month Close');
      if (mine === seq.current) {
        setData(json);
        setError(null);
      }
    } catch (err) {
      if (mine === seq.current) setError(err instanceof Error ? err.message : 'Could not load Month Close');
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    void load();
  }, [load]);

  const step = (by: -1 | 1) => {
    if (!data) return;
    const d = new Date(Date.UTC(data.cycle.year, data.cycle.month - 1 + by, 1));
    setPeriod({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 });
  };

  const today = new Date().toLocaleDateString('en-CA');
  const desks = useMemo(() => data?.desks ?? [], [data]);

  /** Each part with its place on the track. */
  const rows = useMemo(
    () =>
      (data?.parts ?? []).map((part) => {
        const index = part.closed ? desks.length : Math.max(0, desks.findIndex((d) => d.id === part.deskId));
        const desk = part.closed ? null : desks[index] ?? null;
        return { part, index, desk, late: !!desk?.due && desk.due < today };
      }),
    [data, desks, today]
  );
  type Row = (typeof rows)[number];
  const selected: Row | undefined =
    rows.find((r) => r.part.unitKey === selectedKey) ?? rows.find((r) => r.part.canMove && r.late) ?? rows.find((r) => r.part.canMove) ?? rows.find((r) => r.late) ?? rows[0];

  const steps = rows.length * desks.length;
  const stepsDone = rows.reduce((sum, r) => sum + r.index, 0);
  const percent = steps ? Math.round((stepsDone / steps) * 100) : 0;
  const withYou = rows.filter((r) => r.part.canMove).length;
  const lateCount = rows.filter((r) => r.late).length;
  const many = rows.length > 1;

  const submit = async () => {
    if (!moving || !data) return;
    setBusy(true);
    try {
      const res = await fetch('/api/month-close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          year: data.cycle.year,
          month: data.cycle.month,
          unitKey: moving.part.unitKey,
          deskId: moving.part.deskId,
          version: moving.part.version,
          action: moving.action,
          note: note.trim() || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not hand it over');
      toast.success(json.closed ? 'Month closed.' : `Now with ${json.desk}.`);
      setMoving(null);
      setNote('');
      setSelectedKey(moving.part.unitKey);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not hand it over');
    } finally {
      setBusy(false);
    }
  };

  const start = (part: Part, action: 'FORWARD' | 'RETURN') => {
    setNote('');
    setMoving({ part, action });
  };
  const movingDesk = moving ? desks.find((d) => d.id === moving.part.deskId) : undefined;
  const noteRequired = !!moving && (moving.action === 'RETURN' ? !!data?.returnNeedsReason : moving.part.openItems.length > 0);

  const label = (r: Row): { tone: 'success' | 'danger' | 'info' | 'warning'; text: string } | null => {
    if (r.part.closed) return { tone: 'success', text: 'Closed' };
    if (r.late) return { tone: 'danger', text: 'Late' };
    if (r.part.returnedNote) return { tone: 'warning', text: 'Returned' };
    if (desks.length > 2 && r.index >= desks.length - 2) return { tone: 'info', text: 'Almost done' };
    return r.desk?.due ? { tone: 'success', text: 'On time' } : null;
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Month Close" description="Where the salary month is, and who has it now" />

      {error && <Alert tone="danger">{error}</Alert>}
      {loading && !data && <div className="flex justify-center py-10"><Spinner /></div>}

      {data && (
        <>
          <section className="rounded-2xl border p-4 sm:p-5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }} aria-busy={loading}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div role="group" aria-label="Month" className="flex items-center gap-2.5">
                <button type="button" aria-label="Previous month" onClick={() => step(-1)} className="cursor-pointer rounded-lg border p-2 hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}><ChevronLeft size={16} /></button>
                <div className="min-w-[150px]">
                  <p className="text-xl font-semibold leading-tight" style={{ color: 'var(--text-primary)' }}>{MONTHS[data.cycle.month - 1]} {data.cycle.year}</p>
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{data.cycle.label}, {data.cycle.days} days</p>
                </div>
                <button type="button" aria-label="Next month" onClick={() => step(1)} className="cursor-pointer rounded-lg border p-2 hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}><ChevronRight size={16} /></button>
              </div>
              {desks.length > 0 && (
                <div className="grid w-full grid-cols-3 gap-3 lg:w-[500px]">
                  <Summary icon={<Ring percent={percent} />} label="Progress" value={`${percent}%`} title={`${stepsDone} of ${steps} steps done`} />
                  <Summary icon={<IconBox><Inbox size={20} /></IconBox>} label="With you" value={String(withYou)} />
                  <Summary icon={<IconBox danger={lateCount > 0}><Clock size={20} /></IconBox>} label="Late" value={String(lateCount)} danger={lateCount > 0} />
                </div>
              )}
            </div>

            {desks.length > 0 && (
              <ol className="mt-5 grid grid-cols-1 gap-3 border-t pt-6 md:gap-0 md:[grid-template-columns:var(--desks)]" style={{ borderColor: 'var(--border-main)', ['--desks' as string]: `repeat(${desks.length}, minmax(0, 1fr))` }}>
                {desks.map((d, i) => {
                  const Icon = kindIcon(d.kind);
                  const here = rows.filter((r) => !r.part.closed && r.index === i);
                  const passed = rows.filter((r) => r.index > i).length;
                  const reached = rows.filter((r) => r.index >= i).length;
                  const done = rows.length > 0 && passed === rows.length;
                  const late = here.some((r) => r.late);
                  const tone = done ? GOOD : late ? BAD : here.length ? NOW : 'var(--text-muted)';
                  const solid = done || (here.length > 0 && !late);
                  return (
                    <li key={d.id} className="relative grid grid-cols-[56px_minmax(0,1fr)] items-center gap-3.5 px-1.5 md:block md:text-center">
                      {i > 0 && (
                        <span className="absolute right-1/2 top-[26px] hidden h-1 w-full md:block" style={{ backgroundColor: TRACK }} title={`${reached} of ${rows.length} ${many ? 'units have' : 'has'} passed ${desks[i - 1].name}`}>
                          <span className="block h-1" style={{ width: `${rows.length ? (reached / rows.length) * 100 : 0}%`, backgroundColor: GOOD }} />
                        </span>
                      )}
                      <span
                        className="relative z-[1] grid h-14 w-14 place-items-center rounded-full border-[3px] md:mx-auto md:mb-2.5"
                        style={{
                          backgroundColor: solid ? tone : 'var(--bg-card)',
                          borderColor: here.length || done ? tone : TRACK,
                          color: solid ? '#fff' : tone,
                          boxShadow: here.length ? `0 0 0 6px ${mix(late ? '--color-danger' : '--primary', 14)}` : undefined,
                        }}
                      >
                        {done ? <Check size={24} /> : <Icon size={24} />}
                        {here.length > 1 && (
                          <span className="absolute -right-1.5 -top-1 grid h-[22px] min-w-[22px] place-items-center rounded-full border-2 px-1 text-xs font-semibold" style={{ backgroundColor: 'var(--text-primary)', color: 'var(--bg-card)', borderColor: 'var(--bg-card)' }}>{here.length}</span>
                        )}
                      </span>
                      <span className="block min-w-0">
                        <span className="block truncate text-[13px] font-semibold" style={{ color: 'var(--text-primary)' }} title={d.name}>{d.name}</span>
                        <span className="mb-1.5 block truncate text-xs" style={{ color: 'var(--text-muted)' }} title={d.who}>{d.who}</span>
                        {done ? (
                          <StatusBadge tone="success">Done</StatusBadge>
                        ) : late ? (
                          <StatusBadge tone="danger">Late</StatusBadge>
                        ) : here.length ? (
                          <StatusBadge tone="info">{many ? `${here.length} unit${here.length === 1 ? '' : 's'} here` : 'Here now'}</StatusBadge>
                        ) : d.due ? (
                          <StatusBadge tone="neutral">Due {shortDate(d.due)}</StatusBadge>
                        ) : null}
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          {desks.length === 0 ? (
            <EmptyState
              title="No desks are set for this company"
              description="Add them in Masters > Payroll Settings > Month Close. Until then attendance and salary work as before."
            />
          ) : (
            <>
              {selected && (() => {
                const { part, desk, late } = selected;
                const edge = part.closed ? GOOD : late ? BAD : NOW;
                const Icon = desk ? kindIcon(desk.kind) : CircleCheck;
                const link = desk ? workLink(desk.kind, data.cycle.year, data.cycle.month) : null;
                return (
                  <section aria-label={part.name} className="relative overflow-hidden rounded-2xl border p-4 pl-5 sm:p-5 sm:pl-6" style={{ borderColor: edge, backgroundColor: 'var(--bg-card)' }}>
                    <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[5px]" style={{ backgroundColor: edge }} />
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className="grid h-12 w-12 flex-none place-items-center rounded-2xl" style={{ backgroundColor: `color-mix(in srgb, ${edge} 11%, transparent)`, color: edge }}><Icon size={24} /></span>
                        <div className="min-w-0">
                          <p className="text-[17px] font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>
                            {part.closed ? `${part.name} is closed` : `${part.name} ${many ? 'is' : 'are'} with ${desk?.name ?? ''}`}
                          </p>
                          <p className="flex flex-wrap items-center gap-2 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
                            {part.employees} employees{desk ? `, ${desk.who}` : ''}
                            {desk?.due && <StatusBadge tone={late ? 'danger' : 'success'}>{late ? `Was due ${shortDate(desk.due)}` : `Due ${shortDate(desk.due)}`}</StatusBadge>}
                          </p>
                        </div>
                      </div>
                      {desk && part.canMove && (
                        <div className="flex w-full gap-2 sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none">
                          {part.canReturn && <Button variant="secondary" onClick={() => start(part, 'RETURN')}><Undo2 size={15} aria-hidden="true" /> Return</Button>}
                          <Button variant="primary" onClick={() => start(part, 'FORWARD')}>{desk.buttonLabel} <ArrowRight size={15} aria-hidden="true" /></Button>
                        </div>
                      )}
                    </div>

                    {part.returnedNote && (
                      <p className="mt-4 flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-[13px]" style={{ backgroundColor: mix('--color-warning', 13), color: 'var(--text-primary)' }}>
                        <Undo2 size={16} className="mt-0.5 flex-none" style={{ color: 'var(--color-warning)' }} aria-hidden="true" />
                        <span>Returned{part.returnedBy ? ` by ${part.returnedBy}` : ''}: {part.returnedNote}</span>
                      </p>
                    )}

                    {part.checklist.length > 0 && (
                      <ul className="mt-4 grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 170px), 1fr))' }}>
                        {part.checklist.map((c) => {
                          const ok = c.left === 0;
                          return (
                            <li key={c.label} className="rounded-xl border p-3.5" style={{ borderColor: ok ? mix('--color-success', 32) : 'var(--border-main)', backgroundColor: ok ? mix('--color-success', 6) : 'transparent' }}>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[13px]" style={{ color: 'var(--text-secondary)' }}>{c.label}</span>
                                {ok ? <span style={{ color: GOOD }} title="Done"><Check size={18} aria-label="Done" /></span> : <StatusBadge tone="neutral">{c.left} left</StatusBadge>}
                              </div>
                              {c.total != null ? (
                                <>
                                  <p className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>
                                    {c.total - c.left} <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>of {c.total}</span>
                                  </p>
                                  <span className="mt-2 block h-2 overflow-hidden rounded" style={{ backgroundColor: TRACK }}>
                                    <span className="block h-2 rounded" style={{ width: `${c.total ? ((c.total - c.left) / c.total) * 100 : 100}%`, backgroundColor: ok ? GOOD : NOW }} />
                                  </span>
                                </>
                              ) : (
                                <p className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>{ok ? 'None' : c.left}</p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {link && (
                      <Link href={link.href} className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium hover:underline" style={{ color: NOW }}>
                        Open {link.label} <ExternalLink size={13} aria-hidden="true" />
                      </Link>
                    )}
                  </section>
                );
              })()}

              {many && (
                <section className="rounded-2xl border p-4 sm:p-5" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>Units</h2>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Click a unit to see its checklist</p>
                    </div>
                    <p className="flex flex-wrap gap-3.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                      {([['Done', GOOD], ['With this desk', NOW], ['Late', LATE_FILL]] as const).map(([text, fill]) => (
                        <span key={text} className="inline-flex items-center gap-1.5"><span className="h-2 w-4 rounded" style={{ background: fill }} /> {text}</span>
                      ))}
                    </p>
                  </div>
                  <ul>
                    {rows.map((r) => {
                      const tag = label(r);
                      const on = r === selected;
                      return (
                        <li key={r.part.unitKey} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => setSelectedKey(r.part.unitKey)}
                            className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded-xl px-2.5 py-3.5 text-left transition-colors hover:bg-[var(--bg-hover)] md:grid-cols-[minmax(150px,1.2fr)_minmax(0,2.2fr)_minmax(120px,1.1fr)_110px_20px]"
                            style={{ backgroundColor: on ? mix('--primary', 9) : undefined }}
                          >
                            <span className="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5">
                              <span className="grid h-9 w-9 flex-none place-items-center rounded-lg text-[13px] font-semibold" style={{ backgroundColor: on ? 'var(--bg-card)' : 'var(--bg-subtle)', color: on ? NOW : 'var(--text-secondary)' }}>
                                {r.part.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()}
                              </span>
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{r.part.name}</span>
                                <span className="block text-xs" style={{ color: 'var(--text-muted)' }}>{r.part.employees} employees</span>
                              </span>
                            </span>
                            <span className="col-span-2 col-start-1 row-start-2 grid gap-1 md:col-span-1 md:col-start-2 md:row-start-1" style={{ gridTemplateColumns: `repeat(${desks.length}, 1fr)` }} title={r.part.closed ? 'All steps done' : `Step ${r.index + 1} of ${desks.length}`}>
                              {desks.map((d, q) => (
                                <span key={d.id} className="h-[9px] rounded" style={{ background: q < r.index ? GOOD : q === r.index ? (r.late ? LATE_FILL : NOW) : TRACK }} />
                              ))}
                            </span>
                            <span className="col-span-2 col-start-1 row-start-3 text-[13px] md:col-span-1 md:col-start-3 md:row-start-1" style={{ color: 'var(--text-secondary)' }}>
                              {r.part.closed ? 'Closed' : <>With <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{r.desk?.name}</span></>}
                            </span>
                            <span className="col-start-2 row-start-1 justify-self-end md:col-start-4 md:justify-self-start">{tag && <StatusBadge tone={tag.tone}>{tag.text}</StatusBadge>}</span>
                            <ChevronRight size={16} className="hidden md:col-start-5 md:row-start-1 md:block" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <SectionCard title="Activity">
                {data.events.length === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Nothing has been handed over yet.</p>
                ) : (
                  <ol>
                    {data.events.map((e, i) => {
                      const back = e.action === 'RETURN';
                      const tone = back ? '--color-warning' : e.toDesk ? '--primary' : '--color-success';
                      return (
                        <li key={e.id} className="relative flex flex-col gap-0.5 pb-4 pl-11 text-[13px] last:pb-0 sm:flex-row sm:justify-between sm:gap-4">
                          {i < data.events.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[14px] top-[30px] w-0.5" style={{ backgroundColor: TRACK }} />}
                          <span aria-hidden="true" className="absolute left-0 top-[-3px] grid h-[30px] w-[30px] place-items-center rounded-full" style={{ backgroundColor: mix(tone, 14), color: `var(${tone})` }}>
                            {back ? <Undo2 size={15} /> : e.toDesk ? <ArrowRight size={15} /> : <Check size={15} />}
                          </span>
                          <span className="min-w-0" style={{ color: 'var(--text-primary)' }}>
                            <span className="font-medium">
                              {many ? e.part : 'The month'} {back ? `returned to ${e.toDesk}` : e.toDesk ? `moved to ${e.toDesk}` : 'closed'}
                              {e.note ? `: ${e.note}` : ''}
                            </span>{' '}
                            <span className="text-xs" style={{ color: 'var(--text-muted)' }}>by {e.by || e.fromDesk}</span>
                          </span>
                          <span className="whitespace-nowrap text-xs" style={{ color: 'var(--text-muted)' }}>{dateTime(e.at)}</span>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </SectionCard>
            </>
          )}
        </>
      )}

      <OverlayModal
        open={moving !== null}
        onClose={() => !busy && setMoving(null)}
        title={moving ? (moving.action === 'RETURN' ? `Return ${moving.part.name}` : movingDesk?.buttonLabel ?? 'Hand over') : ''}
        subtitle={moving && data ? `${MONTHS[data.cycle.month - 1]} ${data.cycle.year} · ${data.cycle.label}` : undefined}
        size="md"
      >
        {moving && (
          <div className="space-y-4 pb-4">
            {moving.action === 'FORWARD' && moving.part.openItems.length > 0 && (
              <Alert tone="warning">Still open: {moving.part.openItems.join(', ')}. Write why it is handed over anyway.</Alert>
            )}
            {moving.action === 'RETURN' && (
              <Alert tone="info">This only moves the month back. Reopen the employees to correct on Monthly Attendance or put them on hold in Salary Processing.</Alert>
            )}
            <label className="block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>
              {moving.action === 'RETURN' ? 'Reason' : 'Note'}{noteRequired ? ' *' : ' (optional)'}
              <textarea
                value={note}
                maxLength={1000}
                rows={3}
                onChange={(e) => setNote(e.target.value)}
                className="mt-1.5 w-full rounded-lg border px-3 py-2 text-sm font-normal"
                style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' }}
              />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => setMoving(null)}>Cancel</Button>
              <Button variant="primary" loading={busy} disabled={busy || (noteRequired && !note.trim())} onClick={() => void submit()}>
                {moving.action === 'RETURN' ? 'Return' : movingDesk?.buttonLabel ?? 'Hand over'}
              </Button>
            </div>
          </div>
        )}
      </OverlayModal>
    </div>
  );
}
