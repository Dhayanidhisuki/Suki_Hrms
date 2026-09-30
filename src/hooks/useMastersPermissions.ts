import { useEffect, useState } from 'react';
import type { MasterGroup } from '@/lib/rbac-masters';

type MastersMap = Record<MasterGroup, boolean>;

/**
 * Module-level cache so N SimpleMasterPage/SlabPage instances mounted at
 * once (e.g. a tabbed masters page) share one /api/auth/me fetch instead of
 * each firing their own. No AuthContext exists in this app yet — this is
 * deliberately the smallest thing that avoids duplicate requests without
 * introducing one.
 */
let inFlight: Promise<MastersMap> | null = null;

function fetchMasters(): Promise<MastersMap> {
  if (!inFlight) {
    inFlight = fetch('/api/auth/me')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Failed to fetch /api/auth/me'))))
      .then((data: { masters?: MastersMap }) => {
        if (!data.masters) throw new Error('/api/auth/me did not return masters permissions');
        return data.masters;
      })
      .catch((err) => {
        inFlight = null; // let the next mount retry rather than caching a failure forever
        throw err;
      });
  }
  return inFlight;
}

/**
 * Per-masters-group edit rights for the current session, e.g.
 * `masters.org === true` means this role can create/edit/delete Organization
 * masters (Departments, Units, ...), not just view them.
 *
 * `loading`/`error` both mean "treat as read-only" at the call site — see
 * SimpleMasterPage/SlabPage's `canEdit` computation. Never assume edit
 * access before this resolves.
 */
export function useMastersPermissions() {
  const [masters, setMasters] = useState<MastersMap | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetchMasters()
      .then((m) => {
        if (!cancelled) setMasters(m);
      })
      .catch(() => {
        if (!cancelled) setError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { masters, loading, error };
}
