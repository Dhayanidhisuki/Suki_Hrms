# Recruitment Setup (`/recruitment/setup`)

One page for the recruitment masters that used to be three sidebar items
(SLA & Sourcing, Interview Setup, Joining Documents). Tabs deep-link with
`?tab=sourcing-sla | interview | documents`. `/masters/sla-config`,
`/masters/sourcing-channels` and `/masters/document-types` redirect to the
matching tab. The other pages from those groups (Interview Process / Types /
Score & Weightage / Panel, Other Joining Doc Types, Stage-wise Documents,
Checklist Master, BGV Steps) keep their own screens: they are linked under
"More settings" on the matching tab and stay listed as tabs of the
Recruitment Setup sidebar link, so Page Permissions still covers each one.

It uses the existing master APIs only. No new endpoints and no schema change.

## Files

| File | What it is |
| --- | --- |
| `src/app/recruitment/setup/page.tsx` | Route (Suspense wrapper for the tab in the URL). |
| `src/components/recruitment/setup/config.tsx` | **All master-specific settings**: `SETUP_TABS`, the SLA status-to-stage mapping, the "ready" rule. |
| `src/components/recruitment/setup/types.ts` | `TabConfig`, `SectionConfig`, `ListColumn`. |
| `src/components/recruitment/setup/RecruitmentSetup.tsx` | Shell: header, progress strip (step cards = tabs), sections, drawer, tour. |
| `src/components/recruitment/setup/MasterList.tsx` | Generic list: `table`, `ordered`, `chips`, `keyed` layouts. |
| `src/components/recruitment/setup/MasterDrawer.tsx` | Generic add / edit drawer built from `fields`. |
| `src/components/recruitment/setup/useSetupData.ts` | Loads every section; optimistic saves, revert + toast on failure, reorder. |

## Rules the page follows

- **Layout**: two panels. The part's lists are on the left in setup order, numbered
  (Interview: Types → Rounds → Scoring → Panel → By department); the chosen one is on the right
  (`?section=<key>`), and the header Add button follows it. Pluto's tour opens each list in turn
  (`TourStep.before`) and explains its order, on/off and mandatory controls.
- **Ready** = every section of a tab has at least one active record
  (`isTabReady`). Sourcing and SLA therefore needs an active SLA *and* an
  active channel.
- **Inline edits** save on blur, **toggles** on click: optimistic, then a
  `PUT` of the whole merged row (the update APIs validate the full record).
  On failure the row reverts and a toast gives the server's reason.
- **Reorder** (`ordered` layout) sends `PUT` only for rows whose position
  changed. If any fails, the rows that did save are put back and the list
  reverts. There is no bulk endpoint, so it cannot be atomic.
- **Quick adds** with a required type or category show a picker next to the
  input. It remembers the last value used (per browser), and "Other" is one
  choice in it, never a hidden default.
- **SLA rows** come from active, non-terminal recruitment statuses, grouped
  by `SLA_STAGE_GROUPS`. A category not in that map, or an SLA whose status
  is gone, shows under "Other". Clearing the days marks the SLA inactive.
- **Tour**: Pluto's tutorial (`src/components/tour/PageTour`, tourId `recruitment.setup`) with the Tutorial on/off switch and Replay in the header; plays by itself on first visit while on.
  The "seen" flag is in localStorage, keyed by company and user id.

## Adding a new master tab

1. Check the master has list / create / update (`PUT /:id`) endpoints. The
   recruitment `crud-factory` routes all do.
2. In `config.tsx`, write a `SectionConfig`:

   ```ts
   const bgvSection: SectionConfig = {
     key: 'bgv',                       // unique across all tabs
     title: 'BGV steps',
     shortTitle: 'BGV',                // short name (optional)
     noun: 'step', nounPlural: 'steps',
     api: '/api/masters/bgv-steps',
     layout: 'ordered',                // table | ordered | chips | keyed
     orderField: 'sequence',           // ordered only
     nameField: 'stepName',
     codeField: 'stepCode',
     columns: [
       { key: 'stepName', label: 'Step', editor: 'text', validate: (v) => (String(v ?? '').trim() ? null : 'Enter a step name') },
       { key: 'isActive', label: 'Active', editor: 'toggle', width: 'w-20' },
     ],
     fields: [ /* FieldDef[] for the drawer, same kit as FormModal */ ],
     summaryLine: (rows) => `${rows.length} steps`,   // shown on the folded panel
     emptyState: { title: 'Add your first BGV step' },
   };
   ```

   - The API doesn't generate the code? Add `generateCode` (see the
     interview rounds section; it retries the next number on a clash).
   - The API needs fields the form doesn't show? Use `createDefaults`.
   - The drawer needs a loaded dropdown? Add an `optionLoaders` entry and map
     the field to it in `FIELD_OPTION_SOURCES`.
3. Add it to a tab's `sections`, or add a new `TabConfig` to `SETUP_TABS`
   with `key`, `label`, `icon`, `primaryAction`, `summary` and `tourListTip`.
   The step card, the "N of M ready" count, the tab URL and the tour pick it
   up by themselves.
4. If it replaces a page, redirect the old route
   (`redirect('/recruitment/setup?tab=…')`), update
   `src/components/layout/navigation.ts`, and regenerate the page-write map:
   `node scripts/gen-page-api-writes.mjs` (a test checks it's current).
