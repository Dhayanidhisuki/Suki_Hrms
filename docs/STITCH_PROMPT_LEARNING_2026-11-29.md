# Google Stitch prompts — Learning module (manufacturing)

Built from what Suki HRMS Learning already does (docs/LEARNING_MASTERS_2026-11-28.md,
docs/LEARNING_ONLINE_COURSES_PHASES_2026-11-27.md) and the app's design tokens
(src/styles/themes.css, blue theme).

## How to use

1. Open a new Stitch project. Choose **Web** for HR / Masters / Approvals screens.
2. Paste **Prompt 0** first. It sets the app, the style and makes the first screen.
3. Then paste the screen prompts one at a time **in the same project**, so Stitch keeps the style.
4. For the employee screens (E1–E6) switch to **Mobile** (operators use phones on the shop floor).
5. If Stitch drifts from the style, paste the **Style block** again in front of the screen prompt.

Sample data used everywhere (keep it consistent):

- Plant: Plant 1 – Hosur. Departments: Machining, Fabrication, Assembly, Quality, Stores, Maintenance.
- Designations: Operator, Senior Operator, Welder, Line Supervisor, QC Inspector.
- Skill levels: **L1 Learner** (grey), **L2 Works under supervision** (amber), **L3 Independent** (green), **L4 Can train others** (blue).
- Skills: CNC Turning, MIG Welding, Forklift Operation, Press Operation, Quality Inspection (Vernier / Micrometer), Lockout-Tagout (LOTO), Fire Safety, 5S & Housekeeping.
- Employees: Ravi Kumar (EMP1021), Priya S (EMP1034), Arun M (EMP1042), Lakshmi R (EMP1057), Karthik V (EMP1063), Meena D (EMP1078).

---

## Style block (paste in front of any screen prompt if needed)

```text
Style: clean modern enterprise SaaS, light theme. Font Poppins. Page background #F8FAFC, cards white #FFFFFF with 1px border #E2E8F0, 12px rounded corners, soft shadow. Primary #2090FF (hover #0077E6, light tint #E6F3FF). Text #0F172A, secondary #334155, muted #64748B. Status colours: success #10B981 (bg #ECFDF5), warning #F59E0B (bg #FFFBEB), danger #EF4444 (bg #FEF2F2), info #3B82F6 (bg #EFF6FF). Left sidebar solid black #000000 with grey icons/labels (#94A3B8), active item white on a blue tint. White top bar with global search, company switcher, bell, user avatar. Page header: title, one muted "How this works" line, primary button on the right, tabs under the header for grouped pages. Tables: one card with search box + filter dropdowns in a toolbar, sortable headers, zebra rows, pencil/trash icon actions, numbered centred pagination. KPI row of 4 small stat cards above lists. Forms in a two-column modal or right-side drawer, small ⓘ info icon next to non-obvious fields. Status shown as soft rounded pills. Plenty of white space, 8px spacing grid.
```

---

## Prompt 0 — app context + first screen (Skill Matrix grid)

```text
Design a web app screen for "Suki HRMS", an HR system for a manufacturing company (machine shop, fabrication, assembly lines). This is the Learning & Development module. It runs on one cycle: SKILL MATRIX → find the GAP → assign TRAINING (online course or classroom) → TEST SCORE → new SKILL LEVEL → gap closed. Everything (levels, skills, score bands, who can assign) is set in masters by HR.

Style: clean modern enterprise SaaS, light theme. Font Poppins. Page background #F8FAFC, cards white with 1px border #E2E8F0, 12px radius, soft shadow. Primary #2090FF. Text #0F172A, muted #64748B. Success #10B981, warning #F59E0B, danger #EF4444, info #3B82F6. Solid black left sidebar (#000000) with grey icons; active item white on a blue tint. White top bar with search, company switcher, bell, avatar. 8px spacing grid.

Screen: "Skill Matrix" (Learning → Skill Matrix, tabs "Grid" | "Gap list", Grid active). Header line: "Click a cell to rate the level or assign training for that gap." Buttons: "Export Excel".
- KPI row (4 cards): Requirements met 72%, Open gaps 38, Training under way 14, Only one person qualified 5 (warning colour, means single-point risk).
- Filter toolbar: search employee, Department, Designation, Grade, Location, toggle "Skills | Competencies", checkbox "Only gaps".
- Big grid: rows = employees (code, name, designation, department, small avatar), sticky first column. Columns = skills grouped by category headers (Machining: CNC Turning, Press Operation; Fabrication: MIG Welding; Logistics: Forklift Operation; Quality: Quality Inspection; Safety: LOTO, Fire Safety, 5S). Each cell shows "current / required" like "2 / 3" as a rounded chip: green = met, amber = 1 level short, red = 2+ levels short, light grey hatched = "Not needed for this job". Small blue dot in the cell corner = training under way; small clock icon = waiting for practical sign-off; red outline + "expired" = level validity lapsed.
- Legend bar under the grid explaining colours and icons.
Use the sample employees Ravi Kumar, Priya S, Arun M, Lakshmi R, Karthik V, Meena D with realistic mixed values.
```

