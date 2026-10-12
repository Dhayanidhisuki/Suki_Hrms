'use client';

/**
 * Visitor Directory — the admin's visitor master.
 *  • Visitor types: add new types + maintain the name list under each —
 *    the pass form's party field becomes a dropdown of these names and the
 *    dashboard counts passes/food against each one.
 *  • Food options: the Food Category / Food Type lists the pass form offers.
 *  • QR validity: the default validity (hours) for new passes.
 */

import { useCallback, useEffect, useState } from 'react';
import { PageHeader, useToast } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { fetchVisitorOptions } from '@/lib/visitor-form-fields';
import { fetchEmployeeRefs, toReportingManagerOptions } from '@/lib/employee-form-fields';
import type { FieldOption } from '@/components/ui/Field';
import { Clock, Mail, Plus, Settings2, Trash2, Users, UtensilsCrossed } from 'lucide-react';

interface Entry { id: number; visitorType: string; name: string; contact: string | null }
interface Opt { label: string; value: string }
interface GateConfig {
  defaultQrMaxScans: number;
  earlyCheckInGraceMinutes: number;
  checkOutGraceMinutes: number;
  checkoutReminderMinutes: number;
  financeEmails: string;
  allowEmergencyWalkIn: boolean;
  photoRequiredOnCheckIn: boolean;
  overdueEscalationEmpId: number | null;
}
const EMPTY_CFG: GateConfig = {
  defaultQrMaxScans: 10,
  earlyCheckInGraceMinutes: 0,
  checkOutGraceMinutes: 0,
  checkoutReminderMinutes: 30,
  financeEmails: '',
  allowEmergencyWalkIn: false,
  photoRequiredOnCheckIn: true,
  overdueEscalationEmpId: null,
};

