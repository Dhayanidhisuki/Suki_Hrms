/**
 * ESS > Chat dialogs: New group (managers / HR / Admin), New message
 * (direct chat with one person), and Group info (members, add / remove,
 * rename, archive, leave).
 */

'use client';

import { useEffect, useMemo, useState } from 'react';
import { Button, MultiSelect, OverlayModal, SearchableSelect, Spinner, StatusBadge, useConfirm, useToast } from '@/components/ui';
import { Archive, ArchiveRestore, LogOut, Trash2, UserMinus, UserPlus, Users } from 'lucide-react';
import { api, avatarColor, initials, jsonInit, type ChatGroupDetail, type ChatPersonOpt } from './chatApi';

const inputClass =
  'mt-1 h-9 w-full rounded-lg border border-[var(--border-main)] bg-[var(--bg-card)] px-3 text-sm text-[var(--text-primary)] outline-none transition focus:border-[var(--primary)] focus:ring-1 focus:ring-[var(--primary)]';
const labelClass = 'block text-xs font-semibold text-[var(--text-secondary)]';

const personLabel = (p: ChatPersonOpt) => `${p.name}${p.code ? ` · ${p.code}` : p.isHr ? ' · HR' : ''}${p.department ? ` · ${p.department}` : ''}`;

export function usePeople(open: boolean) {
  const [people, setPeople] = useState<ChatPersonOpt[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    api<{ data: ChatPersonOpt[] }>('/api/chat/people')
      .then((j) => { if (!cancelled) setPeople(j.data); })
      .catch(() => { if (!cancelled) setPeople([]); });
    return () => { cancelled = true; };
  }, [open]);
  return people;
}

export function NewGroupModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: number) => void }) {
  const toast = useToast();
  const people = usePeople(open);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset the form each time it opens
    setName(''); setDescription(''); setMembers([]);
  }, [open]);

  const options = useMemo(() => (people ?? []).map((p) => ({ value: String(p.userId), label: personLabel(p) })), [people]);
  const myTeam = useMemo(() => (people ?? []).filter((p) => p.isMyReport).map((p) => String(p.userId)), [people]);

  const submit = async () => {
    if (!name.trim()) return toast.error('Give the group a name');
    setBusy(true);
    try {
      const g = await api<{ id: number }>('/api/chat/groups', jsonInit('POST', { name: name.trim(), description: description.trim() || null, memberUserIds: members.map(Number) }));
      toast.success(`Group "${name.trim()}" created`);
      onCreated(g.id);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not create the group');
    } finally {
      setBusy(false);
    }
  };

  return (
    <OverlayModal
      open={open}
      onClose={onClose}
      title="New group"
      subtitle="Pick anyone from the employee list — your team, other departments, or both. HR is part of every group."
      size="lg"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy}>{busy ? 'Creating…' : 'Create group'}</Button>
        </div>
      }
    >
      <div className="space-y-4">
        <label className={labelClass}>
          Group name
          <input className={inputClass} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Development team" autoFocus />
        </label>
        <label className={labelClass}>
          Description (optional)
          <input className={inputClass} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this group is for" />
        </label>
        <div>
          <div className="flex items-center justify-between">
            <span className={labelClass}>Members</span>
            {myTeam.length > 0 && (
              <button type="button" className="text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }} onClick={() => setMembers((m) => [...new Set([...m, ...myTeam])])}>
                <Users className="mr-1 inline h-3.5 w-3.5" />Add my team ({myTeam.length})
              </button>
            )}
          </div>
          <div className="mt-1">
            <MultiSelect values={members} options={options} onChange={setMembers} placeholder={people ? 'Search by name, code or department…' : 'Loading people…'} loading={!people} />
          </div>
          <p className="mt-1 text-[11px] text-[var(--text-muted)]">{members.length} selected · you are added automatically as the group admin.</p>
        </div>
      </div>
    </OverlayModal>
  );
}

