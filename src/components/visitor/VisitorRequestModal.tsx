'use client';

/**
 * Visitor pass REQUEST form — the slim format the ESS page uses, plus
 * Person To Meet and the admin/HR food fields. Posts the same payload the
 * gate-passes create route accepts; the pass lands DRAFT → approval.
 */

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import SearchableSelect from '@/components/ui/SearchableSelect';
import TimeSelect from '@/components/ui/TimeSelect';
import { addMinutes, defaultVisitTimes, localDateIso, localHHMM } from '@/lib/localTime';
import { fetchVisitorOptions } from '@/lib/visitor-form-fields';
import { fetchEmployeeRefs, toReportingManagerOptions } from '@/lib/employee-form-fields';
import type { FieldOption } from '@/components/ui/Field';
import DateInput from '@/components/ui/DateInput';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (values: Record<string, string | number | boolean>) => void | Promise<void>;
  title?: string;
}

const YES_NO = [{ label: 'YES', value: 'YES' }, { label: 'NO', value: 'NO' }];

export default function VisitorRequestModal({ isOpen, onClose, onSubmit, title = 'Visitor Pass Request' }: Props) {
  const [v, setV] = useState<Record<string, string | number>>({
    passType: 'GATE_PASS',
    visitorName: '',
    mobileNo: '',
    email: '',
    visitorTypeValue: '',
    partyName: '',
    purposeValue: '',
    personToMeetId: '',
    gateId: '',
    address: '',
    foodRequired: 'NO',
    foodCategory: '',
    foodType: '',
    visitDate: localDateIso(),
    validFrom: '',
    validTo: '',
    plannedInTime: defaultVisitTimes().inTime,
    plannedOutTime: defaultVisitTimes().outTime,
    noOfPersons: 1,
  });
  const [types, setTypes] = useState<FieldOption[]>([]);
  // Purposes belong to a visitor type — only the chosen type's are offered.
  const [allPurposes, setAllPurposes] = useState<{ visitorType: string; label: string; value: string }[]>([]);
  const [foodCats, setFoodCats] = useState<FieldOption[]>([]);
  const [foodTypes, setFoodTypes] = useState<FieldOption[]>([]);
  const [employees, setEmployees] = useState<FieldOption[]>([]);
  const [gateOptions, setGateOptions] = useState<FieldOption[]>([]);
  const [directory, setDirectory] = useState<Record<string, string[]>>({});
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const t = setTimeout(() => {
      // The modal stays mounted between opens, so refresh the defaults — a
      // check-in captured at page load would already be in the past.
      const d = defaultVisitTimes();
      setV((p) => ({
        ...p,
        visitDate: String(p.visitDate) < localDateIso() ? localDateIso() : p.visitDate,
        ...(String(p.visitDate) <= localDateIso() && String(p.plannedInTime) < localHHMM()
          ? { plannedInTime: d.inTime, plannedOutTime: d.outTime }
          : {}),
      }));
      fetchVisitorOptions().then((o) => {
        setTypes(o.visitor_type);
        setFoodCats(o.visitor_food_category);
        setFoodTypes(o.visitor_food_type);
      }).catch(() => {});
      fetchEmployeeRefs().then((l) => setEmployees(toReportingManagerOptions(l))).catch(() => {});
      fetch('/api/visitor/purposes').then((r) => (r.ok ? r.json() : { data: [] })).then((j) => setAllPurposes(j.data ?? [])).catch(() => {});
      fetch('/api/visitor/gates').then((r) => (r.ok ? r.json() : { data: [] })).then((j: { data: { id: number; name: string }[] }) =>
        setGateOptions((j.data ?? []).map((g) => ({ label: g.name, value: g.id })))).catch(() => {});
      fetch('/api/visitor/directory').then((r) => (r.ok ? r.json() : { data: [] })).then((j) => {
        const map: Record<string, string[]> = {};
        for (const d of (j.data ?? []) as { visitorType: string; name: string }[]) (map[d.visitorType] ??= []).push(d.name);
        setDirectory(map);
      }).catch(() => {});
    }, 0);
    return () => clearTimeout(t);
  }, [isOpen]);

  if (!isOpen) return null;

  const set = (k: string, val: string | number) => setV((p) => ({ ...p, [k]: val }));
  const isPermit = v.passType === 'WORK_PERMIT';
  const partyList = directory[String(v.visitorTypeValue)] ?? [];
  const todayIso = localDateIso();
  const nowHhMm = localHHMM();

  const labelCls = 'mb-1 block text-xs font-semibold';
  const inputCls = 'h-9 w-full rounded-lg border px-3 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)]';
  const base = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' };
  const errTxt = (k: string) => errs[k] && <span className="mt-0.5 block text-xs text-red-500">{errs[k]}</span>;

  const submit = async () => {
    const e: Record<string, string> = {};
    if (!String(v.visitorName).trim()) e.visitorName = 'Required';
    if (!/^\d{10}$/.test(String(v.mobileNo))) e.mobileNo = '10-digit number';
    if (!String(v.email).trim()) e.email = 'QR pass mails here';
    if (!v.visitorTypeValue) e.visitorTypeValue = 'Required';
    if (partyList.length && !v.partyName) e.partyName = 'Required';
    if (!v.purposeValue) e.purposeValue = 'Required';
    if (!v.personToMeetId) e.personToMeetId = 'Required';
    if (!v.gateId) e.gateId = 'Select the gate';
    if (isPermit ? !v.validFrom || !v.validTo : !v.visitDate) e.visitDate = 'Required';
    const startDate = isPermit ? String(v.validFrom) : String(v.visitDate);
    if (startDate && startDate < localDateIso()) e.visitDate = 'Cannot be a past date';
    if (!isPermit && v.visitDate === localDateIso() && v.plannedInTime && String(v.plannedInTime) < localHHMM()) {
      e.visitDate = `Check-in has passed — pick ${localHHMM()} or later`;
    }
    if (!isPermit && v.plannedOutTime && v.plannedInTime && String(v.plannedOutTime) <= String(v.plannedInTime)) {
      e.visitDate = 'Check-out must be after check-in';
    }
    setErrs(e);
    if (Object.keys(e).length) return;

    setSaving(true);
    try {
      await onSubmit({
        passType: v.passType,
        visitorName: String(v.visitorName).trim(),
        mobileNo: String(v.mobileNo).trim(),
        mobilePrefix: '+91',
        email: String(v.email).trim(),
        visitorTypeValue: v.visitorTypeValue,
        partyName: v.partyName || undefined,
        purposeValue: v.purposeValue,
        personToMeetId: Number(v.personToMeetId),
        gateId: Number(v.gateId),
        address: v.address || undefined,
        foodRequired: v.foodRequired,
        foodCategory: v.foodRequired === 'YES' ? v.foodCategory : undefined,
        foodType: v.foodRequired === 'YES' ? v.foodType : undefined,
        visitDate: isPermit ? v.validFrom : v.visitDate,
        validFrom: isPermit ? `${v.validFrom}T00:00` : `${v.visitDate}T${v.plannedInTime || '09:00'}`,
        validTo: isPermit ? `${v.validTo}T23:59` : `${v.visitDate}T${v.plannedOutTime || '18:00'}`,
        plannedInTime: isPermit ? undefined : v.plannedInTime,
        plannedOutTime: isPermit ? undefined : v.plannedOutTime,
        noOfPersons: Number(v.noOfPersons) || 1,
      } as Record<string, string | number | boolean>);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border shadow-2xl" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="flex items-center justify-between border-b px-5 py-3.5" style={{ borderColor: 'var(--border-main)' }}>
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-[var(--bg-hover)]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 overflow-y-auto px-5 py-4 sm:grid-cols-2">
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Type <span className="text-red-500">*</span></label>
            <SearchableSelect value={v.passType} onChange={(val: string | number) => set('passType', val)}
              options={[{ label: 'Pass', value: 'GATE_PASS' }, { label: 'Permit', value: 'WORK_PERMIT' }]} />
          </div>
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Visitor Name <span className="text-red-500">*</span></label>
            <input className={inputCls} style={base} value={v.visitorName} onChange={(e) => set('visitorName', e.target.value)} />
            {errTxt('visitorName')}
          </div>
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Mobile Number <span className="text-red-500">*</span></label>
            <input className={inputCls} style={base} value={v.mobileNo} placeholder="10-digit mobile number" onChange={(e) => set('mobileNo', e.target.value.replace(/\D/g, '').slice(0, 10))} />
            {errTxt('mobileNo')}
          </div>
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Visitor Email <span className="text-red-500">*</span></label>
            <input type="email" className={inputCls} style={base} value={v.email} placeholder="QR pass and mini pass are emailed here" onChange={(e) => set('email', e.target.value)} />
            {errTxt('email')}
          </div>
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Visitor Type <span className="text-red-500">*</span></label>
            <SearchableSelect value={v.visitorTypeValue} onChange={(val: string | number) => setV((p) => ({ ...p, visitorTypeValue: val, partyName: '', purposeValue: '' }))} options={types} placeholder="Select visitor type" />
            {errTxt('visitorTypeValue')}
          </div>
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Purpose <span className="text-red-500">*</span></label>
            <SearchableSelect value={v.purposeValue} onChange={(val: string | number) => set('purposeValue', val)}
              options={allPurposes.filter((x) => x.visitorType === v.visitorTypeValue).map((x) => ({ label: x.label, value: x.value }))}
              placeholder={v.visitorTypeValue ? 'Select purpose' : 'Select visitor type first'} />
            {errTxt('purposeValue')}
          </div>
          {partyList.length > 0 && (
            <div>
              <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>
                {String(v.visitorTypeValue).charAt(0) + String(v.visitorTypeValue).slice(1).toLowerCase()} <span className="text-red-500">*</span>
              </label>
              <SearchableSelect value={v.partyName} onChange={(val: string | number) => set('partyName', val)}
                options={partyList.map((n) => ({ label: n, value: n }))} placeholder={`Select ${String(v.visitorTypeValue).toLowerCase()}`} />
              {errTxt('partyName')}
            </div>
          )}
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Person To Meet <span className="text-red-500">*</span></label>
            <SearchableSelect value={String(v.personToMeetId)} onChange={(val: string | number) => set('personToMeetId', val)} options={employees} placeholder="Search employee..." />
            {errTxt('personToMeetId')}
          </div>
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Gate <span className="text-red-500">*</span></label>
            <SearchableSelect value={String(v.gateId)} onChange={(val: string | number) => set('gateId', val)} options={gateOptions}
              placeholder={gateOptions.length ? 'Select gate' : 'No gates — add them in Visitor → Directory'} />
            {errTxt('gateId')}
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Visitor Address</label>
            <input className={inputCls} style={base} value={v.address} placeholder="Visitor's address (optional)" onChange={(e) => set('address', e.target.value)} />
          </div>
          <div>
            <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Food Required <span className="text-red-500">*</span></label>
            <SearchableSelect value={v.foodRequired} onChange={(val: string | number) => set('foodRequired', val)} options={YES_NO} />
          </div>
          {v.foodRequired === 'YES' && (
            <>
              <div>
                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Food Category</label>
                <SearchableSelect value={v.foodCategory} onChange={(val: string | number) => set('foodCategory', val)} options={foodCats} placeholder="—" />
              </div>
              <div>
                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Food Type</label>
                <SearchableSelect value={v.foodType} onChange={(val: string | number) => set('foodType', val)} options={foodTypes} placeholder="—" />
              </div>
            </>
          )}
          {isPermit ? (
            <>
              <div>
                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Valid From <span className="text-red-500">*</span></label>
                <DateInput className={inputCls} style={base} value={v.validFrom} min={todayIso} onChange={(e) => set('validFrom', e.target.value)} />
              </div>
              <div>
                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Valid To <span className="text-red-500">*</span></label>
                <DateInput className={inputCls} style={base} value={v.validTo} min={v.validFrom || todayIso} onChange={(e) => set('validTo', e.target.value)} />
                {errTxt('visitDate')}
              </div>
            </>
          ) : (
            <>
              <div>
                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Visit Date <span className="text-red-500">*</span></label>
                <DateInput className={inputCls} style={base} value={v.visitDate} min={todayIso} onChange={(e) => set('visitDate', e.target.value)} />
                {errTxt('visitDate')}
              </div>
              <div>
                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Number of Persons</label>
                <input type="number" step="any" min={1} className={inputCls} style={base} value={v.noOfPersons} onChange={(e) => set('noOfPersons', e.target.value)} />
              </div>
              <div>
                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Planned Check-In Time <span className="text-red-500">*</span></label>
                <TimeSelect value={String(v.plannedInTime)} notBeforeNow={v.visitDate === todayIso}
                  onChange={(val) => {
                    const bump = addMinutes(val, 30);
                    setV((p) => ({ ...p, plannedInTime: val, plannedOutTime: String(p.plannedOutTime) <= val ? bump : p.plannedOutTime }));
                  }} />
              </div>
              <div>
                <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Planned Check-Out Time <span className="text-red-500">*</span></label>
                <TimeSelect value={String(v.plannedOutTime)} min={String(v.plannedInTime) || undefined} strict
                  onChange={(val) => set('plannedOutTime', val)} />
              </div>
            </>
          )}
          {isPermit && (
            <div>
              <label className={labelCls} style={{ color: 'var(--text-secondary)' }}>Number of Persons</label>
              <input type="number" step="any" min={1} className={inputCls} style={base} value={v.noOfPersons} onChange={(e) => set('noOfPersons', e.target.value)} />
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t px-5 py-3.5" style={{ borderColor: 'var(--border-main)' }}>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>The request goes for approval; the visitor gets the QR pass by mail once approved.</p>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border px-4 py-2 text-sm font-medium" style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
              Cancel
            </button>
            <button type="button" onClick={() => void submit()} disabled={saving}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              style={{ backgroundColor: 'var(--primary)' }}>
              {saving ? 'Saving…' : 'Request Visitor Pass'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
