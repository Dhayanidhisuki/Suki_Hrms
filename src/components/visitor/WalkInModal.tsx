'use client';

/**
 * Security Desk walk-in form — a visitor arrived without a pass. Asks for the
 * minimum, a reason (mandatory), and who they are meeting (searched by name or
 * code; Security has no employee access, so it uses /api/visitor/hosts).
 * A gate login registers for its own gate; the Security Lead picks a gate.
 */

import { useEffect, useRef, useState } from 'react';
import { DoorOpen, Search, UserRound, X } from 'lucide-react';
import { Button } from '@/components/ui';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { fetchVisitorOptions } from '@/lib/visitor-form-fields';
import type { FieldOption } from '@/components/ui/Field';
import type { CurrentUser } from '@/lib/currentUser';

interface Host { id: number; name: string; code: string | null; department: string | null }

export interface WalkInResult {
  id: number; gatePassNo: string; status: string; qrToken: string; gateName: string; emergency: boolean;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (r: WalkInResult) => void;
  me: CurrentUser | null;
}

const EMPTY = { visitorName: '', mobileNo: '', email: '', visitorTypeValue: '', partyName: '', purposeValue: '', noOfPersons: '1', walkInReason: '', gateId: '' };

export default function WalkInModal({ isOpen, onClose, onCreated, me }: Props) {
  const [v, setV] = useState(EMPTY);
  const [types, setTypes] = useState<FieldOption[]>([]);
  const [allPurposes, setAllPurposes] = useState<{ visitorType: string; label: string; value: string }[]>([]);
  const [gates, setGates] = useState<FieldOption[]>([]);
  const [directory, setDirectory] = useState<Record<string, string[]>>({});
  const [host, setHost] = useState<Host | null>(null);
  const [hostQuery, setHostQuery] = useState('');
  const [hostResults, setHostResults] = useState<Host[]>([]);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [serverErr, setServerErr] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isGateLogin = me?.roleCode === 'security';

  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => {
      setV(EMPTY); setHost(null); setHostQuery(''); setHostResults([]); setErrs({}); setServerErr('');
      fetchVisitorOptions().then((o) => { setTypes(o.visitor_type); }).catch(() => {});
      fetch('/api/visitor/purposes').then((r) => (r.ok ? r.json() : { data: [] })).then((j) => setAllPurposes(j.data ?? [])).catch(() => {});
      fetch('/api/visitor/gates').then((r) => (r.ok ? r.json() : { data: [] }))
        .then((j: { data: { id: number; name: string }[] }) => setGates((j.data ?? []).map((g) => ({ label: g.name, value: g.id })))).catch(() => {});
      fetch('/api/visitor/directory').then((r) => (r.ok ? r.json() : { data: [] })).then((j) => {
        const map: Record<string, string[]> = {};
        for (const d of (j.data ?? []) as { visitorType: string; name: string }[]) (map[d.visitorType] ??= []).push(d.name);
        setDirectory(map);
      }).catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, [isOpen]);

  // Debounced host search.
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const q = hostQuery.trim();
    if (host || q.length < 2) { timer.current = setTimeout(() => setHostResults([]), 0); return; }
    timer.current = setTimeout(() => {
      fetch(`/api/visitor/hosts?q=${encodeURIComponent(q)}`).then((r) => (r.ok ? r.json() : { data: [] }))
        .then((j: { data: Host[] }) => setHostResults(j.data ?? [])).catch(() => setHostResults([]));
    }, 250);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [hostQuery, host]);

  if (!isOpen) return null;

  const set = (k: keyof typeof EMPTY, val: string | number) => { setV((p) => ({ ...p, [k]: String(val) })); setErrs((p) => ({ ...p, [k]: '' })); };
  const partyList = directory[v.visitorTypeValue] ?? [];

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!v.visitorName.trim()) e.visitorName = 'Required';
    if (!/^\d{10}$/.test(v.mobileNo)) e.mobileNo = '10-digit number';
    if (v.email && !/^\S+@\S+\.\S+$/.test(v.email)) e.email = 'Invalid email';
    if (!v.visitorTypeValue) e.visitorTypeValue = 'Required';
    if (!v.purposeValue) e.purposeValue = 'Required';
    if (!host) e.host = 'Pick who they are meeting';
    if (v.walkInReason.trim().length < 3) e.walkInReason = 'Give the reason for the walk-in';
    if (!isGateLogin && !v.gateId) e.gateId = 'Select the gate';
    setErrs(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    setServerErr('');
    try {
      const res = await fetch('/api/visitor/gate-passes/walk-in', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorName: v.visitorName.trim(), mobileNo: v.mobileNo, email: v.email || undefined,
          visitorTypeValue: v.visitorTypeValue, partyName: v.partyName || undefined, purposeValue: v.purposeValue,
          personToMeetId: host!.id, noOfPersons: Number(v.noOfPersons) || 1, walkInReason: v.walkInReason.trim(),
          gateId: isGateLogin ? undefined : Number(v.gateId),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setServerErr(j.error ?? 'Could not register the walk-in'); return; }
      onCreated(j as WalkInResult);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const labelCls = 'mb-1 block text-xs font-semibold';
  const inputCls = 'h-9 w-full rounded-lg border px-3 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)]';
  const base = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' };
  const lab = { color: 'var(--text-secondary)' };
  const err = (k: string) => errs[k] && <span className="mt-0.5 block text-xs text-red-500">{errs[k]}</span>;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-main)' }}>
          <div>
            <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Walk-In Visitor</h2>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>For a visitor who arrived without a pass</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-[var(--bg-hover)]"><X className="h-4 w-4" /></button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto px-5 py-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} style={lab}>Visitor Name <span className="text-red-500">*</span></label>
            <input className={inputCls} style={base} value={v.visitorName} onChange={(e) => set('visitorName', e.target.value)} />
            {err('visitorName')}
          </div>
          <div>
            <label className={labelCls} style={lab}>Mobile Number <span className="text-red-500">*</span></label>
            <input className={inputCls} style={base} value={v.mobileNo} inputMode="numeric" placeholder="10-digit mobile number" onChange={(e) => set('mobileNo', e.target.value.replace(/\D/g, '').slice(0, 10))} />
            {err('mobileNo')}
          </div>
          <div>
            <label className={labelCls} style={lab}>Visitor Type <span className="text-red-500">*</span></label>
            <SearchableSelect value={v.visitorTypeValue} onChange={(val: string | number) => { set('visitorTypeValue', val); set('partyName', ''); set('purposeValue', ''); }} options={types} placeholder="Select visitor type" />
            {err('visitorTypeValue')}
          </div>
          <div>
            <label className={labelCls} style={lab}>Purpose <span className="text-red-500">*</span></label>
            <SearchableSelect value={v.purposeValue} onChange={(val: string | number) => set('purposeValue', val)}
              options={allPurposes.filter((x) => x.visitorType === v.visitorTypeValue).map((x) => ({ label: x.label, value: x.value }))}
              placeholder={v.visitorTypeValue ? 'Select purpose' : 'Select visitor type first'} />
            {err('purposeValue')}
          </div>
          {partyList.length > 0 && (
            <div>
              <label className={labelCls} style={lab}>{v.visitorTypeValue.charAt(0) + v.visitorTypeValue.slice(1).toLowerCase()}</label>
              <SearchableSelect value={v.partyName} onChange={(val: string | number) => set('partyName', val)} options={partyList.map((n) => ({ label: n, value: n }))} placeholder="Select (optional)" />
            </div>
          )}
          <div>
            <label className={labelCls} style={lab}>Persons</label>
            <input type="number" step="any" min={1} className={inputCls} style={base} value={v.noOfPersons} onChange={(e) => set('noOfPersons', e.target.value)} />
          </div>

          <div className="sm:col-span-2">
            <label className={labelCls} style={lab}>Person To Meet <span className="text-red-500">*</span></label>
            {host ? (
              <div className="flex items-center gap-3 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)' }}>
                <UserRound className="h-4 w-4" style={{ color: 'var(--primary)' }} />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-semibold" style={{ color: 'var(--text-primary)' }}>{host.name}</p>
                  <p className="truncate text-xs" style={{ color: 'var(--text-muted)' }}>{[host.code, host.department].filter(Boolean).join(' · ')}</p>
                </div>
                <button type="button" onClick={() => { setHost(null); setHostQuery(''); }} className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>Change</button>
              </div>
            ) : (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4" style={{ color: 'var(--text-muted)' }} />
                <input className={`${inputCls} pl-9`} style={base} value={hostQuery} placeholder="Type a name or employee code…" onChange={(e) => { setHostQuery(e.target.value); setErrs((p) => ({ ...p, host: '' })); }} />
                {hostResults.length > 0 && (
                  <ul className="absolute z-10 mt-1 max-h-52 w-full overflow-auto rounded-lg border shadow-lg" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                    {hostResults.map((h) => (
                      <li key={h.id}>
                        <button type="button" onClick={() => { setHost(h); setHostResults([]); }} className="flex w-full flex-col px-3 py-2 text-left text-sm hover:bg-[var(--bg-hover)]">
                          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{h.name}</span>
                          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{[h.code, h.department].filter(Boolean).join(' · ')}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {err('host')}
          </div>

          <div>
            <label className={labelCls} style={lab}>Visitor Email <span className="font-normal text-slate-400">(optional)</span></label>
            <input type="email" className={inputCls} style={base} value={v.email} onChange={(e) => set('email', e.target.value)} />
            {err('email')}
          </div>
          <div>
            <label className={labelCls} style={lab}>Gate {!isGateLogin && <span className="text-red-500">*</span>}</label>
            {isGateLogin ? (
              <div className="flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-semibold" style={{ ...base, backgroundColor: 'var(--bg-subtle)' }}>
                <DoorOpen className="h-4 w-4" style={{ color: 'var(--primary)' }} /> {me?.gateName ?? 'No gate assigned'}
              </div>
            ) : (
              <SearchableSelect value={v.gateId} onChange={(val: string | number) => set('gateId', val)} options={gates} placeholder="Select gate" />
            )}
            {err('gateId')}
          </div>

          <div className="sm:col-span-2">
            <label className={labelCls} style={lab}>Reason for walk-in <span className="text-red-500">*</span></label>
            <textarea rows={2} className="w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)]" style={base} value={v.walkInReason}
              placeholder="Why is this visitor here without a pass?" onChange={(e) => set('walkInReason', e.target.value)} />
            {err('walkInReason')}
          </div>

          {serverErr && (
            <p className="rounded-lg px-3 py-2 text-sm sm:col-span-2" style={{ backgroundColor: 'var(--color-danger-bg)', color: 'var(--color-danger)' }}>{serverErr}</p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t px-5 py-3" style={{ borderColor: 'var(--border-main)' }}>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => void submit()} loading={saving}>Register Walk-In</Button>
        </div>
      </div>
    </div>
  );
}
