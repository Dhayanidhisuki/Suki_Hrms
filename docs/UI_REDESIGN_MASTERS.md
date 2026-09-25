# UI Redesign — Masters module (guide for the next modules)

Status: Masters complete on 2026-09-25 (72 pages). This is the record of
what the shared components gained during that pass and the rules every
redesigned page now follows, so Employees / Workforce / Payroll can reuse
the same kit instead of re-deriving it.

Product and data-model questions that surfaced along the way are **not**
here — they live in [PRODUCT_QUESTIONS.md](PRODUCT_QUESTIONS.md) and stay
open until a client/BA answer turns them into planned work.

## 1. What changed in the shared components

All paths under `src/components/` unless noted. Every addition below is
opt-in: a page that doesn't pass the new prop renders exactly as before.

### `ui/DataTable`
- `variant="card"` — the redesigned look: one card with a search + filters
  toolbar and numbered, centred pagination. `default` is the original.
- `filters` slot — extra controls rendered beside the search box.
- `Column.sortable`, plus `clientPaging` / `clientPageSize` /
  `statusFilterKey` — search, sort, Active/Inactive filter and paging done
  entirely in the browser. **Only correct when `data` is the full dataset**
  (Masters lists fit in one fetch; see §3 for why this doesn't carry over).
- `Column.numeric` / `numericValue` — right-aligned tabular numbers, muted
  when exactly 0. `Column.warn(row)` highlights a genuine exception cell.
- `Column.stickyWidth` — pin leading columns while the rest scrolls.
- `actionStyle="icon"` — pencil/trash icon buttons instead of Edit/Delete
  text links. `renderRowActions(row)` adds per-row actions before them.
- `zebra`, `emptyMessage`, `rowKey` (now actually read), and the
  `selectedKeys` / `onToggleRow` / `onToggleAll` trio for bulk selection.
- Empty and loading states are built in (`EmptyState`, skeleton rows).

### `ui/FormModal`
- `layout="two-column"` — short fields sit two-up, `textarea` and
  `repeater` span both columns; `size` defaults to `lg` in this layout.
  `Field.span: 'half' | 'full'` overrides per field. Default layout is
  still single-column so untouched callers are unchanged.
- `size="lg" | "drawer"` in addition to the original `md`.
- Focus lands on the first invalid field, in field-list order.
- `children` slot renders between the fields and the footer — used for
  anything the field kit can't express (JD Master's file picker, a
  duplicate-record warning with its own button).
- **Unsaved-changes guard** (2026-09-25): backdrop click, ×, Cancel and
  Escape all go through one `requestClose`. If any field differs from what
  the form opened with, a `ConfirmDialog` asks "Discard unsaved changes?"
  (Keep editing / Discard). Untouched forms close as before. Pass
  `dirty={…}` for state the modal can't see (a file input in `children`).
- Closes on a resolved `onSubmit`; anything that must keep the dialog
  open (a 409 duplicate warning) has to throw. JD Master's `DuplicateHold`
  — an `Error` with an empty message, which FormModal renders nothing for
  — is the precedent.

### `ui/Field` — field types
`text · number · email · password · date · select · checkbox · textarea ·
repeater · color · stepper`. Notes:
- `select` is `SearchableSelect` (typeahead; shows "Unknown (id N)" when a
  saved value no longer resolves instead of going blank).
- `repeater` — a sub-table of rows, columns defined with the same
  `FieldDef` shape via `repeaterConfig`. Value type is `RepeaterRow[]`.
- `stepper` — +/− number with `unit` label. `color` — swatch + hex input.
- `compute` (derived, read-only), `showIf` (conditional), `requiredIf`,
  `hidden` (submitted but never rendered), `defaultValue`, `helpText`.
- `file` is declared in the type union but **not rendered** by `Field` —
  put a file input in `FormModal`'s `children` (see JD Master's
  `FilePicker`).

### `layout/NavIcons` — `<Icon name="…">`
Backed by `lucide-react`; one `IconName` union, one `ICONS` map. Use it
for every glyph (`close`, `edit`, `delete`, `search`, `filter`, `export`,
`document`, `alert-circle`, `refresh`, `swap`, `tree`, `table`, arrows…).
No inline SVGs, no `×` characters. Add a name to the union + map rather
than importing lucide directly in a page (the one exception is
`OverlayModal`, which predates this).

### KPIs
- `ui/KPICard` + `ui/KPIGrid` — tone (`success/warning/danger/info/accent`),
  optional `icon`, `subtitle`, `trend`. Value animates via `AnimatedCountUp`.
- `SimpleMasterPage` / `SlabPage` take `kpis={(rows) => MasterKpi[]}` —
  cards computed client-side from the loaded rows. The generic
  "Total / Active" row was removed; a page shows KPIs only when it has a
  question worth answering (Departments: over/under sanctioned headcount;
  JD Master: with file / missing file).
- `useModuleStats(module)` + `/api/stats/[module]` still exist for counts
  that need the whole table, not just the loaded page.