---

## HR screens (Web)

### H1 — Skill cell drawer (rate level / assign training)

```text
Same design system. Show the Skill Matrix grid dimmed in the background with a right-side drawer (480px) open for one cell.
Drawer header: avatar + "Arun M · EMP1042 · Welder, Fabrication", skill "MIG Welding", close ×.
Section 1 "Level": two big level badges side by side — Current L2 Works under supervision (amber) → Required L3 Independent (green); a 4-step level scale bar L1–L4 with current filled and required ringed; "Valid until 14 Mar 2027"; note "Needs practical sign-off".
Section 2 "Rate the level" (ⓘ "HR, company admin or the reporting manager can rate"): level dropdown + Save button.
Section 3 "Under way": empty state "Nothing under way for this skill".
Section 4 "Matching training" (ⓘ "Trainings for this skill that take the employee above their current level; best fit first"): list of 3 cards, each with type chip (Online = blue, Classroom = purple), title, level step "MIG Welding · L2 → L3", duration, "Best fit" tag on the first. Under the list: Due date picker, and two buttons: primary "Assign to Arun" and secondary "Assign to everyone short on this skill (6)".
```

### H2 — Training Dashboard

```text
Same design system. Screen "Training Dashboard" for HR in a manufacturing plant.
- KPI row (6 cards): Skill requirements met 72% (with small trend), Open skill gaps 38, Training hours this month 412 (online 168 / classroom 244), Courses completed 57, Tests waiting review 9, Practical checks waiting 4, Levels expiring in 30 days 11 (warning).
- Row 2: "Skill gaps by department" heatmap (departments × skill categories, red→green), and "Training hours by month" stacked bar (online vs classroom, 6 months).
- Row 3: "Top skill gaps" ranked list with bar per skill and count of employees short; "Expiring soon" list (employee, skill, level, expires on, button "Assign refresher").
- Row 4: "Upcoming classroom sessions" (date block, title, trainer, venue, seats 12/20) and "Waiting for you" action list (Test review 9, Practical sign-off 4, Nominations 3) with arrow links.
```

### H3 — Online Courses list

```text
Same design system. Screen "Online Courses" with tabs "Courses | Learning Paths | Course Progress" (Courses active). Primary button "+ New course".
KPI row: Published 18, Draft 4, Learners active 126, Avg completion 64%.
Card-style table: course cover thumbnail (video still or coloured gradient with icon), title, skill + level step ("CNC Turning · L1 → L2"), lessons count, total minutes, repeat ("Every 12 months" or "—"), enrolled, completion % bar, status pill (Published green, Draft grey), icon actions (edit, assign, more). Filters: search, Skill, Status, Category. Sample courses: "CNC Turning Basics", "MIG Welding Safety & Setup", "Forklift Daily Checks", "LOTO – Isolate Before You Touch", "Fire Safety Refresher", "5S on the Shop Floor".
```

### H4 — Course builder

```text
Same design system. Screen "Course builder — MIG Welding Safety & Setup".
Top: a horizontal 5-step pipeline stepper: New course ✓ → Add lessons (current) → Upload questions (warning badge "1 test has no questions") → Publish (locked) → Assign.
Left card "Course details" (two-column form): Title, Category, Skill (dropdown) with "Takes the employee from L2 → to L3" (two level pickers, ⓘ "to must be higher than from"), Due within (days), Repeat every (months) with ⓘ, Certificate (toggle, off), Description.
Right / main card "Lessons": vertical draggable list, each lesson row with drag handle, number, type icon chip (Video, Document, Reading, Link, Test, Final Test), title, duration, settings like "Watch 90% · 10 questions · pass 60%", edit/delete icons. Final Test row pinned last with a lock note "Must be the last lesson". "+ Add lesson" button opens a menu of lesson types. Show an upload area on one video lesson: "YouTube link or upload MP4/WebM up to 500 MB" with a progress bar at 64%.
```

