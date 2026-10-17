/**
 * Masters > Employee > Categories — each category carries its own
 * sub-categories, added right here in the same form (a repeater under the
 * name). The employee form's Subcategory dropdown lists the chosen
 * category's sub-categories; the employee record keeps the name.
 */

'use client';

import SimpleMasterPage, { type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { StatusBadge, type FieldDef, type RepeaterRow } from '@/components/ui';

type SubCategory = { id: number; name: string };

const subsOf = (row: SimpleMaster): SubCategory[] => (Array.isArray(row.subCategories) ? (row.subCategories as SubCategory[]) : []);

const DETAIL_FIELDS: FieldDef[] = [
  {
    name: 'subCategories',
    label: 'Sub Categories',
    type: 'repeater',
    span: 'full',
    helpText: 'Each line is one sub-category of this category — they appear in the Subcategory dropdown on the employee form.',
    repeaterConfig: {
      addLabel: 'Add Sub Category',
      columns: [{ name: 'name', label: 'Sub Category Name', type: 'text', required: true, placeholder: 'e.g. Senior' }],
    },
  },
];

export default function CategoriesPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Employee" />
      <SimpleMasterPage
        title="Categories"
        addLabel="Add Category"
        nameLabel="Category Name"
        apiPath="/api/masters/categories"
        mastersGroup="org"
        autoCode
        detailFields={DETAIL_FIELDS}
        extraInitialValues={(row) => ({ subCategories: subsOf(row).map((s) => ({ name: s.name })) as unknown as string })}
        transformPayload={(values) => ({
          ...values,
          // Repeater rows → plain list of names; blanks dropped, the API dedupes.
          subCategories: (Array.isArray(values.subCategories) ? (values.subCategories as RepeaterRow[]) : [])
            .map((r) => String(r.name ?? '').trim())
            .filter(Boolean),
        })}
        extraColumns={[
          {
            key: 'subCategories',
            label: 'Sub Categories',
            render: (row) => {
              const subs = subsOf(row);
              if (!subs.length) return <span style={{ color: 'var(--text-muted)' }}>—</span>;
              return (
                <span className="flex flex-wrap gap-1">
                  {subs.map((s) => (
                    <StatusBadge key={s.id} tone="neutral">{s.name}</StatusBadge>
                  ))}
                </span>
              );
            },
          },
        ]}
        exportColumns={[
          { label: 'Code', value: (row) => row.code },
          { label: 'Category Name', value: (row) => row.name },
          { label: 'Sub Categories', value: (row) => subsOf(row).map((s) => s.name).join('; ') },
          { label: 'Description', value: (row) => row.description ?? '' },
          { label: 'Status', value: (row) => (row.isActive ? 'Active' : 'Inactive') },
        ]}
      />
    </div>
  );
}
