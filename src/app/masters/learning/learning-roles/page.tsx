'use client';

/**
 * Learning Roles (Masters → Learning): who may assign training, review test
 * results and sign off practicals on the shop floor. Each action can go to the
 * reporting manager (own team), the department head (own department) and/or
 * login roles (all employees). Until saved, the defaults apply: HR / admin roles
 * do everything; reporting managers review and sign off for their own team.
 */

import { useCallback, useEffect, useState } from 'react';
import { ClipboardCheck, ShieldCheck, UserPlus } from 'lucide-react';
import { Alert, Button, Checkbox, InfoTip, MultiSelect, PageHeader } from '@/components/ui';

type Action = 'ASSIGN' | 'REVIEW' | 'SIGN_OFF';
type Who = 'ROLE' | 'REPORTING_MANAGER' | 'DEPARTMENT_HEAD';
interface Rule { action: Action; who: Who; roleId: number | null }

const ACTIONS: Array<{ key: Action; title: string; hint: string; icon: typeof UserPlus }> = [
  { key: 'ASSIGN', title: 'Assign training', hint: 'Give an employee a course or nominate them for a classroom session — usually from a skill gap.', icon: UserPlus },
  { key: 'REVIEW', title: 'Review test results', hint: 'Accept a result or order a retest (Approvals → Learning → Test Review).', icon: ClipboardCheck },
  { key: 'SIGN_OFF', title: 'Practical sign-off', hint: 'Watch the employee do the job and tick the skill’s checklist before the level goes up.', icon: ShieldCheck },
];

export default function LearningRolesPage() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [roles, setRoles] = useState<Array<{ id: number; name: string }>>([]);
  const [isDefault, setIsDefault] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch('/api/learning-roles');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setError(body.error ?? 'Could not load');
    else { setRules(body.rules ?? []); setRoles(body.roles ?? []); setIsDefault(!!body.isDefault); }
    setLoading(false);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const has = (action: Action, who: Who) => rules.some((r) => r.action === action && r.who === who);
  const toggle = (action: Action, who: Who, on: boolean) =>
    setRules((rs) => (on ? [...rs, { action, who, roleId: null }] : rs.filter((r) => !(r.action === action && r.who === who))));
  const roleIdsFor = (action: Action) => rules.filter((r) => r.action === action && r.who === 'ROLE').map((r) => String(r.roleId));
  const setRoles_ = (action: Action, ids: string[]) =>
    setRules((rs) => [...rs.filter((r) => !(r.action === action && r.who === 'ROLE')), ...ids.map((id) => ({ action, who: 'ROLE' as const, roleId: Number(id) }))]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/learning-roles', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? 'Could not save');
      setNotice('Learning roles saved.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader eyebrow="Masters · Learning" title="Learning Roles"
        description={<>Who may assign training, review test results and sign off practicals. Tick one or more for each action; anyone ticked can do it.<InfoTip text="Reporting manager = only for people who report to them. Department head = only for their own department. Login roles = for all employees. Until you save, HR and admin roles do everything and reporting managers review and sign off for their team." /></>}
        actions={<Button variant="primary" disabled={busy || loading} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>} />
      {isDefault && !loading && <Alert tone="info">These are the defaults: HR and admin roles do everything; reporting managers review and sign off for their own team. Change them and save to make them your own.</Alert>}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}
      <div className="grid gap-4 lg:grid-cols-3">
        {ACTIONS.map(({ key, title, hint, icon: Icon }) => (
          <section key={key} className="space-y-3 rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }} aria-hidden><Icon className="h-5 w-5" /></span>
              <div>
                <h2 className="font-semibold">{title}</h2>
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>{hint}</p>
              </div>
            </div>
            <div className="flex items-center"><Checkbox label="Reporting manager — own team" checked={has(key, 'REPORTING_MANAGER')} onChange={(on) => toggle(key, 'REPORTING_MANAGER', on)} /><InfoTip label="About reporting manager" text="The employee's reporting manager can do this, but only for people who report to them. Example: the line supervisor of the CNC shift." /></div>
            <div className="flex items-center"><Checkbox label="Department head — own department" checked={has(key, 'DEPARTMENT_HEAD')} onChange={(on) => toggle(key, 'DEPARTMENT_HEAD', on)} /><InfoTip label="About department head" text="Can do this for everyone in their own department. A manager with direct reports in their own department counts as its head. Example: the Production manager for all production staff." /></div>
            <div>
              <div className="mb-1 text-xs" style={{ color: 'var(--text-muted)' }}>Login roles — all employees<InfoTip label="About login roles" text="Anyone with one of these login roles can do this for every employee. Example: HR Manager or Training Coordinator. Leave empty if only managers should do it." /></div>
              <MultiSelect values={roleIdsFor(key)} options={roles.map((r) => ({ value: String(r.id), label: r.name }))} onChange={(ids) => setRoles_(key, ids)} placeholder="Choose roles" loading={loading} />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