### H5 — Assign course modal

```text
Same design system. Modal "Assign — MIG Welding Safety & Setup (L2 → L3)".
Filters: Department, Designation, search. Employee list with checkboxes: name, code, designation, and a level badge for their current MIG Welding level. Rows already at L3 or above are tinted with a warning pill "Already at L3 — refresher only". Footer: Due date picker, selected count "5 selected", buttons Cancel and primary "Assign 5". Note at the bottom: "Each employee gets a mail with the course link."
```

### H6 — Course Progress report

```text
Same design system. Tab "Course Progress". Toolbar: Course, Department, Status (Not started / In progress / Waiting review / Completed / Overdue), search, button "Download Excel".
Table: one row per employee × course — employee, course, progress bar %, lessons done 3/5, best score, attempts, status pill, due date (red if overdue), last visit. One row expanded showing its lessons as a nested table: lesson, video watched % (mini bar), best score, attempts 2/3, retests, result pill Pass/Fail, screen exits (e.g. "2 ⚠"), last visit.
```

### H7 — Training Needs

```text
Same design system. Screen "Training Needs" (TNA). KPI row: Open 24, Approved 31, From skill gaps 18, Critical 4.
Table: employee, skill with "current → required" level badges, source chip (Skill Gap, Appraisal, Manager Recommendation, New Joining, Audit Finding, Legal / Regulatory, Refresher), priority pill (Critical red, High orange, Medium amber, Low grey), program, proposed method, target date, estimated cost (₹), status pill, actions Approve / edit. Filters: TNA Year, Source, Priority, Program, Status.
```

### H8 — Classroom Training · Sessions

```text
Same design system. Screen "Classroom Training" with tabs "Sessions | Nominations | Yearly Plan | Monthly Plan | Assessments | Effectiveness | Certificates" (Sessions active). View toggle "Month | List". Filters: Program, Trainer, Venue, Method. Primary button "+ Add session".
Month calendar: session chips on dates coloured by method (Classroom, On-the-job, Online live), each showing time and seats "12/20". Right side panel for a selected session: title "Forklift Operation – Practical", program, date, 09:30–12:30 (3 h), trainer + co-trainer, venue "Training Hall B", target department, seats, status pill, buttons "Nominate", "Attendance", "Close session".
```

### H9 — Add session form (drawer)

```text
Same design system. Right drawer form "Add session", grouped sections with small headings:
1 "What": Training Program (searchable), Session Title.
2 "When": Date, Start time and End time pickers (HH:mm), Duration auto-filled "3 h" (read-only), ⓘ "End must be after start".
3 "Where": Method (Classroom / Online live / On-the-job) — show Venue dropdown for Classroom (Meeting link field appears only for Online live).
4 "Who": Trainer, Co-Trainer, Coordinator, Max Participants, Target Department, Target Employees (multi-select chips).
5 "Extras": Checklist, Resources (multi-select), Mentor (when chosen, show Mentor Role, Start, End, Expected Outcome).
Footer: Cancel, primary Save.
```

### H10 — Training Reports · Skill Coverage

```text
Same design system. Screen "Training Reports" tabs "Reports | Skill Coverage | Audit Trail" (Skill Coverage active).
Per skill card grid: skill name, category, "people at required level 8 of 14" with a progress ring, mini bar of how many at L1/L2/L3/L4, a red warning chip "Only 1 can train others (L4)" where that applies, and button "View gaps". Filters: Department, Category.
```

---

## Masters screens (Web) — setup order

### M1 — Skills & Levels · Skill Levels

```text
Same design system. Screen "Skills & Levels" tabs "Skill Levels | Skills | Role Requirements" (Skill Levels active). Header line: "The level scale every skill uses. Set this first."
Show the scale visually as 4 connected steps (L1 Learner grey, L2 Works under supervision amber, L3 Independent green, L4 Can train others blue) above a small table: Level number, Name, Colour swatch, Description, Status pill, edit icon. Button "+ Add level".
```

### M2 — Skills master + edit form

