/**
 * Mail Server — the outgoing-mail provider every module sends through
 * (Recruitment's offer / appointment / interview / joining emails included):
 * pick SMTP or Microsoft 365, save, and send a test email. Secrets are
 * encrypted on save and never shown again — leave a secret box blank to keep
 * the stored one. Reads / writes /api/admin/mail-settings.
 */

'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Field, SectionCard, Spinner, StatusBadge, useToast, type FieldDef } from '@/components/ui';

interface MailSettingsView {
  provider: 'NONE' | 'SMTP' | 'MS365';
  fromName: string;
  fromAddress: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  hasSmtpPassword: boolean;
  ms365TenantId: string;
  ms365ClientId: string;
  hasMs365ClientSecret: boolean;
  ms365Mailbox: string;
  lastTestAt: string | null;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  effective: { configured: boolean; source: 'database' | 'environment' | null; provider: string | null; from: string | null };
}

type Values = Record<string, string | number | boolean | undefined>;

const isProvider = (p: string) => (v: Values) => v.provider === p;

const FIELDS: FieldDef[] = [
  {
    name: 'provider',
    label: 'Mail provider',
    type: 'select',
    required: true,
    options: [
      { label: 'Not set up', value: 'NONE' },
      { label: 'SMTP server', value: 'SMTP' },
      { label: 'Microsoft 365', value: 'MS365' },
    ],
  },
  { name: 'fromName', label: 'Sender name', type: 'text', placeholder: 'e.g. Suki HRMS', helpText: 'Shown to recipients', showIf: (v) => v.provider !== 'NONE' },
  { name: 'fromAddress', label: 'Sender email', type: 'email', placeholder: 'no-reply@yourcompany.com', helpText: 'The address emails are sent from', showIf: (v) => v.provider !== 'NONE' },
  { name: 'smtpHost', label: 'SMTP host', type: 'text', required: true, placeholder: 'smtp.yourcompany.com', showIf: isProvider('SMTP') },
  { name: 'smtpPort', label: 'Port', type: 'number', placeholder: '587', helpText: '587 (STARTTLS) or 465 (SSL)', showIf: isProvider('SMTP') },
  { name: 'smtpSecure', label: 'Use SSL (port 465)', type: 'checkbox', helpText: 'Leave off for port 587 / STARTTLS', showIf: isProvider('SMTP') },
  { name: 'smtpUser', label: 'SMTP username', type: 'text', helpText: 'Leave blank for a relay that needs no login', showIf: isProvider('SMTP') },
  { name: 'smtpPassword', label: 'SMTP password', type: 'password', showIf: isProvider('SMTP') },
  { name: 'ms365TenantId', label: 'Tenant ID', type: 'text', required: true, showIf: isProvider('MS365') },
  { name: 'ms365ClientId', label: 'Client (application) ID', type: 'text', required: true, showIf: isProvider('MS365') },
  { name: 'ms365ClientSecret', label: 'Client secret', type: 'password', showIf: isProvider('MS365') },
  { name: 'ms365Mailbox', label: 'Sender mailbox', type: 'email', required: true, helpText: 'The Microsoft 365 mailbox that sends the mail (needs SMTP AUTH enabled)', showIf: isProvider('MS365') },
];

function toValues(s: MailSettingsView): Values {
  return {
    provider: s.provider,
    fromName: s.fromName,
    fromAddress: s.fromAddress,
    smtpHost: s.smtpHost,
    smtpPort: s.smtpPort,
    smtpSecure: s.smtpSecure,
    smtpUser: s.smtpUser,
    smtpPassword: '',
    ms365TenantId: s.ms365TenantId,
    ms365ClientId: s.ms365ClientId,
    ms365ClientSecret: '',
    ms365Mailbox: s.ms365Mailbox,
  };
}