### Page shell
- `ui/PageHeader` — `eyebrow` (module · group), `title`, one-line
  `description`, `actions` slot (use `ui/Button`, not hand-rolled
  `<button>`s).
- `masters/MasterGroupTabs` — tab strip mirroring one sidebar group, read
  straight from `layout/navigation.ts` (`moduleLabel` defaults to Masters;
  Workforce → Attendance already uses it with `moduleLabel="Workforce"`).
- `ui/SectionCard` — titled card with a `count` badge; `flush` for a
  full-bleed table.
- `ui/OverlayModal` — the shell for non-form dialogs (title, subtitle,
  close icon, sticky footer, `size`, `layer="nested"` to stack).
- `ui/ConfirmDialog` — every destructive or company-wide action (delete,
  Run Credit) confirms first.
- `ui/StatusBadge` with `statusTone()` helpers, `ui/Alert`, `ui/EmptyState`,
  `ui/Tabs`.

### Wrappers
- `SimpleMasterPage` — code/name/description/isActive masters (30 pages).
  `extraFields`, `detailFields`, `extraColumns`, `autoCode`,
  `transformPayload`, `queryParams`, `addDefaults`, `deleteDialog`.
- `SlabPage` — effective-dated rate/slab masters (11 pages, incl. PF/ESI).
- Both gate Add/Edit/Delete on `mastersGroup` (see `lib/rbac-masters.ts`):
  an HR Viewer sees the same page read-only.

### Tokens
Pages use the tools tokens directly: `--bg-card`, `--bg-subtle`,
`--bg-hover`, `--border-main`, `--text-primary`, `--text-secondary`,
`--text-muted`, `--primary`, `--primary-light`, `--color-{success|warning|
danger|info}` and their `-bg` / `-text` variants. The pre-redesign aliases
(`--surface`, `--foreground`, `--border`, `--accent`) still resolve but are
only there to carry old pages; don't write new code against them. Never
hard-code a hex colour — it breaks one of the two modes.

## 2. Rules for a new page

1. **Wrapper first.** If the record is code/name/active, it's a
   `SimpleMasterPage`; if it's effective-dated, a `SlabPage`. Hand-build a
   page only when neither fits (JD Master, Holidays, Reporting Structure).
2. **Shell order:** `MasterGroupTabs` → `PageHeader` → (KPI row) →
   `SectionCard` + `DataTable variant="card"` → modals. Nothing above the
   tabs, nothing beside the header except its `actions`.
3. **Field order convention:** Code, Name, FK/lookup selects, the record's
   own details, Active last. `layout="two-column"` for any form with more
   than ~5 fields.
4. **Every glyph is `<Icon>`**, every button is `ui/Button` or the
   `form-btn-save` / `form-btn-cancel` classes, every colour is a token.
5. **KPIs are opt-in** and must answer a real question; no Total/Active.
6. **Empty, loading and error states** come from the shared components —
   don't hand-roll a "Loading…" string.
7. **Document previews** stay a white page inside a themed frame with
   padding and a border. Never darken the iframe (transparent documents
   become unreadable). Show "Loading preview…" until `onLoad` and always
   offer "Open in new tab · Download" beneath — iframes don't report load
   failures reliably, so don't try to detect them.
8. **Migrating a form onto `FormModal`:** capture the request payload
   before and after (field names, order, and any file entry) without
   saving, and confirm any server-side warning path (e.g. duplicate check)
   still surfaces the same way. Commit the visual pass and the modal
   migration separately.
9. **Verify light and dark** after each commit (`data-mode="dark"` on
   `<html>`).
10. **Non-UI findings** go to `PRODUCT_QUESTIONS.md` under the page's
    heading, lettered in sequence, with a one-paragraph context and a
    direct "Ask:". Don't fix them in a UI pass.

## 3. What doesn't carry over to the next modules

Masters were small lists that fit in one fetch, so `clientPaging` +
`Column.sortable` were enough. Employees, Attendance and Payroll are
thousands of rows: `clientPaging` would sort/filter only the page in
memory and silently under-count. Proper sort/filter there means query
parameters the API routes don't accept today — a decision outside the
UI-only rule (allow limited API changes for `sort` / `filter` params, or
keep those tables search-only for now). Decide that before the first
Employees page, not per table.

## 4. History

Framework commits, in order: `bf3f412` shared master pattern (tokens,
DataTable/FormModal upgrades, repeater), `e3926e4` first wrapper
migrations, `fabbe80` HR Viewer read-only, `a941ea7` lucide icons +
client-side sort/search/filter, `63e0de9` two-column forms, `1f6798a`
opt-in KPIs, `795abf9` PageHeader + MasterGroupTabs everywhere,
`5f3f9a2` SearchableSelect unresolved-value fix, `0bb94a6` FormModal
unsaved-changes guard. Per-page passes are the `feat(masters): <Page> …`
commits between them; JD Master (`24a56d7`, `86e8b8e`) was the last.
