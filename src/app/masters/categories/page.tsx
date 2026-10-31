/**
 * Masters > Employee > Categories — two independent masters on one page,
 * as tabs: Categories and Sub Categories. They are not linked to each
 * other; each simply feeds its own dropdown on the employee form (the
 * employee record keeps the sub-category name).
 */

'use client';

import { useState } from 'react';
import { usePersistedState } from '@/hooks/usePersistedState';
import SimpleMasterPage from '@/components/SimpleMasterPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import { Tabs } from '@/components/ui';

type Tab = 'categories' | 'sub-categories';

export default function CategoriesPage() {
  const [tab, setTab] = usePersistedState<Tab>('tab', 'categories');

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
          quickToggleActive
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
          quickToggleActive
        />
      )}
    </div>
  );
}
