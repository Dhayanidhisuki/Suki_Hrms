/**
 * Candidate Self-Service Portal (BRD §10.6).
 * Public page — token-based access, no login required.
 * URL: /portal?t=<token>
 */

'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { BrandLogo } from '@/components/BrandLogo';
import { Alert, Button, ConfirmDialog, EmptyState, PageHeader, SectionCard, Spinner, StatusBadge, Tabs, useToast, type BadgeTone } from '@/components/ui';

interface CandidateInfo {
  id: number;
  applicationNo: string;
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  department: string | null;
  designation: string | null;
  currentStatus: { statusCode: string; statusName: string; stageCategory: string; color: string | null } | null;
}

interface ActivityEntry {
  id: number;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  createdAt: string;
  remarks: string | null;
}

interface InterviewEntry {
  id: number;
  level: string;
  type: string;
  date: string;
  time: string;
  mode: string;
  status: string;
  interviewer: string;
  locationOrLink: string | null;
}

interface OfferEntry {
  id: number;
  offerNo: string;
  status: string;
  proposedSalary: number | null;
  ctc: number | null;
  joiningDate: string | null;
  employmentType: string | null;
}

interface JoiningInfo {
  id: number;
  joiningDate: string | null;
  joiningStatus: string;
  actualJoiningDate: string | null;
}

