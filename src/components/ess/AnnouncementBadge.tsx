'use client';

import type { ReactNode } from 'react';
import { FileText, Megaphone, Info, Cake, Package, Rocket, Award, PartyPopper, UserPlus, AlertTriangle } from 'lucide-react';
import { StatusBadge } from '@/components/ui';

/**
 * Grayscale-only badge for the Announcements module (popup, ESS feed,
 * dashboard panel, admin list). Wraps StatusBadge's neutral tone — unchanged,
 * shared with every other module — and adds the bold/uppercase/icon
 * treatment this module uses instead of color to tell priority/category
 * apart. Keep this local to Announcements; other modules keep their normal
 * colored StatusBadge tones.
 */
export function AnnouncementBadge({
  children,
  icon,
  strong = false,
}: {
  children: ReactNode;
  icon?: ReactNode;
  strong?: boolean;
}) {
  return (
    <StatusBadge tone="neutral" className={`uppercase tracking-wide ${strong ? 'font-bold' : ''}`}>
      {icon}
      {children}
    </StatusBadge>
  );
}

const CATEGORY_ICON: Record<string, typeof FileText> = {
  POLICY: FileText,
  CIRCULAR: Megaphone,
  BIRTHDAY: Cake,
  ASSET: Package,
  CAMPAIGN: Rocket,
  ANNIVERSARY: Award,
  HOLIDAY: PartyPopper,
  WELCOME: UserPlus,
  URGENT: AlertTriangle,
};

/** Category → icon, matching the concepts already used elsewhere in-app (document, megaphone, cake, package, rocket, info). */
export function CategoryIcon({ category }: { category: string }) {
  const Icon = CATEGORY_ICON[category] ?? Info;
  return <Icon size={12} strokeWidth={2.5} className="shrink-0" />;
}
