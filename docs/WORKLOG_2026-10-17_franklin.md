# Worklog — 17 Oct 2026 (Franklin / HRMS session)

All work on `local-dhaya-main`. Pushed to GitLab `main` at `3fc13f94` (11 commits; worklogs left out). Upstream merged in twice (`54162da3`: benefit requests, offer-letter PDFs, stage-driven pipeline, punch-derived day status; `557d5efd`: project assignments). `docs/WORKLOG_2026-10-17.md` is the teammate's log for their navigation / project-assignment work.

## Attendance
- **Overview day pencil → edit** (`6f0665d1`): the ✎ on a day in Attendance Overview (individual view) opens Daily Attendance for that date, filtered to that employee, with their edit form already open. Frozen months keep the lock.

## Masters
- **Site Master** (`83a9a119`): Name is typed freely on Add (was a dropdown of Branch / Unit names) — a site can be any client.
- **Cost Centres** (`409c4129`): name field labelled "Cost Centre Name" (form, column, CSV).
- **Categories / Sub Categories** (`3b7b35d8` → `d2f770f7`): first built under Category, then — per Suresh — made an **independent master**: Masters › Employee Categories has two tabs, *Categories* and *Sub Categories* (SUB001… codes, description, status, search, export). The employee form's **Subcategory** is a dropdown of the whole Sub Category master (older free-typed values stay selectable as "(not in master)"). `JobInfo.subCategory` still stores the name — employee APIs and records unchanged. Migrations `20261017120000_sub_category`, `…130000_sub_category_code`, `…140000_sub_category_unlink`.
- **Eye toggle** (`93117f52`): opt-in `quickToggleActive` on `SimpleMasterPage` — an eye icon in Actions flips Active / Inactive in one click; on for Categories and Sub Categories.
- **OT Plans** (`fc7dd93c`): code generated (OTP001…), hidden on Add / read-only on Edit; Max OT Hours/Day accepts decimals (column INT → FLOAT, migration `…150000_ot_plan_max_hours_decimal`).

## Decimals everywhere (`93cd9cdd`)
Suresh's Attendance Policy save failed on 4.5 h. Value-type columns moved INT → FLOAT (migration `…160000_decimal_value_columns`, defaults dropped / re-added around the type change): Attendance Policy half-day min / max and full-day hours; OT Plan weekly / monthly caps; Comp-Off qualifying hours; Leave Encashment max days; Trainer experience; learning pass marks / scores / policy thresholds. Matching Zod rules lost `.int()`. Shared number input defaults to `step="any"`; 77 raw `<input type="number">` across 53 files got `step="any"`. Minutes, months, ids, 1–5 ratings, headcounts stay whole.

## Chat (`fad6129f`) — ESS › Chat
Plan approved by Suresh (ESS location; creators = reporting managers + HR + Admin; any employee may be added; images + PDF ≤ 5 MB; groups **and** one-to-one; keep forever).
- Tables `ChatGroup` / `ChatGroupMember` / `ChatMessage` (migration `…170000_chat`); members are logins; HR / Admin are implicit members of every GROUP (`src/lib/chat.ts`), direct chats stay private to the two people; every read / post / attachment is checked server-side.
- Routes `/api/chat/*` (me, people, groups, groups/[id], members, messages, messages/[id], direct, unread) behind the proxy; attachments under `uploads/chat/<groupId>/` served to members only.
- UI `src/components/chat/*`: list + conversation (one pane on phones), new group (with "Add my team"), new message, group info (members, add / remove, rename, archive, leave), edit own message within 5 min, delete, "seen by N", day separators, load earlier, unread badges in the list and on the sidebar item, bell notification when a message lands while a member was caught up. Polling: open chat 4 s, list 10 s.
- **Not yet browser-tested** — the pane was signed out all afternoon.

## Housekeeping
- Found and killed an orphaned `next dev` (PID 8116, since 18:01) holding port 3000 — the browser had been on stale code since then.
- `prisma/migrations/20261017180000_benefit_rate_all_types/` appeared in the tree at 17:56 (not written here, no schema change, not applied); committed as found (`fba2aef0`) per "commit all" and pushed — teammate to confirm.
- Shared DB today: applied sub_category ×3, ot_plan_max_hours_decimal, decimal_value_columns, chat; upstream's benefit_request and project_assignment were already applied by the teammate (verified indexes / FKs).

## Pending verification (needs a signed-in pane)
Chat end to end; Sub Categories tab + eye toggle; employee Subcategory dropdown; Add Site name; Cost Centre label; OT Plan code / decimal cap; Attendance Policy 4.5 save; overview pencil → daily edit.

## Noted, not fixed
- Pre-existing `react-hooks/set-state-in-effect` lint errors in `SimpleMasterPage`, the profile page, ot-plans page (counts unchanged by today's edits).
- Testing-report leftovers: OT Process / Form 25B / duplicate Professional Tax stubs, Headcount Report pinned columns, "ASI Return" spelling.
