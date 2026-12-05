'use client';

/**
 * "Preview how it works" — the eye button on the Sandwich rule card (Masters ›
 * Leave Policy) opens a tutorial-style screen: the page dims, a sample Thu–Tue
 * week shows what Sat/Sun become, and Pluto explains why. HR picks Friday's and
 * Monday's leave type and can try the other rule choices there (nothing is
 * saved). The result comes from the same pure functions approvals use
 * (sandwichRules.ts), so the picture cannot drift from the real behaviour.
 */

import { useState } from 'react';
import { Label, Segmented, Select } from '@/components/leave-policy/controls';
import { PlutoSays, PlutoViewerButton, ViewerSection } from '@/components/masters-ui/PlutoViewer';
import {
  fillOffDays,
  sandwichTypeFor,
  offDayMayCount,
  HOLIDAY_RULE_LABEL,
  MIXED_TYPES_LABEL,
  type HolidayRule,
  type MixedTypesRule,
  type PlannedDay,
  type SandwichRule,
  type SideType,
} from '@/lib/leave/sandwichRules';

/** A leave type as the preview sees it; `countsSandwich` is its saved own tick, as it stands today. */
export interface PreviewType {
  id: number;
  code: string;
  name: string;
  isPaid: boolean;
  countsSandwich: boolean;
}

export interface PreviewDay {
  label: string;
  kind: PlannedDay['kind'];
  /** The leave this day counts as; null = a working day off leave, or an off day that stays paid. */
  type: PreviewType | null;
}

export interface PreviewResult {
  days: PreviewDay[];
  reason: string;
  parts: { type: PreviewType; days: number }[];
  total: number;
}

const LABELS = ['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'];

const sideOf = (t: PreviewType): SideType => ({ leaveMasterId: t.id, isPaid: t.isPaid, countsSandwich: t.countsSandwich });

/** Why Sat/Sun came out as they did — the same order of checks as sandwichTypeFor. */
function reasonFor(rule: SandwichRule, fri: PreviewType, mon: PreviewType, satHoliday: boolean, separate: boolean): string {
  const stay = 'Sat/Sun stay paid off days.';
  if (separate && !rule.acrossRequests) {
    return `Fri and Mon are two separate requests, and "Also count them between two separate requests" is off — ${stay}`;
  }
  const lead = separate ? 'The two separate requests are joined (the tick above is on). ' : '';
  const counted = sandwichTypeFor(sideOf(fri), sideOf(mon), rule);
  let text: string;
  if (rule.mixedTypes === 'ALWAYS_LOP') {
    text = !fri.isPaid || !mon.isPaid
      ? `The rule is "Always LOP" — whatever the leave on each side, Sat/Sun count as LOP (${!fri.isPaid ? fri.code : mon.code}).`
      : `The rule is "Always LOP" — even with paid leave on both sides, Sat/Sun count as LOP; no paid balance is used.`;
  } else if (fri.id === mon.id) {
    text = fri.countsSandwich
      ? `Same leave type on both sides, and ${fri.code}'s own tick is on — Sat/Sun count as ${fri.code}.`
      : `Same leave type on both sides, but ${fri.code}'s own tick is off — ${stay}`;
  } else if (rule.mixedTypes === 'NONE') {
    text = `Different leave types, and the rule says they are not counted — ${stay}`;
  } else if (!counted) {
    text = `Different leave types, and neither type's own tick is on — ${stay}`;
  } else if (fri.isPaid === mon.isPaid) {
    text = `Both sides are ${fri.isPaid ? 'paid' : 'unpaid'}, so Friday's type takes them — Sat/Sun count as ${counted.leaveMasterId === fri.id ? fri.code : mon.code}.`;
  } else {
    const code = counted.leaveMasterId === fri.id ? fri.code : mon.code;
    text =
      rule.mixedTypes === 'LOP_WINS'
        ? `Different leave types, and one side is unpaid — LOP wins, so Sat/Sun count as ${code}.`
        : `Different leave types — the rule takes the paid side, so Sat/Sun count as ${code}.`;
  }
  if (counted && satHoliday && !offDayMayCount('HOLIDAY', rule)) {
    text += ' Sat is a declared holiday and holidays are never counted, so Sat stays paid.';
  }
  return lead + text;
}

