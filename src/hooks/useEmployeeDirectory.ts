'use client';

import { useEffect, useState } from 'react';

/** Current org placement of one employee — what tables keyed by employee need to filter on. */
export interface EmployeeOrg {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  name: string;
  department: string;
  designation: string;
  employeeType: string;
  unit: string;
  /** Fixed shift on the current job record; null for rotational / unassigned. */
  shiftId: number | null;
  departmentId: number | null;
  unitId: number | null;
}

export interface EmployeeDirectory {
  byId: Map<number, EmployeeOrg>;
  /** Looks up by employeeCode or oldEmployeeCode. */
  byCode: Map<string, EmployeeOrg>;
  loading: boolean;
}

interface RawEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  jobInfos?: {
    department?: { id?: number; name: string } | null;
    designation?: { name: string } | null;
    employeeType?: { name: string } | null;
    unit?: { id?: number; name: string } | null;
    shiftMasterId?: number | null;
  }[];
}

const TTL_MS = 5 * 60_000;
let cache: { at: number; data: Omit<EmployeeDirectory, 'loading'> } | null = null;
let inFlight: Promise<Omit<EmployeeDirectory, 'loading'>> | null = null;

const EMPTY: Omit<EmployeeDirectory, 'loading'> = { byId: new Map(), byCode: new Map() };

function load(): Promise<Omit<EmployeeDirectory, 'loading'>> {
  if (cache && Date.now() - cache.at < TTL_MS) return Promise.resolve(cache.data);
  if (!inFlight) {
    inFlight = fetch('/api/employees?limit=5000')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data?: RawEmployee[] }) => {
        const byId = new Map<number, EmployeeOrg>();
        const byCode = new Map<string, EmployeeOrg>();
        for (const e of json.data ?? []) {
          const job = e.jobInfos?.[0];
          const org: EmployeeOrg = {
            id: e.id,
            employeeCode: e.employeeCode,
            oldEmployeeCode: e.oldEmployeeCode,
            name: `${e.firstName} ${e.lastName}`.trim(),
            department: job?.department?.name ?? '',
            designation: job?.designation?.name ?? '',
            employeeType: job?.employeeType?.name ?? '',
            unit: job?.unit?.name ?? '',
            shiftId: job?.shiftMasterId ?? null,
            departmentId: job?.department?.id ?? null,
            unitId: job?.unit?.id ?? null,
          };
          byId.set(e.id, org);
          byCode.set(e.employeeCode, org);
          if (e.oldEmployeeCode) byCode.set(e.oldEmployeeCode, org);
        }
        const data = { byId, byCode };
        cache = { at: Date.now(), data };
        return data;
      })
      .catch(() => EMPTY)
      .finally(() => {
        inFlight = null;
      });
  }
  return inFlight;
}

/**
 * Org placement (department, designation, employee type, unit) for every
 * employee the caller can see, fetched once and shared. Lets a table that only
 * carries an employee id/code per row offer Department / Designation filters
 * without its API having to return them. Empty maps until loaded, and if the
 * caller lacks permission to list employees (filters simply show no options).
 */
export function useEmployeeDirectory(): EmployeeDirectory {
  const [state, setState] = useState<EmployeeDirectory>(() => ({ ...(cache?.data ?? EMPTY), loading: !cache }));
  useEffect(() => {
    let cancelled = false;
    void load().then((data) => {
      if (!cancelled) setState({ ...data, loading: false });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}
