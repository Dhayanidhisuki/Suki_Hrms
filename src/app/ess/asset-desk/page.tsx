/**
 * ESS → Asset Desk: for the Asset managers on Masters > Asset Masters (one
 * list for every asset type). Every asset allocation in their company — who
 * has which unit, its details and photos — with Allocate, Edit / Return and
 * Delete, plus the asset types themselves. KPI cards on top; the list opens By
 * Employee (how many devices each person holds) or All Assets
 * (components/assets/AssetBoard.tsx). Reads /api/ess/asset-desk; changes
 * go through the existing asset APIs, which let an asset manager through for
 * their own company (src/lib/assetDesk.ts).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  FormModal,
  PageHeader,
  Tabs,
  useToast,
  type FieldDef,
} from '@/components/ui';
import AssetBoard, { AssetKpiRow } from '@/components/assets/AssetBoard';
import AssetMastersView from '@/components/assets/AssetMastersView';
import AssetPhotosDialog from '@/components/employees/AssetPhotosDialog';
import { assetMasterPrefill } from '@/lib/assetMaster';
import type { AssetAllocationRow, AssetPerson, AssetTypeRow } from '@/lib/assetBook';
import { buildAssetFields, type OptionList } from '@/lib/employee-form-fields';

type Allocation = AssetAllocationRow;
type FormValues = Record<string, string | number | boolean | undefined>;
type TabKey = 'allocations' | 'types';

const join = (parts: (string | null)[], sep: string) => parts.filter(Boolean).join(sep);
const who = (e: AssetPerson) => (e.empId && e.empId !== '-' ? `${e.empId} · ${e.name}` : e.name);

export default function AssetDeskPage() {
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('allocations');
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [assetMasters, setAssetMasters] = useState<AssetTypeRow[]>([]);
  const [employees, setEmployees] = useState<AssetPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Allocation | null>(null);
  const [initialValues, setInitialValues] = useState<FormValues>({});
  const [deleting, setDeleting] = useState<Allocation | null>(null);
  const [photoFor, setPhotoFor] = useState<Allocation | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/ess/asset-desk');
        const json = await res.json().catch(() => ({}));
        if (!alive) return;
        if (res.status === 403 || res.status === 401) {
          setDenied(json.error ?? 'The Asset Desk is for asset managers only.');
          return;
        }
        if (!res.ok) throw new Error(json.error ?? 'Could not load the Asset Desk');
        setAllocations(json.allocations ?? []);
        setAssetMasters(json.assetTypes ?? []);
        setEmployees(json.employees ?? []);
      } catch (err) {
        if (alive) toast.error(err instanceof Error ? err.message : 'Could not load the Asset Desk');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [reloadKey, toast]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  // Only active types for a new allocation; an edit keeps showing the type it already has.
  const typeOptions: OptionList = useMemo(
    () => assetMasters.filter((m) => m.isActive || m.id === editing?.assetMasterId).map((m) => ({ id: m.id, name: m.name })),
    [assetMasters, editing]
  );

  const fields: FieldDef[] = useMemo(
    () => [
      {
        name: 'employeeId',
        label: 'Employee',
        type: 'select',
        required: true,
        disabled: editing !== null,
        // An edit of someone who has since left keeps showing their name.
        options: [...employees, ...(editing && !employees.some((e) => e.id === editing.employeeId) ? [editing.employee] : [])].map((e) => ({
          value: e.id,
          label: join([who(e), e.designation], ' — '),
        })),
        helpText: editing ? 'To move the asset to someone else, mark it returned here and allocate it to them.' : undefined,
      },
      ...buildAssetFields(typeOptions),
    ],
    [employees, typeOptions, editing]
  );

  const openAllocate = (employeeId?: number) => {
    setEditing(null);
    setInitialValues({ allocatedDate: new Date().toISOString().slice(0, 10), ...(employeeId ? { employeeId } : {}) });
    setFormOpen(true);
  };

  const openEdit = (r: Allocation) => {
    setEditing(r);
    setInitialValues({
      employeeId: r.employeeId,
      assetMasterId: r.assetMasterId,
      serialNumber: r.serialNumber ?? undefined,
      make: r.make ?? undefined,
      model: r.model ?? undefined,
      ram: r.ram ?? undefined,
      rom: r.rom ?? undefined,
      os: r.os ?? undefined,
      ipAddress: r.ipAddress ?? undefined,
      assetValue: r.assetValue ?? undefined,
      allocatedDate: r.allocatedDate.slice(0, 10),
      expectedReturnDate: r.expectedReturnDate ? r.expectedReturnDate.slice(0, 10) : undefined,
      returnedDate: r.returnedDate ? r.returnedDate.slice(0, 10) : undefined,
      notes: r.notes ?? undefined,
    });
    setFormOpen(true);
  };

  const submit = async (values: Record<string, string | number | boolean>) => {
    const { employeeId, ...body } = values;
    const target = editing ? editing.employeeId : Number(employeeId);
    if (!target) throw new Error('Pick the employee');
    const url = editing ? `/api/employees/${target}/assets/${editing.id}` : `/api/employees/${target}/assets`;
    const res = await fetch(url, {
      method: editing ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error ?? 'Save failed');
    }
    toast.success(editing ? 'Asset updated' : 'Asset allocated');
    reload();
  };

  const remove = async (r: Allocation) => {
    const res = await fetch(`/api/employees/${r.employeeId}/assets/${r.id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast.error(err.error ?? 'Delete failed');
      return;
    }
    toast.success('Allocation deleted');
    setDeleting(null);
    reload();
  };

  const heldCount = useMemo(() => allocations.filter((r) => !r.returnedDate).length, [allocations]);
  const typeFilterOptions = useMemo(() => assetMasters.map((m) => ({ id: m.id, name: m.name })), [assetMasters]);

  if (denied) {
    return (
      <div className="space-y-4">
        <PageHeader title="Asset Desk" />
        <EmptyState title="Not available" description={denied} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Asset Desk"
        description="Allocate, update and take back company assets, and keep the asset types. For the asset managers named on Asset Masters."
        actions={tab === 'allocations' ? <Button onClick={() => openAllocate()} disabled={loading}>+ Allocate Asset</Button> : undefined}
      />
      <AssetKpiRow allocations={allocations} activeEmployees={employees.length} />
      <Tabs
        tabs={[
          { key: 'allocations', label: `Allocations (${heldCount} allocated)` },
          { key: 'types', label: 'Asset Types' },
        ]}
        active={tab}
        onChange={setTab}
        variant="underline"
      />

      {tab === 'allocations' ? (
        <AssetBoard
          allocations={allocations}
          assetTypes={typeFilterOptions}
          loading={loading}
          onEdit={openEdit}
          onDelete={(r) => setDeleting(r)}
          onPhotos={(r) => setPhotoFor(r)}
          onAllocateFor={(id) => openAllocate(id)}
          exportTitle="Asset Desk"
          emptyMessage="No assets allocated yet. Use + Allocate Asset."
        />
      ) : (
        <AssetMastersView embedded editable />
      )}

      <FormModal
        title={editing ? `Edit — ${editing.assetTypeName} · ${editing.employee.name}` : 'Allocate Asset'}
        fields={fields}
        initialValues={initialValues}
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        onSubmit={submit}
        onFieldChange={(name, value) => (name === 'assetMasterId' ? assetMasterPrefill(assetMasters, value) : undefined)}
        submitLabel={editing ? 'Update' : 'Allocate'}
      />

      <ConfirmDialog
        title={deleting ? `Delete allocation: ${deleting.assetTypeName} — ${deleting.employee.name}?` : 'Delete allocation'}
        message="This removes the record and its photos. To record that the asset came back, edit it and set the Returned date instead."
        isOpen={deleting !== null}
        onConfirm={() => deleting && remove(deleting)}
        onClose={() => setDeleting(null)}
      />

      <AssetPhotosDialog
        key={photoFor?.id ?? 'closed'}
        employeeId={photoFor?.employeeId ?? 0}
        asset={photoFor ? { id: photoFor.id, label: `${photoFor.assetTypeName} — ${photoFor.employee.name}` } : null}
        readOnly={false}
        onClose={() => setPhotoFor(null)}
        onChanged={reload}
      />
    </div>
  );
}
