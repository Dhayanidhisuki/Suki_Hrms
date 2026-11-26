/**
 * Salary Revision bulk upload (2026-11-26) — the in-page panel the Salary
 * Revision page swaps in for its list:
 *   1. Download the branded template, pre-filled with the employees picked here
 *   2. Upload the filled file (read in the browser, lib/payroll/revisionBulkParse.ts)
 *   3. Review & fix — every row checked on the server
 *      (POST /api/payroll/revisions/bulk/check): current vs revised gross,
 *      arrear estimate, errors / warnings; type, amount, date, remarks and
 *      components editable in place, rows removable
 *   4. Send the ticked rows for approval, or save them as drafts
 *      (POST /api/payroll/revisions/bulk) — each becomes an ordinary revision.
 */

'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  ModuleKpiRow,
  MultiSelect,
  OverlayModal,
  SectionCard,
  StatusBadge,
  StatusPillTabs,
  Stepper,
  useToast,
  RowIconButton,
  type Column,
  type ModuleKpiItem,
} from '@/components/ui';
import DateInput from '@/components/ui/DateInput';
import FilePicker from '@/components/ui/FilePicker';
import Icon from '@/components/layout/NavIcons';
import { useEmployeeDirectory } from '@/hooks/useEmployeeDirectory';
import { saveBlob } from '@/lib/downloadUrl';
import { parseRevisionWorkbook } from '@/lib/payroll/revisionBulkParse';
import { earningsTotal, type RevisionMethod } from '@/lib/payroll/revisionSplit';
import {
  METHOD_LABEL,
  REVISION_TYPES,
  rowState,
  type BulkCheckResponse,
  type BulkCreateResponse,
  type BulkRowInput,
  type BulkRowResult,
  type RevisionTypeCode,
  type RowState,
} from '@/lib/payroll/revisionBulkTypes';

interface Item {
  input: BulkRowInput;
  result: BulkRowResult | null;
  checking: boolean;
}

type Filter = 'all' | RowState;
const PAGE_SIZE = 50;
const DUP_TEXT = 'is in the file more than once';

const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${Math.round(n).toLocaleString('en-IN')}`);
const firstOfNextMonth = () => {
  const d = new Date();
  const n = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-01`;
};
const monthOf = (iso: string) => {
  const [y, m] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
};
const fileNameFrom = (res: Response, fallback: string) =>
  /filename="?([^";]+)"?/i.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? fallback;

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? 'Request failed');
  return json as T;
}

const cellInput = 'rounded-lg border px-2 py-1 text-xs';
const cellStyle = (bad = false) => ({
  backgroundColor: bad ? 'var(--color-danger-light, #fde7e7)' : 'var(--bg-card)',
  color: 'var(--text-primary)',
  borderColor: bad ? 'var(--color-danger)' : 'var(--border-main)',
});

