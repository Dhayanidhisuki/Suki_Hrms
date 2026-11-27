'use client';

/**
 * Recruitment Setup — one page over the Sourcing & SLA, Interview and Joining
 * Documents masters. Everything specific lives in SETUP_TABS (config.tsx);
 * this file is the shell: header, progress strip (the tabs), the active tab's
 * sections, the drawer and the guided tour.
 */

import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Button, PageHeader, useConfirm } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { useMastersPermissions } from '@/hooks/useMastersPermissions';
import { SETUP_TABS, TAB_KEYS, isTabReady } from './config';
import { useSetupData } from './useSetupData';
import MasterList from './MasterList';
import MasterDrawer, { type DrawerTarget } from './MasterDrawer';
import PageTour, { type TourStep } from '@/components/tour/PageTour';
import type { Row, SectionConfig } from './types';

/** Where a list's card sits on the page; Pluto's steps for that list look inside it. */
const cardOf = (key: string) => `[data-tour="sec-${key}"]`;

/**
 * Pluto's steps for one list: the list itself, changing the order, switching records
 * on and off, mandatory or optional. A step whose element isn't on the page is skipped.
 */
function sectionSteps(s: SectionConfig, n: number, total: number, rows: Row[], canEdit: boolean): TourStep[] {
  // Which markers this list will have on screen (MasterList puts them on the first row).
  const live = s.layout === 'ordered' ? rows.some((r) => r.isActive) : rows.length > 0;
  const hasRequired = live && s.columns.some((c) => c.key === 'mandatory' || c.key === 'requiredStage');
  const hasOff = s.layout === 'ordered' && rows.some((r) => !r.isActive);
  const one = s.noun;
  const many = s.nounPlural;
  const at = (marker: string) => `${cardOf(s.key)} [data-tour="${marker}"]`;
  const filterTip = s.searchable ? <> Use <b>All / Active / Inactive</b> above the list to see just one kind.</> : null;
  const steps: TourStep[] = [{
    selector: cardOf(s.key),
    emoji: '📋',
    title: `${n} of ${total} · ${s.title}`,
    body: s.description ?? `Set up your ${many} here. Changes save as you make them.`,
  }];
  if (s.layout === 'ordered' && live) {
    steps.push({
      selector: at('setup-order'),
      emoji: '↕️',
      title: 'Change the level',
      body: <>The number is the <b>level</b> — candidates go through {many} from 1 down. Drag a row by its dots, or use the up and down arrows, to change it. It saves as soon as you drop.</>,
    });
  }
  if (s.layout === 'chips') {
    if (rows.length && canEdit) steps.push({
      selector: at('setup-active'),
      emoji: '🔁',
      title: 'Active or inactive',
      body: <>The <b>–</b> button marks a {one} <b>inactive</b> — it stays in the list, crossed out, but isn’t offered any more. Press <b>↻</b> to make it active again.</>,
    });
  } else if (s.layout === 'keyed') {
    steps.push({
      selector: at('setup-list'),
      emoji: '🔁',
      title: 'Active or inactive',
      body: <>Type a value to switch a row <b>on</b>. Clear it to switch that row <b>off</b> — nothing is deleted.</>,
    });
  } else if (s.layout !== 'custom' && live) {
    steps.push({
      selector: at('setup-active'),
      emoji: '🔁',
      title: s.layout === 'ordered' ? 'In use or switched off' : 'Active or inactive',
      body: s.layout === 'ordered'
        ? <>Switch <b>In use</b> off and the {one} leaves the order — new candidates skip it, and the levels after it move up. Records that already used it keep it.</>
        : <>Switch <b>Active</b> off to stop offering a {one}. Nothing is deleted, and you can switch it back on any time.{filterTip}</>,
    });
  }
  if (hasRequired) steps.push({
    selector: at('setup-required'),
    emoji: '⭐',
    title: 'Mandatory or optional',
    body: s.layout === 'ordered'
      ? <>A <b>Mandatory</b> {one} must be cleared to move on; an <b>Optional</b> one can be skipped.</>
      : <>Choose when this {one} is required, or <b>Not required</b> to make it optional.</>,
  });
  if (hasOff) {
    steps.push({
      selector: at('setup-off'),
      emoji: '📦',
      title: `Switched-off ${many}`,
      body: <>Inactive {many} fold away here. Open it and switch one back on — it rejoins the order, and you can drag it to the level you want.</>,
    });
  }
  return steps;
}