export default function MailServerCard() {
  const toast = useToast();
  const [settings, setSettings] = useState<MailSettingsView | null>(null);
  const [values, setValues] = useState<Values>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [testing, setTesting] = useState(false);
  const [canEdit, setCanEdit] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/mail-settings');
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Failed to load the mail settings');
      setSettings(json);
      setValues(toValues(json));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load the mail settings');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/mail-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 403) setCanEdit(false);
      if (!res.ok) throw new Error(json.error ?? 'Failed to save');
      setSettings(json);
      setValues(toValues(json));
      toast.success('Mail server settings saved.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await fetch('/api/admin/mail-settings/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: testTo }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'The test email failed');
      toast.success(json.message ?? 'Test email sent.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'The test email failed');
    } finally {
      setTesting(false);
      void load();
    }
  };

  if (loading) {
    return (
      <SectionCard title="Mail Server">
        <div className="flex justify-center py-8"><Spinner /></div>
      </SectionCard>
    );
  }

  const eff = settings?.effective;
  const provider = values.provider as string;
  const secretKept =
    (provider === 'SMTP' && settings?.hasSmtpPassword) || (provider === 'MS365' && settings?.hasMs365ClientSecret);

  return (
    <SectionCard
      title="Mail Server"
      description="Where outgoing email is sent from — recruitment offers, appointment orders, interview and joining emails, and every other alert."
      actions={
        eff?.configured ? (
          <StatusBadge tone="success" dot>
            Connected · {eff.provider === 'MS365' ? 'Microsoft 365' : 'SMTP'}{eff.source === 'environment' ? ' (server config)' : ''}
          </StatusBadge>
        ) : (
          <StatusBadge tone="warning" dot>Not set up</StatusBadge>
        )
      }
    >
      <div className="space-y-4">
        {!eff?.configured && (
          <Alert tone="warning">No mail server is set up, so no email is being sent — recruitment emails are logged as Failed.</Alert>
        )}
        {eff?.configured && eff.source === 'environment' && provider === 'NONE' && (
          <Alert tone="info">
            Mail is currently sent using the server&apos;s SMTP_* / MS365_* configuration{eff.from ? ` (from ${eff.from})` : ''}. Saving a provider here overrides it.
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {FIELDS.filter((f) => !f.showIf || f.showIf(values as never)).map((f) => (
            <Field
              key={f.name}
              def={{
                ...f,
                disabled: !canEdit,
                ...(f.type === 'password' && secretKept ? { placeholder: 'Saved — leave blank to keep it', helpText: 'Stored encrypted; never shown again' } : {}),
              }}
              value={values[f.name]}
              onChange={(v) => setValues((prev) => ({ ...prev, [f.name]: v }))}
            />
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4" style={{ borderColor: 'var(--border-main)' }}>
          <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
            {settings?.lastTestAt ? (
              <span className="inline-flex items-center gap-2">
                Last test {new Date(settings.lastTestAt).toLocaleString('en-IN')}:
                <StatusBadge tone={settings.lastTestOk ? 'success' : 'danger'}>{settings.lastTestOk ? 'Passed' : 'Failed'}</StatusBadge>
                {!settings.lastTestOk && settings.lastTestError && <span style={{ color: 'var(--color-danger)' }}>{settings.lastTestError}</span>}
              </span>
            ) : (
              'Not tested yet — save, then send a test email.'
            )}
          </div>
          <Button variant="primary" onClick={() => void save()} loading={saving} disabled={!canEdit}>
            Save settings
          </Button>
        </div>

        <div className="flex flex-wrap items-end gap-3 rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
          <div className="min-w-60 flex-1">
            <Field
              def={{ name: 'testTo', label: 'Send a test email to', type: 'email', placeholder: 'you@yourcompany.com', helpText: 'Uses the saved settings above' }}
              value={testTo}
              onChange={(v) => setTestTo(String(v))}
            />
          </div>
          <Button variant="secondary" onClick={() => void sendTest()} loading={testing} disabled={!testTo.trim() || !eff?.configured}>
            Send test email
          </Button>
        </div>
      </div>
    </SectionCard>
  );
}
