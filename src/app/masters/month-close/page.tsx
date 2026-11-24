/**
 * Masters > Payroll Settings > Month Close — the desks this company's salary
 * month moves through, who works at each, and the hand-over rules. The Month
 * Close screen shows exactly what is entered here.
 */

'use client';

import { useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import Link from 'next/link';
import {
  ArrowDown, ArrowUp, Building2, CalendarClock, ChevronDown, ChevronRight, ExternalLink, Layers, Plus, Trash2, Undo2, User, Users,
} from 'lucide-react';
import { Alert, Button, Checkbox, ConfirmDialog, PageHeader, SearchableSelect, SectionCard, Spinner, StatusBadge, useToast } from '@/components/ui';
import { KIND_ICON } from '@/components/monthClose/kindIcons';
import { DEFAULT_DESKS, DESK_KIND_LABEL, DESK_KINDS, type DeskKind } from '@/lib/monthClose/rules';

interface DeskDraft {
  id: number | null;
  key: string;
  name: string;
  kind: DeskKind;
  buttonLabel: string;
  /** '' anyone, 'R:<id>' a role, 'U:<id>' one person. */
  who: string;
  dueDay: string;
  isActive: boolean;
}

interface Options {
  roles: { id: number; name: string }[];
  people: { userId: number; roleId: number | null; label: string }[];
}

type HandOver = 'COMPANY' | 'UNIT';

interface SavedDesk {
  id: number;
  name: string;
  kind: DeskKind;
  buttonLabel: string;
  roleId: number | null;
  userId: number | null;
  dueDay: number | null;
  isActive: boolean;
}

/** The buttons that become this desk's only (DESKS_FOR_ACTION in rules.ts). */
const CONTROLS: Record<DeskKind, string> = {
  SUBMIT: 'Finalise month',
  LOCK: 'Verify, Freeze, Push to Salary Processing, Reopen attendance',
  SALARY: 'Calculate salary, Process into a batch',
  APPROVE: 'Approve, Lock, Reopen salary',
  PAY: 'Process into a batch, mark Credited or Payment Hold',
  PUBLISH: 'Circulate payslips',
  MANUAL: 'No buttons, a hand-over only',
};

let nextKey = 0;
const newKey = () => `new-${nextKey++}`;

const inputClass = 'mt-1 w-full rounded-lg border px-3 py-2 text-sm font-normal';
const inputStyle = { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', borderColor: 'var(--border-main)' };
const tint = (amount: number) => `color-mix(in srgb, var(--primary) ${amount}%, transparent)`;

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** One of two choices as a card, in plain words. */
function Choice({ selected, onSelect, icon: Icon, title, text, name }: { selected: boolean; onSelect: () => void; icon: ComponentType<{ size?: number }>; title: string; text: string; name: string }) {
  return (
    <label
      className="flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors focus-within:ring-2 focus-within:ring-[var(--primary)]"
      style={{ borderColor: selected ? 'var(--primary)' : 'var(--border-main)', backgroundColor: selected ? tint(7) : 'var(--bg-card)' }}
    >
      <input type="radio" name={name} className="sr-only" checked={selected} onChange={onSelect} />
      <span className="mt-0.5" style={{ color: selected ? 'var(--primary)' : 'var(--text-muted)' }}><Icon size={18} /></span>
      <span className="min-w-0">
        <span className="block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{title}</span>
        <span className="block text-xs" style={{ color: 'var(--text-secondary)' }}>{text}</span>
      </span>
    </label>
  );
}

function Rule({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{title}</p>
      <div className="grid gap-2">{children}</div>
    </div>
  );
}

export default function MonthCloseMasterPage() {
  const toast = useToast();
  const [desks, setDesks] = useState<DeskDraft[]>([]);
  const [options, setOptions] = useState<Options>({ roles: [], people: [] });
  const [handOver, setHandOver] = useState<HandOver>('COMPANY');
  const [returnNeedsReason, setReturnNeedsReason] = useState(true);
  const [allowSamePerson, setAllowSamePerson] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  /** The desk open for editing. */
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [removing, setRemoving] = useState<DeskDraft | null>(null);
  /** What was last loaded or saved, to know whether anything changed. */
  const [savedState, setSavedState] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/masters/month-close');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not load the desks');
      const loaded: DeskDraft[] = (json.desks ?? []).map((d: SavedDesk) => ({
        id: d.id,
        key: String(d.id),
        name: d.name,
        kind: d.kind,
        buttonLabel: d.buttonLabel,
        who: d.userId != null ? `U:${d.userId}` : d.roleId != null ? `R:${d.roleId}` : '',
        dueDay: d.dueDay != null ? String(d.dueDay) : '',
        isActive: d.isActive,
      }));
      setOptions({ roles: json.roles ?? [], people: json.people ?? [] });
      setHandOver(json.handOver);
      setReturnNeedsReason(json.returnNeedsReason);
      setAllowSamePerson(json.allowSamePerson);
      setDesks(loaded);
      setOpenKey(null);
      setSavedState(JSON.stringify([loaded, json.handOver, json.returnNeedsReason, json.allowSamePerson]));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load the desks');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = !loading && savedState !== '' && JSON.stringify([desks, handOver, returnNeedsReason, allowSamePerson]) !== savedState;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const whoOptions = useMemo(
    () => [
      { value: '', label: 'Anyone with access' },
      ...options.roles.map((r) => ({ value: `R:${r.id}`, label: `Role: ${r.name}` })),
      ...options.people.map((p) => ({ value: `U:${p.userId}`, label: p.label })),
    ],
    [options]
  );
  const whoLabel = (who: string) => {
    const label = whoOptions.find((o) => o.value === who)?.label ?? 'Removed role or login';
    return who.startsWith('R:') ? label.replace(/^Role: /, '') : label;
  };
  const kindOptions = DESK_KINDS.map((k) => ({ value: k, label: DESK_KIND_LABEL[k] }));

  const patch = (key: string, change: Partial<DeskDraft>) => setDesks((list) => list.map((d) => (d.key === key ? { ...d, ...change } : d)));
  const move = (index: number, by: -1 | 1) =>
    setDesks((list) => {
      const next = [...list];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item);
      return next;
    });
  const add = () => {
    const key = newKey();
    setDesks((list) => [...list, { id: null, key, name: '', kind: 'MANUAL', buttonLabel: 'Hand over', who: '', dueDay: '', isActive: true }]);
    setOpenKey(key);
  };
  const suggest = () =>
    setDesks(DEFAULT_DESKS.map((d) => ({ id: null, key: newKey(), name: d.name, kind: d.kind, buttonLabel: d.buttonLabel, who: '', dueDay: '', isActive: true })));

  const active = desks.filter((d) => d.isActive);
  const unassigned = active.filter((d) => !d.who);
  const problemOf = (d: DeskDraft): string | null => {
    if (!d.name.trim()) return 'Enter a desk name';
    if (!d.buttonLabel.trim()) return 'Enter a button text';
    if (desks.some((x) => x.key !== d.key && x.name.trim().toLowerCase() === d.name.trim().toLowerCase())) return 'Another desk has this name';
    const day = Number(d.dueDay);
    if (d.dueDay && !(Number.isInteger(day) && day >= 1 && day <= 31)) return 'Due day must be 1 to 31';
    return null;
  };

  const save = async () => {
    const bad = desks.find((d) => problemOf(d));
    if (bad) {
      setOpenKey(bad.key);
      toast.error(`${bad.name.trim() || 'New desk'}: ${problemOf(bad)}.`);
      return;
    }
    if (desks.length && !active.length) {
      toast.error('Keep at least one desk active.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/masters/month-close', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          handOver,
          returnNeedsReason,
          allowSamePerson,
          desks: desks.map((d) => ({
            id: d.id,
            name: d.name,
            kind: d.kind,
            buttonLabel: d.buttonLabel,
            roleId: d.who.startsWith('R:') ? Number(d.who.slice(2)) : null,
            userId: d.who.startsWith('U:') ? Number(d.who.slice(2)) : null,
            dueDay: d.dueDay ? Number(d.dueDay) : null,
            isActive: d.isActive,
          })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not save');
      toast.success('Saved successfully.');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Month Close"
        description="Who handles a salary month, in order. Every hand-over is done by hand on the Month Close screen."
        actions={
          <Link href="/payroll/month-close" className="inline-flex items-center gap-1.5 text-sm font-medium hover:underline" style={{ color: 'var(--primary)' }}>
            <ExternalLink size={14} aria-hidden="true" /> Open Month Close
          </Link>
        }
      />

      {loading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : (
        <>
          {desks.length === 0 ? (
            <SectionCard>
              <div className="flex flex-col items-center gap-4 py-8 text-center">
                <span className="grid h-14 w-14 place-items-center rounded-2xl" style={{ backgroundColor: tint(10), color: 'var(--primary)' }}><Layers size={26} /></span>
                <div className="max-w-md space-y-1">
                  <p className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Set up your desks</p>
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                    A desk is one step of closing a salary month. With no desks, attendance and salary work as today and nobody is restricted.
                  </p>
                </div>
                <ol className="flex flex-wrap items-center justify-center gap-1.5">
                  {DEFAULT_DESKS.map((d, i) => {
                    const Icon = KIND_ICON[d.kind];
                    return (
                      <li key={d.name} className="flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}>
                          <Icon size={13} /> {d.name}
                        </span>
                        {i < DEFAULT_DESKS.length - 1 && <ChevronRight size={13} style={{ color: 'var(--text-muted)' }} aria-hidden="true" />}
                      </li>
                    );
                  })}
                </ol>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="primary" onClick={suggest}>Use these six desks</Button>
                  <Button variant="secondary" onClick={add}><Plus size={14} aria-hidden="true" /> Start with my own</Button>
                </div>
              </div>
            </SectionCard>
          ) : (
            <>
              <section aria-label="Flow" className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>How a month will move</p>
                  <div className="flex flex-wrap gap-1.5">
                    <StatusBadge tone="info">{active.length} active desk{active.length === 1 ? '' : 's'}</StatusBadge>
                    {unassigned.length > 0 && <StatusBadge tone="warning">{unassigned.length} open to anyone</StatusBadge>}
                  </div>
                </div>
                <ol className="flex flex-wrap items-stretch gap-2">
                  {active.map((d, i) => {
                    const Icon = KIND_ICON[d.kind];
                    return (
                      <li key={d.key} className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setOpenKey(d.key)}
                          className="flex min-w-[132px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors hover:bg-[var(--bg-hover)]"
                          style={{ borderColor: openKey === d.key ? 'var(--primary)' : 'var(--border-main)' }}
                        >
                          <span className="grid h-8 w-8 flex-none place-items-center rounded-lg" style={{ backgroundColor: tint(10), color: 'var(--primary)' }}><Icon size={16} /></span>
                          <span className="min-w-0">
                            <span className="block max-w-[150px] truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{d.name || 'New desk'}</span>
                            <span className="block max-w-[150px] truncate text-xs" style={{ color: d.who ? 'var(--text-secondary)' : 'var(--color-warning)' }}>{whoLabel(d.who)}</span>
                          </span>
                        </button>
                        {i < active.length - 1 && <ChevronRight size={16} className="flex-none" style={{ color: 'var(--text-muted)' }} aria-hidden="true" />}
                      </li>
                    );
                  })}
                  {active.length === 0 && <li className="text-sm" style={{ color: 'var(--color-warning)' }}>No desk is active. Keep at least one.</li>}
                </ol>
              </section>

              <SectionCard title="Desks" count={desks.length} actions={<Button variant="secondary" size="sm" onClick={add} disabled={desks.length >= 12}><Plus size={14} aria-hidden="true" /> Add desk</Button>}>
                <ul className="space-y-2">
                  {desks.map((d, i) => {
                    const Icon = KIND_ICON[d.kind];
                    const open = openKey === d.key;
                    const problem = problemOf(d);
                    return (
                      <li key={d.key} className="rounded-xl border" style={{ borderColor: problem ? 'var(--color-danger)' : open ? 'var(--primary)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                        <div className="flex items-center gap-2 p-2.5">
                          <div className="flex flex-none flex-col">
                            <button type="button" aria-label={`Move ${d.name || 'desk'} up`} disabled={i === 0} onClick={() => move(i, -1)} className="cursor-pointer rounded p-0.5 hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-25" style={{ color: 'var(--text-secondary)' }}><ArrowUp size={14} /></button>
                            <button type="button" aria-label={`Move ${d.name || 'desk'} down`} disabled={i === desks.length - 1} onClick={() => move(i, 1)} className="cursor-pointer rounded p-0.5 hover:bg-[var(--bg-hover)] disabled:cursor-default disabled:opacity-25" style={{ color: 'var(--text-secondary)' }}><ArrowDown size={14} /></button>
                          </div>
                          <button
                            type="button"
                            aria-expanded={open}
                            onClick={() => setOpenKey(open ? null : d.key)}
                            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg px-1.5 py-1 text-left"
                            style={{ opacity: d.isActive ? 1 : 0.55 }}
                          >
                            <span className="grid h-9 w-9 flex-none place-items-center rounded-lg" style={{ backgroundColor: tint(10), color: 'var(--primary)' }}><Icon size={17} /></span>
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{i + 1}. {d.name || 'New desk'}</span>
                                {!d.isActive && <StatusBadge tone="neutral">Off</StatusBadge>}
                                {problem && <StatusBadge tone="danger">{problem}</StatusBadge>}
                              </span>
                              <span className="block truncate text-xs" style={{ color: 'var(--text-secondary)' }}>{DESK_KIND_LABEL[d.kind]}</span>
                            </span>
                            <span className="hidden w-48 min-w-0 items-center gap-1.5 text-xs md:flex" style={{ color: d.who ? 'var(--text-secondary)' : 'var(--color-warning)' }}>
                              {d.who.startsWith('U:') ? <User size={13} className="flex-none" /> : <Users size={13} className="flex-none" />}
                              <span className="truncate">{whoLabel(d.who)}</span>
                            </span>
                            <span className="hidden w-28 items-center gap-1.5 text-xs lg:flex" style={{ color: 'var(--text-secondary)' }}>
                              <CalendarClock size={13} className="flex-none" /> {d.dueDay && !problem ? `Due ${ordinal(Number(d.dueDay))}` : 'No due day'}
                            </span>
                            <ChevronDown size={16} className={`flex-none transition-transform ${open ? 'rotate-180' : ''}`} style={{ color: 'var(--text-muted)' }} aria-hidden="true" />
                          </button>
                        </div>

                        {open && (
                          <div className="space-y-4 border-t p-4" style={{ borderColor: 'var(--border-main)' }}>
                            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
                              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                Desk name
                                <input className={inputClass} style={inputStyle} value={d.name} maxLength={60} placeholder="Time office" onChange={(e) => patch(d.key, { name: e.target.value })} />
                              </label>
                              <div className="space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                Its work
                                <SearchableSelect value={d.kind} options={kindOptions} onChange={(v) => patch(d.key, { kind: (v || 'MANUAL') as DeskKind })} />
                              </div>
                              <div className="space-y-1 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                Who works here
                                <SearchableSelect value={d.who} options={whoOptions} onChange={(v) => patch(d.key, { who: String(v) })} placeholder="Anyone with access" />
                              </div>
                              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                Button text
                                <input className={inputClass} style={inputStyle} value={d.buttonLabel} maxLength={40} placeholder="Submit attendance" onChange={(e) => patch(d.key, { buttonLabel: e.target.value })} />
                              </label>
                              <label className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                                Due by day of the month
                                <input className={inputClass} style={inputStyle} type="number" min={1} max={31} value={d.dueDay} placeholder="27" onChange={(e) => patch(d.key, { dueDay: e.target.value })} />
                              </label>
                              <div className="flex items-end pb-2"><Checkbox checked={d.isActive} onChange={(v) => patch(d.key, { isActive: v })} label="Active, part of the flow" /></div>
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-2 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
                              <span className="min-w-0">
                                <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{d.who ? `Only ${whoLabel(d.who)} can use: ` : 'This desk’s buttons: '}</span>
                                {CONTROLS[d.kind]}
                                {!d.who && d.kind !== 'MANUAL' ? '. Not restricted until you choose who works here.' : ''}
                              </span>
                              <Button variant="ghost" size="sm" onClick={() => (d.id ? setRemoving(d) : setDesks((list) => list.filter((x) => x.key !== d.key)))}>
                                <Trash2 size={14} aria-hidden="true" /> Remove desk
                              </Button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </SectionCard>
            </>
          )}

          <SectionCard title="Rules" description="They apply to every desk.">
            <div className="grid gap-5 md:grid-cols-3">
              <Rule title="Hand over">
                <Choice name="handOver" selected={handOver === 'COMPANY'} onSelect={() => setHandOver('COMPANY')} icon={Building2} title="Whole company" text="Everyone moves together" />
                <Choice name="handOver" selected={handOver === 'UNIT'} onSelect={() => setHandOver('UNIT')} icon={Layers} title="By unit" text="A ready unit moves on without waiting for the others" />
              </Rule>
              <Rule title="Returning">
                <Choice name="returnReason" selected={returnNeedsReason} onSelect={() => setReturnNeedsReason(true)} icon={Undo2} title="Reason required" text="Kept in the history" />
                <Choice name="returnReason" selected={!returnNeedsReason} onSelect={() => setReturnNeedsReason(false)} icon={Undo2} title="Reason optional" text="Can be returned without one" />
              </Rule>
              <Rule title="Same person">
                <Choice name="samePerson" selected={!allowSamePerson} onSelect={() => setAllowSamePerson(false)} icon={Users} title="Two people needed" text="Nobody hands over two desks in a row" />
                <Choice name="samePerson" selected={allowSamePerson} onSelect={() => setAllowSamePerson(true)} icon={User} title="One person is fine" text="For a small team" />
              </Rule>
            </div>
          </SectionCard>

          {unassigned.length > 0 && dirty && (
            <Alert tone="info">
              {unassigned.map((d) => d.name || 'New desk').join(', ')} {unassigned.length === 1 ? 'is' : 'are'} open to anyone with access. Choose who works there to restrict the buttons.
            </Alert>
          )}

          <div
            className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-2.5"
            style={{ borderColor: dirty ? 'var(--primary)' : 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
          >
            <span className="text-sm" style={{ color: dirty ? 'var(--text-primary)' : 'var(--text-muted)' }}>{dirty ? 'You have unsaved changes' : 'Everything is saved'}</span>
            <span className="flex gap-2">
              <Button variant="secondary" onClick={() => void load()} disabled={saving || !dirty}>Discard</Button>
              <Button variant="primary" loading={saving} disabled={!dirty} onClick={() => void save()}>Save</Button>
            </span>
          </div>
        </>
      )}

      <ConfirmDialog
        title="Remove desk"
        message={removing ? `Remove "${removing.name}"? A month waiting at this desk goes on to the next one. Past history is kept.` : ''}
        confirmLabel="Remove"
        isOpen={removing !== null}
        onConfirm={() => {
          if (removing) setDesks((list) => list.filter((x) => x.key !== removing.key));
          setRemoving(null);
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}
