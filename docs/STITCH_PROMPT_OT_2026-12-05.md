# Google Stitch prompts — Overtime masters (OT Plans + OT Incentive Slabs)

For Masters → Time & Attendance → **Overtime**, which has two tabs: **OT Plans** and
**OT Incentive Slabs**. Built from what the pages and payroll already do
(src/app/masters/ot-plans/page.tsx, src/app/masters/ot-incentive-slabs/page.tsx,
src/lib/payroll/otCalculation.ts, OTPlan in prisma/schema.prisma) and the app's design
tokens (src/styles/themes.css, blue theme). Same format as
docs/STITCH_PROMPT_LEARNING_2026-11-29.md.

## How to use

1. Open a new Stitch project. Choose **Web**.
2. Paste **Prompt 0** first. It sets the app, the style and makes the first screen.
3. Paste the other prompts one at a time **in the same project**, so Stitch keeps the style.
4. If Stitch drifts from the style, paste the **Style block** again in front of the screen prompt.

How OT works in the app (every prompt must agree with this):

- An **OT plan** says when extra time after the shift end counts as OT and how it is paid.
  - OT qualifies only when at least N minutes are worked past shift end (e.g. 30 min). Below that,
    nothing counts; once passed, OT is counted from the shift end itself (not from minute N).
  - Rounding: none, 15, 30 or 60 min. It cuts back to the last full mark **on the clock**,
    not N minutes after shift end. Shift ends 5:30 pm, out 6:54 pm, 60 → 30 min OT (5:30–6:00).
  - Limits per day / week / month in hours. Blank = no limit.
  - One hour's pay comes from a basis: Gross, Basic, Basic + DA, Basic + DA + HRA
    (÷ working days ÷ 8), or Fixed rate (the employee's own OT rate per hour).
  - OT pay = hours × hour's pay × rate (e.g. 1.5×) × day factor
    (working day 1×, weekly off 1.5×, holiday 2× by default). So 1.5 × 2 = 3× on a holiday.
  - Work on a weekly off / holiday is settled as OT in salary, a comp-off day, or employee chooses.
  - The OT amount goes to one pay component on the payslip (e.g. "OT Pay").
- **OT incentive slabs** are monthly bands of OT hours (counted after the caps).
  The month's hours fall in one band. That band either pays a **flat bonus** (₹) or
  multiplies the month's OT pay (e.g. 1.25×). A flat bonus, when set, replaces the multiplier.
  Min is inclusive, max is exclusive, blank max = no top. Each slab has Effective from / to;
  only slabs with no end date are in force.

Sample data used everywhere (keep it consistent):

- Plant: Plant 1 – Hosur. Shifts: General 9:00–17:30, Shift A 6:00–14:00, Shift B 14:00–22:00.
- OT plans:
  - **OTP001 Standard OT 1.5×** — after 30 min, round 30 min, Gross, 1.5×, factors 1 / 1.5 / 2,
    max 4 h/day, 12 h/week, 50 h/month, weekly-off as OT in salary, pay component "OT Pay". Active.
  - **OTP002 Double OT Sundays** — after 0 min, round 60 min, Basic + DA, 2×, factors 1 / 2 / 2.5,
    no day cap, 60 h/month, employee chooses. Active.
  - **OTP003 Staff Comp-off** — after 60 min, no rounding, Basic, 1×, weekly-off as comp-off. Inactive.
- Incentive slabs (in force from 1 Apr 2026):
  - OTS001 **0–25 h** · 1× (normal OT pay)
  - OTS002 **25–50 h** · 1.25×
  - OTS003 **50–75 h** · ₹1,500 flat bonus
  - OTS004 **75 h +** · ₹3,000 flat bonus
  - Old slab, ended 31 Mar 2026: OTS000 **0–40 h** · 1.1×.
- Employee for examples: Ravi Kumar (EMP1021), CNC Operator, gross ₹26,000, 26 working days
  → hour's pay ₹125.

---

## Style block (paste in front of any screen prompt if needed)

```text
Style: clean modern enterprise SaaS, light theme. Font Poppins. Page background #F8FAFC, cards white #FFFFFF with 1px border #E2E8F0, 12–16px rounded corners, soft shadow. Primary #2090FF (hover #0077E6, light tint #E6F3FF). Text #0F172A, secondary #334155, muted #64748B. Status colours: success #10B981 (bg #ECFDF5), warning #F59E0B (bg #FFFBEB), danger #EF4444 (bg #FEF2F2), info #3B82F6 (bg #EFF6FF). Left sidebar solid black #000000 with grey labels (#94A3B8) grouped under small uppercase headings (EMPLOYEE & JOB, TIME & ATTENDANCE, PAYROLL, STATUTORY & TAX); active item "Overtime" white text on a solid blue #2090FF pill. White rounded top bar with global search "Search or ask…", Tutorial toggle, theme dots, date-time, chat, bell with red badge, user "Mangalaraj S · Company Admin". Under the top bar: a small "← Back" button, then underline tabs "OT Plans | OT Incentive Slabs". Page header: title, one muted line, a "Cards | Table" segmented switch and a primary button on the right. Inputs 40px tall, 8px radius, label above, unit shown as a grey suffix inside the input (min, hours, ×, ₹), small ⓘ info icon for non-obvious fields. Choice groups as pill buttons (one selected = blue tint + blue border). Status as soft rounded pills. 8px spacing grid, plenty of white space.
```

---

## Prompt 0 — app context + first screen (OT Plans, plan open in the editor)

```text
Design a web app screen for "Suki HRMS", an HR system for a manufacturing company (machine shop, assembly lines). This is Masters → Time & Attendance → Overtime. An OT plan says when extra time after the shift end counts as OT and how it is paid; payroll uses it every month.

Style: clean modern enterprise SaaS, light theme. Font Poppins. Page background #F8FAFC, white cards with 1px border #E2E8F0, 12–16px radius, soft shadow. Primary #2090FF. Text #0F172A, muted #64748B. Success #10B981, warning #F59E0B, danger #EF4444. Solid black left sidebar with grouped grey items, active "Overtime" on a blue pill. White rounded top bar with search, bell, user avatar. Inputs with label above and grey unit suffix inside. 8px grid.

Screen: tabs "OT Plans | OT Incentive Slabs" (OT Plans active). Title "OT Plans", line "When extra hours count as OT, and how they are paid." Right: segmented "Cards | Table" (Cards active) and primary "+ Add OT Plan".

Layout: two columns.
LEFT (240px card): search box, status pills "All | Active | Inactive", then a list of plans — each row: code chip (OTP001), name, a muted line "1.5× of gross"; selected row has a blue left bar and blue tint. Inactive rows greyed with an "Inactive" pill. Dashed button at the bottom "+ Add OT plan".
Rows: OTP001 Standard OT 1.5× (selected), OTP002 Double OT Sundays "2× of basic + DA", OTP003 Staff Comp-off "1× of basic" (inactive).

MIDDLE (editor card for OTP001):
- Head row: code chip "OTP001", big inline name input "Standard OT 1.5×", "Active" tick switch on the right.
- A 3-step strip under the head, numbered circles joined by a line: 1 When OT counts (current, blue), 2 How it is paid, 3 Week-off & holiday. Each step is clickable.
- Step 1 content, section title "When do extra hours become OT?" with muted "Counted after the shift ends.":
  - "OT qualifies after" input 30 with suffix "min past shift end", helper "Less extra time than this is not OT. Once passed, OT counts from the shift end."
  - "Round OT down to" as pills: No rounding | 15 min | 30 min (selected) | 60 min, helper "Cut back to the last full mark on the clock."
  - A small timeline illustration: a horizontal bar from 5:30 pm (shift end) to 6:54 pm (punch out), a small flag at 6:00 pm "30 min passed — OT qualifies", tick marks every 30 min, the paid part in blue from 5:30 to 6:30 pm, the last 24 min hatched grey "cut off by rounding", label "Paid OT: 1 h 00 min (5:30–6:30)".
  - Inner bordered box "Limits" with muted "blank = no limit": three inputs Per day 4 "hours", Per week 12 "hours", Per month 50 "hours".
- Footer: secondary "Back" (disabled on step 1), primary "Next: How it is paid", text button "Delete plan" in red on the left, "Save OT plan" primary on the far right.

RIGHT (280px, sticky) card "In plain words" with a small speech icon, bullet sentences that update live:
• OT counts once 30 min past the shift end is worked, from the shift end, cut back to the last full 30 min on the clock.
• Paid at 1.5 × one hour's pay (Gross).
• Then × 1 on a working day, × 1.5 on a weekly off, × 2 on a holiday.
• At most 4 h a day, 12 h a week, 50 h a month.
• Weekly-off / holiday OT is paid in salary.
• Shows on the payslip as OT Pay.
Under it a second small card "Try it": Ravi Kumar · EMP1021, hour's pay ₹125; inputs "Out at" 6:54 pm and day type pills Working day | Weekly off | Holiday; result "1 h OT × ₹125 × 1.5 = ₹187.50".
```

---

## OT Plans tab

### P1 — Step 2 "How it is paid"

```text
Same design system, same page and same OTP001 plan, editor on step 2 (step strip: 1 done with a tick, 2 current, 3 upcoming).
Section title "How is one OT hour paid?", muted "One hour's pay × the rate below."
- Label "Hour's pay is worked out from" then 5 large pill cards in a row, each with a small formula under the name: Gross (selected) "gross ÷ working days ÷ 8", Basic "basic ÷ days ÷ 8", Basic + DA, Basic + DA + HRA, Fixed rate "employee's own OT rate / hour".
- Two-column inputs: "Rate" 1.5 with suffix "× hour's pay" and quick chips 1× 1.5× 2× under it; "Paid in salary as" dropdown "OT Pay" with ⓘ "The pay component the OT amount goes to on the payslip".
- "Code" read-only grey input OTP001 "Generated automatically"; "Description" textarea full width "Standard OT for operators and supervisors".
- A soft blue info strip: "Ravi Kumar: ₹26,000 gross ÷ 26 days ÷ 8 = ₹125 an hour → OT hour ₹187.50".
Right column "In plain words" same as before, the line "Paid at 1.5 × one hour's pay (Gross)." highlighted briefly as the one just changed.
```

### P2 — Step 3 "Week-off & holiday"

```text
Same design system, same plan, editor on step 3 (steps 1 and 2 ticked).
Section title "Extra for week-offs and holidays", muted "The rate is multiplied again by the day's factor."
- Three equal cards side by side, each with a small icon, a factor input with "×" suffix and the total underneath in bold:
  Working day (briefcase icon) 1 → "1.5× in all"; Weekly off (sun icon, "e.g. Sunday") 1.5 → "2.25× in all"; Holiday (flag icon) 2 → "3× in all".
- Bordered box "Work on a weekly off or holiday is settled as" with three pill choices: OT in salary (selected) | A leave day instead | Employee chooses. Under the selected one a muted note: "Paid with the month's salary."
  Show a small inline variant where "A leave day instead" is picked and the note reads "Credited as comp-off; no OT pay for those days."
Footer: "Back", and primary "Save OT plan" (enabled, blue). A small grey "Unsaved changes" dot near the save button.
```

### P3 — New plan (empty editor) and first-use empty state

```text
Same design system. Two states side by side.
State 1 — no plans yet: the left list card shows "None yet." and a dashed "+ Add OT plan"; the main area is a friendly empty card with a clock-plus illustration, title "Set up your first OT plan", text "Say when extra time after the shift counts as OT and how it is paid. Payroll uses it every month.", primary button "+ Add OT plan", and three starter chips "Start from 1.5× standard", "Start from 2× Sundays", "Start blank".
State 2 — adding: left list has a highlighted row "New · Unsaved"; editor head shows code chip "New", empty name input with placeholder "e.g. Overtime 1.5x" and a red helper "Give the plan a name", the 3-step strip on step 1 with default values (OT qualifies after 0 min, No rounding, limits empty with "No limit" placeholders). Right "In plain words" reads "OT counts from the shift end, minute by minute. Rate not set yet. No daily, weekly or monthly limit." Footer primary "Create OT plan".
```

### P4 — Table view

```text
Same design system. OT Plans with the "Cards | Table" switch on Table.
Status pills above: All | Active | Inactive. One table card with search box, sortable headers, zebra rows, pencil/trash icon actions, numbered centred pagination with rows-per-page.
Columns: Code, Name, Rate (1.5×), Basis (Gross), After (30 min), Rounding (30 min / None), Max h/day (4 / No cap), Week-off (OT in salary / Comp-off / Choice), Pay component (OT Pay), Status pill.
Rows: the three sample plans. Below, a two-column modal "Edit OT Plan" shown open over a dimmed table with the same fields grouped under small headings "When OT counts", "How it is paid", "Week-off & holiday", Cancel / Update buttons.
```

---

## OT Incentive Slabs tab

### S1 — Slabs page (current bands + plain words + all slabs)

```text
Same design system, same app shell. Tabs "OT Plans | OT Incentive Slabs" (OT Incentive Slabs active). Title "OT Incentive Slabs", line "Extra pay for a month's OT hours, by band." Right: primary "+ Add slab".

Row 1, two cards:
LEFT (wide) card "Current slabs" with a green pill on the right "In force · from 1 Apr 2026".
- A horizontal band bar 0 → 75+ hours split into 4 coloured segments sized by width of the band: 0–25 h "1×" (light grey), 25–50 h "1.25×" (light blue), 50–75 h "₹1,500 flat" (green), 75 h+ "₹3,000 flat" (deeper green, open-ended arrow). Hour ticks under the bar at 0, 25, 50, 75.
- A marker pin on the bar at 42 h labelled "Ravi Kumar, Oct: 42 h → 1.25× of OT pay".
- Muted note: "A month's OT hours (after the plan's limits) decide the slab. A flat bonus, when set, is paid instead of the multiplier."
RIGHT card "In plain words":
• 0 to under 25 OT hours a month: normal OT pay (1×).
• 25 to under 50 OT hours a month: 1.25 × OT pay.
• 50 to under 75 OT hours a month: ₹1,500 flat bonus.
• 75 OT hours or more a month: ₹3,000 flat bonus.

Row 2: card "All slabs" — toolbar with search and a toggle "In force | All (incl. ended)". Table columns: Code, Name, Hours (25–50 h), Pays (pill: "1.25×" blue or "₹1,500 flat" green), Effective from, Effective to ("—" for open), Status pill (In force green / Ended grey / Inactive), pencil/trash icons. Rows OTS001–OTS004 in force, and OTS000 "0–40 h · 1.1×" ended 31 Mar 2026 greyed.
A soft amber warning strip above the table only if there is a gap or overlap between bands, e.g. "Gap: nothing covers 50–55 h" (show it in a small inset variant).
```

### S2 — Add / edit slab (right drawer)

```text
Same design system. The slabs page dimmed with a right-side drawer (460px) "Add slab", close ×.
- Code input with placeholder "Auto (OTS005)" and helper "Leave blank to number it automatically"; on edit it is read-only.
- "Slab name" input, placeholder "e.g. 25–50 hours".
- Section "OT hours in the month": two inputs side by side "From" 25 "hours" (helper "included") and "Up to" 50 "hours" (helper "not included · blank = no top"). A mini band bar under them showing where the new band sits among the existing ones, overlapping parts in red with "Overlaps OTS002 (25–50 h)".
- Section "Pays" with two big radio cards: "Multiply OT pay" (input 1.25 with "×" suffix, helper "1.25 = 25% extra on the month's OT pay") and "Flat bonus" (input ₹ 1,500, helper "A fixed amount for the month; replaces the multiplier"). Selecting one greys the other.
- Section "Effective": "From" date 1 Apr 2026, "To" date empty with helper "Leave blank while in force".
- "Active" switch.
- Live preview box at the bottom: "Ravi Kumar with 42 OT hours and ₹7,875 OT pay → this slab → ₹9,843.75" (or "→ ₹1,500 bonus" when flat is picked).
- Footer: Cancel, primary "Create slab" (or "Save slab" on edit).
```

### S3 — Empty state and "replace all slabs from a date"

```text
Same design system. Two states.
State 1 — no slab in force: "Current slabs" card shows an empty band bar outline with text "No slab is in force today. OT is paid at the plan's rate only." and primary "+ Add slab"; the plain-words card says "No slab is in force today."
State 2 — a small modal "Start new slabs from a date": date picker "From 1 Apr 2027", a note "Today's 4 slabs will end on 31 Mar 2027 and stay in history", an editable mini table of the new bands (From h, Up to h, Pays) pre-filled from today's slabs with an "+ Add band" row, buttons Cancel / "Save new slabs".
```

---

## Optional — one-shot overview prompt

Use this only if you want Stitch to sketch both tabs at once (less detail per screen):

```text
Design 4 web screens for the Overtime masters of "Suki HRMS", an HR system for a manufacturing plant. Page has two tabs: OT Plans | OT Incentive Slabs. Screen 1: OT Plans — left list of plans (code chip, name, "1.5× of gross"), middle editor with a 3-step strip (When OT counts → How it is paid → Week-off & holiday): OT qualifies after 30 min past shift end (then counted from shift end), round down to 15/30/60 min on the clock with a small timeline, limits per day/week/month in hours, pay basis pills (Gross, Basic, Basic+DA, Basic+DA+HRA, Fixed), rate 1.5×, pay component "OT Pay", day factors working 1× / weekly off 1.5× / holiday 2×, settle as OT in salary / comp-off / employee chooses; right "In plain words" card and a "Try it" calculator. Screen 2: OT Plans table view. Screen 3: OT Incentive Slabs — "Current slabs" band bar 0–25 h 1×, 25–50 h 1.25×, 50–75 h ₹1,500 flat, 75 h+ ₹3,000 flat, in force from 1 Apr 2026, plain-words card, "All slabs" table with effective dates and ended slabs greyed. Screen 4: Add slab drawer (hours from/up to, multiply OT pay or flat bonus, effective from/to, overlap warning, live preview). Style: light enterprise SaaS, Poppins, background #F8FAFC, white cards with #E2E8F0 border and 12px radius, primary #2090FF, black left sidebar with "Overtime" active on a blue pill, success #10B981, warning #F59E0B, danger #EF4444, soft status pills.
```
