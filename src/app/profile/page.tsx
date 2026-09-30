/**
 * Account profile — /profile. Every login lands here (Topbar "Profile"):
 * shows the account identity (email, role, company) and, when the login is
 * linked to an employee record, a way through to the full ESS self-service
 * profile. Also hosts self-service password change — previously only admins
 * could rotate a password (PATCH /api/admin/users/[id]).
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Alert, Button, PageHeader, SectionCard, Spinner, useToast } from '@/components/ui';

interface AccountInfo {
  email: string | null;
  isSuperAdmin: boolean;
  roleCode: string | null;
  companyName: string | null;
  employeeCode: string | null;
  employeeName: string | null;
  hasEmployeeAccess: boolean;
  isManager: boolean;
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{label}</div>
      <div className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{value || '—'}</div>
    </div>
  );
}

export default function AccountProfilePage() {
  const [account, setAccount] = useState<AccountInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const toast = useToast();

  const fetchAccount = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Failed to load account details');
      setAccount(await res.json());
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load account details');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void fetchAccount();
  }, [fetchAccount]);

  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? 'Failed to change password');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password changed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to change password');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Account"
        title="My Account"
        description="Your login details — the account you sign in with, plus password management."
      />

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : !account ? (
        <Alert tone="danger">Could not load your account details.</Alert>
      ) : (
        <>
          <SectionCard title="Login Details">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Field label="Email" value={account.email} />
              <Field label="Role" value={account.isSuperAdmin ? 'Super Admin' : account.roleCode} />
              <Field label="Company" value={account.companyName} />
              <Field
                label="Employee Record"
                value={account.hasEmployeeAccess ? `${account.employeeName} (${account.employeeCode})` : 'Not linked'}
              />
            </div>
          </SectionCard>

          {account.hasEmployeeAccess ? (
            <Alert tone="info">
              Your login is linked to an employee record —{' '}
              <Link href="/ess/profile" className="font-semibold underline">
                open your self-service profile
              </Link>{' '}
              for address, contact and emergency-contact management.
            </Alert>
          ) : (
            <Alert tone="info">
              This login isn&apos;t linked to an employee record, so there is no self-service profile. Contact HR if you need ESS access.
            </Alert>
          )}

          <SectionCard title="Change Password" description="Minimum 8 characters. Takes effect on your next login.">
            <form onSubmit={changePassword} className="grid max-w-md grid-cols-1 gap-3">
              <input
                type="password"
                className="form-control"
                placeholder="Current password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
              <input
                type="password"
                className="form-control"
                placeholder="New password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              <input
                type="password"
                className="form-control"
                placeholder="Confirm new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
              <div>
                <Button type="submit" variant="primary" loading={saving}>
                  {saving ? 'Changing…' : 'Change Password'}
                </Button>
              </div>
            </form>
          </SectionCard>
        </>
      )}
    </div>
  );
}