```text
Same design system. Tab "Skills". Table: Code, Skill name, Category, "Needs practical sign-off" (Yes pill with checklist icon / No), Valid for ("12 months" / "No expiry"), When it expires ("Drop one level" / "Keep the level, show as expired"), Status. Rows: MIG Welding (sign-off Yes, 12 months, drop one level), Forklift Operation (Yes, 24 months), CNC Turning (No, no expiry), LOTO (No, 12 months, show as expired), Fire Safety (No, 12 months).
Also show the two-column edit modal open for MIG Welding: Code, Skill Name, Category, Description, toggle "Needs practical sign-off" → Practical checklist dropdown "MIG Welding Practical", "Level valid for (months)" 12, "When it expires" radio (Drop one level / Keep the level, show as expired), each with ⓘ.
```

### M3 — Role Requirements

```text
Same design system. Tab "Role Requirements" (which job needs which level). Left: pick by Department / Designation / Grade (segmented control) and a list of designations. Right: for "Welder, Fabrication" a table of skills with required level dropdown (L1–L4) and a mini level scale per row, plus "+ Add skill". Info line: "Employees in this role are checked against these levels in the Skill Matrix."
```

### M4 — Training Catalogue + Auto-assign

```text
Same design system. Screen "Training Catalogue" tabs "Catalogue | Classroom Programs | Auto-assign" (Catalogue active). Header: "Every training, online and classroom, and the level step it gives."
Table: Training, Type pill (Online blue / Classroom purple), Skill it builds, "For employees at level" → "Takes them to level" shown as "L2 → L3" badges, Status. Filters: Type, Skill, Status.
Below, show the Auto-assign tab as a separate card preview: big toggle "Auto-assign training for skill gaps" (off by default), radio "Online courses only" / "Online, else classroom", "Due in (days)" 30, and a muted explanation: "When a rating leaves someone below their job's level, the best matching training is assigned. Runs after each rating and every hour. Gaps already being handled are skipped."
```

### M5 — Assessment Setup · Score Bands

```text
Same design system. Screen "Assessment Setup" tabs "Score Bands | Course Settings | Question Bank | Checklists" (Score Bands active). Header: "A test score sets the skill level."
Card "Company default": editable rows "Score from (%)" → "Reaches level": 0 → L1, 60 → L2, 80 → L3, 90 → L4, with remove icons and "+ Add band". A horizontal coloured band bar 0–100% showing the four ranges. A "Try a score" input (e.g. 83) with live result "83% → L3 Independent".
Card "A skill's own bands": skill picker "MIG Welding", its own rows, and link "Use the company default instead". Validation hint: "A higher score must give a higher level."
```

### M6 — Online Course Settings

```text
Same design system. Tab "Course Settings" (company defaults; each lesson can override). Three grouped cards:
"Video": Video watch required before questions (%) slider 90.
"Questions & scoring": Questions asked (All questions / A random number) + How many at random, toggle Shuffle questions and options, Pass mark (%) 60, Attempts allowed 3 (ⓘ "first try + 2 retries"), Time limit (minutes) 20, Show correct answers (Never / After each attempt / After passing).
"Test screen": Screen exits before auto-submit 3 (ⓘ "leaving full screen or switching app counts as an exit").
Sticky footer Save.
```

### M7 — Question Bank + sheet upload

```text
Same design system. Tab "Question Bank". Left list of question groups (MIG Welding – Lesson 2, Forklift Daily Checks – Final, …) with counts. Right: questions table — question text, type pill (Single / Multi-select), options count, correct answer letters "B" or "A,C", marks, negative marks, edit icons. Toolbar buttons "Download template" and primary "Upload sheet".
Show the upload modal state with errors: file name "mig-welding-questions.xlsx", red banner "Nothing saved — fix 3 rows and upload again", a row-by-row error list (Row 7: correct answer "E" is not an option; Row 12: question text missing; Row 18: marks must be a number), radio "Add to group / Replace group".
```

### M8 — Checklists (practical sign-off)

```text
Same design system. Tab "Checklists". Table: Checklist name, Type pill (Practical sign-off, Pre-Training, Post-Training, General), items count, mandatory count. Edit modal open for "MIG Welding Practical", type Practical sign-off, items one per line with a "Mandatory" checkbox each: Wears PPE (helmet, gloves, apron), Checks gas flow and wire feed, Sets voltage for 6 mm plate, Makes a clean 150 mm fillet weld, Cleans and stores torch. Live preview of the checklist as the supervisor will see it.
```

### M9 — Learning Roles

