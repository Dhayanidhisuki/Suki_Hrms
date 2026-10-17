/**
 * Masters > Employee > Categories — two tabs on one page:
 *   • Categories     — the category master; its Add/Edit form also takes the
 *                      category's sub-categories as a quick list.
 *   • Sub Categories — every sub-category with its parent category, with its
 *                      own Add/Edit/Delete (Category is a dropdown).
 * The employee form's Subcategory dropdown lists the chosen category's
 * sub-categories; the employee record keeps the name.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import SimpleMasterPage, { type SimpleMaster } from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { StatusBadge, Tabs, type FieldDef, type FieldOption, type RepeaterRow } from '@/components/ui';

type SubCategory = { id: number; name: string };
type Tab = 'categories' | 'sub-categories';

const subsOf = (row: SimpleMaster): SubCategory[] => (Array.isArray(row.subCategories) ? (row.subCategories as SubCategory[]) : []);
const parentOf = (row: SimpleMaster) => (row.category as { id: number; name: string } | null | undefined)?.name ?? '—';

const CATEGORY_DETAIL_FIELDS: FieldDef[] = [
  {
    name: 'subCategories',
    label: 'Sub Categories',
    type: 'repeater',
    span: 'full',
    helpText: 'Quick list — each line is one sub-category of this category. The Sub Categories tab has the full list.',
    repeaterConfig: {
      addLabel: 'Add Sub Category',
      columns: [{ name: 'name', label: 'Sub Category Name', type: 'text', required: true, placeholder: 'e.g. Senior' }],
    },
  },
];

const SUB_FILTER_COLUMNS = [{ key: 'category', label: 'Categories' }];

export default function CategoriesPage() {
  const [tab, setTab] = useState<Tab>('categories');
  // Parent options for the Sub Categories form — refreshed whenever the tab
  // is opened, so a category added a moment ago is already offered.
  const [categoryOptions, setCategoryOptions] = useState<FieldOption[]>([]);
  const loadCategories = useCallback(() => {
    fetch('/api/masters/categories?limit=500&status=active')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json) => setCategoryOptions((json.data as Array<{ id: number; name: string }>).map((c) => ({ label: c.name, value: c.id }))))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (tab === 'sub-categories') loadCategories();
  }, [tab, loadCategories]);

  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Employee" />

      <Tabs<Tab>
        tabs={[{ key: 'categories', label: 'Categories' }, { key: 'sub-categories', label: 'Sub Categories' }]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'categories' ? (
        <SimpleMasterPage
          key="categories"
          title="Categories"
          addLabel="Add Category"
          nameLabel="Category Name"
          apiPath="/api/masters/categories"
          mastersGroup="org"
          autoCode
          detailFields={CATEGORY_DETAIL_FIELDS}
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
      ) : (
        <SimpleMasterPage
          key="sub-categories"
          title="Sub Categories"
          addLabel="Add Sub Category"
          codeLabel="Sub Category Code"
          nameLabel="Sub Category Name"
          namePlaceholder="e.g. Senior"
          apiPath="/api/masters/sub-categories"
          mastersGroup="org"
          autoCode
          filterColumns={SUB_FILTER_COLUMNS}
          extraFields={[{ name: 'categoryId', label: 'Category', type: 'select', required: true, options: categoryOptions }]}
          extraColumns={[{ key: 'category', label: 'Category', render: (row) => parentOf(row) }]}
          extraInitialValues={(row) => ({ categoryId: (row.categoryId as number | null | undefined) ?? undefined })}
          exportColumns={[
            { label: 'Sub Category Code', value: (row) => row.code },
            { label: 'Sub Category Name', value: (row) => row.name },
            { label: 'Category', value: (row) => parentOf(row) },
            { label: 'Description', value: (row) => row.description ?? '' },
            { label: 'Status', value: (row) => (row.isActive ? 'Active' : 'Inactive') },
          ]}
        />
      )}
    </div>
  );
}
