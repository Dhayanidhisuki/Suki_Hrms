/**
 * Cost Centre master (BRD 01 §5.2) — independent financial dimension; the
 * ccCode is supplied by Finance and is the key the accounting interface
 * books payroll cost against. Owning department + budget owner are refs.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import SimpleMasterPage from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldDef, FieldOption } from '@/components/ui';
import { empId } from '@/lib/employeeId';

interface DepartmentRef { id: number; code: string; name: string }
interface EmployeeRef { id: number; firstName: string; lastName: string; employeeCode: string; oldEmployeeCode: string | null }

const FILTER_COLUMNS = [{ key: 'department', label: 'Departments' }];

export default function CostCentresPage() {
  const [departmentOptions, setDepartmentOptions] = useState<FieldOption[]>([]);
  const [employeeOptions, setEmployeeOptions] = useState<FieldOption[]>([]);

  const loadOptions = useCallback(() => {
    fetch('/api/masters/departments?limit=500')
      .then(async (res) => (res.ok ? ((await res.json()) as { data: DepartmentRef[] }) : { data: [] }))
      .then((json) => setDepartmentOptions(json.data.map((d) => ({ label: `${d.name} (${d.code})`, value: d.id }))))
      .catch(() => setDepartmentOptions([]));
    fetch('/api/employees?limit=500')
      .then(async (res) => (res.ok ? ((await res.json()) as { data: EmployeeRef[] }) : { data: [] }))
      .then((json) =>
        setEmployeeOptions(json.data.map((e) => ({ label: e.oldEmployeeCode ? `${e.firstName} ${e.lastName} (${e.oldEmployeeCode})` : `${e.firstName} ${e.lastName}`, value: e.id })))
      )
      .catch(() => setEmployeeOptions([]));
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  const extraFields: FieldDef[] = [
    { name: 'departmentId', label: 'Owning Department', type: 'select', options: departmentOptions },
    { name: 'ownerEmpId', label: 'Budget Owner', type: 'select', options: employeeOptions, helpText: 'Optional — search by name or code' },
    { name: 'glCode', label: 'GL Code', type: 'text', placeholder: 'e.g. 502010101001', helpText: 'General-ledger account this cost centre books to.' },
    { name: 'glName', label: 'GL Description', type: 'text', placeholder: 'e.g. INDIRECT PROD. OVERHEAD SALARY' },
  ];

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Organization" />
      <SimpleMasterPage
        title="Cost Centres"
        apiPath="/api/masters/cost-centres"
        mastersGroup="org"
        addLabel="Add Cost Centre"
        codeLabel="CC Code"
        nameLabel="Cost Centre Name"
        extraFields={extraFields}
        filterColumns={FILTER_COLUMNS}
        extraColumns={[
          {
            key: 'department',
            label: 'Department',
            render: (row) => {
              const d = row.department as DepartmentRef | null;
              return d ? d.name : '—';
            },
          },
          {
            key: 'owner',
            label: 'Budget Owner',
            render: (row) => {
              const o = row.owner as { firstName: string; lastName: string; employeeCode: string; oldEmployeeCode?: string | null } | null;
              return o ? `${o.firstName} ${o.lastName} (${empId(o)})` : '—';
            },
          },
          {
            key: 'gl',
            label: 'GL',
            render: (row) => {
              const code = row.glCode as string | null;
              const name = row.glName as string | null;
              if (!code && !name) return '—';
              return name ? `${code ?? '—'} · ${name}` : code;
            },
          },
        ]}
        extraInitialValues={(row) => ({
          departmentId: (row.departmentId as number | null) ?? '',
          ownerEmpId: (row.ownerEmpId as number | null) ?? '',
          glCode: (row.glCode as string | null) ?? '',
          glName: (row.glName as string | null) ?? '',
        })}
      />
    </div>
  );
}
