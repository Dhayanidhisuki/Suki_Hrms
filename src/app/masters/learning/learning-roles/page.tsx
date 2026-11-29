'use client';

/**
 * Learning Roles (Masters → Learning): who may assign training, review test
 * results and sign off practicals on the shop floor. Each action can go to the
 * reporting manager (own team), the department head (own department) and/or
 * login roles (all employees). Until saved, the defaults apply: HR / admin roles
 * do everything; reporting managers review and sign off for their own team.
 *
 * Shown as one permission matrix: a row per "who" (the two managers, then one
 * row per login role), a checkbox column per action. The saved rules keep the
 * same { action, who, roleId } shape.
 */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Building2, ClipboardCheck, Info, KeyRound, Save, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { Alert, Button, Checkbox, InfoTip, PageHeader, RowIconButton, SearchableSelect, SectionCard, Spinner, StatusBadge } from '@/components/ui';

type Action = 'ASSIGN' | 'REVIEW' | 'SIGN_OFF';
type Who = 'ROLE' | 'REPORTING_MANAGER' | 'DEPARTMENT_HEAD';
interface Rule { action: Action; who: Who; roleId: number | null }

const ACTIONS: Array<{ key: Action; title: string; hint: string; icon: typeof UserPlus }> = [
  { key: 'ASSIGN', title: 'Assign training', hint: 'Give an employee a course or nominate them for a classroom session — usually from a skill gap.', icon: UserPlus },
  { key: 'REVIEW', title: 'Review test results', hint: 'Accept a result or order a retest (Approvals → Learning → Test Review).', icon: ClipboardCheck },
  { key: 'SIGN_OFF', title: 'Practical sign-off', hint: 'Watch the employee do the job and tick the skill’s checklist before the level goes up.', icon: ShieldCheck },
];

const MANAGER_ROWS: Array<{ who: Exclude<Who, 'ROLE'>; title: string; sub: string; scope: string; tip: string; icon: typeof Users }> = [
  {
    who: 'REPORTING_MANAGER', title: 'Reporting manager', sub: 'Only for people who report to them', scope: 'Own team', icon: Users,
    tip: "The employee's reporting manager can do this, but only for people who report to them. Example: the line supervisor of the CNC shift.",
  },
  {
    who: 'DEPARTMENT_HEAD', title: 'Department head', sub: 'For everyone in their own department', scope: 'Own department', icon: Building2,
    tip: 'Can do this for everyone in their own department. A manager with direct reports in their own department counts as its head. Example: the Production manager for all production staff.',
  },
];

/** Order-free fingerprint of a rule set — tells the page whether there is anything unsaved. */
const rulesKey = (rs: Rule[]) => rs.map((r) => `${r.action}|${r.who}|${r.roleId ?? ''}`).sort().join(',');

const th = 'px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider';

function RowLabel({ icon: Icon, title, sub, tip }: { icon: typeof Users; title: ReactNode; sub: string; tip?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }} aria-hidden>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0">
        <div className="flex items-center font-semibold" style={{ color: 'var(--text-primary)' }}>
          {title}
          {tip && <InfoTip label={`About ${typeof title === 'string' ? title.toLowerCase() : 'this row'}`} text={tip} />}
        </div>
        <div className="text-xs" style={{ color: 'var(--text-muted)' }}>{sub}</div>
      </div>
    </div>
  );
}

function ScopePill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
      {children}
    </span>
  );
}

