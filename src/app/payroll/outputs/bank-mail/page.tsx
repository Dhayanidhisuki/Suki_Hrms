/**
 * Payroll > Outputs > Send to Bank — mail each bank its salary credit request
 * (letter PDF and/or bank file attached) once a payroll run is approved.
 * Tabs: Send (per-bank cards + send log), Bank contacts (who each bank's mail
 * goes to) and Mail draft (the default subject/body with {{placeholders}}).
 */

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MonthlyRunPeriod, Alert, Button, Checkbox, ConfirmDialog, DataTable, EmptyState, OverlayModal, PageHeader, SearchableSelect, SectionCard, StatusBadge, Tabs, useToast, type Column } from '@/components/ui';
import { usePersistedState } from '@/hooks/usePersistedState';
import {
  DEFAULT_BODY,
  MISSING_BANK,
  PLACEHOLDERS,
  SENDABLE_RUN_STATUSES,
  parseEmailList,
  renderSubject,
  renderText,
  rupees,
  splitParagraphs,
  unknownPlaceholders,
} from '@/lib/payroll/bank-mail';

interface Run {
  id: number;
  year: number;
  month: number;
  status: string;
}

interface BankCard {
  bank: string;
  count: number;
  totalNet: number;
  contact: { id: number; toEmails: string; ccEmails: string | null; contactName: string | null } | null;
  lastDispatch: { status: string; sentAt: string; error: string | null } | null;
  sentCount: number;
}

interface Summary {
  run: Run;
  canSend: boolean;
  mailConfigured: boolean;
  banks: BankCard[];
}

interface Dispatch {
  id: number;
  bankName: string;
  toEmails: string;
  ccEmails: string | null;
  subject: string;
  attachments: string | null;
  status: string;
  error: string | null;
  sentAt: string;
  sentBy: string | null;
}

interface Contact {
  id: number;
  bankName: string;
  toEmails: string;
  ccEmails: string | null;
  contactName: string | null;
  isActive: boolean;
}

interface Preview {
  bank: string;
  count: number;
  totalNet: number;
  canSend: boolean;
  mailConfigured: boolean;
  to: string;
  cc: string;
  contactFound: boolean;
  subject: string;
  body: string;
  values: Record<string, string>;
  attachments: { letter: string; bankFile: string };
}