export function NewDirectModal({ open, onClose, onOpened }: { open: boolean; onClose: () => void; onOpened: (id: number) => void }) {
  const toast = useToast();
  const people = usePeople(open);
  const [userId, setUserId] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset each time it opens
    setUserId('');
  }, [open]);

  const submit = async () => {
    if (!userId) return toast.error('Choose someone to message');
    setBusy(true);
    try {
      const g = await api<{ id: number }>('/api/chat/direct', jsonInit('POST', { userId }));
      onOpened(g.id);
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the chat');
    } finally {
      setBusy(false);
    }
  };

  return (
    <OverlayModal
      open={open}
      onClose={onClose}
      title="New message"
      subtitle="A private one-to-one chat — only the two of you can see it."
      size="md"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} disabled={busy || !userId}>{busy ? 'Opening…' : 'Start chat'}</Button>
        </div>
      }
    >
      <span className={labelClass}>Person</span>
      <div className="mt-1">
        <SearchableSelect
          value={userId}
          options={(people ?? []).map((p) => ({ value: p.userId, label: personLabel(p) }))}
          onChange={(v) => setUserId(v === '' ? '' : Number(v))}
          placeholder={people ? 'Search by name, code or department…' : 'Loading people…'}
          typeToSearch
        />
      </div>
    </OverlayModal>
  );
}

