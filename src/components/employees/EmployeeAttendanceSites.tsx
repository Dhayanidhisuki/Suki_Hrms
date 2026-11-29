'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin } from 'lucide-react';
import { Button, Checkbox, MultiSelect, StatusBadge, useToast } from '@/components/ui';
import { SectionCard } from './SectionCard';
import { useEmployeeTabReadOnly } from './tabAccess';

interface AssignedSite {
  siteId: number;
  name: string;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number | null;
  isActive: boolean;
}

interface SiteOption {
  id: number;
  name: string;
  city?: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
  radiusMeters: number | null;
}

const DEFAULT_RADIUS_M = 200;

/**
 * Web attendance sites — where this employee may punch in / out from on the web.
 * Sites come from Masters > Sites (latitude, longitude, radius). None selected =
 * no location check; otherwise the web punch is refused outside every site.
 */
export default function EmployeeAttendanceSites({ employeeId }: { employeeId: string }) {
  const toast = useToast();
  const readOnly = useEmployeeTabReadOnly();
  const [assigned, setAssigned] = useState<AssignedSite[]>([]);
  const [options, setOptions] = useState<SiteOption[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  // Web punch from anywhere even with sites assigned (sites still decide the device group).
  const [anywhere, setAnywhere] = useState(false);
  const [savedAnywhere, setSavedAnywhere] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [mine, all] = await Promise.all([
        fetch(`/api/employees/${employeeId}/attendance-sites`).then((r) => (r.ok ? r.json() : { data: [] })),
        fetch('/api/masters/sites?limit=500&status=active').then((r) => (r.ok ? r.json() : { data: [] })),
      ]);
      const rows: AssignedSite[] = mine.data ?? [];
      setAssigned(rows);
      setPicked(rows.map((r) => String(r.siteId)));
      setAnywhere(Boolean(mine.punchAnywhere));
      setSavedAnywhere(Boolean(mine.punchAnywhere));
      setOptions(all.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const savedKey = assigned.map((a) => a.siteId).sort().join(',');
  const dirty = [...picked].map(Number).sort().join(',') !== savedKey || anywhere !== savedAnywhere;

  const selectOptions = useMemo(
    () =>
      options.map((s) => ({
        value: String(s.id),
        label: `${s.name}${s.city ? ` — ${s.city}` : ''}${s.latitude == null || s.longitude == null ? ' (no location set)' : ''}`,
      })),
    [options],
  );

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/employees/${employeeId}/attendance-sites`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ siteIds: picked.map(Number), punchAnywhere: anywhere }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      toast.success(
        anywhere || !picked.length
          ? 'Web punch allowed from any location.'
          : `Web punch allowed only at ${picked.length} site${picked.length > 1 ? 's' : ''}.`,
      );
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SectionCard
      icon={<MapPin className="h-4 w-4" />}
      title="Web Attendance Location"
      action={
        readOnly ? undefined : (
          <Button size="sm" variant="primary" loading={saving} disabled={!dirty || loading} onClick={save}>
            Save
          </Button>
        )
      }
    >
      <fieldset disabled={readOnly} className="m-0 min-w-0 space-y-3 border-0 p-0">
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          Sites this employee may punch in / out from on the web. Leave empty to allow any location. Each site&apos;s
          location and allowed distance are set in Masters &gt; Sites (default {DEFAULT_RADIUS_M} m).
        </p>
        <div className="max-w-xl">
          <MultiSelect values={picked} options={selectOptions} onChange={setPicked} placeholder="Any location (no check)" loading={loading} />
        </div>
        <div>
          <Checkbox checked={anywhere} onChange={setAnywhere} disabled={loading} label="Allow web punch from any location" />
          <p className="ml-6 mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            Skips the distance check. The sites above still decide which device this employee belongs to.
          </p>
        </div>
        {savedAnywhere && assigned.length > 0 && (
          <StatusBadge tone="info">Web punch allowed from any location — sites are not checked</StatusBadge>
        )}
        {assigned.length > 0 ? (
          <ul className="space-y-1.5">
            {assigned.map((s) => {
              const located = s.latitude != null && s.longitude != null;
              return (
                <li key={s.siteId} className="flex flex-wrap items-center gap-2 text-sm" style={{ color: 'var(--text-primary)' }}>
                  <MapPin className="h-3.5 w-3.5" style={{ color: 'var(--primary)' }} />
                  <span className="font-medium">{s.name}</span>
                  {located ? (
                    <>
                      <span style={{ color: 'var(--text-muted)' }}>within {s.radiusMeters ?? DEFAULT_RADIUS_M} m</span>
                      <a
                        href={`https://www.google.com/maps?q=${s.latitude},${s.longitude}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs hover:underline"
                        style={{ color: 'var(--primary)' }}
                      >
                        View on map
                      </a>
                    </>
                  ) : (
                    <StatusBadge tone="warning">No location set — not checked</StatusBadge>
                  )}
                  {!s.isActive && <StatusBadge tone="neutral">Inactive site</StatusBadge>}
                </li>
              );
            })}
          </ul>
        ) : (
          !loading && (
            <StatusBadge tone="neutral">No sites — web punch allowed from any location</StatusBadge>
          )
        )}
      </fieldset>
    </SectionCard>
  );
}
