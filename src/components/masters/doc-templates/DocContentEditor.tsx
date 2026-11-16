/**
 * The letter editor: title, greeting and sections. Each section has its
 * default wording and any number of variants — "different wording for"
 * people a rule matches (designation, grade, department, employee type,
 * employment type, unit). The toolbar inserts **bold**, *italic*, lists,
 * {{placeholders}} and [[locked blocks]] at the cursor.
 */

'use client';

import { useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bold, Braces, GitBranch, Italic, List, ListOrdered, Lock, Plus, Trash2 } from 'lucide-react';
import { Button, MultiSelect, StatusBadge, useConfirm } from '@/components/ui';
import {
  EMPTY_RULES, LOCKED_BLOCKS, PLACEHOLDERS, newId,
  type DocSection, type LetterContent, type SectionVariant, type VariantRules,
} from '@/lib/doc-templates/content';
import { inputCls, inputStyle, labelCls, labelStyle, Toggle } from './shared';

export type Lookups = {
  designations: { value: number; label: string }[];
  grades: { value: number; label: string }[];
  departments: { value: number; label: string }[];
  employeeTypes: { value: number; label: string }[];
  units: { value: number; label: string }[];
  employmentTypes: string[];
};

const RULE_FIELDS: { key: keyof VariantRules; label: string; lookup: keyof Lookups }[] = [
  { key: 'designationIds', label: 'Designation', lookup: 'designations' },
  { key: 'gradeIds', label: 'Grade', lookup: 'grades' },
  { key: 'departmentIds', label: 'Department', lookup: 'departments' },
  { key: 'employeeTypeIds', label: 'Employee type', lookup: 'employeeTypes' },
  { key: 'employmentTypes', label: 'Employment type (offer)', lookup: 'employmentTypes' },
  { key: 'unitIds', label: 'Unit / location', lookup: 'units' },
];

/** "Driver, Helper · Grade E2" — what a variant's rules say, for chips and summaries. */
export function rulesSummary(rules: VariantRules, lookups: Lookups | null): string {
  if (!lookups) return '';
  const parts: string[] = [];
  for (const f of RULE_FIELDS) {
    const vals = rules[f.key] as (number | string)[];
    if (!vals.length) continue;
    const names = f.key === 'employmentTypes'
      ? (vals as string[])
      : (vals as number[]).map((v) => (lookups[f.lookup] as { value: number; label: string }[]).find((o) => o.value === v)?.label ?? `#${v}`);
    parts.push(`${f.label}: ${names.join(', ')}`);
  }
  return parts.join(' · ') || 'No rule yet — it will not be used';
}

type Target = { sectionId: string; variantId: string | null } | 'greeting';

