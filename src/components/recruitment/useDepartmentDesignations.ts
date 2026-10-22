/**
 * Designation dropdown options for a chosen department (BRD §4.3: Department →
 * Designation). Returns the department's designations, with a `showAll` switch
 * for the full list. See /api/recruitment/designation-options for how
 * "a department's designations" is derived.
 */

'use client';

import { useEffect, useState } from 'react';

export interface DesignationOption { id: number; code: string; name: string }

export function useDepartmentDesignations(departmentId: string | number | '') {
  const [data, setData] = useState<DesignationOption[]>([]);
  const [all, setAll] = useState<DesignationOption[]>([]);
  const [filtered, setFiltered] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let alive = true;
    setShowAll(false);
    fetch(`/api/recruitment/designation-options${departmentId ? `?departmentId=${departmentId}` : ''}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!alive || !j) return;
        setData(j.data ?? []);
        setAll(j.all ?? []);
        setFiltered(Boolean(j.filtered));
      })
      .catch(() => { /* leave the previous options in place */ });
    return () => { alive = false; };
  }, [departmentId]);

  const list = showAll || !filtered ? all : data;
  return {
    options: list.map((d) => ({ label: `${d.code} — ${d.name}`, value: d.id })),
    /** True when the list is narrowed to the department (a "show all" link makes sense). */
    narrowed: filtered && !showAll,
    showAll,
    setShowAll,
    count: { department: data.length, all: all.length },
  };
}