interface MessageEntry {
  id: number;
  fromRole: string;
  fromName: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

interface DocumentEntry {
  id: number;
  fileName: string | null;
  fileUrl: string | null;
  status: string;
  remarks: string | null;
  documentType: { documentName: string } | null;
}

type Tab = 'status' | 'interviews' | 'offer' | 'joining' | 'documents' | 'messages';

const TABS: { key: Tab; label: string }[] = [
  { key: 'status', label: 'Application Status' },
  { key: 'interviews', label: 'Interviews' },
  { key: 'offer', label: 'Offer Letter' },
  { key: 'joining', label: 'Joining' },
  { key: 'documents', label: 'Documents' },
  { key: 'messages', label: 'Message HR' },
];

// Status-pill tones preserve the original 3-way colour logic per list —
// a settled state (Completed/Accepted/Verified) reads green, a refusal
// (Cancelled/Rejected) reads red, anything in flight stays amber.
const interviewTone = (s: string): BadgeTone => (s === 'Completed' ? 'success' : s === 'Cancelled' ? 'danger' : 'warning');
const offerTone = (s: string): BadgeTone => (s === 'Accepted' ? 'success' : s === 'Rejected' ? 'danger' : 'warning');
const docTone = (s: string): BadgeTone => (s === 'Verified' ? 'success' : s === 'Rejected' ? 'danger' : 'warning');

export default function PortalPage() {
  return (
    <Suspense fallback={<div className="flex justify-center p-8"><Spinner size={28} /></div>}>
      <PortalInner />
    </Suspense>
  );
}

function PortalInner() {
  const toast = useToast();
  const searchParams = useSearchParams();
  const token = searchParams.get('t') ?? '';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<CandidateInfo | null>(null);
  const [activity, setActivity] = useState<ActivityEntry[]>([]);
  const [interviews, setInterviews] = useState<InterviewEntry[]>([]);
  const [offers, setOffers] = useState<OfferEntry[]>([]);
  const [joining, setJoining] = useState<JoiningInfo | null>(null);
  const [messages, setMessages] = useState<MessageEntry[]>([]);
  const [documents, setDocuments] = useState<DocumentEntry[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>('status');
  const [newMessage, setNewMessage] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [newDoc, setNewDoc] = useState({ documentName: '', filePath: '', remarks: '' });
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [actionLoading, setActionLoading] = useState<number | null>(null);
  const [rejectOfferId, setRejectOfferId] = useState<number | null>(null);

  const fetchData = useCallback(async () => {
    if (!token) {
      setError('No token provided. Please use the link sent to your email.');
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`/api/portal?t=${token}`);
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? 'Failed to load portal');
      }
      const data = await res.json();
      setCandidate(data.candidate);
      setActivity(data.activity);
      setInterviews(data.interviews);
      setOffers(data.offers);
      setJoining(data.joining);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, [token]);

  const fetchMessages = useCallback(async () => {
    const res = await fetch(`/api/portal/messages?t=${token}`);
    if (res.ok) {
      const json = await res.json();
      setMessages(json.data);
    }
  }, [token]);

  const fetchDocuments = useCallback(async () => {
    const res = await fetch(`/api/portal/documents?t=${token}`);
    if (res.ok) {
      const json = await res.json();
      setDocuments(json.data);
    }
  }, [token]);

  useEffect(() => { fetchData(); }, [fetchData]);
  useEffect(() => { if (activeTab === 'messages') fetchMessages(); }, [activeTab, fetchMessages]);
  useEffect(() => { if (activeTab === 'documents') fetchDocuments(); }, [activeTab, fetchDocuments]);

  const sendMessage = async () => {
    if (!newMessage.trim()) return;
    setSendingMessage(true);
    try {
      const res = await fetch(`/api/portal/messages?t=${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: newMessage }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to send');
      setNewMessage('');
      fetchMessages();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setSendingMessage(false);
    }
  };

  const uploadDoc = async () => {
    if (!newDoc.documentName.trim()) return;
    setUploadingDoc(true);
    try {
      const res = await fetch(`/api/portal/documents?t=${token}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentName: newDoc.documentName,
          filePath: newDoc.filePath || null,
          remarks: newDoc.remarks || null,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed to upload');
      setNewDoc({ documentName: '', filePath: '', remarks: '' });
      fetchDocuments();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setUploadingDoc(false);
    }
  };

  const offerAction = async (offerId: number, action: 'accept' | 'reject') => {
    setActionLoading(offerId);
    try {
      const res = await fetch(`/api/portal/offer?t=${token}&action=${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offerId }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? 'Failed');
      fetchData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setActionLoading(null);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: 'var(--bg-app)' }}>
        <Spinner label="Loading your portal" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6" style={{ background: 'var(--bg-app)' }}>
        <div className="max-w-md space-y-3 text-center">
          <h1 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>Portal Unavailable</h1>
          <Alert tone="danger">{error}</Alert>
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
            If your link has expired, please contact HR for a new link.
          </p>
        </div>
      </div>
    );
  }

  if (!candidate) return null;

  return (
    <div className="min-h-screen" style={{ background: 'var(--bg-app)', color: 'var(--text-primary)' }}>
      {/* Header */}
      <header className="border-b" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
        <div className="max-w-4xl mx-auto px-4 py-4">
          <div className="flex justify-between items-center">
            <BrandLogo size="sm" className="text-[var(--text-primary)]" />
            <div className="text-right">
              <p className="text-sm font-medium">{candidate.firstName} {candidate.lastName}</p>
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{candidate.applicationNo}</p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <PageHeader
          eyebrow="Self Service"
          title="Candidate Portal"
          description="Track your application status, interviews, offer and documents — all in one place."
        />

        {/* Status banner */}
        <SectionCard>
          <div className="flex justify-between items-center">
            <div>
              <p className="text-xs uppercase font-semibold" style={{ color: 'var(--text-muted)' }}>Current Status</p>
              <p className="text-base font-semibold mt-1">{candidate.currentStatus?.statusName ?? '—'}</p>
            </div>
            {candidate.currentStatus?.color && (
              <StatusBadge color={candidate.currentStatus.color} size="sm">
                {candidate.currentStatus.stageCategory}
              </StatusBadge>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 mt-3 text-sm">
            <p><span style={{ color: 'var(--text-muted)' }}>Department:</span> {candidate.department ?? '—'}</p>
            <p><span style={{ color: 'var(--text-muted)' }}>Designation:</span> {candidate.designation ?? '—'}</p>
            <p><span style={{ color: 'var(--text-muted)' }}>Email:</span> {candidate.email}</p>
            <p><span style={{ color: 'var(--text-muted)' }}>Mobile:</span> {candidate.mobile}</p>
          </div>
        </SectionCard>

        {/* Tabs */}
        <Tabs tabs={TABS} active={activeTab} onChange={setActiveTab} />

        {/* Tab content */}
        {activeTab === 'status' && (
          <SectionCard title="Application History">
            {activity.length === 0 ? (
              <EmptyState compact title="No activity recorded yet." />
            ) : (
              <div className="space-y-2">
                {activity.map((a) => (
                  <div key={a.id} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium">{a.action}</span>
                      <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{new Date(a.createdAt).toLocaleString()}</span>
                    </div>
                    {a.fromStatus && a.toStatus && (
                      <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{a.fromStatus} → {a.toStatus}</p>
                    )}
                    {a.remarks && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{a.remarks}</p>}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        )}

        {activeTab === 'interviews' && (
          <SectionCard title="Scheduled Interviews">
            {interviews.length === 0 ? (
              <EmptyState compact title="No interviews scheduled yet." />
            ) : (
              <div className="space-y-2">
                {interviews.map((i) => (
                  <div key={i.id} className="rounded-xl border p-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    <div className="flex justify-between">
                      <span className="text-sm font-medium">{i.level} — {i.type}</span>
                      <StatusBadge tone={interviewTone(i.status)}>{i.status}</StatusBadge>
                    </div>
                    <div className="text-xs mt-2 space-y-1" style={{ color: 'var(--text-muted)' }}>
                      <p>Date: {new Date(i.date).toLocaleDateString()} at {i.time}</p>
                      <p>Mode: {i.mode} {i.locationOrLink ? `· ${i.locationOrLink}` : ''}</p>
                      <p>Interviewer: {i.interviewer}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        )}

        {activeTab === 'offer' && (
          <SectionCard title="Offer Letters">
            {offers.length === 0 ? (
              <EmptyState compact title="No offers issued yet." />
            ) : (
              <div className="space-y-3">
                {offers.map((o) => (
                  <div key={o.id} className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    <div className="flex justify-between items-start">
                      <div>
                        <p className="text-sm font-medium">{o.offerNo}</p>
                        {o.ctc && <p className="text-sm mt-1">CTC: ₹{Number(o.ctc).toLocaleString()}</p>}
                        {o.proposedSalary && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Proposed: ₹{Number(o.proposedSalary).toLocaleString()}</p>}
                        {o.employmentType && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Type: {o.employmentType}</p>}
                        {o.joiningDate && <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Joining Date: {new Date(o.joiningDate).toLocaleDateString()}</p>}
                      </div>
                      <StatusBadge tone={offerTone(o.status)}>{o.status}</StatusBadge>
                    </div>
                    {o.status === 'Sent' && (
                      <div className="flex gap-2 mt-3">
                        <Button
                          variant="success"
                          onClick={() => offerAction(o.id, 'accept')}
                          loading={actionLoading === o.id}
                        >
                          {actionLoading === o.id ? 'Processing...' : 'Accept Offer'}
                        </Button>
                        <Button
                          variant="danger"
                          onClick={() => setRejectOfferId(o.id)}
                          disabled={actionLoading === o.id}
                        >
                          Reject
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
        )}

        {activeTab === 'joining' && (
          <SectionCard title="Joining Details">
            {joining ? (
              <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                <p className="text-sm"><span style={{ color: 'var(--text-muted)' }}>Status:</span> {joining.joiningStatus}</p>
                {joining.joiningDate && <p className="text-sm mt-1"><span style={{ color: 'var(--text-muted)' }}>Planned Joining Date:</span> {new Date(joining.joiningDate).toLocaleDateString()}</p>}
                {joining.actualJoiningDate && <p className="text-sm mt-1"><span style={{ color: 'var(--text-muted)' }}>Actual Joining Date:</span> {new Date(joining.actualJoiningDate).toLocaleDateString()}</p>}
              </div>
            ) : (
              <EmptyState compact title="No joining details yet." description="This will be available after your offer is accepted." />
            )}
          </SectionCard>
        )}

        {activeTab === 'documents' && (
          <SectionCard title="Documents">
            <div className="rounded-xl border p-4 space-y-3" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <h3 className="text-sm font-medium">Upload a Document</h3>
              <input
                className="form-control"
                placeholder="Document name (e.g. Aadhaar copy)"
                value={newDoc.documentName}
                onChange={(e) => setNewDoc({ ...newDoc, documentName: e.target.value })}
              />
              <input
                className="form-control"
                placeholder="File URL (after uploading to file storage)"
                value={newDoc.filePath}
                onChange={(e) => setNewDoc({ ...newDoc, filePath: e.target.value })}
              />
              <input
                className="form-control"
                placeholder="Remarks (optional)"
                value={newDoc.remarks}
                onChange={(e) => setNewDoc({ ...newDoc, remarks: e.target.value })}
              />
              <Button
                variant="primary"
                onClick={uploadDoc}
                loading={uploadingDoc}
                disabled={!newDoc.documentName.trim()}
              >
                {uploadingDoc ? 'Uploading...' : 'Upload'}
              </Button>
            </div>
            <div className="mt-3 space-y-2">
              {documents.length === 0 ? (
                <EmptyState compact title="No documents uploaded yet." />
              ) : (
                documents.map((d) => (
                  <div key={d.id} className="rounded-xl border p-3 flex justify-between" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                    <div>
                      <p className="text-sm font-medium">{d.fileName ?? '—'}</p>
                      <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{d.documentType?.documentName ?? '—'}</p>
                      {d.remarks && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{d.remarks}</p>}
                    </div>
                    <StatusBadge tone={docTone(d.status)}>{d.status}</StatusBadge>
                  </div>
                ))
              )}
            </div>
          </SectionCard>
        )}

        {activeTab === 'messages' && (
          <SectionCard title="Messages with HR">
            <div className="rounded-xl border p-3 space-y-2 max-h-80 overflow-y-auto" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              {messages.length === 0 ? (
                <EmptyState compact title="No messages yet." description="Send a message to HR below." />
              ) : (
                messages.map((m) => (
                  <div key={m.id} className={`flex ${m.fromRole === 'candidate' ? 'justify-end' : 'justify-start'}`}>
                    <div className="rounded-xl px-3 py-2 max-w-[80%]" style={{ backgroundColor: m.fromRole === 'candidate' ? 'var(--primary)' : 'var(--bg-card)' }}>
                      <p className="text-xs font-medium" style={{ color: m.fromRole === 'candidate' ? 'var(--primary-foreground, #fff)' : 'var(--text-muted)' }}>{m.fromName}</p>
                      <p className="text-sm" style={{ color: m.fromRole === 'candidate' ? 'var(--primary-foreground, #fff)' : 'var(--text-primary)' }}>{m.message}</p>
                      <p className="text-xs mt-1" style={{ color: m.fromRole === 'candidate' ? 'rgba(255,255,255,0.7)' : 'var(--text-muted)' }}>{new Date(m.createdAt).toLocaleString()}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                className="form-control flex-1"
                placeholder="Type a message to HR..."
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
              />
              <Button
                variant="primary"
                onClick={sendMessage}
                loading={sendingMessage}
                disabled={!newMessage.trim()}
              >
                {sendingMessage ? 'Sending...' : 'Send'}
              </Button>
            </div>
          </SectionCard>
        )}
      </main>

      <footer className="border-t mt-8 py-4 text-center" style={{ borderColor: 'var(--border-main)' }}>
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          Suki HRMS Candidate Portal · This link is private. Do not share.
        </p>
      </footer>

      <ConfirmDialog
        isOpen={rejectOfferId !== null}
        title="Reject Offer"
        message="Are you sure you want to reject this offer?"
        confirmLabel="Reject Offer"
        onConfirm={() => { if (rejectOfferId !== null) offerAction(rejectOfferId, 'reject'); }}
        onClose={() => setRejectOfferId(null)}
      />
    </div>
  );
}
