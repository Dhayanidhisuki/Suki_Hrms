/**
 * Per-company module access panel — toggle card per catalog module + Save.
 * Shared by the inline expander on /superadmin/companies (click a company
 * name → the panel drops down below the table) and the dedicated
 * /superadmin/companies/[id]/modules page. It only edits CompanyModule
 * rows; enforcement lives in proxy.ts + the sidebar.
 */

'use client';

import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  FolderKanban,
  BriefcaseBusiness,
  Users,
  CalendarClock,
  Banknote,
  GraduationCap,
  DoorOpen,
  FileText,
  ListChecks,
  ShieldCheck,
  BarChart3,
  Settings2,
  Blocks,
  type LucideIcon,
} from 'lucide-react';
import { useToast } from '@/components/ui';

interface ModuleItem {
  key: string;
  label: string;
  description: string;
  enabled: boolean;
}

const MODULE_ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard,
  masters: FolderKanban,
  recruitment: BriefcaseBusiness,
  employees: Users,
  workforce: CalendarClock,
  payroll: Banknote,
  learning: GraduationCap,
  visitor: DoorOpen,
  documents: FileText,
  'approval-center': ListChecks,
  compliance: ShieldCheck,
  reports: BarChart3,
  administration: Settings2,
};

function ModuleIcon({ moduleKey }: { moduleKey: string }) {
  return MODULE_ICONS[moduleKey] ?? Blocks;
}

export function CompanyModulePanel({ companyId, companyName }: { companyId: number; companyName?: string }) {
  const toast = useToast();
  const [modules, setModules] = useState<ModuleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/superadmin/companies/${companyId}/modules`)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to load');
        return res.json();
      })
      .then((json) => {
        if (!cancelled) setModules(json.modules);
      })
      .catch((err) => {
        if (!cancelled) toast.error(err instanceof Error ? err.message : 'Failed to load');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, toast]);

  // companyId switching shows the loader again — done here, outside the
  // effect body, via the key-remount on the parent or this reset render.
  const [lastCompanyId, setLastCompanyId] = useState(companyId);
  if (lastCompanyId !== companyId) {
    setLastCompanyId(companyId);
    setLoading(true);
    setDirty(false);
  }

  const enabledCount = modules.filter((m) => m.enabled).length;

  const toggle = (key: string) => {
    setDirty(true);
    setModules((prev) => prev.map((m) => (m.key === key ? { ...m, enabled: !m.enabled } : m)));
  };

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/superadmin/companies/${companyId}/modules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modules: modules.map((m) => ({ key: m.key, enabled: m.enabled })) }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Save failed');
      toast.success(`Module access saved — ${json.enabled} enabled, ${json.disabled} disabled`);
      setDirty(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{ backgroundColor: 'color-mix(in srgb, var(--accent) 12%, transparent)', color: 'var(--accent)' }}
          >
            <Blocks size={16} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight" style={{ color: 'var(--foreground)' }}>
              {companyName ? `${companyName} Variant Permissions` : 'Module Permissions'}
            </p>
            <p className="text-[11px] leading-tight" style={{ color: 'var(--muted-foreground, #64748b)' }}>
              Choose which modules this company can access
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <span
              className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
              style={{ backgroundColor: '#fef3c7', color: '#92400e' }}
            >
              Unsaved changes
            </span>
          )}
          <span
            className="rounded-full px-3 py-1 text-xs font-semibold tabular-nums"
            style={{
              backgroundColor: enabledCount > 0 ? '#e0ecff' : '#f1f5f9',
              color: enabledCount > 0 ? '#1d4ed8' : '#64748b',
            }}
          >
            {enabledCount} / {modules.length} Enabled
          </span>
        </div>
      </div>

      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-[74px] animate-pulse rounded-xl border"
              style={{ borderColor: 'var(--border, #e2e8f0)', backgroundColor: 'color-mix(in srgb, var(--border, #e2e8f0) 35%, transparent)' }}
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {modules.map((m) => {
            const Icon = ModuleIcon({ moduleKey: m.key });
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => toggle(m.key)}
                aria-pressed={m.enabled}
                className="group flex items-center gap-3 rounded-xl border p-3.5 text-left transition-all duration-200 hover:shadow-sm"
                style={{
                  borderColor: m.enabled ? 'color-mix(in srgb, var(--accent) 35%, var(--border, #e2e8f0))' : 'var(--border, #e2e8f0)',
                  backgroundColor: m.enabled ? 'color-mix(in srgb, var(--accent) 4%, var(--card, #fff))' : 'var(--card, #fff)',
                  opacity: m.enabled ? 1 : 0.72,
                }}
              >
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors"
                  style={{
                    backgroundColor: m.enabled ? 'color-mix(in srgb, var(--accent) 12%, transparent)' : '#f1f5f9',
                    color: m.enabled ? 'var(--accent)' : '#94a3b8',
                  }}
                >
                  <Icon size={17} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-sm font-semibold" style={{ color: 'var(--foreground)' }}>
                      {m.label}
                    </span>
                    <span
                      className="shrink-0 rounded-full px-1.5 py-px text-[10px] font-semibold"
                      style={
                        m.enabled
                          ? { backgroundColor: '#dcfce7', color: '#166534' }
                          : { backgroundColor: '#f1f5f9', color: '#64748b' }
                      }
                    >
                      {m.enabled ? 'On' : 'Off'}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-xs" style={{ color: 'var(--muted-foreground, #64748b)' }} title={m.description}>
                    {m.description}
                  </span>
                </span>
                <span
                  role="switch"
                  aria-checked={m.enabled}
                  aria-label={`${m.label} ${m.enabled ? 'enabled' : 'disabled'}`}
                  className="relative shrink-0 rounded-full transition-colors duration-200"
                  style={{ backgroundColor: m.enabled ? 'var(--accent)' : '#cbd5e1', height: 22, width: 40 }}
                >
                  <span
                    className="absolute top-[3px] h-4 w-4 rounded-full bg-white shadow transition-all duration-200"
                    style={{ left: m.enabled ? 'calc(100% - 19px)' : '3px' }}
                  />
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* Footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3"
        style={{ borderColor: 'var(--border, #e2e8f0)', backgroundColor: 'color-mix(in srgb, var(--border, #e2e8f0) 20%, transparent)' }}
      >
        <p className="text-xs leading-relaxed" style={{ color: 'var(--muted-foreground, #64748b)' }}>
          Disabled modules are removed from the company&apos;s navigation and their routes return to the dashboard.
          ESS self-service modules (My Dashboard, Services, Profile) are unaffected.
        </p>
        <button
          onClick={save}
          disabled={loading || saving || !dirty}
          className="shrink-0 rounded-lg px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
          style={{ backgroundColor: 'var(--accent)' }}
        >
          {saving ? 'Saving…' : 'Save Module Access'}
        </button>
      </div>
    </div>
  );
}
