/**
 * Active rows of the shared Employee Types master, as select options. The value is
 * the name, because offers store employment type as text and conversion to an
 * employee matches on that name.
 */

'use client';

import { useEffect, useState } from 'react';

export function useEmployeeTypes(): { label: string; value: string }[] {
  const [options, setOptions] = useState<{ label: string; value: string }[]>([]);
  useEffect(() => {
    let alive = true;
    fetch('/api/org-options?table=EmployeeType')
      .then((r) => (r.ok ? r.json() : []))
      .then((rows: { name: string }[]) => {
        if (alive && Array.isArray(rows)) setOptions(rows.map((t) => ({ label: t.name, value: t.name })));
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return options;
}
