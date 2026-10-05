# Announcement Module — Analysis & Development Report

**Date:** 2026-09-26 (updated post-merge)
**Repository:** `/Users/sukimacbook01/CascadeProjects/HRMS`
**Scope:** Announcement feature end-to-end — data model, APIs, HR admin UI, ESS read UI, notification fan-out, and the unread-announcement popup.

---

## 1. System Overview

The announcement module lets HR publish company circulars/policy updates and
lets employees read them on the ESS portal, with per-employee read receipts.
It is split into two halves:

| Side | Entry point | Audience |
|------|-------------|----------|
| Authoring | `/admin/announcements` | HR / platform admin |
| Consumption | `/ess/announcements`, ESS dashboard (panel + popup), notification bell | Employees |

### Data model (Prisma)

**`Announcement`** (`prisma/schema.prisma`)

| Field | Purpose |
|-------|---------|
| `title`, `body` | Content shown to employees |
| `category` | `POLICY` / `CIRCULAR` / `GENERAL` (colored chip on the list) |
| `priority` | `NORMAL` / `IMPORTANT` — IMPORTANT pins above NORMAL in employee lists |
| `status` | `DRAFT` → `PUBLISHED` → `ARCHIVED` lifecycle |
| `publishedAt` | Set on publish; used for ordering (newest first) |
| `expiresAt` | Optional — past expiry the item drops off ESS but stays in HR archive |
| `audienceScopeType` | `null` = company-wide; otherwise `DEPARTMENT` / `SUB_DEPARTMENT` / `DESIGNATION` / `EMPLOYEE_TYPE` / `UNIT` |
| `audienceScopeValues` | Comma list of the target master's `code` values |
| `createdByUserId` / `publishedByUserId` | Audit trail |
| `deletedAt` | Soft delete |

**`AnnouncementRead`** — per-employee receipt: `announcementId + employeeId`
(unique together), `readAt` timestamp. Powers the "who has actually read the
policy update" view for HR.

### API surface

| Route | Method | Purpose |
|-------|--------|---------|
| `/api/platform/announcement` | GET, POST | List + create draft (HR, `platform.announcement.admin` permission) |
| `/api/platform/announcement/[id]` | GET, PUT, DELETE | Read / edit draft / archive |
| `/api/platform/announcement/[id]/publish` | POST | DRAFT → PUBLISHED + fans out `ANNOUNCEMENT_PUBLISHED` notification to the audience |
| `/api/platform/announcement/[id]/clone` | POST | Copy an item back into DRAFT (title prefixed "Copy of ") |
| `/api/workforce/my-announcements` | GET | Employee's published announcements with own `readAt`, `unreadCount`, `canMarkRead` |
| `/api/workforce/my-announcements/[id]/read` | POST | Upsert read receipt (idempotent via unique index) |

### Employee consumption surfaces

1. **`/ess/announcements`** — full list, expandable rows; opening an unread
   row posts the receipt; supports deep-link `?id=` from the bell.
2. **ESS dashboard panel** — top 5 announcements + "N unread" badge.
3. **ESS dashboard popup** — interruptive card for unread items (see §3).
4. **NotificationDropdown (bell)** — `ANNOUNCEMENT_PUBLISHED` notification
   deep-links into `/ess/announcements?id=N`.

---

## 2. Gap Addressed

Everything above was **pull-based**: the employee had to visit the
announcements page or click the bell. Nothing actively surfaced an unread
item on login. The popup closes that gap — the ESS dashboard is the
employee's landing page, so an unread announcement now greets them on entry.

---

## 3. Popup: `src/components/ess/AnnouncementPopup.tsx`

Mounted at the top of `src/app/ess/dashboard/page.tsx` (not the global
AppShell — admin pages stay clean, and the dashboard is the first ESS stop).

### Behaviour

- **Fetch on mount**: `GET /api/workforce/my-announcements`; keeps only rows
  where `readAt === null`. If `canMarkRead === false` (login with no linked
  Employee — e.g. pure HR/admin), the popup never renders.
- **Queue**: unread items shown one card at a time; a small "x of N" counter
  appears when more than one is pending. Button label is `Next` until the
  last item, then `Confirm`.
- **Confirm**: `POST /api/workforce/my-announcements/[id]/read` — posts the
  read receipt (idempotent server-side) then advances the queue.