```text
Same design system. Screen "Learning Roles". Header: "Who may assign training, review test results and do practical sign-off. No rows = default (HR / admin all; managers review and sign off their own team)."
Permission matrix card: rows = Reporting manager (own team), Department head (own department), Login roles (all employees) → with role chips like HR Manager, Training Coordinator, Plant Head; columns = Assign training, Review test results, Practical sign-off, each a checkbox. Scope shown as a muted pill per row. Save button.
```

### M10 — Performance Link

```text
Same design system. Screen "Performance Link". Header: "A weak appraisal result becomes a skill gap: a competency rated 2/5 or less, or a KPI under 60% of target."
Table: Source pill (KPI / Competency), code + name (e.g. KPI QLT-02 "Weld rejection rate", Competency SAF-01 "Safety discipline"), → Skill, Level needed badge, status, edit. "+ Add link" button. Small flow diagram on top: Appraisal → Weak result → Training need with skill and level → Matching training.
```

### M11 — Classroom Setup (generic master list)

```text
Same design system. Screen "Classroom Setup" tabs "Trainers | Venues | Providers | Methods | Mentors | Resources" (Trainers active). Table: trainer name, Internal / External pill, skills they teach as chips, provider, rating stars, sessions this year, status, icon actions. "+ Add trainer". Keep it simple and consistent with other masters.
```

---

## Approvals screens (Web) — supervisors / HR

### A1 — Test Review

```text
Same design system. Screen "Test Review" (Approvals → Learning). Header: "Every test result waits here. Accept it, or order a retest with a reason."
KPI row: Waiting 9, Flagged 2, Accepted this month 41, Retests ordered 6.
Filters: Status, Course, Result (Pass/Fail), Flagged only, search employee. Table with row checkboxes: employee, course, lesson ("Final test"), score 78% with pass/fail pill, attempt "2 of 3" + round, video watched %, screen exits ("3 ⚠ 10:42, 10:47, 10:51"), flag reason ("Left the test screen 3 times"), actions "Accept" and "Retest". Bulk bar at top when rows selected: "4 selected · Accept all passes".
Also show the Retest modal: reason textarea (required), for a final test a list of lesson checkboxes "Lessons to watch again", note "Video progress for those lessons goes back to 0%".
```

### A2 — Practical Sign-off

```text
Same design system. Screen "Practical Sign-off". KPI row: Waiting 4 ("Practical checks to do"), Passed 12 ("Level raised"), Not yet 3 ("Told what to practise"), Decided this month 15.
Cards list, one per check: employee avatar + name + designation, skill "MIG Welding", level step "L2 → L3", how it came (Online course passed 84% / Classroom assessment), waiting since. One card expanded: the checklist items as large tick rows (mandatory items marked with a red *), a Note field ("required when not passing: what to practise"), and two big buttons: green "Passed — raise to L3" and outline "Not passed". Mobile-friendly large touch targets because supervisors use it on the floor.
```

### A3 — Nomination Approval

```text
Same design system. Screen "Nomination Approval". Table of pending nominations: employee, session title, date & time, venue, nominated by, reason (skill gap chip), seats left, actions Approve / Reject (reject asks for a reason). Bulk approve bar. Empty state illustration "Nothing waiting for you".
```

---

## Employee screens (Mobile) — operators

Switch Stitch to **Mobile** for these. Add to each: "Large touch targets (48px), simple short words for shop-floor operators, bottom tab bar: Home, Courses, Skills, Trainings, Profile."

### E1 — Learning Home

```text
Same design system, mobile. Screen "Learning" home for an operator (Ravi Kumar).
- Gradient welcome banner (blue #2090FF to #0077E6): "Good morning, Ravi", streak "🔥 6 days", overall progress ring 58%.
- "Pluto" assistant card (small friendly round mascot avatar + speech bubble): "Your LOTO course is due in 2 days. Finish lesson 3 today." with one button "Continue".
- 4 stat tiles in a 2×2 grid: Streak 6 days, Hours this week 2.5, Completed 4, Overdue 1 (red).
- "Continue learning" horizontal course cards: cover image, title, "Lesson 3 of 5", progress bar, big button "Continue".
- "My learning paths": card "New Welder Path" with ring 40% and "3 h left".
- "This week" mini bar chart of learning hours (8 weeks).
- "Coming up": classroom session "Forklift Practical – Thu 09:30, Hall B" and due dates.
- "Explore courses" grid with "Join" buttons.
Rounded containers, press-down buttons, soft 0.25 s transitions.
```

