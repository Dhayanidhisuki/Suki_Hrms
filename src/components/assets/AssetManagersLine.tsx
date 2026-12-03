/**
 * Masters > Asset Masters, under the title: who the Asset managers are (one
 * list for every asset type) and, for a login that can edit asset masters,
 * an Edit picker. The people listed get the ESS Asset Desk. Renders inline
 * content only — it sits inside the page's subtitle paragraph (the picker
 * is portalled).
 */

'use client';

import { useEffect, useState } from 'react';
import { Button, MultiSelect, OverlayModal, useToast } from '@/components/ui';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';
import { empId } from '@/lib/employeeId';

interface Manager {
  employeeId: number;
  empId: string;
  name: string;
  designation: string | null;
}

interface EmployeeRow {
  id: number;
  firstName?: string | null;
  lastName?: string | null;
  employeeCode?: string | null;
  oldEmployeeCode?: string | null;
  jobInfos?: { designation?: { name?: string | null } | null }[];
}

const label = (m: Pick<Manager, 'empId' | 'name'>) => (m.empId && m.empId !== '-' ? `${m.name} (${m.empId})` : m.name);

export default function AssetManagersLine() {
  const toast = useToast();
  const { masters } = useMastersPermissions();
  const canEdit = masters?.definition ?? false;
  const [managers, setManagers] = useState<Manager[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [options, setOptions] = useState<{ value: string; label: string; hint?: string }[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/masters/asset-managers');
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as { data: Manager[] };
        if (alive) setManagers(json.data);
      } catch {
        if (alive) setFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const openEditor = async () => {
    setPicked((managers ?? []).map((m) => String(m.employeeId)));
    setEditing(true);
    if (options) return;
    try {
      const res = await fetch('/api/employees?limit=1000&status=active');
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as { data?: EmployeeRow[] };
      setOptions(
        (json.data ?? [])
          .map((e) => {
            const name = [e.firstName, e.lastName].filter(Boolean).join(' ').trim() || `Employee ${e.id}`;
            return { value: String(e.id), label: label({ name, empId: empId(e) }), hint: e.jobInfos?.[0]?.designation?.name ?? undefined };
          })
          .sort((a, b) => a.label.localeCompare(b.label))
      );
    } catch {
      setOptions([]);
      toast.error('Could not load employees.');
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/masters/asset-managers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employeeIds: picked.map(Number) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not save');
      setManagers(json.data);
      setEditing(false);
      toast.success('Asset managers saved');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  if (failed) return null;

  return (
    <>
      <span>Asset managers (ESS Asset Desk): </span>
      <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
        {managers === null ? '…' : managers.length === 0 ? 'none yet' : managers.map(label).join(', ')}
      </span>
      {canEdit && managers !== null && (
        <>
          {' · '}
          <button type="button" onClick={openEditor} className="font-medium underline-offset-2 hover:underline" style={{ color: 'var(--primary)' }}>
            Edit
          </button>
        </>
      )}
      <OverlayModal
        open={editing}
        onClose={() => setEditing(false)}
        title="Asset managers"
        subtitle="One list for every asset type. These people get Asset Desk in their ESS menu, where they allocate, edit, return and photograph assets, and keep the asset types."
        size="md"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(false)} disabled={saving}>Cancel</Button>
            <Button onClick={save} disabled={saving || options === null}>{saving ? 'Saving…' : 'Save'}</Button>
          </div>
        }
      >
        <div className="flex flex-col gap-1.5">
          <label className="form-label mb-0" htmlFor="asset-managers">Employees</label>
          <MultiSelect id="asset-managers" values={picked} options={options ?? []} onChange={setPicked} loading={options === null} placeholder="Search by name or Emp ID" />
          <span className="form-hint mt-0">Active employees only. Leave empty to switch the Asset Desk off.</span>
        </div>
      </OverlayModal>
    </>
  );
}
