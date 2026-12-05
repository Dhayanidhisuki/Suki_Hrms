/**
 * ESS → Asset Desk: for the Asset managers (IT support) on Masters > Asset
 * Masters (one list for every asset type). Four tabs:
 *  - Asset Register (2026-12-04) — every asset the company has, in stock or
 *    with someone, with its tag, serial, specs, branch and status; + Add
 *    Asset, Bulk Upload from the Excel template, Allocate from stock
 *    (components/assets/AssetRegisterView.tsx, AssetBulkUploadDialog.tsx);
 *  - Stock by Branch — assets against headcount per branch (Chennai / Hosur),
 *    by device type, and who is missing one (AssetBranchView.tsx);
 *  - Allocations — who has which unit, By Employee or All Assets, with
 *    Allocate, Edit / Return and Delete (AssetBoard.tsx);
 *  - Asset Types — the asset masters with their stock counts.
 * Reads /api/ess/asset-desk; register units change through
 * /api/ess/asset-desk/items, allocations through the existing asset APIs,
 * which let an asset manager through for their own company (lib/assetDesk.ts).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ConfirmDialog,
  EmptyState,
  FormModal,
  PageHeader,
  Tabs,
  useToast,
  Button,
  type FieldDef,
} from '@/components/ui';
import AssetBoard, { AssetKpiRow } from '@/components/assets/AssetBoard';
import AssetMastersView from '@/components/assets/AssetMastersView';
import AssetRegisterView, { StockKpiRow } from '@/components/assets/AssetRegisterView';
import AssetBranchView from '@/components/assets/AssetBranchView';
import AssetBulkUploadDialog from '@/components/assets/AssetBulkUploadDialog';
import AssetPhotosDialog from '@/components/employees/AssetPhotosDialog';
import { assetMasterPrefill } from '@/lib/assetMaster';
import type { AssetAllocationRow, AssetPerson, AssetTypeRow } from '@/lib/assetBook';
import { ITEM_STATUSES, buildRegister, type AssetBranch, type AssetItemRow, type RegisterRow } from '@/lib/assetRegister';
import { downloadAssetTemplate } from '@/lib/assetRegisterTemplate';
import { buildAssetFields, type OptionList } from '@/lib/employee-form-fields';

type Allocation = AssetAllocationRow;
type FormValues = Record<string, string | number | boolean | undefined>;
type TabKey = 'register' | 'branches' | 'allocations' | 'types';

const join = (parts: (string | null | undefined)[], sep: string) => parts.filter(Boolean).join(sep);
const who = (e: AssetPerson) => (e.empId && e.empId !== '-' ? `${e.empId} · ${e.name}` : e.name);
const day = (d: string | null) => (d ? d.slice(0, 10) : undefined);
const today = () => new Date().toISOString().slice(0, 10);

/** Allocate form values a stock unit fills in. */
const fromItem = (i: AssetItemRow): FormValues => ({
  assetItemId: i.id,
  assetMasterId: i.assetMasterId,
  serialNumber: i.serialNumber ?? undefined,
  make: i.make ?? undefined,
  model: i.model ?? undefined,
  ram: i.ram ?? undefined,
  rom: i.rom ?? undefined,
  os: i.os ?? undefined,
  assetValue: i.purchaseValue === null ? undefined : Number(i.purchaseValue),
});

