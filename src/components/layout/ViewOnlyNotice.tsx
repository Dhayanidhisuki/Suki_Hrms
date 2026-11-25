'use client';

/** One line above a page the login's role may open but not change (Admin > Roles, per-page View). */

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Eye } from 'lucide-react';
import { fetchCurrentUser } from '@/lib/currentUser';
import { levelFor, type PageAccess } from '@/lib/pageAccess/catalog';

export function ViewOnlyNotice() {
  const pathname = usePathname() ?? '';
  const [access, setAccess] = useState<PageAccess | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((me) => {
      if (!cancelled) setAccess(me?.pageAccess ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!access || levelFor(pathname, access) !== 'VIEW') return null;
  return (
    <p
      className="mb-3 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium"
      style={{ backgroundColor: 'var(--color-info-bg, var(--bg-subtle))', color: 'var(--text-secondary)' }}
    >
      <Eye size={14} aria-hidden /> View only. Your role can open this page but not change anything on it.
    </p>
  );
}
