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
import { ConfirmDialog, PageHeader, useToast } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { fetchVisitorOptions } from '@/lib/visitor-form-fields';
import { fetchCurrentUser } from '@/lib/currentUser';
import { fetchEmployeeRefs, toReportingManagerOptions } from '@/lib/employee-form-fields';
import type { FieldOption } from '@/components/ui/Field';
import { Clock, DoorOpen, ListChecks, Mail, Plus, Settings2, Trash2, UtensilsCrossed } from 'lucide-react';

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
  const [newType, setNewType] = useState('');
  const [foodCats, setFoodCats] = useState<Opt[]>([]);
  const [foodTypes, setFoodTypes] = useState<Opt[]>([]);
  const [newCat, setNewCat] = useState('');
  const [newFoodType, setNewFoodType] = useState('');
  const [qrHours, setQrHours] = useState('');
  const [cfg, setCfg] = useState<GateConfig>(EMPTY_CFG);
  const [employees, setEmployees] = useState<FieldOption[]>([]);
  const [gates, setGates] = useState<{ id: number; name: string }[]>([]);
  const [newGate, setNewGate] = useState('');
  const [purposes, setPurposes] = useState<{ id: number; visitorType: string; label: string; value: string }[]>([]);
  const [newPurpose, setNewPurpose] = useState('');
  const [typeToRemove, setTypeToRemove] = useState<Opt | null>(null);
  // Types, food options, gate rules and finance mails are company-admin
  // only (the options API already refuses anyone else). Other visitor roles,
  // e.g. Security, keep the party name lists — that's their gate-side job.
  const [canManage, setCanManage] = useState(false);
  useEffect(() => {
    fetchCurrentUser().then((u) => setCanManage(!!u && (u.isSuperAdmin || u.roleCode === 'company-admin'))).catch(() => {});
  }, []);

  const loadTypes = useCallback(async () => {
    const o = await fetchVisitorOptions().catch(() => null);
    if (o) {
      setTypes(o.visitor_type);
      setActiveType((cur) => cur || o.visitor_type[0]?.value || '');
      setFoodCats(o.visitor_food_category);
      setFoodTypes(o.visitor_food_type);
    }
  }, []);

  const loadPurposes = useCallback(async () => {
    const res = await fetch('/api/visitor/purposes').catch(() => null);
    if (res?.ok) setPurposes((await res.json()).data ?? []);
  }, []);

  const loadGates = useCallback(async () => {
    const res = await fetch('/api/visitor/gates').catch(() => null);
    if (res?.ok) setGates((await res.json()).data ?? []);
  }, []);

  const load = useCallback(async () => {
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
    const t = setTimeout(() => { void loadTypes(); void load(); void loadGates(); void loadPurposes(); }, 0);
    return () => clearTimeout(t);
  }, [loadTypes, load, loadGates, loadPurposes]);

  const addPurpose = async () => {
    const label = newPurpose.trim();
    if (!label || !activeType) return;
    const res = await fetch('/api/visitor/purposes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ visitorType: activeType, label }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(j.error ?? 'Could not add purpose'); return; }
    toast.success(`${label.toUpperCase()} added to ${activeType.replace(/_/g, ' ').toLowerCase()}`);
    setNewPurpose('');
    void loadPurposes();
  };

  const removePurpose = async (pu: { id: number; label: string }) => {
    const res = await fetch(`/api/visitor/purposes?id=${pu.id}`, { method: 'DELETE' });
    if (!res.ok) { toast.error('Could not remove purpose'); return; }
    toast.success(`${pu.label} removed`);
    void loadPurposes();
  };

  const addGate = async () => {
    const name = newGate.trim();
    if (!name) return;
    const res = await fetch('/api/visitor/gates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(j.error ?? 'Could not add gate'); return; }
    toast.success(`${name} added`);
    setNewGate('');
    void loadGates();
  };

  const removeGate = async (g: { id: number; name: string }) => {
    const res = await fetch(`/api/visitor/gates?id=${g.id}`, { method: 'DELETE' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { toast.error(j.error ?? 'Could not remove gate'); return; }
    toast.success(`${g.name} removed`);
    void loadGates();
  };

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
        description={canManage
          ? 'Visitor types, purposes, gates, food options and QR validity — everything the pass form offers.'
          : 'Visitor types, purposes and gates the pass form offers.'}
      />

      {/* Visitor types + add-type */}
      <div className="flex flex-wrap items-center gap-2">
        {types.map((t) => {
          const on = activeType === t.value;
          return (
            <span key={t.value} className="inline-flex items-center overflow-hidden rounded-xl text-xs font-semibold transition-colors"
              style={on
                ? { backgroundColor: 'var(--primary)', color: '#fff' }
                : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)', border: '1px solid var(--border-main)' }}>
              <button type="button" onClick={() => setActiveType(t.value)} className={canManage ? 'py-2 pl-3.5 pr-2' : 'px-3.5 py-2'}>
                {t.label}
              </button>
              {canManage && (
                <button type="button" onClick={() => {
                  // Every pass needs a visitor type — never leave the form with none.
                  if (types.length <= 1) { toast.error('Keep at least one visitor type — add the replacement first, then delete this one.'); return; }
                  setTypeToRemove(t);
                }} aria-label={`Delete ${t.label}`} title={`Delete ${t.label}`}
                  className="flex h-full items-center py-2 pl-1 pr-2.5 opacity-70 hover:opacity-100 hover:text-rose-500">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </span>
          );
        })}
        {canManage && <div className="flex items-center gap-1.5">
          <input value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="New type…"
            className={`${inputCls} w-32`} style={inputStyle}
            onKeyDown={(e) => { if (e.key === 'Enter') void addType(); }} />
          <button type="button" onClick={() => void addType()}
            className="flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white"
            style={{ backgroundColor: 'var(--primary)' }}>
            <Plus className="h-3.5 w-3.5" /> Type
          </button>
        </div>}
      </div>

      {/* Purposes of visit for the selected type */}
      {activeType && (
        <div className={cardCls} style={cardStyle}>
          <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            <ListChecks className="h-4 w-4" style={{ color: 'var(--primary)' }} /> Purposes — {typeLabel}
            <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>— the Purpose dropdown shows only these once a pass is for this visitor type</span>
          </h3>
          {canManage && (
            <div className="mb-3 mt-3 flex items-center gap-2">
              <input value={newPurpose} onChange={(e) => setNewPurpose(e.target.value)} placeholder={`Add a purpose for ${typeLabel.toLowerCase()}, e.g. Machine service`}
                className={`${inputCls} flex-1`} style={inputStyle} maxLength={150}
                onKeyDown={(e) => { if (e.key === 'Enter') void addPurpose(); }} />
              <button type="button" onClick={() => void addPurpose()} disabled={!newPurpose.trim()}
                className="flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white disabled:opacity-50"
                style={{ backgroundColor: 'var(--primary)' }}>
                <Plus className="h-3.5 w-3.5" /> Add Purpose
              </button>
            </div>
          )}
          {(() => {
            const mine = purposes.filter((x) => x.visitorType === activeType);
            if (mine.length === 0) {
              return <p className="py-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                No purposes for {typeLabel.toLowerCase()} yet{canManage ? ' — add one above' : ''}. Passes can't be requested for this type until it has at least one.
              </p>;
            }
            return (
              <ul className="flex flex-wrap gap-2">
                {mine.map((x) => (
                  <li key={x.id} className="flex items-center gap-1.5 rounded-xl border py-1 pl-3 text-sm font-medium"
                    style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)', paddingRight: canManage ? '0.25rem' : '0.75rem' }}>
                    {x.label}
                    {canManage && (
                      <button type="button" onClick={() => void removePurpose(x)} aria-label={`Remove ${x.label}`}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-500">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            );
          })()}
        </div>
      )}

      {canManage && <>
      {/* Gates — every pass is issued for one of these; Security logins are tied to one */}
      <div className={cardCls} style={cardStyle}>
        <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
          <DoorOpen className="h-4 w-4" style={{ color: 'var(--primary)' }} /> Gates
          <span className="text-xs font-normal" style={{ color: 'var(--text-muted)' }}>— employees pick one on a pass; each Security login is tied to one</span>
        </h3>
        <div className="mb-3 mt-3 flex items-center gap-2">
          <input value={newGate} onChange={(e) => setNewGate(e.target.value)} placeholder="Gate name, e.g. Gate 1 / Main Gate"
            className={`${inputCls} flex-1`} style={inputStyle} maxLength={100}
            onKeyDown={(e) => { if (e.key === 'Enter') void addGate(); }} />
          <button type="button" onClick={() => void addGate()} disabled={!newGate.trim()}
            className="flex h-9 items-center gap-1 rounded-lg px-3 text-xs font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--primary)' }}>
            <Plus className="h-3.5 w-3.5" /> Add Gate
          </button>
        </div>
        {gates.length === 0 ? (
          <p className="py-3 text-xs" style={{ color: 'var(--text-muted)' }}>No gates yet — add your first one above. Passes can't be requested until at least one exists.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {gates.map((g) => (
              <li key={g.id} className="flex items-center gap-1.5 rounded-xl border py-1 pl-3 pr-1 text-sm font-medium"
                style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
                {g.name}
                <button type="button" onClick={() => void removeGate(g)} aria-label={`Remove ${g.name}`}
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/15 hover:text-rose-500">
                  <Trash2 className="h-3.5 w-3.5" />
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
              <input type="number" step="any" min={0} value={f.value} onChange={(e) => f.set(e.target.value)}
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
      </>}

      <ConfirmDialog
        title="Delete visitor type"
        message={typeToRemove ? `Delete "${typeToRemove.label}"? It will no longer be offered on new passes. Existing passes keep it, but the supplier/customer names saved under it won't show until it is added again.` : ''}
        isOpen={typeToRemove !== null}
        onConfirm={async () => {
          const t = typeToRemove;
          setTypeToRemove(null);
          if (!t) return;
          await removeOption('visitor_type', t.value);
          setActiveType((cur) => (cur === t.value ? '' : cur));
        }}
        onClose={() => setTypeToRemove(null)}
      />
    </div>
  );
}
