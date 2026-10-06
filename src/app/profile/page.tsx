/**
 * Account profile — /profile. Direct-link/bookmark target; the Topbar's
 * "Profile" shortcut now opens this same content in a slide-over drawer
 * instead of navigating here (see AccountProfilePanel + Topbar.tsx).
 */

'use client';

import { PageHeader } from '@/components/ui';
import { AccountProfilePanel } from '@/components/profile/AccountProfilePanel';

export default function AccountProfilePage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="My Account"
        description="Your login details — the account you sign in with, plus password management."
      />
      <AccountProfilePanel />
    </div>
  );
}