- **Fail-safe**: any fetch error silently skips the popup — `!res.ok` →
  early return, exception → empty catch, `canMarkRead === false` → no queue.
  The announcements page remains the fallback. Verified by code inspection;
  live forced-error curl test deferred.

### Overlay (final, after Phase-2 fix)

```jsx
<div
  className="fixed inset-0 z-[80] flex items-center justify-center p-4 backdrop-blur-sm"
  style={{ background: "rgba(120, 72, 10, 0.42)" }}
  role="dialog" aria-modal="true" ...>
```

- 42% warm-brown tint + `backdrop-blur-sm` — the dashboard stays dimly
  visible behind the card instead of being hidden by an opaque gradient.
- The card itself is fully opaque, centered, unchanged (`rounded-[28px]`
  white card, pop-in animation, inline SVG scroll illustration, pill button
  with orange gradient).

### z-index audit (verified against every overlay in the codebase)

| Layer | z-index |
|-------|---------|
| Topbar / sidebar / dropdowns | 30–50 |
| OverlayModal (base / nested) | 60 / 70 |
| **AnnouncementPopup** | **80** |
| Toasts | 100 |
| SearchSelect portal | 1000 |
| PageLoader | 9999 |
| ConfirmProvider | 10000 |

z-80 sits deliberately above app modals but below system chrome — toasts,
page loader and ConfirmProvider still outrank it. No clash.

---

## 4. Development History (2026-09-26)

| Step | Detail |
|------|--------|
| Popup created | `AnnouncementPopup.tsx` + dashboard mount |
| Phase-1 audit | overlay JSX documented; z-index inventory; seed-data provenance traced |
| Phase-2 fix | opaque orange gradient → `rgba(120,72,10,0.42)` + `backdrop-blur-sm` |
| Phase-3 cleanup | seed script copy → realistic "Diwali Holiday Schedule" text; DB row id 10 updated to match |
| Merge | local commits merged with origin's ESS/comp-off/attendance work (8 conflicts resolved); popup untouched by merge |
| Pushed | `21fb0e9` on GitLab (`origin`) + GitHub (`github`) |

### Bug fixed during verification

- **`demoemployee@gmail.com` (user 276) had no Employee record** — every
  `/api/workforce/my-*` route resolved `ownEmployeeId = null`, so ESS showed
  placeholders and the popup correctly stayed hidden (`canMarkRead: false`).
  Fixed by creating `ADMIN-EMP` employee + JobInfo, linked to user 276.

### Test fixtures

| Item | Detail |
|------|--------|
| `scripts/seed-test-announcement.mjs` | Dev-only manual script (not referenced by package.json / prisma seeds / migrations); seeds one PUBLISHED announcement |
| `scripts/check-*.mjs`, `create-admin-employee.mjs` | Diagnostic helpers |
| Live junk rows (id 7 "sdfgh", id 9 "Copy of sdfgh", drafts 8/11) | Manual admin-UI testing — left untouched |

---

## 5. Verification

| Check | Result |
|-------|--------|
| `npx tsc --noEmit` (post-merge) | Clean |
| Popup appears for unread announcement | Pending manual browser check |
| Confirm posts read receipt | Reuses existing idempotent `POST .../read` |
| Read item does not re-show | Filtered client-side by `readAt === null` |
| Multiple unreads queue | "x of N" counter + Next/Confirm |
| HR/admin login without Employee | Skipped via `canMarkRead` |
| Overlay dims dashboard (Phase-2) | `rgba` tint + `backdrop-blur-sm` |

## 6. How to Test Manually

1. Log in as `demoemployee@gmail.com` → `http://localhost:3000/ess/dashboard`
2. Popup shows the first unread item (dashboard dimmed/blurred behind)
3. Click **Next/Confirm** through the queue → receipts post → card closes
4. Hard-refresh — popup does **not** reappear (already read)
5. Re-test: publish a new announcement from `/admin/announcements`, or delete
   the `AnnouncementRead` rows for the employee

## 7. Known Limitations / Open Decisions

- Popup triggers on the ESS dashboard only — employees landing elsewhere
  (direct link to `/ess/payslip`) won't see it until they open the
  dashboard. ESS-layout-level mounting is a product decision.
- No "dismiss without reading" — by design, Confirm = read receipt.
- The illustration is a fixed inline SVG; brand artwork can replace it.
- IMPORTANT announcements already sort first in the queue (API ordering).
- Live browser screenshot + forced-error runtime test still pending.