/** Thu–Tue with leave on Fri and Mon, worked out by the company's rule. */
export function previewSandwich(
  rule: SandwichRule,
  fri: PreviewType,
  mon: PreviewType,
  { satHoliday, separate, lop }: { satHoliday: boolean; separate: boolean; lop?: PreviewType }
): PreviewResult {
  const planned: PlannedDay[] = [
    { date: 'thu', kind: 'WORK', leaveMasterId: null },
    { date: 'fri', kind: 'WORK', leaveMasterId: fri.id },
    { date: 'sat', kind: satHoliday ? 'HOLIDAY' : 'WEEKLY_OFF', leaveMasterId: null },
    { date: 'sun', kind: 'WEEKLY_OFF', leaveMasterId: null },
    { date: 'mon', kind: 'WORK', leaveMasterId: mon.id },
    { date: 'tue', kind: 'WORK', leaveMasterId: null },
  ];
  const byId = (id: number) => (id === fri.id ? fri : id === mon.id ? mon : id === lop?.id ? lop : undefined);
  // Two separate requests only join when the company's rule says so (applyNeighbourSandwich).
  const filled = separate && !rule.acrossRequests ? planned : fillOffDays(planned, (id) => {
    const t = byId(id);
    return t ? sideOf(t) : undefined;
  }, rule, lop?.id ?? null);

  const days = filled.map((d, i) => ({ label: LABELS[i], kind: d.kind, type: d.leaveMasterId != null ? byId(d.leaveMasterId) ?? null : null }));
  const counts = new Map<number, { type: PreviewType; days: number }>();
  for (const d of days) {
    if (!d.type) continue;
    const c = counts.get(d.type.id) ?? { type: d.type, days: 0 };
    c.days += 1;
    counts.set(d.type.id, c);
  }
  const parts = [...counts.values()];
  return { days, reason: reasonFor(rule, fri, mon, satHoliday, separate), parts, total: parts.reduce((s, p) => s + p.days, 0) };
}

function tileStyle(d: PreviewDay) {
  if (d.type) {
    return d.type.isPaid
      ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)', borderColor: 'var(--primary)' }
      : { backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)', borderColor: 'var(--color-danger)' };
  }
  if (d.kind === 'WORK') return { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)', borderColor: 'var(--border-main)' };
  return { backgroundColor: 'var(--color-success-bg)', color: 'var(--color-success)', borderColor: 'var(--color-success)' };
}

const offWord = (kind: PreviewDay['kind']) => (kind === 'HOLIDAY' ? 'holiday' : kind === 'WEEKLY_OFF' ? 'week-off' : '');

function Swatch({ bg, border, label }: { bg: string; border: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-3 w-3 rounded" style={{ backgroundColor: bg, border: `1px solid ${border}` }} />
      {label}
    </span>
  );
}

function Tick({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-4 w-4" style={{ accentColor: 'var(--primary)' }} />
      {label}
    </label>
  );
}

const MIXED_SHORT: Record<MixedTypesRule, string> = { LOP_WINS: 'LOP wins', PAID_SIDE: 'Paid leave wins', NONE: 'Not counted', ALWAYS_LOP: 'Always LOP' };
const HOLIDAY_SHORT: Record<HolidayRule, string> = { LIKE_WEEKLY_OFF: 'Same as a weekly off', NEVER: 'Never counted' };
const sameRule = (a: SandwichRule, b: SandwichRule) => a.acrossRequests === b.acrossRequests && a.mixedTypes === b.mixedTypes && a.holidays === b.holidays;

