/**
 * Push to Employee — POST /api/recruitment/push-to-employee
 * BRD §5.17, §9. Converts a candidate to an Employee Master record.
 * The employee code continues the company's own series in Employee Master — the
 * next number after the last code (DEMO037 → DEMO038), the same as Add Employee —
 * via lib/employee/codePolicy.ts allocateEmployeeCode, unless HR types one.
 */

import { NextRequest, NextResponse } from 'next/server';
import { afterConversion, openingFullMessage } from '@/lib/recruitment/candidate-salary';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { pushToEmployeeSchema } from '@/lib/validations/recruitment';
import { allocateEmployeeCode } from '@/lib/employee/codePolicy';
import { allocateEmpId, empIdTakenMessage } from '@/lib/employee/empIdPolicy';
import { empId } from '@/lib/employeeId';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { recruitmentRole } from '@/lib/recruitment/access';
import { CAN } from '@/lib/recruitment/access-rules';
import { employeeParticulars } from '@/lib/recruitment/employee-particulars';
import { EVT, fmtDate, sendRecruitmentEmail } from '@/lib/recruitment/mailer';

export async function POST(request: NextRequest) {
  const body = await request.json();
  const parsed = pushToEmployeeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // The company is the signed-in session's — never a value typed into the request.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const companyId = scope.companyId;

  const candidate = await prisma.candidate.findFirst({
    // Security audit 2026-11-07 (H6): company-scoped — only the caller's company's (or legacy NULL) candidates.
    where: { id: parsed.data.candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
    include: {
      department: true,
      designation: true,
      detail: true,
      joiningForm: true,
      joining: { include: { offerLetter: true } },
      // The opening's sub-department becomes the employee's (recruitment auto openings).
      jobPosting: { select: { subDepartmentId: true, departmentId: true } },
    },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const joining = await prisma.candidateJoining.findUnique({
    where: { id: parsed.data.joiningId },
    include: { offerLetter: true },
  });
  if (!joining) return NextResponse.json({ error: 'Joining record not found' }, { status: 404 });
  if (joining.candidateId !== candidate.id) {
    return NextResponse.json({ error: 'That joining record belongs to a different candidate.' }, { status: 409 });
  }

  // Check if already converted
  if (candidate.convertedEmployeeId) {
    return NextResponse.json({ error: 'Candidate already converted to employee' }, { status: 400 });
  }
  // Recruitment: people joined against the opening may not pass its count.
  const full = await openingFullMessage(candidate.id);
  if (full) return NextResponse.json({ error: full }, { status: 409 });
  // Conversion is the last step of the joining approval — never before it. An Admin
  // needs no approval, but the mandatory checklist still has to be complete.
  const adminConverts = joining.approvalStatus === 'Pending' && CAN[await recruitmentRole(request)].skipApprovals;
  if (adminConverts) {
    const pending = await prisma.candidateChecklistItem.findMany({
      where: { candidateId: candidate.id, status: 'Not Received', checklistMaster: { mandatory: true } },
      select: { checklistMaster: { select: { itemName: true } } },
    });
    if (pending.length > 0) {
      return NextResponse.json({ error: `Complete the joining checklist first — still not received: ${pending.map((p) => p.checklistMaster.itemName).join(', ')}.` }, { status: 409 });
    }
  } else if (joining.approvalStatus !== 'Approved') {
    return NextResponse.json({ error: `The joining is ${joining.approvalStatus.toLowerCase()} — it must be approved before the candidate is converted to an employee.` }, { status: 409 });
  }

  // Joinings created before the offer was linked: fall back to the candidate's accepted offer.
  if (!joining.offerLetter) {
    const accepted = await prisma.offerLetter.findFirst({
      where: { candidateId: candidate.id, OR: [{ status: 'Accepted' }, { status: 'Closed', acceptedAt: { not: null } }] },
      orderBy: { createdAt: 'desc' },
    });
    if (accepted) joining.offerLetter = accepted;
  }

  // A typed Emp ID must be free. Otherwise it is the next one of Masters > Employee ID,
  // allocated inside the transaction below so it is consumed only if the employee is created.
  const typedEmpId = parsed.data.employeeCode?.trim() || null;
  if (typedEmpId) {
    const taken = await empIdTakenMessage(companyId, typedEmpId);
    if (taken) return NextResponse.json({ error: taken }, { status: 400 });
  }

  // JobInfo.employeeTypeId is required but nothing in the recruitment flow
  // captures it directly — match the offer's free-text employmentType
  // against the EmployeeType master by name, falling back to the first
  // active type so the handoff doesn't fail outright. Either way, flag it
  // for HR to confirm since a fallback match may be wrong.
  let employeeTypeId: number | null = null;
  let employeeTypeWasGuessed = false;
  const offerEmploymentType = joining.offerLetter?.employmentType;
  if (offerEmploymentType) {
    const matched = await prisma.employeeType.findFirst({
      where: { isActive: true, deletedAt: null, name: { equals: offerEmploymentType } },
    });
    if (matched) employeeTypeId = matched.id;
  }
  if (employeeTypeId == null) {
    const fallback = await prisma.employeeType.findFirst({ where: { isActive: true, deletedAt: null }, orderBy: { id: 'asc' } });
    if (fallback) {
      employeeTypeId = fallback.id;
      employeeTypeWasGuessed = true;
    }
  }

  // The candidate's particulars: their detail record, else the Joining Form HR filled in.
  const p = employeeParticulars(candidate.detail, candidate.joiningForm);

  // Create Employee record with mapped fields
  const employee = await prisma.$transaction(async (tx) => {
    const employeeCode = await allocateEmployeeCode(companyId, tx);
    const oldEmployeeCode = typedEmpId ?? (await allocateEmpId(companyId, tx));
    const emp = await tx.employee.create({
      data: {
        companyId,
        employeeCode,
        oldEmployeeCode,
        title: candidate.title,
        firstName: candidate.firstName,
        lastName: candidate.lastName,
        fatherName: p.fatherName,
        status: 'active',
        reportingManagerId: joining.offerLetter?.reportingManagerId ?? null,
        isActive: true,
      },
    });

    // Link candidate to employee
    await tx.candidate.update({
      where: { id: candidate.id },
      data: { convertedEmployeeId: emp.id },
    });

    // Update joining status to Joined
    const joinDate = joining.actualJoiningDate ?? joining.joiningDate ?? new Date();
    await tx.candidateJoining.update({
      where: { id: joining.id },
      data: {
        joiningStatus: 'Joined',
        actualJoiningDate: joinDate,
        ...(adminConverts ? { approvalStatus: 'Approved', approvedAt: new Date(), approvalRemarks: 'No approval needed for Admin' } : {}),
      },
    });

    // Job Info — only when the candidate actually has a department and
    // designation (both required on JobInfo); skip silently otherwise
    // rather than failing the whole conversion over missing recruitment data.
    const jobInfoNotes: string[] = [];
    if (candidate.departmentId && candidate.designationId && employeeTypeId != null) {
      await tx.jobInfo.create({
        data: {
          employeeId: emp.id,
          departmentId: candidate.departmentId,
          // Hired against an opening tied to a sub-department → the employee belongs to it, so
          // headcount counts them and their leaving opens a Replacement (auto openings plan).
          subDepartmentId:
            candidate.jobPosting?.subDepartmentId && candidate.jobPosting.departmentId === candidate.departmentId
              ? candidate.jobPosting.subDepartmentId
              : null,
          designationId: candidate.designationId,
          employeeTypeId,
          locationId: joining.offerLetter?.locationId ?? null,
          unitId: joining.offerLetter?.unitId ?? null,
          joinDate,
          effectiveFrom: joinDate,
        },
      });
      jobInfoNotes.push(`department/designation carried over from the application${employeeTypeWasGuessed ? '; employee type defaulted — please confirm' : ''}`);
    } else {
      jobInfoNotes.push('department/designation NOT set — missing on the candidate record, complete in Employee Master');
    }

    // Personal details — from the application and the candidate's own detail form, not guessed.
    await tx.personalDetails.create({
      data: {
        employeeId: emp.id,
        personalEmail: candidate.email,
        dateOfBirth: candidate.dateOfBirth ?? null,
        gender: p.gender,
        bloodGroup: p.bloodGroup,
        maritalStatus: p.maritalStatus,
        nationality: p.nationality,
        religion: p.religion,
      },
    });
    jobInfoNotes.push('personal details (email, DOB, gender, etc.) carried over');

    // Contact details — the mobile always carries over. The candidate's address is free
    // text (NVarChar(Max)), not structured line1/city/state/pincode, so it's dropped into
    // line1 as a best effort and truncated to the column limit; HR should re-split it.
    await tx.employeeContactDetails.create({
      data: {
        employeeId: emp.id,
        permanentMobile: candidate.mobile,
        presentMobile: candidate.mobile,
        permanentAddressLine1: p.permanentAddress,
        presentAddressLine1: p.communicationAddress,
      },
    });
    if (p.permanentAddress || p.communicationAddress) {
      jobInfoNotes.push('address copied as free text — re-split into line1/city/state/pincode in Employee Master');
    }

    // CTC is NOT auto-created here: EmployeeCtc requires a full
    // basic/HRA/allowance breakdown, and the offer only carries a lump-sum
    // figure — synthesizing a breakdown would be a guess that payroll could
    // silently run with. The offered figure is preserved in the activity
    // log below for whoever sets up the real salary structure.
    const offeredCtc = joining.offerLetter?.ctc ?? joining.offerLetter?.proposedSalary ?? null;
    if (offeredCtc != null) {
      jobInfoNotes.push(`offered CTC ₹${offeredCtc.toString()} — salary structure still needs to be configured manually in Payroll`);
    }

    // BRD §7.8 — Copy Other Joining Documents to EmployeeDocument (KYC & Statutory → Document Upload)
    const otherDocs = await tx.candidateOtherDocument.findMany({
      where: { candidateId: candidate.id },
    });
    if (otherDocs.length > 0) {
      await tx.employeeDocument.createMany({
        data: otherDocs.map((d) => ({
          employeeId: emp.id,
          docType: 'other',
          docNumber: d.otherDocTypeId.toString(),
          fileName: d.fileName,
          filePath: d.filePath,
          isVerified: d.verificationStatus === 'Verified',
        })),
      });
      jobInfoNotes.push(`${otherDocs.length} other document(s) copied to Employee Master`);
    }

    // Log activity
    await tx.candidateActivityLog.create({
      data: {
        candidateId: candidate.id,
        action: `Converted to Employee — ${empId(emp)}`,
        remarks: `Employee ID: ${emp.id}. ${jobInfoNotes.join('; ')}.`,
      },
    });

    return emp;
  });

  // The accepted draft salary becomes the first salary revision; the opening closes when filled.
  await afterConversion(
    candidate.id,
    employee.id,
    joining.actualJoiningDate ?? joining.joiningDate ?? new Date(),
    Number(request.headers.get('x-user-id')) || null
  );

  // End of the pipeline — the candidate is now an employee record.
  await setCandidateStatus(candidate.id, 'EMPLOYEE_CREATED', {
    action: `Employee created — ${empId(employee)}`,
    remarks: `Employee ID ${employee.id}`,
  });

  // The new employee's Emp ID and the HRMS link — to their official email, else their personal one.
  // Sent in the background: the employee exists now, and a slow mail server must not keep HR
  // waiting or undo anything. The outcome lands in the candidate's communication log (resendable).
  const to = employee.officeEmail?.trim() || candidate.email?.trim() || null;
  if (to) {
    void sendRecruitmentEmail({
      candidateId: candidate.id, event: EVT.EMPLOYEE_CREATED, to, triggeredBy: 'Auto',
      vars: { JoiningDate: fmtDate(joining.actualJoiningDate ?? joining.joiningDate ?? new Date()) },
      createdById: Number(request.headers.get('x-user-id')) || null,
    }).catch((e) => console.error('[push-to-employee] Employee ID mail', candidate.id, e));
  }
  const email = to
    ? { status: 'Queued' as const, to }
    : { status: 'Skipped' as const, to: null, error: 'No official or personal email on file' };

  return NextResponse.json({
    message: 'Candidate converted to employee',
    employeeId: employee.id,
    employeeCode: empId(employee),
    employee,
    email,
  }, { status: 201 });
}
