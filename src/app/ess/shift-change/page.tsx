'use client';

import { useState, useEffect } from 'react';
import { Button, PageHeader, SectionCard, Spinner, StatusBadge, StatusFilterTabs, statusTone, useToast } from '@/components/ui';
import { useStatusTabs } from '@/hooks/useStatusTabs';

interface ShiftChangeRequest {
  id: number;
  requestedDate: string;
  currentShiftMaster: { code: string; name: string; startTime: string; endTime: string };
  requestedShiftMaster: { code: string; name: string; startTime: string; endTime: string };
  status: string;
  reason?: string;
  createdAt: string;
}

const SHIFT_STATUSES = ['pending', 'approved', 'rejected'];
const getShiftStatus = (r: { status: string }) => r.status;

function formatTime(time: string) {
  if (!time) return 'N/A';
  return time.substring(0, 5);
}

export default function ShiftChangePage() {
  const toast = useToast();
  const [requests, setRequests] = useState<ShiftChangeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const tabs = useStatusTabs(requests, getShiftStatus, { statuses: SHIFT_STATUSES });

  useEffect(() => {
    const fetchRequests = async () => {
      try {
        setLoading(true);
        const res = await fetch('/api/workforce/shift-change-request?scope=my');
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error ?? 'Failed to load shift change requests');
        }
        const data = await res.json();
        setRequests(data.data ?? []);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to load requests');
      } finally {
        setLoading(false);
      }
    };

    fetchRequests();
  }, [toast]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Self Service"
        title="My Shift Change Requests"
        description="Requests to change your assigned work shift."
        actions={
          <Button variant={showForm ? 'secondary' : 'primary'} onClick={() => setShowForm(!showForm)}>
            {showForm ? 'Cancel' : '+ New Request'}
          </Button>
        }
      />

      {showForm && (
        <SectionCard title="Request Shift Change">
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Feature coming soon. Contact HR to request a shift change.
          </p>
        </SectionCard>
      )}

      {loading ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : requests.length === 0 ? (
        <div className="card p-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
          {showForm ? 'Create your first shift change request' : 'No shift change requests yet. Create one to change your work shift.'}
        </div>
      ) : (
        <div className="space-y-4">
          <StatusFilterTabs tabs={tabs} className="mb-0" />
          {tabs.filtered.length === 0 && (
            <div className="card p-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              No {tabs.value} shift change requests.
            </div>
          )}
          {tabs.filtered.map((req) => (
            <div key={req.id} className="card p-5">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <div className="flex items-center gap-3">
                    <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                      {new Date(req.requestedDate).toLocaleDateString('en-IN')}
                    </h3>
                    <StatusBadge tone={statusTone(req.status)}>
                      {req.status.charAt(0).toUpperCase() + req.status.slice(1)}
                    </StatusBadge>
                  </div>
                  {req.reason && (
                    <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                      {req.reason}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4">
                <div className="rounded-lg p-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                    Current Shift
                  </div>
                  <div className="mt-1 font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {req.currentShiftMaster.name}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {formatTime(req.currentShiftMaster.startTime)} - {formatTime(req.currentShiftMaster.endTime)}
                  </div>
                </div>

                <div className="rounded-lg p-3" style={{ backgroundColor: 'var(--bg-subtle)' }}>
                  <div className="text-xs uppercase" style={{ color: 'var(--text-muted)' }}>
                    Requested Shift
                  </div>
                  <div className="mt-1 font-semibold" style={{ color: 'var(--primary)' }}>
                    {req.requestedShiftMaster.name}
                  </div>
                  <div className="text-xs" style={{ color: 'var(--text-muted)' }}>
                    {formatTime(req.requestedShiftMaster.startTime)} - {formatTime(req.requestedShiftMaster.endTime)}
                  </div>
                </div>
              </div>

              <div className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
                Requested on {new Date(req.createdAt).toLocaleDateString('en-IN')}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
