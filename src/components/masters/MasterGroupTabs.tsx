'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { navigation } from '@/components/layout/navigation';

/**
 * Horizontal tab strip mirroring one sidebar group — lets you jump between
 * the group's pages without going back to the sidebar, while the sidebar's
 * own active-route highlighting stays in sync automatically (Sidebar.tsx
 * already highlights by pathname). Tabs are read straight from navigation.ts
 * so this can never drift out of sync with the sidebar itself.
 *
 * Despite the file's name/location this isn't Masters-specific — `moduleLabel`
 * defaults to 'Masters' only so the six existing Organization call sites
 * didn't need to change when this was generalized for Workforce → Attendance.
 */
export default function MasterGroupTabs({ moduleLabel = 'Masters', groupLabel }: { moduleLabel?: string; groupLabel: string }) {
  const pathname = usePathname();
  const mod = navigation.find((m) => m.label === moduleLabel);
  const group = mod?.groups.find((g) => g.label === groupLabel);
  if (!group) return null;

  return (
    <div className="flex flex-wrap items-center gap-1 border-b" style={{ borderColor: 'var(--border)' }}>
      {group.items.map((item) => {
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className="whitespace-nowrap px-4 py-2 text-sm font-medium transition"
            style={{
              color: active ? 'var(--accent)' : 'var(--foreground-muted)',
              borderBottom: active ? '2px solid var(--accent)' : '2px solid transparent',
              marginBottom: '-1px',
            }}
          >
            {/* Compact name (e.g. "Overview" for "Attendance Overview") — the
                Masters Organization group has no `short` set on any item, so
                this falls back to the same full label it always rendered. */}
            {item.short ?? item.label}
          </Link>
        );
      })}
    </div>
  );
}