export default function VisitorDirectoryPage() {
  const toast = useToast();
  const [types, setTypes] = useState<Opt[]>([]);
  const [activeType, setActiveType] = useState('');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [newType, setNewType] = useState('');
  const [foodCats, setFoodCats] = useState<Opt[]>([]);
  const [foodTypes, setFoodTypes] = useState<Opt[]>([]);
  const [newCat, setNewCat] = useState('');
  const [newFoodType, setNewFoodType] = useState('');
  const [qrHours, setQrHours] = useState('');
  const [cfg, setCfg] = useState<GateConfig>(EMPTY_CFG);
  const [employees, setEmployees] = useState<FieldOption[]>([]);
  const [saving, setSaving] = useState(false);

  const loadTypes = useCallback(async () => {
    const o = await fetchVisitorOptions().catch(() => null);
    if (o) {
      setTypes(o.visitor_type);
      setActiveType((cur) => cur || o.visitor_type[0]?.value || '');
      setFoodCats(o.visitor_food_category);
      setFoodTypes(o.visitor_food_type);
    }
  }, []);

  const load = useCallback(async () => {
    const res = await fetch('/api/visitor/directory');
    if (res.ok) {
      const j = await res.json();
      setEntries(j.data ?? []);
    }
    const c = await fetch('/api/visitor/config').then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (c) {
      if (c.defaultQrValidMinutes != null) setQrHours(String(Math.round(c.defaultQrValidMinutes / 60)));
      setCfg({
        defaultQrMaxScans: c.defaultQrMaxScans ?? EMPTY_CFG.defaultQrMaxScans,
        earlyCheckInGraceMinutes: c.earlyCheckInGraceMinutes ?? 0,
        checkOutGraceMinutes: c.checkOutGraceMinutes ?? 0,
        checkoutReminderMinutes: c.checkoutReminderMinutes ?? 30,
        financeEmails: c.financeEmails ?? '',
        allowEmergencyWalkIn: !!c.allowEmergencyWalkIn,
        photoRequiredOnCheckIn: !!c.photoRequiredOnCheckIn,
        overdueEscalationEmpId: c.overdueEscalationEmpId ?? null,
      });
    }
    fetchEmployeeRefs().then((l) => setEmployees(toReportingManagerOptions(l))).catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { void loadTypes(); void load(); }, 0);
    return () => clearTimeout(t);
  }, [loadTypes, load]);

  const inputCls = 'h-9 rounded-lg border px-3 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)]';
  const inputStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' };
  const cardCls = 'rounded-xl border p-4';
  const cardStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' };

  // ---- visitor types + food options (visitor dropdown master) ----
  const postOption = async (category: string, raw: string) => {
    const label = raw.trim().toUpperCase();
    if (!label) return;
    const res = await fetch('/api/visitor/options', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ category, label }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(j.error ?? 'Could not add'); return; }
    toast.success(`${label} added`);
    void loadTypes();
  };

  const removeOption = async (category: string, value: string) => {
    const res = await fetch(`/api/visitor/options?category=${encodeURIComponent(category)}&value=${encodeURIComponent(value)}`, { method: 'DELETE' });
    if (res.ok) { toast.success(`${value} removed`); void loadTypes(); }
    else toast.error('Remove failed');
  };

  const addType = () => void postOption('visitor_type', newType).then(() => setNewType(''));
  const addOption = (category: 'visitor_food_category' | 'visitor_food_type', value: string, clear: () => void) =>
    void postOption(category, value).then(clear);

  // ---- gate settings (merged from the old Settings page) ----
  const saveSettings = async () => {
    const hours = Number(qrHours);
    if (!hours || hours < 1) { toast.error('QR validity: enter hours (min 1)'); return; }
    const res = await fetch('/api/visitor/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        defaultQrValidMinutes: Math.round(hours * 60),
        defaultQrMaxScans: cfg.defaultQrMaxScans,
        earlyCheckInGraceMinutes: cfg.earlyCheckInGraceMinutes,
        checkOutGraceMinutes: cfg.checkOutGraceMinutes,
        checkoutReminderMinutes: cfg.checkoutReminderMinutes,
        financeEmails: cfg.financeEmails || null,
        allowEmergencyWalkIn: cfg.allowEmergencyWalkIn,
        photoRequiredOnCheckIn: cfg.photoRequiredOnCheckIn,
        overdueEscalationEmpId: cfg.overdueEscalationEmpId ?? '',
      }),
    });
    if (res.ok) toast.success('Gate settings saved');
    else {
      const j = await res.json().catch(() => ({}));
      toast.error(j.error ?? 'Save failed');
    }
  };

  // ---- name entries ----
  const add = async () => {
    if (!activeType || !name.trim()) return;
    setSaving(true);
    try {
      const res = await fetch('/api/visitor/directory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ visitorType: activeType, name: name.trim(), contact: contact.trim() || undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { toast.error(j.error ?? 'Add failed'); return; }
      toast.success(`${name.trim()} added`);
      setName('');
      setContact('');
      void load();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: number, n: string) => {
    const res = await fetch(`/api/visitor/directory?id=${id}`, { method: 'DELETE' });
    if (res.ok) { toast.success(`${n} removed`); void load(); }
    else toast.error('Remove failed');
  };

  const typeEntries = entries.filter((e) => e.visitorType === activeType);
  const typeLabel = types.find((t) => t.value === activeType)?.label ?? activeType;
  const optionList = (list: Opt[], value: string, setValue: (v: string) => void, cat: 'visitor_food_category' | 'visitor_food_type', placeholder: string) => (
    <div className="min-w-0 flex-1">
      <div className="mb-2 flex items-center gap-2">
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={placeholder}
          className={`${inputCls} flex-1`} style={inputStyle}
          onKeyDown={(e) => { if (e.key === 'Enter') void addOption(cat, value, () => setValue('')); }} />
        <button type="button" onClick={() => void addOption(cat, value, () => setValue(''))}
          className="flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white"
          style={{ backgroundColor: 'var(--primary)' }}>
          <Plus className="h-3.5 w-3.5" /> Add
        </button>
      </div>
      <ul className="divide-y text-sm" style={{ borderColor: 'var(--border-main)' }}>
        {list.length === 0 && <li className="py-3 text-xs" style={{ color: 'var(--text-muted)' }}>None yet.</li>}
        {list.map((o) => (
          <li key={o.value} className="flex items-center justify-between py-1.5">
            <span style={{ color: 'var(--text-primary)' }}>{o.label}</span>
            <button type="button" onClick={() => void removeOption(cat, o.value)} aria-label={`Remove ${o.label}`}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-500">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <PageHeader
        eyebrow="Visitor"
        title="Directory"
        description="Visitor types, their party name lists, food options and QR validity — everything the pass form offers."
      />

      {/* Visitor types + add-type */}
      <div className="flex flex-wrap items-center gap-2">
        {types.map((t) => (
          <button key={t.value} type="button" onClick={() => setActiveType(t.value)}
            className="rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors"
            style={activeType === t.value
              ? { backgroundColor: 'var(--primary)', color: '#fff' }
              : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)', border: '1px solid var(--border-main)' }}>
            {t.label}
          </button>
        ))}
        <div className="flex items-center gap-1.5">
          <input value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="New type…"
            className={`${inputCls} w-32`} style={inputStyle}
            onKeyDown={(e) => { if (e.key === 'Enter') void addType(); }} />
          <button type="button" onClick={() => void addType()}
            className="flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--primary)' }}>
            <Plus className="h-3.5 w-3.5" /> Type
          </button>
        </div>
      </div>

      {/* Names under the active type */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={`${typeLabel} name`}
          className={`${inputCls} min-w-48 flex-1`} style={inputStyle}
          onKeyDown={(e) => { if (e.key === 'Enter') void add(); }} />
        <input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contact (optional)"
          className={`${inputCls} min-w-40 flex-1`} style={inputStyle} />
        <button type="button" onClick={() => void add()} disabled={saving || !name.trim()}
          className="flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          style={{ backgroundColor: 'var(--primary)' }}>
          <Plus className="h-4 w-4" /> Add
        </button>
      </div>

      <div className="rounded-xl border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        {typeEntries.length === 0 ? (
          <p className="flex items-center gap-2 px-4 py-8 text-sm" style={{ color: 'var(--text-muted)' }}>
            <Users className="h-4 w-4" /> No {typeLabel.toLowerCase()} entries yet — add one above.
          </p>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--border-main)' }}>
            {typeEntries.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{e.name}</p>
                  {e.contact && <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{e.contact}</p>}
                </div>
                <button type="button" onClick={() => void remove(e.id, e.name)} aria-label={`Remove ${e.name}`}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-rose-500/15 hover:text-rose-500">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Food options */}
      <div className={cardCls} style={cardStyle}>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          <UtensilsCrossed className="h-4 w-4" style={{ color: 'var(--primary)' }} /> Food Options
          <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>— shown when Food Required = Yes on a pass</span>
        </h3>
        <div className="flex flex-wrap gap-6">
          {optionList(foodCats, newCat, setNewCat, 'visitor_food_category', 'Food category…')}
          {optionList(foodTypes, newFoodType, setNewFoodType, 'visitor_food_type', 'Food type…')}
        </div>
      </div>

      {/* Gate settings — the old Visitor → Settings page lives here now */}
      <div className={cardCls} style={cardStyle}>
        <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          <Settings2 className="h-4 w-4" style={{ color: 'var(--primary)' }} /> QR &amp; Gate Rules
        </h3>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          {[
            { label: 'Default QR Validity', unit: 'hours', value: qrHours, set: (x: string) => setQrHours(x), help: 'Used when a pass has none of its own' },
            { label: 'Max QR Scans', unit: '', value: String(cfg.defaultQrMaxScans), set: (x: string) => setCfg((c) => ({ ...c, defaultQrMaxScans: Number(x) || 0 })), help: 'Per-pass scan cap' },
            { label: 'Early Check-In Grace', unit: 'min', value: String(cfg.earlyCheckInGraceMinutes), set: (x: string) => setCfg((c) => ({ ...c, earlyCheckInGraceMinutes: Number(x) || 0 })), help: 'Allowed in this early' },
            { label: 'Check-Out Grace', unit: 'min', value: String(cfg.checkOutGraceMinutes), set: (x: string) => setCfg((c) => ({ ...c, checkOutGraceMinutes: Number(x) || 0 })), help: 'Out scan stays valid this long past window' },
            { label: 'Checkout Reminder', unit: 'min', value: String(cfg.checkoutReminderMinutes), set: (x: string) => setCfg((c) => ({ ...c, checkoutReminderMinutes: Number(x) || 0 })), help: 'Mail lead before planned out (0 = off)' },
          ].map((f) => (
            <div key={f.label}>
              <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>{f.label}{f.unit ? ` (${f.unit})` : ''}</label>
              <input type="number" min={0} value={f.value} onChange={(e) => f.set(e.target.value)}
                className={inputCls} style={inputStyle} />
              <p className="mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>{f.help}</p>
            </div>
          ))}
          <div>
            <label className="mb-1 block text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>Overdue Escalation Contact</label>
            <SearchableSelect
              value={cfg.overdueEscalationEmpId != null ? String(cfg.overdueEscalationEmpId) : ''}
              onChange={(val) => setCfg((c) => ({ ...c, overdueEscalationEmpId: val ? Number(val) : null }))}
              options={employees}
              placeholder="—"
            />
            <p className="mt-0.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>Alerted when a visitor overstays</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-6 border-t pt-4" style={{ borderColor: 'var(--border-main)' }}>
          {[
            { label: 'Allow Emergency Walk-In', key: 'allowEmergencyWalkIn' as const, help: 'Walk-ins admit as APPROVED immediately' },
            { label: 'Photo Required at Check-In', key: 'photoRequiredOnCheckIn' as const, help: 'Live photo lands on the mini pass' },
          ].map((f) => (
            <label key={f.key} className="flex cursor-pointer items-start gap-2.5 text-sm" style={{ color: 'var(--text-primary)' }}>
              <input type="checkbox" checked={cfg[f.key]} onChange={(e) => setCfg((c) => ({ ...c, [f.key]: e.target.checked }))}
                className="mt-0.5 h-4 w-4 accent-[var(--primary)]" />
              <span>
                <span className="block font-medium">{f.label}</span>
                <span className="block text-[10px]" style={{ color: 'var(--text-muted)' }}>{f.help}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Finance */}
      <div className={`${cardCls} flex flex-wrap items-center gap-3`} style={cardStyle}>
        <Mail className="h-4 w-4" style={{ color: 'var(--primary)' }} />
        <div className="mr-auto min-w-0 flex-1">
          <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Finance Team Emails</p>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Comma-separated — the dashboard&apos;s &quot;Send to Finance&quot; mails food-coupon counts here.</p>
          <input value={cfg.financeEmails} onChange={(e) => setCfg((c) => ({ ...c, financeEmails: e.target.value }))}
            placeholder="finance@company.com, accounts@company.com"
            className={`${inputCls} mt-2 w-full`} style={inputStyle} />
        </div>
        <button type="button" onClick={() => void saveSettings()}
          className="rounded-lg px-4 py-2 text-sm font-semibold text-white"
          style={{ backgroundColor: 'var(--primary)' }}>
          <Clock className="mr-1 inline h-3.5 w-3.5" /> Save Settings
        </button>
      </div>
    </div>
  );
}
