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
  /** Every shift they work: the rotation's shifts, or the fixed one. */
  shiftIds: number[];
  isActive: boolean;
  departmentId: number | null;
  unitId: number | null;
  /** Serving URL of the profile photo, or null when none is on file. */
  photo: string | null;
}

export interface EmployeeDirectory {
  byId: Map<number, EmployeeOrg>;
  /** Looks up by employeeCode or oldEmployeeCode. */
  byCode: Map<string, EmployeeOrg>;
  /** Looks up by lower-cased full name — only names no other employee shares. */
  byName: Map<string, EmployeeOrg>;
  loading: boolean;
}

interface RawEmployee {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  firstName: string;
  lastName: string;
  profilePhotoPath?: string | null;
  isActive?: boolean;
  jobInfos?: {
    department?: { id?: number; name: string } | null;
    designation?: { name: string } | null;
    employeeType?: { name: string } | null;
    unit?: { id?: number; name: string } | null;
    shiftMasterId?: number | null;
    shiftAssignmentType?: string | null;
    shiftRotationPlan?: { slots: { shiftMasterId: number }[] } | null;
  }[];
}

const TTL_MS = 5 * 60_000;
let cache: { at: number; data: Omit<EmployeeDirectory, 'loading'> } | null = null;
let inFlight: Promise<Omit<EmployeeDirectory, 'loading'>> | null = null;

const EMPTY: Omit<EmployeeDirectory, 'loading'> = { byId: new Map(), byCode: new Map(), byName: new Map() };

/** Key for name lookups — case and spacing insensitive. */
export const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

function load(): Promise<Omit<EmployeeDirectory, 'loading'>> {
  if (cache && Date.now() - cache.at < TTL_MS) return Promise.resolve(cache.data);
  if (!inFlight) {
    // view=directory: just these fields, not the full Employees-list row (personal details, documents…).
    inFlight = fetch('/api/employees?limit=5000&view=directory')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json: { data?: RawEmployee[] }) => {
        const byId = new Map<number, EmployeeOrg>();
        const byCode = new Map<string, EmployeeOrg>();
        const byName = new Map<string, EmployeeOrg>();
        const sharedNames = new Set<string>();
        for (const e of json.data ?? []) {
          const job = e.jobInfos?.[0];
          const rotation = job?.shiftAssignmentType === 'ROTATIONAL' ? job.shiftRotationPlan?.slots.map((s) => s.shiftMasterId) ?? [] : [];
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
            shiftIds: rotation.length ? rotation : job?.shiftMasterId != null ? [job.shiftMasterId] : [],
            isActive: e.isActive !== false,
            departmentId: job?.department?.id ?? null,
            unitId: job?.unit?.id ?? null,
            photo: e.profilePhotoPath ?? null,
          };
          byId.set(e.id, org);
          byCode.set(e.employeeCode, org);
          if (e.oldEmployeeCode) byCode.set(e.oldEmployeeCode, org);
          const nk = nameKey(org.name);
          if (byName.has(nk)) sharedNames.add(nk);
          else byName.set(nk, org);
        }
        for (const nk of sharedNames) byName.delete(nk);
        const data = { byId, byCode, byName };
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