export default function LearningRolesPage() {
  const [rules, setRules] = useState<Rule[]>([]);
  const [roles, setRoles] = useState<Array<{ id: number; name: string }>>([]);
  const [isDefault, setIsDefault] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // UI only: what was last loaded (for the "Unsaved changes" hint) and the login
  // roles kept on the matrix even with every box unticked.
  const [savedKey, setSavedKey] = useState('');
  const [pinnedRoleIds, setPinnedRoleIds] = useState<number[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const res = await fetch('/api/learning-roles');
    const body = await res.json().catch(() => ({}));
    if (!res.ok) setError(body.error ?? 'Could not load');
    else { setRules(body.rules ?? []); setRoles(body.roles ?? []); setIsDefault(!!body.isDefault); setSavedKey(rulesKey(body.rules ?? [])); }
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

  // One matrix row per login role: every role that has a rule, plus any added here.
  const matrixRoleIds = useMemo(() => {
    const ids = new Set<number>(pinnedRoleIds);
    for (const r of rules) if (r.who === 'ROLE' && r.roleId != null) ids.add(r.roleId);
    const order = new Map(roles.map((r, i) => [r.id, i]));
    return [...ids].sort((a, b) => (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER) || a - b);
  }, [rules, pinnedRoleIds, roles]);
  const roleName = (id: number) => roles.find((r) => r.id === id)?.name;
  const addableRoles = roles.filter((r) => !matrixRoleIds.includes(r.id)).map((r) => ({ label: r.name, value: r.id }));
  const pin = (id: number) => setPinnedRoleIds((ids) => (ids.includes(id) ? ids : [...ids, id]));
  const toggleRole = (action: Action, id: number, on: boolean) => {
    pin(id);
    const current = roleIdsFor(action);
    setRoles_(action, on ? [...current, String(id)] : current.filter((x) => x !== String(id)));
  };
  const removeRole = (id: number) => {
    setPinnedRoleIds((ids) => ids.filter((x) => x !== id));
    setRules((rs) => rs.filter((r) => !(r.who === 'ROLE' && r.roleId === id)));
  };

  const dirty = !loading && rulesKey(rules) !== savedKey;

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
        description={<>Who may assign training, review test results and do practical sign-off. Nothing saved = the defaults (HR / admin do all; managers review and sign off their own team).<InfoTip text="Reporting manager = only for people who report to them. Department head = only for their own department. Login roles = for all employees. Until you save, HR and admin roles do everything and reporting managers review and sign off for their team." /></>}
        actions={<>
          {dirty && <StatusBadge tone="warning" dot>Unsaved changes</StatusBadge>}
          <Button variant="primary" leftIcon={<Save className="h-4 w-4" aria-hidden />} disabled={busy || loading} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
        </>} />

      {isDefault && !loading && (
        <div className="relative flex items-start gap-3 overflow-hidden rounded-xl border py-3 pl-5 pr-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
          <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: 'var(--primary)' }} aria-hidden />
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }} aria-hidden>
            <Info className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>These are the defaults</span>
              <StatusBadge tone="neutral">Not saved yet</StatusBadge>
            </div>
            <p className="mt-0.5 text-sm" style={{ color: 'var(--text-muted)' }}>HR and admin roles do everything; reporting managers review and sign off for their own team. Change them and save to make them your own.</p>
          </div>
        </div>
      )}
      {notice && <Alert tone="success" onDismiss={() => setNotice(null)}>{notice}</Alert>}
      {error && <Alert tone="danger" onDismiss={() => setError(null)}>{error}</Alert>}

      <SectionCard flush title="Permission matrix" description="Tick who may do each action. Anyone ticked can do it — at least one per action.">
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-sm">
              <thead>
                <tr style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
                  <th className={`${th} pl-4 text-left`}>Who</th>
                  <th className={`${th} text-left`}>Scope</th>
                  {ACTIONS.map(({ key, title, hint, icon: Icon }) => (
                    <th key={key} className={`${th} w-[17%] text-center`}>
                      <span className="inline-flex items-center justify-center gap-1.5">
                        <Icon className="h-3.5 w-3.5" aria-hidden style={{ color: 'var(--primary)' }} />
                        {title}
                        <InfoTip label={`About ${title.toLowerCase()}`} text={hint} />
                      </span>
                    </th>
                  ))}
                  <th className={`${th} w-12 pr-4`}><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {MANAGER_ROWS.map((row) => (
                  <tr key={row.who} className="border-t transition-colors hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-main)' }}>
                    <td className="py-3 pl-4 pr-3"><RowLabel icon={row.icon} title={row.title} sub={row.sub} tip={row.tip} /></td>
                    <td className="px-3 py-3"><ScopePill>{row.scope}</ScopePill></td>
                    {ACTIONS.map(({ key, title }) => (
                      <td key={key} className="px-3 py-3 text-center">
                        <span className="inline-flex justify-center">
                          <Checkbox aria-label={`${row.title} — ${title.toLowerCase()}`} checked={has(key, row.who)} onChange={(on) => toggle(key, row.who, on)} />
                        </span>
                      </td>
                    ))}
                    <td className="pr-4" />
                  </tr>
                ))}

                {/* Login roles: a group header, then one row per role. */}
                <tr className="border-t" style={{ borderColor: 'var(--border-main)', backgroundColor: 'color-mix(in srgb, var(--bg-subtle) 60%, transparent)' }}>
                  <td className="py-3 pl-4 pr-3">
                    <RowLabel icon={KeyRound} title="Login roles" sub="For every employee"
                      tip="Anyone with one of these login roles can do this for every employee. Example: HR Manager or Training Coordinator. Leave empty if only managers should do it." />
                  </td>
                  <td className="px-3 py-3"><ScopePill>All employees</ScopePill></td>
                  <td colSpan={4} className="py-3 pl-3 pr-4">
                    <div className="ml-auto w-full max-w-xs">
                      <SearchableSelect
                        value=""
                        options={addableRoles}
                        placeholder={roles.length === 0 ? 'No login roles set up' : addableRoles.length === 0 ? 'Every role is in the matrix' : '+ Add a login role'}
                        disabled={addableRoles.length === 0}
                        onChange={(v) => { if (v !== '') pin(Number(v)); }}
                      />
                    </div>
                  </td>
                </tr>
                {matrixRoleIds.length === 0 ? (
                  <tr className="border-t" style={{ borderColor: 'var(--border-main)' }}>
                    <td colSpan={6} className="px-4 py-4 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                      No login role yet — only the managers above can do these. Add a role such as HR Manager or Training Coordinator to let it act for every employee.
                    </td>
                  </tr>
                ) : (
                  matrixRoleIds.map((id) => {
                    const name = roleName(id);
                    const label = name ?? `Role #${id}`;
                    return (
                      <tr key={id} className="border-t transition-colors hover:bg-[var(--bg-hover)]" style={{ borderColor: 'var(--border-main)' }}>
                        <td className="py-2.5 pl-4 pr-3">
                          <div className="flex items-center gap-2 pl-12">
                            <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full border px-2.5 py-0.5 text-xs font-medium"
                              style={name
                                ? { borderColor: 'color-mix(in srgb, var(--primary) 30%, transparent)', backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }
                                : { borderColor: 'var(--color-warning)', backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}
                              title={name ? undefined : 'This login role is no longer active — remove it before saving.'}>
                              <KeyRound className="h-3 w-3 shrink-0" aria-hidden />
                              <span className="truncate">{label}</span>
                            </span>
                            {!name && <span className="text-[11px]" style={{ color: 'var(--color-warning-text)' }}>No longer active</span>}
                          </div>
                        </td>
                        <td className="px-3 py-2.5" />
                        {ACTIONS.map(({ key, title }) => (
                          <td key={key} className="px-3 py-2.5 text-center">
                            <span className="inline-flex justify-center">
                              <Checkbox aria-label={`${label} — ${title.toLowerCase()}`} checked={roleIdsFor(key).includes(String(id))} onChange={(on) => toggleRole(key, id, on)} />
                            </span>
                          </td>
                        ))}
                        <td className="py-2.5 pr-4 text-right">
                          <RowIconButton kind="delete" label={`Remove ${label} from the matrix`} onClick={() => removeRole(id)} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="border-t" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                  <td colSpan={2} className="py-2.5 pl-4 pr-3 text-xs" style={{ color: 'var(--text-muted)' }}>Ticked per action</td>
                  {ACTIONS.map(({ key }) => {
                    const n = rules.filter((r) => r.action === key).length;
                    return (
                      <td key={key} className="px-3 py-2.5 text-center">
                        {n === 0
                          ? <StatusBadge tone="warning" title="Save needs at least one person or role for each action">Nobody yet</StatusBadge>
                          : <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>{n} ticked</span>}
                      </td>
                    );
                  })}
                  <td className="pr-4" />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