export function GroupInfoModal({ groupId, open, onClose, onChanged, onLeft }: { groupId: number | null; open: boolean; onClose: () => void; onChanged: () => void; onLeft: () => void }) {
  const toast = useToast();
  const { confirm } = useConfirm();
  const people = usePeople(open);
  const [detail, setDetail] = useState<ChatGroupDetail | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [adding, setAdding] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    if (!groupId) return;
    try {
      const d = await api<ChatGroupDetail>(`/api/chat/groups/${groupId}`);
      setDetail(d);
      setName(d.name ?? '');
      setDescription(d.description ?? '');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not load the group');
    }
  };
  useEffect(() => {
    if (!open || !groupId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fresh details each time it opens
    setDetail(null); setAdding([]);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, groupId]);

  const memberIds = useMemo(() => new Set((detail?.members ?? []).map((m) => m.userId)), [detail]);
  const addOptions = useMemo(() => (people ?? []).filter((p) => !memberIds.has(p.userId)).map((p) => ({ value: String(p.userId), label: personLabel(p) })), [people, memberIds]);

  const run = async (fn: () => Promise<void>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) toast.success(done);
      await load();
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const save = () => run(() => api(`/api/chat/groups/${groupId}`, jsonInit('PATCH', { name: name.trim(), description: description.trim() || null })).then(() => undefined), 'Group updated');
  const addMembers = () => run(() => api(`/api/chat/groups/${groupId}/members`, jsonInit('POST', { userIds: adding.map(Number) })).then(() => setAdding([])), 'Members added');
  const remove = async (m: { userId: number; name: string }) => {
    if (!(await confirm({ title: 'Remove from group', message: `Remove ${m.name} from this group? They will no longer see its messages.`, confirmLabel: 'Remove', tone: 'danger' }))) return;
    await run(() => api(`/api/chat/groups/${groupId}/members`, jsonInit('DELETE', { userId: m.userId })).then(() => undefined), `${m.name} removed`);
  };
  const toggleArchive = async () => {
    if (!detail) return;
    const archiving = !detail.isArchived;
    if (archiving && !(await confirm({ title: 'Archive group', message: 'Members can still read the history but nobody can post. You can unarchive it later.', confirmLabel: 'Archive' }))) return;
    await run(() => api(`/api/chat/groups/${groupId}`, jsonInit('PATCH', { isArchived: archiving })).then(() => undefined), archiving ? 'Group archived' : 'Group unarchived');
  };
  const leave = async () => {
    if (!(await confirm({ title: 'Leave group', message: 'You will stop seeing this group and its messages.', confirmLabel: 'Leave', tone: 'danger' }))) return;
    setBusy(true);
    try {
      await api(`/api/chat/groups/${groupId}/members`, jsonInit('DELETE', {}));
      toast.success('You left the group');
      onLeft();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not leave the group');
    } finally {
      setBusy(false);
    }
  };

  const deleteGroup = async () => {
    if (!detail) return;
    if (!(await confirm({ title: 'Delete group', message: `Delete "${detail.name ?? 'this group'}" for everyone? All its messages and attachments are removed permanently. This cannot be undone.`, confirmLabel: 'Delete group', tone: 'danger' }))) return;
    setBusy(true);
    try {
      await api(`/api/chat/groups/${groupId}`, { method: 'DELETE' });
      toast.success('Group deleted');
      onLeft();
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not delete the group');
    } finally {
      setBusy(false);
    }
  };

  const isGroup = detail?.kind === 'GROUP';
  const canLeave = !!detail && isGroup && detail.isMember && detail.createdBy?.userId !== detail.myUserId && !detail.members.find((m) => m.userId === detail.myUserId)?.isHr;

  return (
    <OverlayModal open={open} onClose={onClose} title={detail ? (isGroup ? 'Group info' : 'Chat info') : 'Loading…'} size="lg" footer={
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          {detail?.canAdmin && isGroup && (
            <Button variant="ghost" size="sm" onClick={toggleArchive} disabled={busy}>
              {detail.isArchived ? <><ArchiveRestore className="mr-1 h-3.5 w-3.5" />Unarchive</> : <><Archive className="mr-1 h-3.5 w-3.5" />Archive group</>}
            </Button>
          )}
          {canLeave && (
            <Button variant="ghost" size="sm" onClick={leave} disabled={busy}><LogOut className="mr-1 h-3.5 w-3.5" />Leave group</Button>
          )}
          {detail?.canDelete && isGroup && (
            <Button variant="danger" size="sm" onClick={deleteGroup} disabled={busy}><Trash2 className="mr-1 h-3.5 w-3.5" />Delete group</Button>
          )}
        </div>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
    }>
      {!detail ? (
        <div className="flex items-center gap-2 py-8 text-sm text-[var(--text-muted)]"><Spinner size={16} /> Loading…</div>
      ) : (
        <div className="space-y-5">
          {isGroup && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={labelClass}>
                Group name
                <input className={inputClass} value={name} maxLength={120} disabled={!detail.canAdmin} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className={labelClass}>
                Description
                <input className={inputClass} value={description} maxLength={500} disabled={!detail.canAdmin} onChange={(e) => setDescription(e.target.value)} placeholder="—" />
              </label>
              {detail.canAdmin && (name.trim() !== (detail.name ?? '') || description.trim() !== (detail.description ?? '')) && (
                <div className="sm:col-span-2"><Button size="sm" variant="primary" onClick={save} disabled={busy || !name.trim()}>Save changes</Button></div>
              )}
            </div>
          )}

          <div className="text-xs text-[var(--text-muted)]">
            {isGroup ? `Created by ${detail.createdBy?.name ?? '—'} on ${new Date(detail.createdAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}.` : 'Private chat between the two of you.'}
            {detail.hrSeesAll && ' HR and Admin can see every group.'}
            {detail.isArchived && <StatusBadge tone="warning" className="ml-2">Archived</StatusBadge>}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold text-[var(--text-primary)]">{isGroup ? `Members (${detail.members.length})` : 'Participants'}</span>
            </div>
            <ul className="max-h-64 space-y-1 overflow-y-auto pr-1">
              {detail.members.map((m) => (
                <li key={m.userId} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-[var(--bg-hover)]">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: avatarColor(m.name) }}>{initials(m.name)}</span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="truncate text-sm font-medium text-[var(--text-primary)]">
                      {m.name}{m.userId === detail.myUserId && <span className="text-[var(--text-muted)]"> (you)</span>}
                    </div>
                    <div className="truncate text-[11px] text-[var(--text-muted)]">{[m.code, m.department].filter(Boolean).join(' · ') || (m.isHr ? 'HR' : '')}</div>
                  </div>
                  {m.role === 'ADMIN' && <StatusBadge tone="info">Admin</StatusBadge>}
                  {m.isHr && m.role !== 'ADMIN' && <StatusBadge tone="neutral">HR</StatusBadge>}
                  {detail.canAdmin && isGroup && m.removable && m.userId !== detail.myUserId && (
                    <button type="button" title="Remove" onClick={() => remove(m)} disabled={busy} className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--color-danger)]"><UserMinus className="h-4 w-4" /></button>
                  )}
                </li>
              ))}
            </ul>
          </div>

          {detail.canAdmin && isGroup && !detail.isArchived && (
            <div>
              <span className={labelClass}><UserPlus className="mr-1 inline h-3.5 w-3.5" />Add members</span>
              <div className="mt-1 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <MultiSelect values={adding} options={addOptions} onChange={setAdding} placeholder={people ? 'Search people…' : 'Loading…'} loading={!people} />
                </div>
                <Button size="sm" variant="primary" onClick={addMembers} disabled={busy || adding.length === 0}>Add</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </OverlayModal>
  );
}