export default function DocContentEditor({ content, onChange, lookups }: {
  content: LetterContent;
  onChange: (c: LetterContent) => void;
  lookups: Lookups | null;
}) {
  const { confirm } = useConfirm();
  // Which wording is open in each section: null = the section's default.
  const [openVariant, setOpenVariant] = useState<Record<string, string | null>>({});
  const [placeholderOpen, setPlaceholderOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const refs = useRef(new Map<string, HTMLTextAreaElement | HTMLInputElement | null>());
  const lastTarget = useRef<Target | null>(null);

  const groups = useMemo(() => {
    const m = new Map<string, typeof PLACEHOLDERS>();
    for (const p of PLACEHOLDERS) m.set(p.group, [...(m.get(p.group) ?? []), p]);
    return [...m.entries()];
  }, []);

  const keyOf = (t: Target) => (t === 'greeting' ? 'greeting' : `${t.sectionId}:${t.variantId ?? ''}`);

  const updateSection = (id: string, patch: Partial<DocSection>) =>
    onChange({ ...content, sections: content.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const updateVariant = (sid: string, vid: string, patch: Partial<SectionVariant>) =>
    onChange({
      ...content,
      sections: content.sections.map((s) => (s.id === sid ? { ...s, variants: s.variants.map((v) => (v.id === vid ? { ...v, ...patch } : v)) } : s)),
    });

  const textOf = (t: Target): string => {
    if (t === 'greeting') return content.greeting;
    const s = content.sections.find((x) => x.id === t.sectionId);
    if (!s) return '';
    return t.variantId ? s.variants.find((v) => v.id === t.variantId)?.body ?? '' : s.body;
  };
  const setTextOf = (t: Target, text: string) => {
    if (t === 'greeting') onChange({ ...content, greeting: text });
    else if (t.variantId) updateVariant(t.sectionId, t.variantId, { body: text });
    else updateSection(t.sectionId, { body: text });
  };

  /** Insert at the cursor of the field last used; wrap the selection for bold / italic. */
  const insert = (before: string, after = '', blockLine = false) => {
    const t = lastTarget.current ?? (content.sections[0] ? { sectionId: content.sections[0].id, variantId: openVariant[content.sections[0].id] ?? null } : null);
    if (!t) return;
    if (blockLine && t === 'greeting') return;
    const el = refs.current.get(keyOf(t));
    const value = textOf(t);
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    let ins = before + value.slice(start, end) + after;
    if (blockLine) {
      const needsNlBefore = start > 0 && value[start - 1] !== '\n';
      ins = `${needsNlBefore ? '\n' : ''}${before}\n`;
    }
    const next = value.slice(0, start) + ins + value.slice(end);
    setTextOf(t, next);
    requestAnimationFrame(() => {
      el?.focus();
      const pos = start + ins.length - (blockLine ? 0 : after.length);
      el?.setSelectionRange(pos, pos);
    });
  };
  const listify = (ordered: boolean) => {
    const t = lastTarget.current;
    if (!t || t === 'greeting') return;
    const el = refs.current.get(keyOf(t));
    const value = textOf(t);
    const start = value.lastIndexOf('\n', (el?.selectionStart ?? value.length) - 1) + 1;
    const endRaw = value.indexOf('\n', el?.selectionEnd ?? value.length);
    const end = endRaw < 0 ? value.length : endRaw;
    const lines = value.slice(start, end).split('\n').map((l, i) => (l.trim() ? `${ordered ? `${i + 1}.` : '-'} ${l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')}` : l));
    setTextOf(t, value.slice(0, start) + lines.join('\n') + value.slice(end));
  };

  const addSection = () => {
    const s: DocSection = { id: newId('s'), heading: 'New section', showHeading: true, body: '', variants: [] };
    onChange({ ...content, sections: [...content.sections, s] });
  };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= content.sections.length) return;
    const next = [...content.sections];
    [next[i], next[j]] = [next[j], next[i]];
    onChange({ ...content, sections: next });
  };
  const removeSection = async (s: DocSection) => {
    if (!(await confirm({ title: `Delete “${s.heading}”?`, message: 'The section and its variants are removed from this draft.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    onChange({ ...content, sections: content.sections.filter((x) => x.id !== s.id) });
  };
  const addVariant = (s: DocSection) => {
    const v: SectionVariant = { id: newId('v'), label: `Variant ${s.variants.length + 1}`, rules: { ...EMPTY_RULES }, body: s.body };
    updateSection(s.id, { variants: [...s.variants, v] });
    setOpenVariant((o) => ({ ...o, [s.id]: v.id }));
  };
  const removeVariant = async (s: DocSection, v: SectionVariant) => {
    if (!(await confirm({ title: `Delete the “${v.label}” wording?`, message: 'People it matched get the default wording again.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    updateSection(s.id, { variants: s.variants.filter((x) => x.id !== v.id) });
    setOpenVariant((o) => ({ ...o, [s.id]: null }));
  };

  const tb = 'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs transition hover:opacity-80';
  const tbStyle = { borderColor: 'var(--border-main)', background: 'var(--bg-card)', color: 'var(--text-primary)' } as const;

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <label className="block">
          <span className={labelCls} style={labelStyle}>Document title</span>
          <input value={content.title} onChange={(e) => onChange({ ...content, title: e.target.value })} maxLength={150} className={inputCls} style={inputStyle} />
        </label>
        <label className="block">
          <span className={labelCls} style={labelStyle}>Greeting (leave empty for certificates)</span>
          <input
            ref={(el) => { refs.current.set('greeting', el); }}
            value={content.greeting}
            onFocus={() => { lastTarget.current = 'greeting'; }}
            onChange={(e) => onChange({ ...content, greeting: e.target.value })}
            maxLength={200} placeholder="Dear {{Employee Name}}," className={inputCls} style={inputStyle}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-5 text-sm" style={{ color: 'var(--text-primary)' }}>
        <span className="flex items-center gap-2"><Toggle on={content.showRefDate} onChange={(v) => onChange({ ...content, showRefDate: v })} /> Reference no. and date</span>
        <span className="flex items-center gap-2"><Toggle on={content.showSignature} onChange={(v) => onChange({ ...content, showSignature: v })} /> Signature block at the end</span>
      </div>

      {/* toolbar */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-1.5 rounded-lg border p-2" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
        <button type="button" className={tb} style={tbStyle} title="Bold" onMouseDown={(e) => e.preventDefault()} onClick={() => insert('**', '**')}><Bold className="h-3.5 w-3.5" /></button>
        <button type="button" className={tb} style={tbStyle} title="Italic" onMouseDown={(e) => e.preventDefault()} onClick={() => insert('*', '*')}><Italic className="h-3.5 w-3.5" /></button>
        <button type="button" className={tb} style={tbStyle} title="Bulleted list" onMouseDown={(e) => e.preventDefault()} onClick={() => listify(false)}><List className="h-3.5 w-3.5" /></button>
        <button type="button" className={tb} style={tbStyle} title="Numbered list" onMouseDown={(e) => e.preventDefault()} onClick={() => listify(true)}><ListOrdered className="h-3.5 w-3.5" /></button>
        <div className="relative">
          <button type="button" className={tb} style={tbStyle} onMouseDown={(e) => e.preventDefault()} onClick={() => { setPlaceholderOpen((o) => !o); setBlockOpen(false); }}>
            <Braces className="h-3.5 w-3.5" /> Placeholder
          </button>
          {placeholderOpen && (
            <div className="absolute left-0 top-8 z-20 max-h-80 w-72 overflow-y-auto rounded-lg border p-1 shadow-lg" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
              {groups.map(([g, items]) => (
                <div key={g}>
                  <div className="px-2 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{g}</div>
                  {items.map((p) => (
                    <button
                      key={p.name} type="button" onMouseDown={(e) => e.preventDefault()}
                      onClick={() => { insert(`{{${p.name}}}`); setPlaceholderOpen(false); }}
                      className="flex w-full items-baseline justify-between gap-2 rounded px-2 py-1 text-left text-xs hover:opacity-80"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      <span>{p.name}</span>
                      {p.hint && <span className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>{p.hint}</span>}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="relative">
          <button type="button" className={tb} style={tbStyle} onMouseDown={(e) => e.preventDefault()} onClick={() => { setBlockOpen((o) => !o); setPlaceholderOpen(false); }}>
            <Lock className="h-3.5 w-3.5" /> Locked block
          </button>
          {blockOpen && (
            <div className="absolute left-0 top-8 z-20 w-72 rounded-lg border p-1 shadow-lg" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
              {(Object.entries(LOCKED_BLOCKS) as [string, string][]).map(([k, label]) => (
                <button
                  key={k} type="button" onMouseDown={(e) => e.preventDefault()}
                  onClick={() => { insert(`[[${k}]]`, '', true); setBlockOpen(false); }}
                  className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-xs hover:opacity-80" style={{ color: 'var(--text-primary)' }}
                >
                  <span>{label}</span><span className="font-mono text-[10px]" style={{ color: 'var(--text-muted)' }}>[[{k}]]</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <span className="ml-auto text-[11px]" style={{ color: 'var(--text-muted)' }}>
          **bold** · *italic* · “- ” list · blank line = new paragraph
        </span>
      </div>

      {content.sections.map((s, i) => {
        const vid = openVariant[s.id] ?? null;
        const variant = vid ? s.variants.find((v) => v.id === vid) ?? null : null;
        const target: Target = { sectionId: s.id, variantId: variant?.id ?? null };
        return (
          <div key={s.id} className="rounded-xl border" style={{ borderColor: s.variants.length ? 'var(--primary)' : 'var(--border-main)', background: 'var(--bg-card)' }}>
            <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2" style={{ borderColor: 'var(--border-main)' }}>
              <input
                value={s.heading} onChange={(e) => updateSection(s.id, { heading: e.target.value })} maxLength={150}
                className="min-w-[160px] flex-1 rounded border-0 bg-transparent px-1 py-0.5 text-sm font-semibold outline-none focus:ring-1"
                style={{ color: 'var(--text-primary)' }} aria-label="Section heading"
              />
              <span className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                <Toggle on={s.showHeading} onChange={(v) => updateSection(s.id, { showHeading: v })} title="Print the heading" /> Print heading
              </span>
              <button type="button" title="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 disabled:opacity-30" style={{ color: 'var(--text-muted)' }}><ArrowUp className="h-3.5 w-3.5" /></button>
              <button type="button" title="Move down" disabled={i === content.sections.length - 1} onClick={() => move(i, 1)} className="rounded p-1 disabled:opacity-30" style={{ color: 'var(--text-muted)' }}><ArrowDown className="h-3.5 w-3.5" /></button>
              <button type="button" title="Delete section" onClick={() => void removeSection(s)} className="rounded p-1" style={{ color: 'var(--color-danger)' }}><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
            <div className="space-y-2 p-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>Wording for:</span>
                {[{ id: null as string | null, label: 'Everyone else' }, ...s.variants.map((v) => ({ id: v.id as string | null, label: v.label }))].map((opt) => {
                  const on = (vid ?? null) === opt.id;
                  return (
                    <button
                      key={opt.id ?? 'default'} type="button"
                      onClick={() => setOpenVariant((o) => ({ ...o, [s.id]: opt.id }))}
                      className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                      style={on ? { background: 'var(--primary)', color: '#fff' } : { background: 'var(--bg-subtle)', color: 'var(--text-secondary, var(--text-primary))' }}
                    >
                      {opt.id ? <GitBranch className="mr-1 inline h-3 w-3" /> : null}{opt.label}
                    </button>
                  );
                })}
                <button type="button" onClick={() => addVariant(s)} className="rounded-full border border-dashed px-2.5 py-0.5 text-xs" style={{ borderColor: 'var(--border-strong, var(--border-main))', color: 'var(--primary)' }}>
                  <Plus className="mr-0.5 inline h-3 w-3" />Different wording for…
                </button>
              </div>

              {variant && (
                <div className="space-y-2 rounded-lg border p-2.5" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-subtle)' }}>
                  <div className="flex items-center gap-2">
                    <input
                      value={variant.label} onChange={(e) => updateVariant(s.id, variant.id, { label: e.target.value })} maxLength={100}
                      className={inputCls} style={inputStyle} aria-label="Variant name" placeholder="Driver"
                    />
                    <Button size="xs" variant="ghost" onClick={() => void removeVariant(s, variant)}><Trash2 className="mr-1 h-3.5 w-3.5" />Delete</Button>
                  </div>
                  <div className="grid gap-2 md:grid-cols-3">
                    {RULE_FIELDS.map((f) => {
                      const options = f.key === 'employmentTypes'
                        ? (lookups?.employmentTypes ?? []).map((t) => ({ value: t, label: t }))
                        : ((lookups?.[f.lookup] as { value: number; label: string }[] | undefined) ?? []).map((o) => ({ value: String(o.value), label: o.label }));
                      const values = (variant.rules[f.key] as (number | string)[]).map(String);
                      return (
                        <div key={f.key}>
                          <span className={labelCls} style={labelStyle}>{f.label}</span>
                          <MultiSelect
                            values={values}
                            options={options}
                            placeholder="Any"
                            onChange={(vals) => updateVariant(s.id, variant.id, {
                              rules: { ...variant.rules, [f.key]: f.key === 'employmentTypes' ? vals : vals.map(Number) },
                            })}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    Used for: {rulesSummary(variant.rules, lookups)}. When several variants match, the most specific wins (designation, then grade, department, type, unit).
                  </div>
                </div>
              )}

              <textarea
                ref={(el) => { refs.current.set(keyOf(target), el); }}
                value={textOf(target)}
                onFocus={() => { lastTarget.current = target; }}
                onChange={(e) => setTextOf(target, e.target.value)}
                rows={Math.min(18, Math.max(4, textOf(target).split('\n').length + 1))}
                className={`${inputCls} font-mono text-[13px] leading-relaxed`}
                style={inputStyle}
                placeholder="Write this section. Use the toolbar to add placeholders and locked blocks."
              />
              {s.variants.length > 0 && !variant && (
                <div className="flex flex-wrap gap-1.5">
                  {s.variants.map((v) => (
                    <StatusBadge key={v.id} tone="info" size="xs" title={rulesSummary(v.rules, lookups)}>{v.label}</StatusBadge>
                  ))}
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>get their own wording; everyone else gets this.</span>
                </div>
              )}
            </div>
          </div>
        );
      })}

      <Button variant="secondary" size="sm" onClick={addSection}><Plus className="mr-1 h-3.5 w-3.5" />Add section</Button>
    </div>
  );
}