// ── Step 1 + 2 ─────────────────────────────────────────────────────────────
function StartPanel({ onRead, focusUpload }: { onRead: (rows: BulkRowInput[], skipped: number, fileName: string) => void; focusUpload: boolean }) {
  const toast = useToast();
  const dir = useEmployeeDirectory();
  const [departments, setDepartments] = useState<string[]>([]);
  const [designations, setDesignations] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [units, setUnits] = useState<string[]>([]);
  const [effectiveFrom, setEffectiveFrom] = useState(firstOfNextMonth());
  const [revisionType, setRevisionType] = useState<RevisionTypeCode>('ANNUAL_INCREMENT');
  const [blank, setBlank] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const uploadRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusUpload) uploadRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [focusUpload]);

  const active = useMemo(() => [...dir.byId.values()].filter((e) => e.isActive), [dir]);
  const opts = (get: (e: (typeof active)[number]) => string) =>
    [...new Set(active.map(get).filter(Boolean))].sort().map((v) => ({ value: v, label: v }));
  const picked = useMemo(
    () =>
      active.filter(
        (e) =>
          (!departments.length || departments.includes(e.department)) &&
          (!designations.length || designations.includes(e.designation)) &&
          (!types.length || types.includes(e.employeeType)) &&
          (!units.length || units.includes(e.unit)),
      ),
    [active, departments, designations, types, units],
  );
  const filtered = departments.length + designations.length + types.length + units.length > 0;

  const download = async () => {
    setDownloading(true);
    try {
      const res = await fetch('/api/payroll/revisions/bulk/template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeIds: !blank && filtered ? picked.map((e) => e.id) : undefined,
          effectiveFrom: effectiveFrom || null,
          revisionType,
          blank,
        }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Could not build the template');
      saveBlob(await res.blob(), fileNameFrom(res, 'salary-revision-template.xlsx'));
      if (blank) toast.success('Blank template downloaded.');
      else {
        const n = Number(res.headers.get('X-Employee-Count') ?? 0);
        const noSalary = Number(res.headers.get('X-Skipped-No-Salary') ?? 0);
        const open = Number(res.headers.get('X-Skipped-Open') ?? 0);
        const left = [noSalary ? `${noSalary} with no salary structure` : '', open ? `${open} with a revision already open` : ''].filter(Boolean).join(', ');
        toast.success(`Template downloaded with ${n} employees.${left ? ` Left out: ${left}.` : ''}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not build the template');
    } finally {
      setDownloading(false);
    }
  };

  const read = async (file: File) => {
    setFileError(null);
    setReading(true);
    try {
      const parsed = parseRevisionWorkbook(await file.arrayBuffer());
      if (parsed.rows.length === 0) {
        setFileError(
          parsed.skippedNoAmount
            ? `None of the ${parsed.skippedNoAmount} rows has Increment %, Increment Amount or Revised Gross filled.`
            : 'No rows found under the Emp ID column.',
        );
        return;
      }
      onRead(parsed.rows, parsed.skippedNoAmount, file.name);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not read the file');
    } finally {
      setReading(false);
    }
  };

  const label = (text: string) => (
    <span className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
      {text}
    </span>
  );

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SectionCard title="1. Download template" description="Pick who goes in the file. Each employee comes with Emp ID, name, department, designation and current gross filled in.">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">{label('Department')}<MultiSelect values={departments} options={opts((e) => e.department)} onChange={setDepartments} placeholder="All Departments" loading={dir.loading} disabled={blank} /></label>
            <label className="flex flex-col gap-1.5">{label('Designation')}<MultiSelect values={designations} options={opts((e) => e.designation)} onChange={setDesignations} placeholder="All Designations" loading={dir.loading} disabled={blank} /></label>
            <label className="flex flex-col gap-1.5">{label('Employee Type')}<MultiSelect values={types} options={opts((e) => e.employeeType)} onChange={setTypes} placeholder="All Employee Types" loading={dir.loading} disabled={blank} /></label>
            <label className="flex flex-col gap-1.5">{label('Unit')}<MultiSelect values={units} options={opts((e) => e.unit)} onChange={setUnits} placeholder="All Units" loading={dir.loading} disabled={blank} /></label>
            <label className="flex flex-col gap-1.5">{label('Effective From (filled in every row)')}<DateInput value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className="form-control" /></label>
            <label className="flex flex-col gap-1.5">
              {label('Revision Type (filled in every row)')}
              <select className="form-control" value={revisionType} onChange={(e) => setRevisionType(e.target.value as RevisionTypeCode)}>
                {REVISION_TYPES.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
              </select>
            </label>
          </div>
          <Checkbox checked={blank} onChange={setBlank} label="Blank template (no employees filled in)" />
          <div className="flex flex-wrap items-center gap-3">
            <Button variant="primary" leftIcon={<Icon name="download" size={14} />} loading={downloading} disabled={downloading} onClick={download}>
              Download template (.xlsx)
            </Button>
            {!blank && (
              <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                {dir.loading ? 'Counting employees…' : `${picked.length} active employees match. Anyone with no salary structure or a revision already open is left out.`}
              </span>
            )}
          </div>
        </div>
      </SectionCard>

      <div ref={uploadRef}>
        <SectionCard title="2. Upload the filled file" description="The file is read here and every row is checked before anything is saved.">
          <div className="space-y-3">
            <FilePicker
              accept=".xlsx,.xls"
              fileName={fileName}
              hint=".xlsx from the template · one file at a time · up to 2,000 rows"
              onChange={(f) => {
                setFileName(f?.name ?? null);
                if (f) void read(f);
              }}
            />
            {reading && <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Reading the file…</p>}
            {fileError && <Alert tone="danger">{fileError}</Alert>}
            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
              Rows where none of Increment %, Increment Amount or Revised Gross is filled are skipped, so employees who get no change can stay in the file untouched.
            </p>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}

// ── Component editor ───────────────────────────────────────────────────────
function ComponentsModal({ item, onClose, onSave }: { item: Item | null; onClose: () => void; onSave: (amounts: Record<number, number>) => void }) {
  // Keyed by row in the parent, so this starts fresh for each row opened.
  const [amounts, setAmounts] = useState<Record<number, number>>(() =>
    Object.fromEntries((item?.result?.components ?? []).map((c) => [c.salaryComponentId, c.revisedAmount])),
  );
  const rows = item?.result?.components ?? [];
  const revised = item?.result?.revisedGross ?? 0;
  const total = earningsTotal(rows.map((r) => ({ isEarning: r.isEarning, revisedAmount: amounts[r.salaryComponentId] ?? r.revisedAmount })));
  const gap = Math.round((revised - total) * 100) / 100;
  return (
    <OverlayModal
      open={!!item}
      title="Salary components"
      subtitle={item?.result ? `${item.result.employeeCode} — ${item.result.employeeName} · revised gross ${inr(revised)}` : undefined}
      onClose={onClose}
      size="lg"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={Math.abs(gap) > 1} onClick={() => onSave(amounts)}>Save components</Button>
        </div>
      }
    >
      <div className="space-y-2 pb-4">
        <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
          Split from the revised gross the same way Add Revision does. Earnings must add up to the revised gross.
        </p>
        <div className="overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
          <table className="w-full text-sm">
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                <th className="px-3 py-2 text-left font-medium" style={{ color: 'var(--text-secondary)' }}>Component</th>
                <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Existing</th>
                <th className="px-3 py-2 text-right font-medium" style={{ color: 'var(--text-secondary)' }}>Revised</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.salaryComponentId} style={{ borderTop: '1px solid var(--border-main)' }}>
                  <td className="px-3 py-1.5" style={{ color: 'var(--text-primary)' }}>
                    <span className="inline-flex items-center gap-1.5">
                      {c.name}
                      {c.splitPercent != null && <StatusBadge tone="accent">{c.splitPercent}%</StatusBadge>}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-right tabular-nums" style={{ color: 'var(--text-secondary)' }}>{c.currentAmount}</td>
                  <td className="px-3 py-1.5 text-right">
                    <input
                      type="number"
                      step="any"
                      aria-label={`Revised ${c.name}`}
                      value={amounts[c.salaryComponentId] ?? c.revisedAmount}
                      onChange={(e) => setAmounts((p) => ({ ...p, [c.salaryComponentId]: Number(e.target.value) || 0 }))}
                      className="w-28 rounded border px-2 py-1 text-right text-sm"
                      style={cellStyle()}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: '2px solid var(--border-main)', backgroundColor: 'var(--bg-hover)' }}>
                <td className="px-3 py-2 font-semibold" style={{ color: 'var(--text-primary)' }}>Total earnings</td>
                <td />
                <td className="px-3 py-2 text-right font-semibold tabular-nums" style={{ color: Math.abs(gap) <= 1 ? 'var(--color-success)' : 'var(--color-danger)' }}>{total}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {Math.abs(gap) > 1 && (
          <p className="text-xs" style={{ color: 'var(--color-danger)' }}>
            Earnings are ₹{Math.abs(gap)} {gap > 0 ? 'less' : 'more'} than the revised gross.
          </p>
        )}
      </div>
    </OverlayModal>
  );
}

// ── The panel ──────────────────────────────────────────────────────────────
export function RevisionBulkUpload({ start, onExit, onSaved }: { start: 'download' | 'upload'; onExit: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [items, setItems] = useState<Item[]>([]);
  const [fileName, setFileName] = useState('');
  const [skippedNoAmount, setSkippedNoAmount] = useState(0);
  const [flowOnHold, setFlowOnHold] = useState(false);
  const [checkingAll, setCheckingAll] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [page, setPage] = useState(1);
  const [bulkDate, setBulkDate] = useState<string | null>(null);
  const [bulkType, setBulkType] = useState<RevisionTypeCode | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState<'exit' | 'reset' | null>(null);
  const [editComponents, setEditComponents] = useState<Item | null>(null);
  const [confirm, setConfirm] = useState<{ submit: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const [lastSave, setLastSave] = useState<{ saved: number; submit: boolean; failed: number } | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const versions = useRef(new Map<string, number>());

  useEffect(() => {
    const t = timers.current;
    return () => t.forEach((h) => clearTimeout(h));
  }, []);

  // ── Duplicates are worked out here over the whole screen, so a single-row
  //    re-check (which can't see the others) never hides or invents one.
  const dupCodes = useMemo(() => {
    const n = new Map<string, number>();
    for (const it of items) {
      const k = it.input.empId.trim().toUpperCase();
      n.set(k, (n.get(k) ?? 0) + 1);
    }
    return new Set([...n].filter(([, c]) => c > 1).map(([k]) => k));
  }, [items]);
  const errorsOf = useCallback(
    (it: Item) => {
      const server = (it.result?.errors ?? []).filter((e) => !e.includes(DUP_TEXT));
      return dupCodes.has(it.input.empId.trim().toUpperCase()) ? [`Emp ID ${it.input.empId} ${DUP_TEXT}`, ...server] : server;
    },
    [dupCodes],
  );
  const stateOf = useCallback(
    (it: Item): RowState => rowState({ errors: errorsOf(it), warnings: it.result?.warnings ?? [] }),
    [errorsOf],
  );

  // ── Checking ─────────────────────────────────────────────────────────────
  const checkAll = useCallback(
    async (inputs: BulkRowInput[]) => {
      setCheckingAll(true);
      try {
        const res = await postJson<BulkCheckResponse>('/api/payroll/revisions/bulk/check', { rows: inputs });
        const byKey = new Map(res.results.map((r) => [r.key, r]));
        setFlowOnHold(res.flowOnHold);
        const next = inputs.map((input) => ({ input, result: byKey.get(input.key) ?? null, checking: false }));
        setItems(next);
        // Ready rows start ticked; rows with warnings wait for a look.
        setSelected(new Set(next.filter((it) => it.result && rowState(it.result) === 'ready').map((it) => it.input.key)));
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Could not check the rows');
        setItems(inputs.map((input) => ({ input, result: null, checking: false })));
      } finally {
        setCheckingAll(false);
      }
    },
    [toast],
  );

  const recheck = useCallback(
    (input: BulkRowInput) => {
      const key = input.key;
      const v = (versions.current.get(key) ?? 0) + 1;
      versions.current.set(key, v);
      clearTimeout(timers.current.get(key));
      timers.current.set(
        key,
        setTimeout(async () => {
          try {
            const res = await postJson<BulkCheckResponse>('/api/payroll/revisions/bulk/check', { rows: [input] });
            if (versions.current.get(key) !== v) return;
            setFlowOnHold(res.flowOnHold);
            setItems((prev) => prev.map((it) => (it.input.key === key ? { ...it, result: res.results[0] ?? null, checking: false } : it)));
          } catch (err) {
            if (versions.current.get(key) !== v) return;
            setItems((prev) => prev.map((it) => (it.input.key === key ? { ...it, checking: false } : it)));
            toast.error(err instanceof Error ? err.message : 'Could not check the row');
          }
        }, 450),
      );
    },
    [toast],
  );

  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  const edit = (key: string, patch: Partial<BulkRowInput>, keepComponents = false) => {
    const cur = itemsRef.current.find((it) => it.input.key === key);
    if (!cur) return;
    // A changed amount means a new split; the read-time problems are replaced by the new values.
    const changed: BulkRowInput = {
      ...cur.input,
      ...patch,
      readErrors: undefined,
      components: keepComponents ? (patch.components ?? cur.input.components) : undefined,
    };
    setItems((prev) => prev.map((it) => (it.input.key === key ? { ...it, input: changed, checking: true } : it)));
    recheck(changed);
  };

  const resetUpload = () => {
    timers.current.forEach((h) => clearTimeout(h));
    timers.current.clear();
    setItems([]);
    setSelected(new Set());
    setFileName('');
    setLastSave(null);
  };

  const onRead = (rows: BulkRowInput[], skipped: number, name: string) => {
    setFileName(name);
    setSkippedNoAmount(skipped);
    setFilter('all');
    setPage(1);
    setLastSave(null);
    setItems(rows.map((input) => ({ input, result: null, checking: true })));
    void checkAll(rows);
  };

  // ── Derived ──────────────────────────────────────────────────────────────
  const counts = useMemo(() => {
    const c = { all: items.length, error: 0, warning: 0, ready: 0 };
    for (const it of items) if (it.result) c[stateOf(it)]++;
    return c;
  }, [items, stateOf]);
  const shown = useMemo(() => (filter === 'all' ? items : items.filter((it) => it.result && stateOf(it) === filter)), [items, filter, stateOf]);
  // Removing rows can leave the page past the end: show the last page then.
  const safePage = Math.min(page, Math.max(1, Math.ceil(shown.length / PAGE_SIZE)));
  const pageRows = shown.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const sendable = useMemo(
    () => items.filter((it) => selected.has(it.input.key) && it.result && !it.checking && stateOf(it) !== 'error'),
    [items, selected, stateOf],
  );
  const selectedWithErrors = useMemo(
    () => items.filter((it) => selected.has(it.input.key) && (!it.result || stateOf(it) === 'error')).length,
    [items, selected, stateOf],
  );
  const totals = useMemo(() => {
    let cur = 0, rev = 0, arrear = 0, down = 0, back = 0;
    const months = new Map<string, number>();
    for (const it of sendable) {
      const r = it.result!;
      cur += r.currentGross ?? 0;
      rev += r.revisedGross ?? 0;
      if ((r.revisedGross ?? 0) < (r.currentGross ?? 0)) down++;
      if (r.arrear) { arrear += r.arrear.total; back++; }
      const m = monthOf(it.input.effectiveFrom);
      months.set(m, (months.get(m) ?? 0) + 1);
    }
    return { cur, rev, arrear, down, back, months: [...months] };
  }, [sendable]);

  const toggle = (key: string, on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const allShownSelected = shown.length > 0 && shown.every((it) => selected.has(it.input.key));
  const someShownSelected = shown.some((it) => selected.has(it.input.key));

  // ── Actions ──────────────────────────────────────────────────────────────
  const applyToSelected = (patch: Partial<BulkRowInput>) => {
    const keys = items.filter((it) => selected.has(it.input.key)).map((it) => it.input.key);
    keys.forEach((k) => edit(k, patch));
  };
  const removeKeys = (keys: Set<string>) => {
    setItems((prev) => prev.filter((it) => !keys.has(it.input.key)));
    setSelected((prev) => new Set([...prev].filter((k) => !keys.has(k))));
  };

  const downloadProblems = async () => {
    const rows = items
      .filter((it) => it.result && stateOf(it) !== 'ready')
      .map((it) => ({
        ...it.input,
        employeeName: it.result?.employeeName,
        department: it.result?.department,
        designation: it.result?.designation,
        currentGross: it.result?.currentGross ?? null,
        problems: [...errorsOf(it), ...(it.result?.warnings ?? [])].join('; ').slice(0, 2000),
      }));
    if (!rows.length) return;
    try {
      const res = await fetch('/api/payroll/revisions/bulk/problems', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Could not build the file');
      saveBlob(await res.blob(), fileNameFrom(res, 'salary-revision-problems.xlsx'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not build the file');
    }
  };

  const send = async (submit: boolean) => {
    const rows = sendable.map((it) => it.input);
    setSending(true);
    try {
      const res = await postJson<BulkCreateResponse>('/api/payroll/revisions/bulk', { rows, submit });
      const ok = new Set(res.results.filter((r) => r.ok).map((r) => r.key));
      const failed = res.results.filter((r) => !r.ok);
      setItems((prev) =>
        prev
          .filter((it) => !ok.has(it.input.key))
          .map((it) => {
            const f = failed.find((x) => x.key === it.input.key);
            return f && it.result ? { ...it, result: { ...it.result, errors: [f.error ?? 'Could not save', ...it.result.errors.filter((e) => e !== f.error)] } } : it;
          }),
      );
      setSelected((prev) => new Set([...prev].filter((k) => !ok.has(k))));
      setLastSave({ saved: ok.size, submit, failed: failed.length });
      if (ok.size) onSaved();
      const what = submit ? 'sent for approval' : 'saved as drafts';
      if (ok.size && !failed.length) toast.success(`${ok.size} salary revision${ok.size === 1 ? '' : 's'} ${what}.`);
      else if (ok.size) toast.warning(`${ok.size} ${what}; ${failed.length} could not be saved and stay in the list.`);
      else toast.error(`Nothing was saved. ${failed[0]?.error ?? ''}`);
      setConfirm(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSending(false);
    }
  };

  // ── Columns ──────────────────────────────────────────────────────────────
  const columns: Column<Item>[] = [
    {
      key: 'select',
      label: (
        <Checkbox
          checked={allShownSelected}
          indeterminate={!allShownSelected && someShownSelected}
          onChange={(on) => setSelected((prev) => {
            const next = new Set(prev);
            shown.forEach((it) => (on ? next.add(it.input.key) : next.delete(it.input.key)));
            return next;
          })}
        />
      ),
      icon: false,
      render: (it) => <Checkbox checked={selected.has(it.input.key)} onChange={(on) => toggle(it.input.key, on)} />,
    },
    {
      key: 'employee',
      label: 'Employee',
      render: (it) => (
        <div className="min-w-[180px]">
          <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {it.result?.employeeCode ?? it.input.empId}{it.result?.employeeName ? ` · ${it.result.employeeName}` : it.input.name ? ` · ${it.input.name}` : ''}
          </div>
          <div className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {[it.result?.department, it.result?.designation].filter(Boolean).join(' · ') || `Row ${it.input.row}`}
          </div>
        </div>
      ),
    },
    {
      key: 'type',
      label: 'Revision Type',
      render: (it) => (
        <select
          aria-label="Revision type"
          className={cellInput}
          style={cellStyle(!it.input.revisionType)}
          value={it.input.revisionType}
          onChange={(e) => edit(it.input.key, { revisionType: e.target.value as RevisionTypeCode | '' }, true)}
        >
          <option value="">— Pick —</option>
          {REVISION_TYPES.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
        </select>
      ),
    },
    {
      key: 'increment',
      label: 'Increment',
      render: (it) => (
        <div className="flex items-center gap-1">
          <select
            aria-label="How the new gross is given"
            className={cellInput}
            style={cellStyle(!it.input.method)}
            value={it.input.method ?? ''}
            onChange={(e) => edit(it.input.key, { method: (e.target.value || null) as RevisionMethod | null })}
          >
            <option value="">?</option>
            {(Object.keys(METHOD_LABEL) as RevisionMethod[]).map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
          </select>
          <input
            type="number"
            step="any"
            aria-label="Amount"
            className={`${cellInput} w-24 text-right`}
            style={cellStyle(it.input.value == null)}
            value={it.input.value ?? ''}
            onChange={(e) => edit(it.input.key, { value: e.target.value === '' ? null : Number(e.target.value) })}
          />
        </div>
      ),
    },
    { key: 'currentGross', label: 'Current Gross', numeric: true, render: (it) => inr(it.result?.currentGross) },
    {
      key: 'revisedGross',
      label: 'Revised Gross',
      numeric: true,
      render: (it) => <span className="font-semibold">{inr(it.result?.revisedGross)}</span>,
    },
    {
      key: 'change',
      label: 'Change',
      numeric: true,
      render: (it) => {
        const r = it.result;
        if (r?.incrementAmount == null) return '—';
        const up = r.incrementAmount >= 0;
        return (
          <span style={{ color: r.incrementAmount === 0 ? 'var(--text-secondary)' : up ? 'var(--color-success)' : 'var(--color-danger)' }}>
            {up ? '+' : '−'}{Math.abs(Math.round(r.incrementAmount)).toLocaleString('en-IN')} · {r.incrementPercent}%
          </span>
        );
      },
    },
    {
      key: 'effectiveFrom',
      label: 'Effective From',
      render: (it) => (
        <div className="w-[130px]">
          <DateInput value={it.input.effectiveFrom} onChange={(e) => edit(it.input.key, { effectiveFrom: e.target.value }, true)} className={cellInput} style={cellStyle(!it.input.effectiveFrom)} />
        </div>
      ),
    },
    {
      key: 'arrear',
      label: 'Arrear (est.)',
      numeric: true,
      render: (it) =>
        it.result?.arrear ? (
          <span title={`${it.result.arrear.from} – ${it.result.arrear.to}`}>
            {inr(it.result.arrear.total)}
            <span className="block text-[11px]" style={{ color: 'var(--text-secondary)' }}>{it.result.arrear.months} month{it.result.arrear.months === 1 ? '' : 's'}</span>
          </span>
        ) : '—',
    },
    {
      key: 'remarks',
      label: 'Remarks',
      render: (it) => (
        <input
          aria-label="Remarks"
          maxLength={500}
          className={`${cellInput} w-36`}
          style={cellStyle()}
          value={it.input.remarks}
          onChange={(e) => {
            const remarks = e.target.value;
            // Remarks don't change any figure: no re-check needed.
            setItems((prev) => prev.map((x) => (x.input.key === it.input.key ? { ...x, input: { ...x.input, remarks } } : x)));
          }}
        />
      ),
    },
    {
      key: 'check',
      label: 'Check',
      render: (it) => {
        if (it.checking || !it.result) return <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>Checking…</span>;
        const errs = errorsOf(it);
        const warns = it.result.warnings;
        return (
          <div className="flex min-w-[220px] max-w-[320px] flex-col gap-1 whitespace-normal text-xs">
            {errs.map((e) => <span key={e} style={{ color: 'var(--color-danger)' }}>✕ {e}</span>)}
            {warns.map((w) => <span key={w} style={{ color: 'var(--color-warning)' }}>⚠ {w}</span>)}
            {!errs.length && !warns.length && <span style={{ color: 'var(--color-success)' }}>✓ Ready</span>}
            {it.result.notes.map((n) => <span key={n} style={{ color: 'var(--text-secondary)' }}>ⓘ {n}</span>)}
          </div>
        );
      },
    },
    {
      key: 'actions',
      label: '',
      icon: false,
      render: (it) => (
        <div className="flex items-center justify-end gap-1">
          {(it.result?.components.length ?? 0) > 0 && (
            <Button size="xs" variant="ghost" style={{ color: 'var(--primary)' }} onClick={() => setEditComponents(it)}>
              Components{it.input.components?.length ? ' •' : ''}
            </Button>
          )}
          <RowIconButton kind="delete" label="Remove row" onClick={() => removeKeys(new Set([it.input.key]))} />
        </div>
      ),
    },
  ];

  const reviewing = items.length > 0 || checkingAll;
  const kpis: ModuleKpiItem[] = [
    { id: 'read', label: 'Rows read', value: counts.all, subtext: skippedNoAmount ? `${skippedNoAmount} with no amount skipped` : 'from the file' },
    { id: 'ready', label: 'Ready', value: counts.ready, badge: { label: 'ready', type: 'success' } },
    { id: 'warn', label: 'Ready with warnings', value: counts.warning, badge: { label: 'look first', type: 'warning' } },
    { id: 'err', label: 'Errors — fix or remove', value: counts.error, badge: { label: 'blocked', type: 'danger' } },
  ];
  const stepKey = !reviewing ? (start === 'upload' ? 'upload' : 'download') : 'review';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button size="sm" variant="ghost" onClick={() => (items.length ? setLeaveOpen('exit') : onExit())}>
          ← Back to revisions
        </Button>
      </div>
      <Stepper
        steps={[
          { key: 'download', label: 'Download template' },
          { key: 'upload', label: 'Upload' },
          { key: 'review', label: 'Review & fix', count: reviewing ? counts.all : undefined, hasError: counts.error > 0 },
          { key: 'send', label: 'Send for approval' },
        ]}
        activeKey={stepKey}
        completedKeys={reviewing ? ['download', 'upload'] : []}
      />

      {!reviewing && <StartPanel onRead={onRead} focusUpload={start === 'upload'} />}

      {reviewing && (
        <>
          {lastSave && lastSave.saved > 0 && (
            <Alert tone="success">
              {lastSave.saved} salary revision{lastSave.saved === 1 ? '' : 's'} {lastSave.submit ? 'sent for approval' : 'saved as drafts'}.
              {items.length ? ` ${items.length} row${items.length === 1 ? '' : 's'} still here.` : ''}
            </Alert>
          )}
          {flowOnHold && (
            <Alert tone="warning">The Salary Revision approval flow is on hold, so nothing can be sent for approval right now. You can still save rows as drafts.</Alert>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{fileName}</span>
              {checkingAll ? ' · checking every row…' : ` · ${items.length} rows`}
            </span>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => (items.length ? setLeaveOpen('reset') : resetUpload())}>Upload a different file</Button>
              <Button size="sm" leftIcon={<Icon name="download" size={14} />} disabled={counts.error + counts.warning === 0} onClick={downloadProblems}>
                Download rows with problems (.xlsx)
              </Button>
            </div>
          </div>

          <ModuleKpiRow items={kpis} variant="simple" columns={4} />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <StatusPillTabs<Filter>
              value={filter}
              onChange={(v) => { setFilter(v); setPage(1); }}
              items={[
                { value: 'all', label: 'All', count: counts.all },
                { value: 'error', label: 'Errors', count: counts.error, tone: 'danger' },
                { value: 'warning', label: 'Warnings', count: counts.warning, tone: 'warning' },
                { value: 'ready', label: 'Ready', count: counts.ready, tone: 'success' },
              ]}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={!selected.size} onClick={() => setBulkDate(firstOfNextMonth())}>Set effective from for selected</Button>
              <Button size="sm" disabled={!selected.size} onClick={() => setBulkType('ANNUAL_INCREMENT')}>Set revision type for selected</Button>
              <Button size="sm" variant="danger" disabled={!selected.size} onClick={() => setRemoveOpen(true)}>Remove selected</Button>
            </div>
          </div>

          <DataTable<Item>
            variant="card"
            columns={columns}
            data={pageRows}
            rowKey={(it) => it.input.key}
            loading={checkingAll}
            pagination={
              shown.length > PAGE_SIZE
                ? { page: safePage, limit: PAGE_SIZE, total: shown.length, totalPages: Math.ceil(shown.length / PAGE_SIZE) }
                : undefined
            }
            onPageChange={setPage}
            emptyMessage={items.length ? 'No rows in this filter.' : 'Every row has been saved.'}
          />

          <div
            className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 shadow-md"
            style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }}
          >
            <div className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{sendable.length} ready to save</span>
              {' · '}monthly gross {totals.rev - totals.cur >= 0 ? '+' : '−'}{inr(Math.abs(totals.rev - totals.cur))}
              {totals.arrear ? ` · arrear est. ${inr(totals.arrear)}` : ''}
              {selectedWithErrors > 0 && <span style={{ color: 'var(--color-danger)' }}> · {selectedWithErrors} selected row{selectedWithErrors === 1 ? ' has' : 's have'} errors and won’t be saved</span>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={!sendable.length || sending} onClick={() => setConfirm({ submit: false })}>Save as draft</Button>
              <Button variant="primary" disabled={!sendable.length || sending || flowOnHold} onClick={() => setConfirm({ submit: true })}>
                Send {sendable.length} for approval
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Confirm */}
      <OverlayModal
        open={!!confirm}
        title={confirm?.submit ? `Send ${sendable.length} salary revision${sendable.length === 1 ? '' : 's'} for approval?` : `Save ${sendable.length} as draft${sendable.length === 1 ? '' : 's'}?`}
        onClose={() => !sending && setConfirm(null)}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button disabled={sending} onClick={() => setConfirm(null)}>Back to review</Button>
            <Button variant="primary" loading={sending} disabled={sending || !sendable.length} onClick={() => confirm && send(confirm.submit)}>
              {confirm?.submit ? `Send ${sendable.length} for approval` : `Save ${sendable.length} as draft`}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 pb-4 text-sm">
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5">
            <dt style={{ color: 'var(--text-secondary)' }}>Employees</dt><dd className="text-right tabular-nums">{sendable.length}</dd>
            <dt style={{ color: 'var(--text-secondary)' }}>Current monthly gross</dt><dd className="text-right tabular-nums">{inr(totals.cur)}</dd>
            <dt style={{ color: 'var(--text-secondary)' }}>Revised monthly gross</dt><dd className="text-right tabular-nums">{inr(totals.rev)}</dd>
            <dt style={{ color: 'var(--text-secondary)' }}>Change</dt>
            <dd className="text-right font-semibold tabular-nums" style={{ color: totals.rev >= totals.cur ? 'var(--color-success)' : 'var(--color-danger)' }}>
              {totals.rev >= totals.cur ? '+' : '−'}{inr(Math.abs(totals.rev - totals.cur))}
              {totals.cur > 0 ? ` · ${(((totals.rev - totals.cur) / totals.cur) * 100).toFixed(2)}%` : ''}
            </dd>
            {totals.down > 0 && (<><dt style={{ color: 'var(--text-secondary)' }}>Salary goes down</dt><dd className="text-right tabular-nums">{totals.down} employee{totals.down === 1 ? '' : 's'}</dd></>)}
            {totals.back > 0 && (<><dt style={{ color: 'var(--text-secondary)' }}>Backdated (arrear on approval)</dt><dd className="text-right tabular-nums">{totals.back} · est. {inr(totals.arrear)}</dd></>)}
          </dl>
          <div className="flex flex-wrap gap-1.5">
            {totals.months.map(([m, n]) => <StatusBadge key={m} tone="info">Effective {m} · {n}</StatusBadge>)}
          </div>
          {counts.error > 0 && (
            <Alert tone="warning">{counts.error} row{counts.error === 1 ? ' has' : 's have'} errors and {counts.error === 1 ? 'is' : 'are'} not included. {counts.error === 1 ? 'It stays' : 'They stay'} in the list.</Alert>
          )}
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {confirm?.submit
              ? 'Each revision goes to its first approver from Masters › Approval Chain (Salary Revision) — usually the employee’s reporting manager — and shows on the Salary Revision page as Pending Manager, Pending HR and so on.'
              : 'Each row is saved as a Draft revision on the Salary Revision page, where it can be submitted later.'}
          </p>
        </div>
      </OverlayModal>

      {/* Bulk set date / type */}
      <OverlayModal
        open={bulkDate !== null}
        title={`Set Effective From for ${selected.size} selected row${selected.size === 1 ? '' : 's'}`}
        onClose={() => setBulkDate(null)}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button onClick={() => setBulkDate(null)}>Cancel</Button>
            <Button variant="primary" disabled={!bulkDate} onClick={() => { applyToSelected({ effectiveFrom: bulkDate ?? '' }); setBulkDate(null); }}>Apply</Button>
          </div>
        }
      >
        <div className="pb-4"><DateInput value={bulkDate ?? ''} onChange={(e) => setBulkDate(e.target.value)} className="form-control" /></div>
      </OverlayModal>
      <OverlayModal
        open={bulkType !== null}
        title={`Set Revision Type for ${selected.size} selected row${selected.size === 1 ? '' : 's'}`}
        onClose={() => setBulkType(null)}
        size="md"
        footer={
          <div className="flex w-full justify-end gap-2">
            <Button onClick={() => setBulkType(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => { if (bulkType) applyToSelected({ revisionType: bulkType }); setBulkType(null); }}>Apply</Button>
          </div>
        }
      >
        <div className="pb-4">
          <select className="form-control" value={bulkType ?? ''} onChange={(e) => setBulkType(e.target.value as RevisionTypeCode)}>
            {REVISION_TYPES.map((t) => <option key={t.code} value={t.code}>{t.label}</option>)}
          </select>
        </div>
      </OverlayModal>

      <ConfirmDialog
        isOpen={removeOpen}
        title="Remove selected rows"
        message={`Remove ${selected.size} row${selected.size === 1 ? '' : 's'} from this upload? Nothing has been saved for them.`}
        confirmLabel="Remove"
        onClose={() => setRemoveOpen(false)}
        onConfirm={() => { removeKeys(new Set(selected)); setRemoveOpen(false); }}
      />
      <ConfirmDialog
        isOpen={leaveOpen !== null}
        title={leaveOpen === 'reset' ? 'Upload a different file?' : 'Leave this upload?'}
        message={`${items.length} row${items.length === 1 ? ' is' : 's are'} not saved yet and will be lost. Save them as drafts first to keep them.`}
        confirmLabel={leaveOpen === 'reset' ? 'Discard rows' : 'Leave'}
        onClose={() => setLeaveOpen(null)}
        onConfirm={() => {
          const mode = leaveOpen;
          setLeaveOpen(null);
          if (mode === 'reset') resetUpload();
          else onExit();
        }}
      />

      <ComponentsModal
        key={editComponents?.input.key ?? 'closed'}
        item={editComponents}
        onClose={() => setEditComponents(null)}
        onSave={(amounts) => {
          const it = editComponents;
          setEditComponents(null);
          if (!it) return;
          edit(it.input.key, { components: Object.entries(amounts).map(([id, a]) => ({ salaryComponentId: Number(id), revisedAmount: a })) }, true);
        }}
      />
    </div>
  );
}