export default function RecruitmentSetup() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { confirm } = useConfirm();
  const { masters, loading: permsLoading, error: permsError } = useMastersPermissions();
  const canEdit = !permsLoading && !permsError && (masters?.definition ?? false);

  const urlTab = params.get('tab');
  const activeKey = urlTab && TAB_KEYS.includes(urlTab) ? urlTab : TAB_KEYS[0];
  const tab = SETUP_TABS.find((t) => t.key === activeKey)!;
  // Two panels: the tab's lists on the left, the chosen one (?section=…) on the right.
  const urlSection = params.get('section');
  const section = tab.sections.find((s) => s.key === urlSection) ?? tab.sections[0];

  const d = useSetupData(SETUP_TABS);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const listRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const readyCount = SETUP_TABS.filter((t) => isTabReady(t, d.data)).length;
  const allLoaded = SETUP_TABS.every((t) => t.sections.every((s) => !d.state(s.key).loading));

  const selectTab = useCallback((key: string, focus = false) => {
    const q = new URLSearchParams(params.toString());
    q.set('tab', key);
    q.delete('section');
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
    if (focus) tabRefs.current[key]?.focus();
  }, [params, pathname, router]);

  const selectSection = useCallback((key: string, focus = false) => {
    const q = new URLSearchParams(params.toString());
    q.set('tab', activeKey);
    q.set('section', key);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
    if (focus) listRefs.current[key]?.focus();
  }, [params, pathname, router, activeKey]);

  const onListKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const keys = tab.sections.map((x) => x.key);
    const i = keys.indexOf(section.key);
    const go = (n: number) => { e.preventDefault(); selectSection(keys[(n + keys.length) % keys.length], true); };
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') go(i + 1);
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') go(i - 1);
    if (e.key === 'Home') go(0);
    if (e.key === 'End') go(keys.length - 1);
  };

  const onTabKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const i = TAB_KEYS.indexOf(activeKey);
    const go = (n: number) => { e.preventDefault(); selectTab(TAB_KEYS[(n + TAB_KEYS.length) % TAB_KEYS.length], true); };
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') go(i + 1);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') go(i - 1);
    if (e.key === 'Home') go(0);
    if (e.key === 'End') go(TAB_KEYS.length - 1);
  };

  // The header button adds to the list on the right. SLAs have no form, so there it adds a channel
  // (the tab's own action); the department process list has its own Add button.
  const addTarget: SectionConfig | null = section.fields
    ? section
    : section.layout === 'custom' ? null : tab.sections.find((x) => x.key === tab.primaryAction.section) ?? null;
  const addLabel = addTarget === section ? `Add ${section.noun}` : tab.primaryAction.label;
  const openAdd = (x: SectionConfig) => setDrawer({ section: x, row: null });

  // Pluto's tutorial (PageTour) — same on/off switch and Replay as Salary Components.
  const steps = useMemo<TourStep[]>(() => [
    {
      emoji: '👋',
      title: 'Hi, I’m Pluto!',
      body: <>Let me show you how <b>Recruitment setup</b> works. It’s quick. You can turn me off for this page at any time.</>,
    },
    {
      target: 'setup-progress',
      emoji: '🧩',
      title: 'Three parts to set up',
      body: <><b>Sourcing &amp; SLA</b>, <b>Interview</b> and <b>Joining documents</b>. Select a card to open that part; its line shows what is set up so far.</>,
    },
    {
      target: 'setup-ready',
      emoji: '✅',
      title: 'What “ready” means',
      body: <>A part is <b>ready</b> once it has at least one active record. Sourcing &amp; SLA needs both an active SLA and an active channel. Ready parts get a tick.</>,
    },
    {
      target: 'setup-sections',
      emoji: '🗂️',
      title: `Lists in ${tab.label}`,
      body: <>{tab.label} has {tab.sections.length} lists, in the order to set them up — {tab.sections.map((x) => x.shortTitle ?? x.title).join(' → ')}. Pick one here and it opens on the right. I’ll open each one for you now.</>,
    },
    // Every list of this part: each step first opens its list on the right.
    ...tab.sections.flatMap((x, n) =>
      sectionSteps(x, n + 1, tab.sections.length, d.state(x.key).rows, canEdit).map((st) => ({ ...st, before: () => selectSection(x.key) })),
    ),
    {
      target: 'setup-primary',
      before: () => selectSection(tab.primaryAction.section),
      emoji: '➕',
      title: 'Add a record',
      body: <><b>{addLabel}</b> adds to the list that’s open and opens the full form. Where a list has an “add, press Enter” box, typing a name there is the quickest way.</>,
    },
    {
      target: 'tour-switch',
      emoji: '🔕',
      title: 'Turn me off anytime',
      body: <>This <b>Tutorial</b> switch turns this page’s tutorial off or on. <b>Replay</b> plays it again.</>,
    },
    {
      emoji: '🎉',
      title: 'You’re all set!',
      body: <>That’s Recruitment setup. Changes save as you make them — open each part and add what your company uses.</>,
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps -- d.state reads d.data
  ], [tab, addLabel, d.data, canEdit, selectSection]);


  const removeWithConfirm = async (s: SectionConfig, row: Row) => {
    const ok = await confirm({
      title: `Remove ${s.noun}?`,
      message: `“${String(row[s.nameField] ?? '')}” will no longer be offered. Records that already use it keep it.`,
      confirmLabel: `Remove ${s.noun}`,
      tone: 'danger',
    });
    return ok ? d.removeRow(s, row) : false;
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Masters · Recruitment"
        title="Recruitment setup"
        description="Set up SLAs and sourcing channels, interview rounds and joining documents. Changes save as you make them."
        actions={
          <>
            <PageTour tourId="recruitment.setup" steps={steps} ready={allLoaded} />
            {canEdit && addTarget && (
              <Button
                data-tour="setup-primary"
                variant="primary"
                onClick={() => openAdd(addTarget)}
                leftIcon={<Icon name="edit" className="h-4 w-4" />}
              >
                {addLabel}
              </Button>
            )}
          </>
        }
      />

      {/* Progress strip — the step cards are the tabs. */}
      <section aria-label="Setup progress" data-tour="setup-progress" className="flex flex-col gap-3">
        <div className="flex items-center gap-3" data-tour="setup-ready">
          <p className="shrink-0 text-sm font-semibold" style={{ color: 'var(--text-primary)' }} aria-live="polite">
            {allLoaded ? `${readyCount} of ${SETUP_TABS.length} ready` : 'Checking setup…'}
          </p>
          <div
            role="progressbar"
            aria-label="Parts ready"
            aria-valuemin={0}
            aria-valuemax={SETUP_TABS.length}
            aria-valuenow={readyCount}
            className="h-2 flex-1 overflow-hidden rounded-full"
            style={{ background: 'var(--bg-subtle)' }}
          >
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${(readyCount / SETUP_TABS.length) * 100}%`, background: 'var(--color-success)' }} />
          </div>
        </div>

        <div role="tablist" aria-label="Recruitment setup parts" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SETUP_TABS.map((t, n) => {
            const on = t.key === activeKey;
            const ready = isTabReady(t, d.data);
            const loading = t.sections.some((s) => d.state(s.key).loading);
            const failed = t.sections.some((s) => d.state(s.key).error);
            return (
              <button
                key={t.key}
                ref={(el) => { tabRefs.current[t.key] = el; }}
                id={`setup-tab-${t.key}`}
                role="tab"
                type="button"
                aria-selected={on}
                aria-controls={`setup-panel-${t.key}`}
                tabIndex={on ? 0 : -1}
                onClick={() => selectTab(t.key)}
                onKeyDown={onTabKey}
                className="flex items-center gap-3 rounded-xl border px-3 py-2 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                style={{
                  background: on ? 'var(--bg-card)' : 'var(--bg-subtle)',
                  borderColor: on ? 'var(--primary)' : 'var(--border-main)',
                  boxShadow: on ? '0 6px 18px -12px color-mix(in srgb, var(--primary) 55%, transparent)' : undefined,
                }}
              >
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                  style={{ background: on ? 'var(--primary)' : 'var(--bg-card)', color: on ? 'var(--text-on-primary, #fff)' : 'var(--primary)' }}
                >
                  <Icon name={t.icon} className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      <span className="sr-only">Step {n + 1}: </span>{t.label}
                    </span>
                    {ready && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 text-[10px] font-semibold" style={{ background: 'var(--color-success-bg)', color: 'var(--color-success)' }}>
                        <Icon name="check" className="h-3 w-3" />Ready
                      </span>
                    )}
                  </span>
                  <span className="block truncate text-xs" style={{ color: failed ? 'var(--color-danger)' : 'var(--text-muted)' }}>
                    {loading ? 'Loading…' : failed ? 'Couldn’t load' : t.summary(d.data)}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div id={`setup-panel-${tab.key}`} role="tabpanel" aria-labelledby={`setup-tab-${tab.key}`} data-tour="setup-panel" className="flex flex-col gap-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[190px_minmax(0,1fr)] xl:grid-cols-[210px_minmax(0,1fr)]">
          {/* Left: this part's lists, in setup order. */}
          <div
            role="tablist"
            aria-orientation="vertical"
            aria-label={`Lists in ${tab.label}`}
            data-tour="setup-sections"
            className="flex gap-2 overflow-x-auto pb-1 md:sticky md:top-4 md:flex-col md:self-start md:overflow-visible md:rounded-2xl md:border md:p-2"
            style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}
          >
            {tab.sections.map((s, n) => {
              const on = s.key === section.key;
              const st = d.state(s.key);
              const count = s.layout === 'keyed' ? st.rows.filter((r) => r.isActive).length : st.rows.length;
              const line = st.loading ? 'Loading…' : st.error ? 'Couldn’t load' : s.summaryLine?.(st.rows, d.options) ?? '';
              return (
                <button
                  key={s.key}
                  ref={(el) => { listRefs.current[s.key] = el; }}
                  id={`setup-list-${s.key}`}
                  role="tab"
                  type="button"
                  aria-selected={on}
                  aria-controls={`setup-detail-${s.key}`}
                  tabIndex={on ? 0 : -1}
                  onClick={() => selectSection(s.key)}
                  onKeyDown={onListKey}
                  title={line ? `${s.title}: ${line}` : s.title}
                  className="flex shrink-0 items-center gap-2 rounded-lg border px-3 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] md:border-transparent"
                  style={{
                    background: on ? 'color-mix(in srgb, var(--primary) 10%, var(--bg-card))' : undefined,
                    borderColor: on ? 'color-mix(in srgb, var(--primary) 35%, transparent)' : 'var(--border-main)',
                    boxShadow: on ? 'inset 3px 0 0 var(--primary)' : undefined,
                  }}
                >
                  <span
                    className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums"
                    style={{ background: on ? 'var(--primary)' : 'var(--bg-subtle)', color: on ? 'var(--text-on-primary, #fff)' : 'var(--text-muted)' }}
                    aria-hidden="true"
                  >
                    {n + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" style={{ color: on ? 'var(--primary)' : st.error ? 'var(--color-danger)' : 'var(--text-primary)' }}>
                    {s.shortTitle ?? s.title}
                  </span>
                  {!st.loading && !st.error && (
                    <span className="shrink-0 rounded-full px-1.5 text-[11px] font-semibold tabular-nums" style={{ background: on ? 'var(--bg-card)' : 'var(--bg-subtle)', color: on ? 'var(--primary)' : 'var(--text-muted)' }}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right: the chosen list. */}
          <section
            key={section.key}
            id={`setup-detail-${section.key}`}
            role="tabpanel"
            aria-labelledby={`setup-list-${section.key}`}
            data-tour={`sec-${section.key}`}
            className="min-w-0 rounded-2xl border"
            style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}
          >
            <header className="flex min-w-0 items-center gap-2 border-b px-4 py-2.5" style={{ borderColor: 'var(--border-main)' }}>
              <h2 className="shrink-0 text-[15px] font-semibold" style={{ color: 'var(--text-primary)' }}>{section.title}</h2>
              {section.description && (
                <span title={section.description} aria-label={section.description} className="shrink-0 cursor-help" style={{ color: 'var(--text-muted)' }}>
                  <Icon name="info" className="h-3.5 w-3.5" />
                </span>
              )}
              <span className="min-w-0 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                {d.state(section.key).loading ? '' : section.summaryLine?.(d.state(section.key).rows, d.options) ?? ''}
              </span>
            </header>
            <div className="px-4 py-3">
              <MasterList
                section={section}
                state={d.state(section.key)}
                options={d.options}
                saved={d.saved}
                canEdit={canEdit}
                onRetry={() => void d.reload(section)}
                onUpdate={(row, patch, request) => d.updateRow(section, row, patch, request)}
                onCreate={(values) => d.createRow(section, values)}
                onRemove={(row) => removeWithConfirm(section, row)}
                onReorder={(ids) => d.reorder(section, ids)}
                onOpen={(row, initial) => setDrawer({ section, row, initial })}
              />
            </div>
          </section>
        </div>

        {tab.more?.length ? (
          <nav aria-label="More settings" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="font-semibold" style={{ color: 'var(--text-muted)' }}>More settings</span>
            {tab.more.map((m) => (
              <Link key={m.href} href={m.href} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: 'var(--primary)' }}>
                {m.label}
                <Icon name="link" className="h-3.5 w-3.5" />
              </Link>
            ))}
          </nav>
        ) : null}

        {!canEdit && !permsLoading && (
          <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Your role can view this setup but not change it.</p>
        )}
      </div>

      {drawer && (
      <MasterDrawer
        key={`${drawer.section.key}:${drawer.row?.id ?? 'new'}`}
        target={drawer}
        options={d.options}
        canEdit={canEdit}
        onClose={() => setDrawer(null)}
        onCreate={d.createRow}
        onSave={d.saveRow}
        onRemove={d.removeRow}
      />
      )}

    </div>
  );
}
