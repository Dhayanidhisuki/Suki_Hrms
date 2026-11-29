/**
 * GET /api/ess/my-profile
 *   Everything the ESS profile editor needs beyond /api/workforce/my-profile:
 *   own name parts, personal details, bank, KYC (PAN/Aadhaar masked), passport
 *   and the education / experience / dependents / skills lists, plus whether
 *   HR has turned self-editing on. The employee is resolved from the session.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { tryDecryptField, maskValue } from '@/lib/crypto';
import { isSelfEditEnabled, resolveSelf } from '@/lib/essSelfEdit';

export async function GET(request: NextRequest) {
  const self = await resolveSelf(request);
  if ('error' in self) return self.error;

  const employee = await prisma.employee.findFirst({
    where: { id: self.employeeId, deletedAt: null },
    select: {
      firstName: true,
      middleName: true,
      lastName: true,
      fatherName: true,
      personalDetails: true,
      bankDetail: true,
      kyc: true,
      passport: true,
      educations: { orderBy: { yearOfPassing: 'desc' } },
      experiences: { orderBy: { fromDate: 'desc' } },
      dependents: { orderBy: { createdAt: 'asc' } },
      skills: { orderBy: { createdAt: 'asc' } },
    },
  });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const { kyc, bankDetail: bank, personalDetails: pd } = employee;
  return NextResponse.json({
    selfEditEnabled: await isSelfEditEnabled(self.companyId),
    // Masters > Payroll Display Config — the Salary tab is hidden when off.
    salaryVisible: (await prisma.payrollDisplayConfig.findUnique({ where: { companyId: self.companyId }, select: { showSalaryInEss: true } }))?.showSalaryInEss ?? false,
    names: {
      firstName: employee.firstName,
      middleName: employee.middleName,
      lastName: employee.lastName,
      fatherName: employee.fatherName,
    },
    // HR-only flags on the personal record are not part of the self-service view.
    personal: pd && {
      dateOfBirth: pd.dateOfBirth,
      gender: pd.gender,
      bloodGroup: pd.bloodGroup,
      maritalStatus: pd.maritalStatus,
      marriageDate: pd.marriageDate,
      numberOfChildren: pd.numberOfChildren,
      nationality: pd.nationality,
      religion: pd.religion,
      category: pd.category,
      physicallyChallenged: pd.physicallyChallenged,
      physicallyChallengedCategory: pd.physicallyChallengedCategory,
      internationalWorker: pd.internationalWorker,
      heightCm: pd.heightCm,
      weightKg: pd.weightKg,
      shirtSize: pd.shirtSize,
      pantSize: pd.pantSize,
      shoeSize: pd.shoeSize,
      personalEmail: pd.personalEmail,
    },
    bank: bank && {
      bankName: bank.bankName,
      branchName: bank.branchName,
      accountNumberMasked: maskValue(bank.accountNumber),
      ifscCode: bank.ifscCode,
      accountType: bank.accountType,
    },
    kyc: {
      pfNumber: kyc?.pfNumber ?? null,
      uanNumber: kyc?.uanNumber ?? null,
      esiNumber: kyc?.esiNumber ?? null,
      panNumberMasked: maskValue(tryDecryptField(kyc?.panNumberEnc ?? null)),
      aadhaarNumberMasked: maskValue(tryDecryptField(kyc?.aadhaarNumberEnc ?? null)),
      drivingLicenceNumber: kyc?.drivingLicenceNumber ?? null,
      drivingLicenceExpiry: kyc?.drivingLicenceExpiry ?? null,
      electionCardNumber: kyc?.electionCardNumber ?? null,
      rationCardNumber: kyc?.rationCardNumber ?? null,
      verificationStatus: kyc?.verificationStatus ?? null,
    },
    passport: employee.passport && {
      passportNumber: employee.passport.passportNumber,
      placeOfIssue: employee.passport.placeOfIssue,
      countryOfIssue: employee.passport.countryOfIssue,
      issueDate: employee.passport.issueDate,
      expiryDate: employee.passport.expiryDate,
      verificationStatus: employee.passport.verificationStatus,
    },
    education: employee.educations,
    experience: employee.experiences,
    dependents: employee.dependents,
    skills: employee.skills,
  });
}
