/**
 * The asset types table — each type with its device type and standard
 * details (make, model, RAM, ROM, OS, default value). Picking the type on an
 * Assets form fills the same fields there; serial number and IP address stay
 * per unit. Used by Masters > Asset Masters (HR, with "Allocate" jumping to
 * an employee's Assets tab) and the ESS Asset Desk's Asset Types tab.
 */

'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import SimpleMasterPage, { type SimpleMaster } from '@/components/SimpleMasterPage';
import { Button, type Column, type FieldDef } from '@/components/ui';
import AllocateAssetDialog, { type AllocateAssetTarget } from '@/components/employees/AllocateAssetDialog';
import { DEVICE_TYPES } from '@/lib/assetMaster';
import { fetchCurrentUser } from '@/lib/currentUser';
import { employeeTabLevel } from '@/lib/pageAccess/employeeTabs';

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const join = (parts: unknown[], sep: string) => parts.map(text).filter(Boolean).join(sep);
const money = (v: unknown) =>
  v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });

const detailFields: FieldDef[] = [
  {
    name: 'deviceType',
    label: 'Device Type',
    type: 'select',
    options: DEVICE_TYPES.map((d) => ({ value: d, label: d })),
  },
  { name: 'make', label: 'Make', type: 'text', maxLength: 50, placeholder: 'e.g. Dell' },
  { name: 'model', label: 'Model', type: 'text', maxLength: 100, placeholder: 'e.g. Latitude 5440' },
  { name: 'ram', label: 'RAM', type: 'text', maxLength: 30, placeholder: 'e.g. 8 GB' },
  { name: 'rom', label: 'ROM', type: 'text', maxLength: 30, placeholder: 'e.g. 256 GB SSD' },
  { name: 'os', label: 'OS', type: 'text', maxLength: 50, placeholder: 'e.g. Windows 11' },
  {
    name: 'defaultValue',
    label: 'Asset Value',
    type: 'number',
    min: 0,
    placeholder: 'e.g. 55000',
    helpText: 'These details fill in when this asset is given to an employee — each unit can still be changed there.',
  },
];

const dash = <span style={{ color: 'var(--text-muted)' }}>—</span>;

const detailColumns: Column<SimpleMaster>[] = [
  { key: 'deviceType', label: 'Device Type', render: (r) => text(r.deviceType) || dash },
  { key: 'makeModel', label: 'Make / Model', render: (r) => join([r.make, r.model], ' ') || dash },
  { key: 'ramRom', label: 'RAM / ROM', render: (r) => join([r.ram, r.rom], ' / ') || dash },
  { key: 'os', label: 'OS', render: (r) => text(r.os) || dash },
  { key: 'defaultValue', label: 'Asset Value', render: (r) => money(r.defaultValue) || dash },
];

const exportColumns = [
  { label: 'Code', value: (r: SimpleMaster) => r.code },
  { label: 'Asset Type Name', value: (r: SimpleMaster) => r.name },
  { label: 'Device Type', value: (r: SimpleMaster) => text(r.deviceType) },
  { label: 'Make', value: (r: SimpleMaster) => text(r.make) },
  { label: 'Model', value: (r: SimpleMaster) => text(r.model) },
  { label: 'RAM', value: (r: SimpleMaster) => text(r.ram) },
  { label: 'ROM', value: (r: SimpleMaster) => text(r.rom) },
  { label: 'OS', value: (r: SimpleMaster) => text(r.os) },
  { label: 'Asset Value', value: (r: SimpleMaster) => money(r.defaultValue) },
  { label: 'Description', value: (r: SimpleMaster) => r.description ?? '' },
  { label: 'Status', value: (r: SimpleMaster) => (r.isActive ? 'Active' : 'Inactive') },
];

const FILTER_COLUMNS = [{ key: 'deviceType', label: 'Device Types' }];

export interface AssetMastersViewProps {
  /** Inside another page (ESS Asset Desk): smaller title, no masters tab strip. */
  embedded?: boolean;
  /** Add / Edit / Delete whatever the masters permission (the page's own server check grants it). */
  editable?: boolean;
  /** HR: the per-row "Allocate" jump to an employee's Assets tab, for logins that can edit that tab. */
  allowAllocate?: boolean;
  subtitle?: ReactNode;
}

export default function AssetMastersView({ embedded = false, editable = false, allowAllocate = false, subtitle }: AssetMastersViewProps) {
  // Allocating needs the employee module and an editable Assets tab (Admin > Roles).
  const [canAllocate, setCanAllocate] = useState(false);
  const [allocating, setAllocating] = useState<AllocateAssetTarget | null>(null);

  useEffect(() => {
    let alive = true;
    if (!allowAllocate) return;
    fetchCurrentUser().then((me) => {
      if (!alive || !me) return;
      const access = me.isSuperAdmin ? null : me.pageAccess;
      setCanAllocate(me.isSuperAdmin || ((me.permissionModules ?? []).includes('employee') && employeeTabLevel('assets', access) === 'EDIT'));
    });
    return () => {
      alive = false;
    };
  }, [allowAllocate]);

  const extraColumns = useMemo<Column<SimpleMaster>[]>(
    () =>
      allowAllocate && canAllocate
        ? [
            ...detailColumns,
            {
              key: 'allocate',
              label: 'Allocate',
              render: (r) =>
                r.isActive ? (
                  <Button size="xs" variant="secondary" onClick={() => setAllocating({ id: r.id, name: r.name })}>
                    Allocate
                  </Button>
                ) : (
                  dash
                ),
            },
          ]
        : detailColumns,
    [allowAllocate, canAllocate]
  );

  return (
    <>
    <SimpleMasterPage
      title={embedded ? 'Asset Types' : 'Asset Masters'}
      addLabel="Add Asset Master"
      embedded={embedded}
      editable={editable}
      subtitle={subtitle}
      apiPath="/api/masters/asset-masters"
      mastersGroup="definition"
      autoCode
      nameLabel="Asset Type Name"
      namePlaceholder="e.g. Dell Laptop"
      detailFields={detailFields}
      extraColumns={extraColumns}
      extraInitialValues={(r) => ({
        deviceType: text(r.deviceType),
        make: text(r.make),
        model: text(r.model),
        ram: text(r.ram),
        rom: text(r.rom),
        os: text(r.os),
        defaultValue: r.defaultValue === null || r.defaultValue === undefined ? '' : Number(r.defaultValue),
      })}
      exportColumns={exportColumns}
      filterColumns={FILTER_COLUMNS}
    />
    {allocating && <AllocateAssetDialog key={allocating.id} asset={allocating} onClose={() => setAllocating(null)} />}
    </>
  );
}