/** Inside the viewer: the sample week, Pluto explaining it, and other rule choices to try. */
function SandwichViewerBody({ cardRule, types }: { cardRule: SandwichRule; types: PreviewType[] }) {
  // A copy to try other choices on; the card's rule is only changed and saved on the card.
  const [rule, setRule] = useState<SandwichRule>(cardRule);
  const [friPick, setFriPick] = useState<number | null>(null);
  const [monPick, setMonPick] = useState<number | null>(null);
  const [satHoliday, setSatHoliday] = useState(false);
  const [separate, setSeparate] = useState(false);

  const find = (id: number | null) => (id == null ? undefined : types.find((t) => t.id === id));
  const fri = find(friPick) ?? types.find((t) => t.code === 'CL') ?? types.find((t) => t.isPaid) ?? types[0];
  const mon = find(monPick) ?? types.find((t) => t.code === 'LOP') ?? types.find((t) => !t.isPaid) ?? types[0];
  // "Always LOP" with paid leave on both sides writes the off days as the company's unpaid type.
  const lop = types.find((t) => !t.isPaid);
  const result = previewSandwich(rule, fri, mon, { satHoliday, separate, lop });
  const options = types.map((t) => ({ value: String(t.id), label: `${t.code} — ${t.name}${t.isPaid ? '' : ' (unpaid)'}` }));
  const tickWord = (t: PreviewType) => `${t.code}'s own tick: ${t.countsSandwich ? 'On' : 'Off'}`;
  const trying = !sameRule(rule, cardRule);
  const setR = <K extends keyof SandwichRule>(k: K, v: SandwichRule[K]) => setRule((r) => ({ ...r, [k]: v }));

  return (
    <>
          <ViewerSection title="The week">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>Friday&apos;s leave</Label>
                <Select value={String(fri.id)} onChange={(v) => setFriPick(Number(v))} options={options} />
              </div>
              <div>
                <Label>Monday&apos;s leave</Label>
                <Select value={String(mon.id)} onChange={(v) => setMonPick(Number(v))} options={options} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
              <Tick checked={satHoliday} onChange={setSatHoliday} label="Saturday is a declared holiday" />
              <Tick checked={separate} onChange={setSeparate} label="Fri and Mon are two separate requests" />
            </div>

            <ol className="mt-4 grid grid-cols-6 gap-1.5 sm:gap-2" aria-label="Sample week">
              {result.days.map((d) => {
                const off = offWord(d.kind);
                const main = d.type ? d.type.code : d.kind === 'WORK' ? 'Work' : 'Paid off';
                return (
                  <li
                    key={`${d.label}-${main}`}
                    className="pluto-viewer__tile flex min-w-0 flex-col items-center rounded-xl border px-1 py-2.5 text-center"
                    style={{ ...tileStyle(d), borderStyle: off && d.type ? 'dashed' : 'solid', borderWidth: off ? 2 : 1 }}
                    aria-label={`${d.label}${off ? `, ${off}` : ''}: ${d.type ? `counts as ${d.type.code}` : main}`}
                  >
                    <span className="text-[11px] font-medium opacity-80">{d.label}</span>
                    <span className="truncate text-sm font-semibold sm:text-base">{main}</span>
                    <span className="h-4 text-[10px] opacity-80">{off}</span>
                  </li>
                );
              })}
            </ol>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              <Swatch bg="var(--primary-light)" border="var(--primary)" label="Paid leave" />
              <Swatch bg="var(--color-danger-bg)" border="var(--color-danger)" label="LOP / unpaid" />
              <Swatch bg="var(--color-success-bg)" border="var(--color-success)" label="Off day, stays paid" />
              <Swatch bg="var(--bg-subtle)" border="var(--border-main)" label="Working day" />
              <span>Dashed = off day counted as leave</span>
            </div>
          </ViewerSection>

          {/* Pluto explains the strip above. */}
          <PlutoSays
            sayKey={result.reason}
            headline={result.days[2].type || result.days[3].type ? 'Saturday and Sunday are counted' : 'Saturday and Sunday stay paid'}
          >
            <div className="mt-0.5 text-sm" style={{ color: 'var(--text-secondary)' }}>{result.reason}</div>
            <div className="mt-1.5 text-xs font-medium" style={{ color: 'var(--primary)' }}>
              Taken: {result.parts.map((p) => `${p.type.code} ${p.days}`).join(' + ')} = {result.total} day{result.total === 1 ? '' : 's'}
            </div>
            <div className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {fri.id === mon.id ? tickWord(fri) : `${tickWord(fri)} · ${tickWord(mon)}`} — each type&apos;s saved tick, set in its Applying tab.
            </div>
          </PlutoSays>

          <ViewerSection
            title="Try another rule"
            aside={
              trying ? (
                <span className="flex items-center gap-2 text-xs" style={{ color: 'var(--color-warning)' }}>
                  Trying only — not the card&apos;s rule
                  <button type="button" onClick={() => setRule(cardRule)} className="font-medium underline" style={{ color: 'var(--primary)' }}>
                    Back to the card&apos;s rule
                  </button>
                </span>
              ) : (
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Same as the card</span>
              )
            }
          >
            <div className="grid gap-3 md:grid-cols-3">
              <div>
                <Label>Separate requests</Label>
                <Segmented<'on' | 'off'>
                  label="Two separate requests"
                  value={rule.acrossRequests ? 'on' : 'off'}
                  onChange={(v) => setR('acrossRequests', v === 'on')}
                  options={[
                    { value: 'off', label: 'Only inside one request', title: 'Only days inside one request count' },
                    { value: 'on', label: 'Also between two requests', title: 'Also count them between two separate requests' },
                  ]}
                />
              </div>
              <div>
                <Label>Different leave types</Label>
                <Segmented<MixedTypesRule>
                  label="Different leave types"
                  value={rule.mixedTypes}
                  onChange={(v) => setR('mixedTypes', v)}
                  options={(Object.keys(MIXED_SHORT) as MixedTypesRule[]).map((v) => ({ value: v, label: MIXED_SHORT[v], title: MIXED_TYPES_LABEL[v] }))}
                />
              </div>
              <div>
                <Label>Declared holidays</Label>
                <Segmented<HolidayRule>
                  label="Declared holidays"
                  value={rule.holidays}
                  onChange={(v) => setR('holidays', v)}
                  options={(Object.keys(HOLIDAY_SHORT) as HolidayRule[]).map((v) => ({ value: v, label: HOLIDAY_SHORT[v], title: HOLIDAY_RULE_LABEL[v] }))}
                />
              </div>
            </div>
          </ViewerSection>
    </>
  );
}

/** The eye button for the Sandwich rule card; opens Pluto's viewer. */
export default function SandwichPreviewButton({ rule, types }: { rule: SandwichRule; types: PreviewType[] }) {
  if (types.length === 0) return null;
  return (
    <PlutoViewerButton
      title="Sandwich rule — see how it works"
      subtitle="A sample week with leave on Friday and Monday. Change anything below and watch Saturday and Sunday."
      footerNote="Nothing is saved here. Set the rule on the card and click Save rule."
    >
      <SandwichViewerBody cardRule={rule} types={types} />
    </PlutoViewerButton>
  );
}