### E2 — My Skills

```text
Same design system, mobile. Screen "My Skills". Top 3 stat chips: At the level my job needs 5, Below the level needed 2, With training under way 1.
List of skill cards: skill name, 4 level dots (current filled in level colour, required level ringed), text "L2 of L3 needed", "Valid until 14 Mar 2027" or red "Expired — refresher due". Under each, what is under way: course progress bar with "Continue →", or "Classroom: Forklift Practical, 4 Dec", or "Waiting for practical sign-off by your supervisor", or muted "No training assigned yet — HR or your supervisor will assign it." Met skills show a green "At the level needed" pill. Section at the bottom: "Other skills you have".
```

### E3 — My Courses + Course Player

```text
Same design system, mobile. Screen "Course player — MIG Welding Safety & Setup".
Top cover banner with chips (MIG Welding · L2 → L3, 5 lessons, 48 min), lessons done 2/5, time left 26 min, due 2 Dec, progress ring.
Lesson path: numbered round nodes joined by a vertical line — done nodes green with tick, current node blue pulsing, later nodes grey with lock icon.
Current lesson panel: video player (no skip-forward), "Watched 64% — 90% needed to unlock the questions" progress bar, "Resumes where you stopped". "Up next" box: "Lesson 4 · Gas & wire feed check (Test)". Retest banner variant on top (amber): "Your supervisor asked you to retest: 'Re-watch the voltage part'".
Also show the My Courses tab strip: In progress | Not started | Completed | Explore.
```

### E4 — Test rules + protected test

```text
Same design system, mobile. Two screens side by side.
Screen 1 "Before you start": test name, 10 questions, 20 minutes, pass mark 60%, attempts left 2 of 3. Rules list with icons: the test opens full screen; leaving the screen or switching app counts as an exit; 3 exits submit the test automatically; copy and paste are off; answers save automatically. Checkbox "I understand" and big button "Start test" (disabled until ticked).
Screen 2 the test (full screen, no app navigation, no assistant): top bar with timer 14:32, "Question 4 of 10", progress dots, small "Saved ✓" indicator. Question text, options as large cards with A/B/C/D letter badges (one multi-select question noted "Choose all that apply"). An amber warning banner at the top: "You left the test screen — warning 1 of 3". Bottom: Previous, Next, Submit.
```

### E5 — Result + celebration

```text
Same design system, mobile. Two states.
State 1 passed: confetti burst, big tick, "You passed! 84%", "Course complete once your supervisor accepts the result", skill card "MIG Welding · L2 → L3" with a note "Waiting for practical sign-off" (clock icon), button "Back to learning".
State 2 failed: calm design (no red alarm), "68% — pass mark is 70%", "2 attempts left", Pluto tip "Re-watch lesson 2, then try again", buttons "Watch again" and "Try again".
```

### E6 — My Trainings (classroom)

```text
Same design system, mobile. Screen "My Trainings". Tabs Upcoming | Completed. Session cards: date block, title "Forklift Operation – Practical", time 09:30–12:30, venue "Training Hall B", trainer, status pill (Nominated / Approved / Attended), button "Add to calendar". Completed cards show assessment score, certificate download icon and "Rate this training" (effectiveness) stars.
```

---

## Optional — one-shot overview prompt

Use this only if you want Stitch to sketch the whole module at once (less detail per screen):

```text
Design a set of 8 web screens for the Learning & Development module of "Suki HRMS", an HR system for a manufacturing plant. Cycle: Skill Matrix → gap → training (online course or classroom) → test score → skill level → gap closed. Screens: 1 Skill Matrix grid (employees × skills, cells "current/required" coloured green/amber/red, dot = training under way), 2 skill cell drawer (rate level, matching training, assign), 3 Training Dashboard (KPIs, gap heatmap, hours online vs classroom, expiring skills), 4 Course builder (5-step pipeline, lessons: video, document, test, final test), 5 Score Bands master (score % → level with "try a score"), 6 Test Review approvals (accept / retest with reason, screen exits flagged), 7 Practical Sign-off (supervisor ticks checklist, Passed raises level), 8 Classroom sessions calendar. Style: light enterprise SaaS, Poppins, background #F8FAFC, white cards with #E2E8F0 border and 12px radius, primary #2090FF, black left sidebar, success #10B981, warning #F59E0B, danger #EF4444, soft status pills, KPI cards above tables.
```
