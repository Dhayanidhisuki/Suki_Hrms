# Bulk Upload Employees (`/employees/bulk-upload`) — critique and proposal

No code changes yet. Per `docs/UI_REDESIGN_MASTERS.md`. Screenshot (light)
taken during this review; the review/import table only appears after a
workbook is uploaded, so that part is critiqued from the source.

## What it is

A three-step page (576 lines, no shared UI components at all — `Link` is
the only import from outside the import library): a collapsible "How to
fill this in" guide with a 14-sheet reference table; **Step 1** download
the segment-wise Excel template (built client-side from the masters);
**Step 2** upload the filled file — parsed and validated entirely
client-side, nothing saved, producing a per-employee, per-sheet report;
**Step 3** review the report and **Import**, which writes each ready
employee through the same section APIs the profile page uses (POST
/basic, then Job Profile / CTC / Salary / KYC in parallel, then the
optional sheets), marking each row imported / partial / failed. "Download
Error File" rebuilds the template containing only the rows still needing
fixes.

**Action review:**
| Action | What happens | Confirmed? |
|---|---|---|
| Download Excel Template | Client-side workbook, nothing saved. | N/A |
| Upload | Parse + validate in the browser. **Nothing saved** — the page says so in its own guide. | N/A |
| Download Error File | Client-side workbook of blocked/failed/partial rows. | N/A |
| **Import N Employees** | Creates N employees (many POST/PUT calls each), not one transaction: a later sheet failing leaves the employee already created ("PARTIAL"). Irreversible from this UI. | **No.** One click. |

That last one is the gap: it's the highest-volume write in the module (N
employees at once, each with up to 14 child records) behind a single
click, with the review table as the only thing between the user and it.
The button label already carries the count ("Import 12 Employees"), which
helps, but a review table is easy to skim past. Same shape as Run Credit
and Record Separation.

## Already fine
- Every colour is a token (no hex); the status colours per row state
  (blocked/ready/running/imported/partial/failed) are a sensible map.
- The guide copy is genuinely good and mirrors the workbook's own "Read
  Me First" sheet — not proposing to touch a word of it.
- The client-side validate-then-report flow is the right shape; nothing in
  it is a UI concern.

## Problems, in priority order
1. **Import has no confirmation** (above).
2. **The Step 3 table is hand-rolled** — a plain `<table>` with no sticky
   header, no zebra, no sort, and status as coloured text rather than a
   badge; 5 phase columns of raw lowercase tokens (`ok`, `missing`,
   `error`, `pending`) with no visual weight, so "which employees are
   blocked and why" takes reading every cell. The Details column
   concatenates every error with `;` into one wrapped cell.
3. **The summary is a sentence in an `<h2>`**: "Step 3 — Review & import
   (12 employees found, 3 blocked, 9 ready, 6 imported, 1 partial, 2
   failed)". This is a KPI row wearing a heading's clothes.
4. **File input is a bare `<input type="file">`** — no drop zone, no
   selected-file name, no clear affordance; the other upload flows (JD
   Master) already have a `FilePicker` treatment.
5. **Shell:** hand-rolled header, hand-rolled buttons, `card` class
   instead of `SectionCard`, "Back to Employee Master" as a styled `<Link>`.
6. **No leave guard during import.** Once "Import" is running (many
   requests, could be a minute for a large file), navigating away or
   closing the tab silently abandons the batch mid-way — rows already
   written stay written, the rest don't. That's the one place on this
   page where losing state has real consequences.

## Proposal (UI only — the parser, validator, template builder, import
sequencing and every API call are untouched)

- **Confirm before Import:** `ConfirmDialog` — "Import N employees? This
  creates N employee records (M new, K updates) and writes their Job
  Profile, CTC, Salary and KYC. It can't be undone from here; a sheet
  that fails after Basic leaves that employee partially imported." Then
  `runImport()` exactly as today.
- **Leave guard while importing:** `beforeunload` armed only while
  `importing` is true (same mechanism as the wizard), so closing the tab
  mid-batch gets the browser's prompt. Not arming it on a parsed-but-not-
  imported file — that's reproducible by re-uploading.
- **Step 3 as a proper table:** `DataTable variant="card"` with the status
  as `StatusBadge` (tone per state), each phase cell as a compact badge
  (`ok` success / `missing`+`error` danger / `pending` neutral / `skipped`
  muted), Details rendered as a list instead of `;`-joined text, and
  Employee Code pinned (`stickyWidth`) since the table is 10 columns wide.
- **Summary as a KPI row** above the table: Found / Ready / Blocked, and
  after a run Imported / Partial / Failed — tone-coded, replacing the
  parenthetical sentence.
- **Upload as a drop zone:** the same `FilePicker` treatment JD Master
  uses (choose button, selected file name, accepted-types hint), with the
  existing parse-on-select behaviour.
- **Shell:** `PageHeader` (eyebrow "Employees · Profile", the existing
  description, "Back to Employee Master" and "Download Excel Template" as
  `Button`s), `SectionCard` per step, `Button` everywhere, `Alert` for the
  file-error / blank-code / missing-sheet notices. Keep the guide's
  collapsed-by-default behaviour and its copy verbatim.

**Verification plan:** the import can't be exercised without creating
employees, and I won't create test data — so, as with Confirmation, the
Step 3 table and the confirm dialog are verified by parsing a filled
template (upload is nothing-saved by design) and stopping at the dialog
without confirming. Payload comparison isn't applicable: the page has no
form payload of its own; the per-section API calls are made by code this
pass doesn't touch.

Lint: clean. `tsc` clean.
