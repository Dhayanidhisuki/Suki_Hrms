# KUN ERP → kun_hrms import plan (2026-11-24)

Source: ERP `ERPDB_KUN_HRMS` on 192.168.1.160 (read-only, SELECT only).
Target: our `kun_hrms` (439 employees: 438 loaded earlier + Muthu G `EMP439`).
Match key: our `Employee.oldEmployeeCode` = ERP `EMPLOYEE.OLDEMP_CD` (439 of 439 match).
Rule for every phase: dry run first; fill only fields that are blank in our DB; never overwrite a value we already have; one transaction per phase.

Not imported: ERP `PASSWORD`, `HRMS_CTC_DETAILS` (all zero), ~30 all-zero allowance columns, ERP users/menu tables, the 39 ERP-only employees (31 June joiners + 8 bulk-test rows), `100001`.

| Phase | What | Our table.field | Dry-run result | Status |
|---|---|---|---|---|
| 1 | Contact + personal | `EmployeeContactDetails.permanentMobile / presentMobile`, `PersonalDetails.personalEmail / bloodGroup / religion` | mobile 339, present mobile 423, email 429, blood group 1, religion 1 | ready |
| 2 | Statutory IDs | `EmployeeKyc.pfNumber`, `aadhaarNumberEnc` (encrypted via `fieldEncryption.ts`) | PF 182 new, Aadhaar 177 new; UAN and ESIC already complete, 0 differences | ready (Aadhaar needs the app's encrypt helper) |
| 3 | Job settings | `JobInfo.pfRestrictionAmount` | PF max limit 419 | ready |
| 4 | Salary | `SalaryStructure` / salary components | 438 rows in ERP, 0 in ours | **blocked: needs a decision on mapping Education, Additional HRA, Health and LTA** |
| 5 | Small tables | `EmployeeEducation`, `EmployeeExperience`, `EmployeeDependent`, `EmployeeEmergencyContact` | 30 / 24 / 29 / 29 rows | ready |
| 6 | Optional history | salary history (35), offer/appointment/confirmation/promotion/designation-change orders (~35), bonus + incentive (~7,000) | not dry-run | decide later |

## Status (2026-11-24)
- Phase 1 DONE: mobile 423, present mobile 423, email 429, blood group 1, religion 1.
- Phase 2 DONE: 182 PF numbers (420 total) and 177 Aadhaar numbers (encrypted with the local `ENCRYPTION_KEY`, confirmed by Suresh as the live app's key; read-back decrypts to 12 digits).
- Phase 3 DONE (corrected): ERP `PF_MAX_LIMIT` is the PF wage actually used (PF = 12% of it). 145 employees are at 15,000 (PF restricted, ₹1,800) and one (old code 2607) at 1,66,670; the rest are uncapped at Basic + 50% HRA. Created PF Rate `PF` (employee 12%, employer 12% with 8.33% EPS, no wage ceiling, from 2010-01-01) with components BASIC 100% + HRA 50%; set `pfRestrictionAmount` on 146 employees; turned on `includeInPf` for BASIC and HRA. Verified: computed PF matches the ERP within ₹2 for all 438 employees.
- Phase 5 NOTHING TO LOAD: all 112 rows (education 30, experience 24, dependents 29, emergency contacts 29) belong to the 31 June joiners we did not add.
- Phase 4 DONE: 438 salary revisions (2,538 component lines) from each employee's join date. Lines: Basic, HRA (ERP `HRA_VAL`), Education, Additional HRA, Health, Performance Incentive/Night Shift where they are part of gross, and LTA in Other Allowance. Gross matches the ERP for all 438; 5 people (old codes 173, 260, 334, 361, 514) have no incentive line because their ERP gross excludes it. PF/ESI flags on components are all off in our master and the ERP PF wage base was not loaded, so check PF calculation before a payroll run.

- Phase 6 REVIEWED, NOTHING LOADED: bonus master/transactions (470 / 5,640 rows) are all zero amounts; "salary history" (35 rows) has no effective dates and gross figures that do not match current pay (for example 97,698 vs 55,331), so it is not trustworthy; the confirmation orders (2) belong to joiners we did not add. Performance incentive (944 rows: Mar 2026 469, Apr 2026 470) is real but needs our PMS config set up first, so it is deferred.

- Muthu G (EMP439): category set to Employee (the only other ERP data is designation, shift GENERAL and status HOLD).
- Unit DONE: created unit `UNIT01` "Chennai" (address, Tamil Nadu, GSTIN from the ERP company record) and linked 437 employees. The 8 employees on ERP "UNIT-1"/"UNIT-2" and those with no unit were left unlinked.

- Shift DONE: created shift `GEN` "General" 09:00–18:00 (grace 0, punch tolerance 180 min) and assigned it to all 439 employees as General. Biometric punch matching now has a shift to match against.

- 31 June joiners DONE: inserted as EMP440–EMP470 (ERP 100441–100471) with job, personal, contact, bank (encrypted), PF/UAN/ESIC/Aadhaar (encrypted), education 30, experience 24, dependents 29, emergency contacts 29. Added designation QUALITY ENGINEER; ERP "VLT OPERATOR" mapped to our VTL OPERATOR. No ERP salary exists for them, so they have no salary revision yet. The 8 bulk-test rows and 100001 were not loaded. Employees now 470.
- ESI rate DONE: `ESI` 0.75% employee / 3.25% employer, ₹21,000 ceiling, wage = gross.
- Professional tax DONE (mirrors ERP): slab `PT-TN` flat ₹208/month for Tamil Nadu, applied only to the 35 employees the ERP flags; the PT flag was switched off for 432 employees who had it on by mistake. These are NOT the statutory TN slabs; confirm with the company.
- Performance incentive DONE: 9 real rows (6 employees) loaded as approved; 935 zero placeholder rows and one inconsistent row (old code 361, April 2026) not loaded.
- Open items loaded for editing: holiday (Gandhi Jayanthi, 2 Oct 2026, Government), leaves allowed = 1 for 469 employees (ERP default; edit when leave policy is set), Shifts 1–3 from ERP (SH2 09:30–18:30, SH3 06:30–14:30, SH4 14:30–21:30; ERP stored times as decimals like 9.3, so verify). Nothing to load for UNIT-1/UNIT-2, confirmation and retirement dates (all on the 8 bulk-test rows), marriage dates (loaded with the joiners), or leave (ERP has only a Loss Of Pay test record).
- Not created: LWF rate and other deduction rates (the ERP shows zero everywhere).

## Held back
- **Leaves allowed per year**: the ERP value is `1` for all 469 employees, which looks like a default, so it is not imported.
- **Shifts 1–3**: not created; the ERP times look mis-keyed (9.3 / 6.3 / 2.3 = 9:30 / 6:30 / 2:30, Shift 1 ends before it starts). Confirm real times first.
- **Confirmation date**: ERP has 8, none of which are blank in ours that matter; skipped.
- **Marriage date**: 6 in ERP, none apply to matched employees.