type TabKey = 'send' | 'contacts' | 'draft';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtWhen = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Request failed (${res.status})`);
  return j as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{children}</div>;
}

const textareaStyle = { height: 'auto', paddingTop: '0.5rem', paddingBottom: '0.5rem', lineHeight: '1.4' } as const;

/** Rendered mail text as paragraphs — React text nodes, so nothing the user types is ever treated as markup. */
function MailText({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-sm" style={{ color: 'var(--text-primary)' }}>
      {splitParagraphs(text).map((lines, i) => (
        <p key={i}>
          {lines.map((l, j) => (
            <span key={j}>
              {j > 0 && <br />}
              {l}
            </span>
          ))}
        </p>
      ))}
    </div>
  );
}

export default function BankMailPage() {
  const toast = useToast();
  const [tab, setTab] = usePersistedState<TabKey>('tab', 'send');
  const [runId, setRunId] = usePersistedState<number | ''>('runId', '');
  const [runs, setRuns] = useState<Run[]>([]);
  const [runsLoaded, setRunsLoaded] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [dispatches, setDispatches] = useState<Dispatch[]>([]);
  const [loading, setLoading] = useState(false);

  // Review & send dialog
  const [dlgBank, setDlgBank] = useState<BankCard | null>(null);
  const [dlgLoading, setDlgLoading] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [attachLetter, setAttachLetter] = useState(true);
  const [attachBankFile, setAttachBankFile] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [sending, setSending] = useState(false);

  // Contacts
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [editContact, setEditContact] = useState<Partial<Contact> | null>(null);
  const [savingContact, setSavingContact] = useState(false);
  const [deleteContact, setDeleteContact] = useState<Contact | null>(null);

  // Draft
  const [draftSubject, setDraftSubject] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftIsDefault, setDraftIsDefault] = useState(true);
  const [defaults, setDefaults] = useState<{ subject: string; body: string } | null>(null);
  const [savingDraft, setSavingDraft] = useState(false);

  useEffect(() => {
    fetch('/api/payroll/runs')
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        const list: Run[] = (j.data ?? j ?? []).filter((r: Run) => SENDABLE_RUN_STATUSES.includes(r.status));
        setRuns(list);
      })
      .catch(() => toast.error('Failed to load payroll runs'))
      .finally(() => setRunsLoaded(true));
  }, [toast]);

  // Fall back to the newest sendable run when nothing (valid) is remembered.
  const activeRunId = useMemo(() => (runs.some((r) => r.id === runId) ? (runId as number) : runs[0]?.id ?? null), [runs, runId]);

  const loadRun = useCallback(async (id: number) => {
    setLoading(true);
    try {
      const [s, d] = await Promise.all([
        api<Summary>(`/api/payroll/bank-mail/summary?runId=${id}`),
        api<{ data: Dispatch[] }>(`/api/payroll/bank-mail/dispatches?runId=${id}`),
      ]);
      setSummary(s);
      setDispatches(d.data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load run');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (activeRunId) loadRun(activeRunId);
  }, [activeRunId, loadRun]);

  const loadContacts = useCallback(async () => {
    setContactsLoading(true);
    try {
      setContacts((await api<{ data: Contact[] }>('/api/payroll/bank-mail/contacts')).data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load contacts');
    } finally {
      setContactsLoading(false);
    }
  }, [toast]);

  const loadDraft = useCallback(async () => {
    try {
      const t = await api<{ subject: string; body: string; isDefault: boolean; defaults: { subject: string; body: string } }>('/api/payroll/bank-mail/template');
      setDraftSubject(t.subject);
      setDraftBody(t.body);
      setDraftIsDefault(t.isDefault);
      setDefaults(t.defaults);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to load mail draft');
    }
  }, [toast]);

  useEffect(() => {
    loadContacts();
    loadDraft();
  }, [loadContacts, loadDraft]);

  // ── Review & send ──
  const openReview = async (card: BankCard) => {
    if (!activeRunId) return;
    setDlgBank(card);
    setPreview(null);
    setDlgLoading(true);
    try {
      const p = await api<Preview>('/api/payroll/bank-mail/preview', jsonInit('POST', { runId: activeRunId, bank: card.bank }));
      setPreview(p);
      setTo(p.to);
      setCc(p.cc);
      setSubject(p.subject);
      setBody(p.body);
      setAttachLetter(true);
      setAttachBankFile(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not prepare the mail');
      setDlgBank(null);
    } finally {
      setDlgLoading(false);
    }
  };

  const closeReview = () => {
    if (sending) return;
    setDlgBank(null);
    setPreview(null);
    setConfirmSend(false);
  };

  const toCheck = parseEmailList(to, { required: true, label: 'To' });
  const ccCheck = parseEmailList(cc, { label: 'Cc' });
  const formError = !toCheck.ok ? toCheck.error : !ccCheck.ok ? ccCheck.error : !subject.trim() ? 'Subject is required' : !body.trim() ? 'Body is required' : !attachLetter && !attachBankFile ? 'Attach the letter or the bank file' : null;
  const typoKeys = [...unknownPlaceholders(subject), ...unknownPlaceholders(body)];

  const doSend = async () => {
    if (!activeRunId || !dlgBank) return;
    setSending(true);
    try {
      await api('/api/payroll/bank-mail/send', jsonInit('POST', { runId: activeRunId, bank: dlgBank.bank, to, cc, subject, body, attachLetter, attachBankFile }));
      toast.success(`Mail sent to ${dlgBank.bank}.`);
      setDlgBank(null);
      setPreview(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Sending failed');
    } finally {
      setSending(false);
      loadRun(activeRunId);
    }
  };

  // ── Contacts ──
  const saveContact = async () => {
    if (!editContact) return;
    setSavingContact(true);
    try {
      await api('/api/payroll/bank-mail/contacts', jsonInit('POST', editContact));
      toast.success('Bank contact saved.');
      setEditContact(null);
      await loadContacts();
      if (activeRunId) loadRun(activeRunId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the contact');
    } finally {
      setSavingContact(false);
    }
  };

  const removeContact = async (c: Contact) => {
    try {
      await api(`/api/payroll/bank-mail/contacts?id=${c.id}`, { method: 'DELETE' });
      toast.success('Bank contact deleted.');
      await loadContacts();
      if (activeRunId) loadRun(activeRunId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete the contact');
    }
  };

  const editTo = editContact ? parseEmailList(editContact.toEmails, { required: true, label: 'To' }) : null;
  const editCc = editContact ? parseEmailList(editContact.ccEmails, { label: 'Cc' }) : null;
  const contactError = !editContact ? null : !editContact.bankName?.trim() ? 'Bank name is required' : editTo && !editTo.ok ? editTo.error : editCc && !editCc.ok ? editCc.error : null;

  // ── Draft ──
  const saveDraft = async () => {
    setSavingDraft(true);
    try {
      await api('/api/payroll/bank-mail/template', jsonInit('PUT', { subject: draftSubject, body: draftBody }));
      toast.success('Mail draft saved.');
      setDraftIsDefault(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the draft');
    } finally {
      setSavingDraft(false);
    }
  };

  const sampleValues = useMemo(
    () => ({
      company_name: 'Your Company',
      bank_name: 'Sample Bank',
      pay_period: `${MONTHS[new Date().getMonth()]} ${new Date().getFullYear()}`,
      run_id: '12',
      employee_count: '48',
      total_net_amount: 'Rs. 12,45,380.00',
      sender_name: 'Payroll Team',
      signature: 'Payroll Team\nYour Company',
    }),
    []
  );
  const draftTypos = [...unknownPlaceholders(draftSubject), ...unknownPlaceholders(draftBody)];

  const dispatchColumns: Column<Dispatch>[] = [
    { key: 'sentAt', label: 'When', render: (r) => fmtWhen(r.sentAt) },
    { key: 'bankName', label: 'Bank' },
    {
      key: 'toEmails',
      label: 'To',
      render: (r) => (
        <span title={r.ccEmails ? `Cc: ${r.ccEmails}` : undefined}>{r.toEmails}</span>
      ),
    },
    { key: 'attachments', label: 'Attachments', render: (r) => r.attachments ?? '-' },
    {
      key: 'status',
      label: 'Status',
      render: (r) => (
        <span title={r.error ?? undefined}>
          <StatusBadge tone={r.status === 'SENT' ? 'success' : 'danger'}>{r.status === 'SENT' ? 'Sent' : 'Failed'}</StatusBadge>
        </span>
      ),
    },
    { key: 'sentBy', label: 'By', render: (r) => r.sentBy ?? '-' },
  ];

  const contactColumns: Column<Contact>[] = [
    { key: 'bankName', label: 'Bank' },
    { key: 'contactName', label: 'Contact', render: (r) => r.contactName ?? '-' },
    { key: 'toEmails', label: 'To' },
    { key: 'ccEmails', label: 'Cc', render: (r) => r.ccEmails ?? '-' },
    {
      key: 'isActive',
      label: 'Status',
      render: (r) => <StatusBadge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</StatusBadge>,
    },
  ];

  const selectedRun = runs.find((r) => r.id === activeRunId);
  const alreadySent = (dlgBank?.sentCount ?? 0) > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Payroll · Outputs"
        title="Send to Bank"
        description="Mail each bank its salary credit request, with the letter and bank file attached, once the payroll run is approved."
      />

      <Tabs
        tabs={[
          { key: 'send', label: 'Send' },
          { key: 'contacts', label: 'Bank contacts', count: contacts.length },
          { key: 'draft', label: 'Mail draft' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'send' && (
        <>
          <SectionCard title="Payroll run">
            <div className="w-72">
              <Label>Approved payroll run</Label>
              <SearchableSelect
                options={runs.map((r) => ({ label: `${MONTHS[r.month - 1]} ${r.year} - ${r.status}`, value: r.id }))}
                value={activeRunId ?? ''}
                onChange={(v) => setRunId(v === '' ? '' : Number(v))}
                placeholder="Select a run..."
              />
            </div>
            <MonthlyRunPeriod run={runs.find((r) => r.id === Number(activeRunId))} />
            {runsLoaded && runs.length === 0 && (
              <Alert tone="warning" className="mt-4">
                No payroll run is approved yet. Approve a run under Payroll → Processing, then come back to mail the banks.
              </Alert>
            )}
            {summary && !summary.mailConfigured && (
              <Alert tone="warning" className="mt-4">
                Outgoing mail is not set up. Configure it under Admin → Email Configuration before sending.
              </Alert>
            )}
          </SectionCard>

          {selectedRun && (
            <SectionCard title="Banks" count={summary?.banks.length} description={`${MONTHS[selectedRun.month - 1]} ${selectedRun.year} salary credit, grouped by the employees' bank`}>
              {loading && !summary ? (
                <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Loading...</p>
              ) : !summary || summary.banks.length === 0 ? (
                <EmptyState title="No payable salaries" description="This run has no payable lines to credit." />
              ) : (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {summary.banks.map((b) => {
                    const missing = b.bank === MISSING_BANK;
                    return (
                      <div key={b.bank} className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{b.bank}</div>
                          {b.lastDispatch ? (
                            <span title={b.lastDispatch.error ?? fmtWhen(b.lastDispatch.sentAt)}>
                              <StatusBadge tone={b.lastDispatch.status === 'SENT' ? 'success' : 'danger'}>
                                {b.lastDispatch.status === 'SENT' ? 'Sent' : 'Failed'}
                              </StatusBadge>
                            </span>
                          ) : (
                            !missing && <StatusBadge tone="neutral">Not sent</StatusBadge>
                          )}
                        </div>
                        <div className="mt-3 flex items-end justify-between gap-2">
                          <div>
                            <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{b.count} employee{b.count === 1 ? '' : 's'}</div>
                            <div className="text-lg font-bold" style={{ color: 'var(--text-primary)' }}>Rs. {rupees(b.totalNet)}</div>
                          </div>
                          {missing ? (
                            <StatusBadge tone="warning">Fix bank details</StatusBadge>
                          ) : b.contact ? (
                            <StatusBadge tone="success">Contact found</StatusBadge>
                          ) : (
                            <StatusBadge tone="warning">No contact</StatusBadge>
                          )}
                        </div>
                        {b.contact && (
                          <p className="mt-2 truncate text-xs" style={{ color: 'var(--text-muted)' }} title={b.contact.toEmails}>{b.contact.toEmails}</p>
                        )}
                        {b.lastDispatch && (
                          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>Last attempt {fmtWhen(b.lastDispatch.sentAt)}</p>
                        )}
                        <div className="mt-3">
                          <Button
                            variant={b.sentCount > 0 ? 'secondary' : 'primary'}
                            size="sm"
                            disabled={missing || !summary.canSend || !summary.mailConfigured}
                            onClick={() => openReview(b)}
                          >
                            {b.sentCount > 0 ? 'Review & re-send' : 'Review & send'}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </SectionCard>
          )}

          {selectedRun && (
            <SectionCard title="Send log" count={dispatches.length} flush>
              <DataTable<Dispatch>
                columns={dispatchColumns}
                data={dispatches}
                loading={loading}
                rowKey={(r) => r.id}
                emptyMessage="Nothing has been mailed for this run yet."
              />
            </SectionCard>
          )}
        </>
      )}

      {tab === 'contacts' && (
        <SectionCard
          title="Bank contacts"
          description="Where each bank's mail goes. The bank name must match the bank on the employees' bank details."
          actions={<Button variant="primary" size="sm" onClick={() => setEditContact({ bankName: '', toEmails: '', ccEmails: '', contactName: '', isActive: true })}>Add contact</Button>}
          flush
        >
          <DataTable<Contact>
            columns={contactColumns}
            data={contacts}
            loading={contactsLoading}
            rowKey={(r) => r.id}
            onEdit={(r) => setEditContact({ ...r, ccEmails: r.ccEmails ?? '', contactName: r.contactName ?? '' })}
            onDelete={(r) => setDeleteContact(r)}
            emptyMessage="No bank contacts yet - add one for each bank you pay through."
          />
        </SectionCard>
      )}

      {tab === 'draft' && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <SectionCard
            title="Default mail draft"
            description={draftIsDefault ? 'Showing the built-in draft - save to make it yours.' : 'Used to pre-fill every bank mail; you can still edit each one before sending.'}
          >
            <div className="space-y-4">
              <div>
                <Label>Subject</Label>
                <input className="form-control" value={draftSubject} onChange={(e) => setDraftSubject(e.target.value)} maxLength={300} />
              </div>
              <div>
                <Label>Body</Label>
                <textarea className="form-control" style={textareaStyle} rows={14} value={draftBody} onChange={(e) => setDraftBody(e.target.value)} maxLength={20000} />
              </div>
              {draftTypos.length > 0 && (
                <Alert tone="warning">Unknown placeholder: {[...new Set(draftTypos)].map((k) => `{{${k}}}`).join(', ')}</Alert>
              )}
              <div className="flex gap-2">
                <Button variant="primary" onClick={saveDraft} loading={savingDraft} disabled={!draftSubject.trim() || !draftBody.trim() || draftTypos.length > 0}>Save draft</Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDraftSubject(defaults?.subject ?? '');
                    setDraftBody(defaults?.body ?? DEFAULT_BODY);
                  }}
                >
                  Reset to built-in
                </Button>
              </div>
            </div>
          </SectionCard>

          <div className="space-y-6">
            <SectionCard title="Placeholders" description="Type these in the subject or body; each is filled per bank.">
              <ul className="space-y-2 text-xs">
                {PLACEHOLDERS.map((p) => (
                  <li key={p.key} className="flex flex-col gap-0.5">
                    <code className="font-semibold" style={{ color: 'var(--primary)' }}>{`{{${p.key}}}`}</code>
                    <span style={{ color: 'var(--text-muted)' }}>{p.description}</span>
                  </li>
                ))}
              </ul>
            </SectionCard>
            <SectionCard title="Preview" description="With sample figures">
              <div className="mb-3 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{renderSubject(draftSubject, sampleValues)}</div>
              <MailText text={renderText(draftBody, sampleValues)} />
            </SectionCard>
          </div>
        </div>
      )}

      {/* Review & send */}
      <OverlayModal
        open={dlgBank !== null}
        title={dlgBank ? `Send to ${dlgBank.bank}` : 'Send to bank'}
        subtitle={dlgBank ? `${dlgBank.count} employee${dlgBank.count === 1 ? '' : 's'} - Rs. ${rupees(dlgBank.totalNet)}` : undefined}
        onClose={closeReview}
        size="5xl"
        footer={
          <>
            <span className="min-w-0 flex-1 truncate text-xs" style={{ color: 'var(--color-danger)' }}>{preview ? formError : null}</span>
            <Button variant="secondary" onClick={closeReview} disabled={sending}>Cancel</Button>
            <Button variant="primary" onClick={() => setConfirmSend(true)} disabled={!preview || Boolean(formError) || sending} loading={sending}>
              Send mail
            </Button>
          </>
        }
      >
        {dlgLoading || !preview ? (
          <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Preparing the draft...</p>
        ) : (
          <div className="grid gap-6 pb-4 lg:grid-cols-2">
            <div className="space-y-4">
              {alreadySent && (
                <Alert tone="warning">This bank was already mailed for this run. Sending again will send a second copy.</Alert>
              )}
              {!preview.contactFound && (
                <Alert tone="info">No saved contact for this bank - type the addresses below, or add one under Bank contacts.</Alert>
              )}
              <div>
                <Label>To (comma separated)</Label>
                <input className="form-control" value={to} onChange={(e) => setTo(e.target.value)} placeholder="branch@bank.com" />
              </div>
              <div>
                <Label>Cc</Label>
                <input className="form-control" value={cc} onChange={(e) => setCc(e.target.value)} />
              </div>
              <div>
                <Label>Subject</Label>
                <input className="form-control" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} />
              </div>
              <div>
                <Label>Body</Label>
                <textarea className="form-control" style={textareaStyle} rows={12} value={body} onChange={(e) => setBody(e.target.value)} maxLength={20000} />
              </div>
              {typoKeys.length > 0 && (
                <Alert tone="warning">Unknown placeholder: {[...new Set(typoKeys)].map((k) => `{{${k}}}`).join(', ')} - it will be sent as written.</Alert>
              )}
              <div className="space-y-2">
                <Label>Attachments</Label>
                <Checkbox checked={attachLetter} onChange={setAttachLetter} label={`Salary credit letter (${preview.attachments.letter})`} />
                <Checkbox checked={attachBankFile} onChange={setAttachBankFile} label={`Bank file - this bank's employees only (${preview.attachments.bankFile})`} />
              </div>
            </div>

            <div>
              <Label>Preview</Label>
              <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                <div className="space-y-1 border-b pb-3 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
                  <div>To: {toCheck.ok ? toCheck.emails.join(', ') || '-' : to}</div>
                  {ccCheck.ok && ccCheck.emails.length > 0 && <div>Cc: {ccCheck.emails.join(', ')}</div>}
                  <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{renderSubject(subject, preview.values)}</div>
                </div>
                <div className="pt-3">
                  <MailText text={renderText(body, preview.values)} />
                </div>
                {(attachLetter || attachBankFile) && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: 'var(--border-main)' }}>
                    {attachLetter && <StatusBadge tone="info">{preview.attachments.letter}</StatusBadge>}
                    {attachBankFile && <StatusBadge tone="info">{preview.attachments.bankFile}</StatusBadge>}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </OverlayModal>

      <ConfirmDialog
        isOpen={confirmSend}
        layer="nested"
        tone="primary"
        title="Send this mail to the bank?"
        message={
          <>
            To {toCheck.ok ? toCheck.emails.join(', ') : to}
            {alreadySent ? ' - this bank has already been mailed for this run.' : '.'} The mail cannot be recalled once sent.
          </>
        }
        confirmLabel="Send"
        onConfirm={doSend}
        onClose={() => setConfirmSend(false)}
      />

      {/* Contact add / edit */}
      <OverlayModal
        open={editContact !== null}
        title={editContact?.id ? 'Edit bank contact' : 'Add bank contact'}
        onClose={() => !savingContact && setEditContact(null)}
        size="md"
        footer={
          <>
            <span className="min-w-0 flex-1 truncate text-xs" style={{ color: 'var(--color-danger)' }}>{contactError}</span>
            <Button variant="secondary" onClick={() => setEditContact(null)} disabled={savingContact}>Cancel</Button>
            <Button variant="primary" onClick={saveContact} loading={savingContact} disabled={Boolean(contactError)}>Save</Button>
          </>
        }
      >
        {editContact && (
          <div className="space-y-4 pb-4">
            <div>
              <Label>Bank name</Label>
              <input
                className="form-control"
                list="bank-mail-bank-names"
                value={editContact.bankName ?? ''}
                onChange={(e) => setEditContact({ ...editContact, bankName: e.target.value })}
                maxLength={100}
              />
              <datalist id="bank-mail-bank-names">
                {(summary?.banks ?? []).filter((b) => b.bank !== MISSING_BANK).map((b) => <option key={b.bank} value={b.bank} />)}
              </datalist>
            </div>
            <div>
              <Label>Contact person (optional)</Label>
              <input className="form-control" value={editContact.contactName ?? ''} onChange={(e) => setEditContact({ ...editContact, contactName: e.target.value })} maxLength={100} />
            </div>
            <div>
              <Label>To (comma separated, max 10)</Label>
              <input className="form-control" value={editContact.toEmails ?? ''} onChange={(e) => setEditContact({ ...editContact, toEmails: e.target.value })} />
            </div>
            <div>
              <Label>Cc</Label>
              <input className="form-control" value={editContact.ccEmails ?? ''} onChange={(e) => setEditContact({ ...editContact, ccEmails: e.target.value })} />
            </div>
            <Checkbox checked={editContact.isActive !== false} onChange={(v) => setEditContact({ ...editContact, isActive: v })} label="Active" />
          </div>
        )}
      </OverlayModal>

      <ConfirmDialog
        isOpen={deleteContact !== null}
        title="Delete bank contact?"
        message={deleteContact ? `${deleteContact.bankName} will have no saved recipients until you add one again.` : ''}
        onConfirm={() => deleteContact && removeContact(deleteContact)}
        onClose={() => setDeleteContact(null)}
      />
    </div>
  );
}
