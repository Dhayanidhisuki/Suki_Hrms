import { useState, useEffect, useCallback } from 'react';
import type { ModuleStats } from '@/lib/kpiUtils';

export function useModuleStats(module: string) {
  const [stats, setStats] = useState<ModuleStats>({ total: 0 });
  // No module → nothing to fetch (a request to /api/stats/ would 404), so
  // start (and stay) not-loading with empty stats.
  const [loading, setLoading] = useState(Boolean(module));
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async () => {
    if (!module) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/stats/${module}`);
      if (!res.ok) throw new Error('Failed to fetch stats');
      const data = await res.json();
      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
      setStats({ total: 0 });
    } finally {
      setLoading(false);
    }
  }, [module]);

  useEffect(() => {
    fetchStats();
  }, [fetchStats]);

  // Named refetch (not fetchStats) so a KPICard row doesn't read as "recompute
  // some generic stat" at the call site — it's explicitly "the counts are
  // stale after a create/edit/delete, go get them again."
  return { stats, loading, error, refetch: fetchStats };
}