export default function AssetDeskPage() {
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('register');
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [assetMasters, setAssetMasters] = useState<AssetTypeRow[]>([]);
  const [employees, setEmployees] = useState<AssetPerson[]>([]);
  const [items, setItems] = useState<AssetItemRow[]>([]);
  const [branches, setBranches] = useState<AssetBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Allocation form
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Allocation | null>(null);
  const [initialValues, setInitialValues] = useState<FormValues>({});
  const [deleting, setDeleting] = useState<Allocation | null>(null);
  const [photoFor, setPhotoFor] = useState<Allocation | null>(null);

  // Register unit form
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RegisterRow | null>(null);
  const [itemInitial, setItemInitial] = useState<FormValues>({});
  const [deletingItem, setDeletingItem] = useState<RegisterRow | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);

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
        setItems(json.items ?? []);
        setBranches(json.branches ?? []);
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

  const register = useMemo(() => buildRegister({ items, allocations, assetTypes: assetMasters, branches }), [items, allocations, assetMasters, branches]);
  const branchName = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches]);
  const inStock = useMemo(() => register.filter((r) => r.item && r.state === 'IN_STOCK'), [register]);

  // ─── Allocations ──────────────────────────────────────────────────────────

  // Only active types for a new allocation; an edit keeps showing the type it already has.
  const typeOptions: OptionList = useMemo(
    () => assetMasters.filter((m) => m.isActive || m.id === editing?.assetMasterId).map((m) => ({ id: m.id, name: m.name })),
    [assetMasters, editing]
  );

  const fields: FieldDef[] = useMemo(
    () => [
      ...(editing
        ? []
        : [
            {
              name: 'assetItemId',
              label: 'From stock',
              type: 'select' as const,
              typeToSearch: true,
              span: 'full' as const,
              options: inStock.map((r) => ({
                value: r.item!.id,
                label: join([r.assetTag, r.assetTypeName, r.serialNumber, r.branchName], ' · '),
              })),
              helpText: inStock.length
                ? 'Pick a unit from the Asset Register — its type, serial and details fill in. Leave empty to enter by hand.'
                : 'Nothing in stock. Add assets on the Asset Register tab, or enter the details by hand.',
            },
          ]),
      {
        name: 'employeeId',
        label: 'Employee',
        type: 'select',
        required: true,
        disabled: editing !== null,
        typeToSearch: true,
        // An edit of someone who has since left keeps showing their name.
        options: [...employees, ...(editing && !employees.some((e) => e.id === editing.employeeId) ? [editing.employee] : [])].map((e) => ({
          value: e.id,
          label: join([who(e), e.designation, e.branch], ' — '),
        })),
        helpText: editing ? 'To move the asset to someone else, mark it returned here and allocate it to them.' : undefined,
      },
      ...buildAssetFields(typeOptions),
    ],
    [employees, typeOptions, editing, inStock]
  );

  const openAllocate = (preset: FormValues = {}) => {
    setEditing(null);
    setInitialValues({ allocatedDate: today(), ...preset });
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
      expectedReturnDate: day(r.expectedReturnDate),
      returnedDate: day(r.returnedDate),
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

  const allocationFieldChange = (name: string, value: unknown) => {
    if (name === 'assetItemId') {
      const r = inStock.find((x) => x.item?.id === Number(value));
      return r?.item ? fromItem(r.item) : undefined;
    }
    return name === 'assetMasterId' ? assetMasterPrefill(assetMasters, value) : undefined;
  };

  // ─── Register units ───────────────────────────────────────────────────────

  const withEmployee = editingItem?.state === 'WITH_EMPLOYEE';
  const itemFields: FieldDef[] = useMemo(
    () => [
      {
        name: 'assetMasterId',
        label: 'Asset Type',
        type: 'select',
        required: true,
        typeToSearch: true,
        section: 'Asset',
        options: assetMasters
          .filter((m) => m.isActive || m.id === editingItem?.assetMasterId)
          .map((m) => ({ value: m.id, label: join([m.name, m.deviceType], ' — ') })),
      },
      {
        name: 'assetTag',
        label: 'Asset Tag',
        type: 'text',
        maxLength: 30,
        required: editingItem !== null,
        placeholder: editingItem ? undefined : 'Blank = automatic, e.g. LAPTOP-0001',
        info: 'The sticker number on the asset. Leave blank and the next number for the asset type code is used.',
      },
      ...(editingItem
        ? []
        : [
            {
              name: 'quantity',
              label: 'Quantity',
              type: 'number' as const,
              min: 1,
              max: 500,
              helpText: 'For identical items without serial numbers (e.g. 20 mice) — each gets its own tag. Leave 1 for one asset.',
            },
          ]),
      { name: 'serialNumber', label: 'Serial Number', type: 'text', maxLength: 50 },
      { name: 'make', label: 'Make', type: 'text', maxLength: 50, placeholder: 'e.g. Dell' },
      { name: 'model', label: 'Model', type: 'text', maxLength: 100, placeholder: 'e.g. Latitude 5440' },
      { name: 'ram', label: 'RAM', type: 'text', maxLength: 30, placeholder: 'e.g. 16 GB' },
      { name: 'rom', label: 'ROM / Storage', type: 'text', maxLength: 30, placeholder: 'e.g. 512 GB SSD' },
      { name: 'os', label: 'OS', type: 'text', maxLength: 50, placeholder: 'e.g. Windows 11' },
      {
        name: 'unitId',
        label: 'Branch',
        type: 'select',
        required: branches.length > 0 && !withEmployee,
        section: 'Where & status',
        options: branches.map((b) => ({ value: b.id, label: b.name })),
        helpText: withEmployee
          ? `With ${editingItem?.holder?.name} — counted in their branch (${editingItem?.branchName}).`
          : 'Where the asset is kept. Once given to someone it moves to their branch.',
      },
      {
        name: 'status',
        label: 'Status',
        type: 'select',
        required: true,
        disabled: withEmployee,
        options: ITEM_STATUSES.map((s) => ({ value: s.code, label: s.label })),
        helpText: withEmployee ? 'With an employee. Take it back on the Allocations tab to change this.' : undefined,
      },
      { name: 'purchaseDate', label: 'Purchase Date', type: 'date', section: 'Purchase' },
      { name: 'purchaseValue', label: 'Purchase Value', type: 'number', min: 0, placeholder: 'e.g. 55000' },
      { name: 'vendor', label: 'Vendor', type: 'text', maxLength: 100 },
      { name: 'invoiceNo', label: 'Invoice No', type: 'text', maxLength: 50 },
      { name: 'warrantyUntil', label: 'Warranty Until', type: 'date' },
      { name: 'notes', label: 'Notes', type: 'textarea', maxLength: 500 },
    ],
    [assetMasters, branches, editingItem, withEmployee]
  );

  const openAddItem = () => {
    setEditingItem(null);
    setItemInitial({ status: 'IN_STOCK', quantity: 1, ...(branches.length === 1 ? { unitId: branches[0].id } : {}) });
    setItemFormOpen(true);
  };

  const openEditRow = (r: RegisterRow) => {
    if (!r.item) {
      if (r.allocation) openEdit(r.allocation);
      return;
    }
    const i = r.item;
    setEditingItem(r);
    setItemInitial({
      assetMasterId: i.assetMasterId,
      assetTag: i.assetTag,
      serialNumber: i.serialNumber ?? undefined,
      make: i.make ?? undefined,
      model: i.model ?? undefined,
      ram: i.ram ?? undefined,
      rom: i.rom ?? undefined,
      os: i.os ?? undefined,
      unitId: i.unitId ?? undefined,
      status: i.status,
      purchaseDate: day(i.purchaseDate),
      purchaseValue: i.purchaseValue === null ? undefined : Number(i.purchaseValue),
      vendor: i.vendor ?? undefined,
      invoiceNo: i.invoiceNo ?? undefined,
      warrantyUntil: day(i.warrantyUntil),
      notes: i.notes ?? undefined,
    });
    setItemFormOpen(true);
  };

  const submitItem = async (values: Record<string, string | number | boolean>) => {
    const res = await fetch(editingItem?.item ? `/api/ess/asset-desk/items/${editingItem.item.id}` : '/api/ess/asset-desk/items', {
      method: editingItem ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(withEmployee ? { ...values, status: editingItem?.item?.status } : values),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'Save failed');
    if (editingItem) toast.success(`${json.assetTag ?? 'Asset'} updated`);
    else {
      const tags: string[] = json.tags ?? [];
      toast.success(tags.length > 1 ? `${tags.length} assets added: ${tags[0]} … ${tags[tags.length - 1]}` : `Asset ${tags[0] ?? ''} added`);
    }
    reload();
  };

  const itemFieldChange = (name: string, value: unknown) => {
    if (name !== 'assetMasterId' || editingItem) return undefined;
    const { assetValue, ...rest } = assetMasterPrefill(assetMasters, value);
    return assetValue === undefined ? rest : { ...rest, purchaseValue: assetValue };
  };

  const removeItem = async (r: RegisterRow) => {
    if (!r.item) return;
    const res = await fetch(`/api/ess/asset-desk/items/${r.item.id}`, { method: 'DELETE' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json.error ?? 'Delete failed');
      return;
    }
    toast.success(`${r.assetTag} deleted`);
    setDeletingItem(null);
    reload();
  };

  const lists = useMemo(() => ({ assetTypes: assetMasters, branches, employees }), [assetMasters, branches, employees]);
  const downloadTemplate = async () => {
    setTemplateBusy(true);
    try {
      await downloadAssetTemplate(lists);
    } catch {
      toast.error('Could not make the template');
    } finally {
      setTemplateBusy(false);
    }
  };

  const heldCount = useMemo(() => allocations.filter((r) => !r.returnedDate).length, [allocations]);
  const registerCount = useMemo(() => register.filter((r) => r.state !== 'RETIRED').length, [register]);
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
        description="Every company asset — in stock or with an employee — by branch, against headcount. Add assets one by one or by Excel, allocate and take back. For the asset managers named on Asset Masters."
        actions={tab === 'allocations' ? <Button onClick={() => openAllocate()} disabled={loading}>+ Allocate Asset</Button> : undefined}
      />
      {tab === 'allocations' ? (
        <AssetKpiRow allocations={allocations} activeEmployees={employees.length} />
      ) : (
        <StockKpiRow rows={register} branches={branches} typeCount={new Set(register.filter((r) => r.state !== 'RETIRED').map((r) => r.assetMasterId)).size} />
      )}
      <Tabs
        tabs={[
          { key: 'register', label: `Asset Register (${registerCount})` },
          { key: 'branches', label: 'Stock by Branch' },
          { key: 'allocations', label: `Allocations (${heldCount} allocated)` },
          { key: 'types', label: 'Asset Types' },
        ]}
        active={tab}
        onChange={setTab}
        variant="underline"
      />

      {tab === 'register' && (
        <AssetRegisterView
          rows={register}
          branches={branches}
          assetTypes={typeFilterOptions}
          loading={loading}
          onAdd={openAddItem}
          onBulk={() => setBulkOpen(true)}
          onTemplate={downloadTemplate}
          templateBusy={templateBusy}
          onEdit={openEditRow}
          onDelete={(r) => setDeletingItem(r)}
          onAllocate={(r) => r.item && openAllocate({ ...fromItem(r.item), allocatedDate: today() })}
        />
      )}
      {tab === 'branches' && <AssetBranchView rows={register} branches={branches} employees={employees} loading={loading} />}
      {tab === 'allocations' && (
        <AssetBoard
          allocations={allocations}
          assetTypes={typeFilterOptions}
          loading={loading}
          onEdit={openEdit}
          onDelete={(r) => setDeleting(r)}
          onPhotos={(r) => setPhotoFor(r)}
          onAllocateFor={(id) => openAllocate({ employeeId: id })}
          exportTitle="Asset Desk"
          emptyMessage="No assets allocated yet. Use + Allocate Asset."
        />
      )}
      {tab === 'types' && <AssetMastersView embedded editable />}

      <FormModal
        title={editing ? `Edit — ${editing.assetTypeName} · ${editing.employee.name}` : 'Allocate Asset'}
        fields={fields}
        initialValues={initialValues}
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        onSubmit={submit}
        onFieldChange={allocationFieldChange}
        submitLabel={editing ? 'Update' : 'Allocate'}
      />

      <FormModal
        title={editingItem ? `Edit Asset — ${editingItem.assetTag}` : 'Add Asset'}
        fields={itemFields}
        initialValues={itemInitial}
        isOpen={itemFormOpen}
        onClose={() => setItemFormOpen(false)}
        onSubmit={submitItem}
        onFieldChange={itemFieldChange}
        submitLabel={editingItem ? 'Update' : 'Add'}
        layout="two-column"
      />

      <AssetBulkUploadDialog open={bulkOpen} onClose={() => setBulkOpen(false)} onDone={reload} lists={lists} />

      <ConfirmDialog
        title={deleting ? `Delete allocation: ${deleting.assetTypeName} — ${deleting.employee.name}?` : 'Delete allocation'}
        message="This removes the record and its photos. To record that the asset came back, edit it and set the Returned date instead."
        isOpen={deleting !== null}
        onConfirm={() => deleting && remove(deleting)}
        onClose={() => setDeleting(null)}
      />

      <ConfirmDialog
        title={deletingItem ? `Delete ${deletingItem.assetTag} (${deletingItem.assetTypeName})?` : 'Delete asset'}
        message={`This removes it from the register${deletingItem?.item?.unitId ? ` (${branchName.get(deletingItem.item.unitId) ?? 'its branch'})` : ''}. Use it for a wrong entry; for an asset that is gone, edit it and set Status to Retired.`}
        isOpen={deletingItem !== null}
        onConfirm={() => deletingItem && removeItem(deletingItem)}
        onClose={() => setDeletingItem(null)}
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
