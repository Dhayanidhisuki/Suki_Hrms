/**
 * Seeds DropdownMaster with the standard employee-related categories the
 * Personal/Dependent/Bank/KYC forms assume (schema annotates these fields
 * "via DropdownMaster"). Upserts by (category,value) — safe to re-run.
 * Values match what employee records actually store (lowercase codes,
 * 'B+ve'-style blood groups, uppercase state names from INDIAN_STATES).
 */
import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

const SEED = {
  gender: [
    ['Male', 'male'], ['Female', 'female'], ['Other', 'other'],
  ],
  marital_status: [
    ['Single', 'single'], ['Married', 'married'], ['Divorced', 'divorced'],
    ['Widowed', 'widowed'], ['Separated', 'separated'],
  ],
  blood_group: [
    ['A+ve', 'A+ve'], ['A-ve', 'A-ve'], ['B+ve', 'B+ve'], ['B-ve', 'B-ve'],
    ['O+ve', 'O+ve'], ['O-ve', 'O-ve'], ['AB+ve', 'AB+ve'], ['AB-ve', 'AB-ve'],
  ],
  relationship: [
    ['Father', 'father'], ['Mother', 'mother'], ['Spouse', 'spouse'],
    ['Son', 'son'], ['Daughter', 'daughter'], ['Brother', 'brother'],
    ['Sister', 'sister'], ['Guardian', 'guardian'], ['Other', 'other'],
  ],
  religion: [
    ['Hindu', 'Hindu'], ['Muslim', 'Muslim'], ['Christian', 'Christian'],
    ['Sikh', 'Sikh'], ['Buddhist', 'Buddhist'], ['Jain', 'Jain'],
    ['Parsi', 'Parsi'], ['Other', 'Other'],
  ],
  state: [
    'ANDHRA PRADESH', 'ARUNACHAL PRADESH', 'ASSAM', 'BIHAR', 'CHATTISGARH',
    'DELHI', 'GOA', 'GUJARAT', 'HARYANA', 'HIMACHAL PRADESH',
    'JAMMU AND KASHMIR', 'JHARKHAND', 'KARNATAKA', 'KERALA',
    'LAKSHADWEEP ISLANDS', 'MADHYA PRADESH', 'MAHARASHTRA', 'MANIPUR',
    'MEGHALAYA', 'MIZORAM', 'NAGALAND', 'ODISHA', 'PONDICHERRY', 'PUNJAB',
    'RAJASTHAN', 'SIKKIM', 'TAMIL NADU', 'TELANGANA', 'TRIPURA',
    'UTTAR PRADESH', 'UTTARAKHAND', 'WEST BENGAL',
  ].map((s) => [s, s]),
  country: [
    'INDIA', 'AFGHANISTAN', 'AUSTRALIA', 'AUSTRIA', 'BAHRAIN', 'BANGLADESH',
    'BELGIUM', 'BHUTAN', 'BRAZIL', 'CANADA', 'CHINA', 'DENMARK', 'EGYPT',
    'FINLAND', 'FRANCE', 'GERMANY', 'HONG KONG', 'INDONESIA', 'IRELAND',
    'ISRAEL', 'ITALY', 'JAPAN', 'KENYA', 'KUWAIT', 'MALAYSIA', 'MALDIVES',
    'MEXICO', 'MYANMAR', 'NEPAL', 'NETHERLANDS', 'NEW ZEALAND', 'NIGERIA',
    'NORWAY', 'OMAN', 'PAKISTAN', 'PHILIPPINES', 'POLAND', 'QATAR',
    'RUSSIA', 'SAUDI ARABIA', 'SINGAPORE', 'SOUTH AFRICA', 'SOUTH KOREA',
    'SPAIN', 'SRI LANKA', 'SWEDEN', 'SWITZERLAND', 'TAIWAN', 'THAILAND',
    'TURKEY', 'UAE', 'UNITED KINGDOM', 'UNITED STATES', 'VIETNAM',
    'OTHERS',
  ].map((c) => [c === 'INDIA' ? 'India' : c, c === 'INDIA' ? 'India' : c]),
  title: [
    ['Mr', 'Mr'], ['Mrs', 'Mrs'], ['Ms', 'Ms'], ['Dr', 'Dr'], ['Prof', 'Prof'],
  ],
  employee_status: [
    ['Active', 'active'], ['On Leave', 'on-leave'], ['Notice Period', 'notice-period'],
    ['Resigned', 'resigned'], ['Terminated', 'terminated'],
  ],
  bank_account_type: [
    ['Savings', 'savings'], ['Current', 'current'], ['Salary', 'salary'],
  ],
  separation_reason: [
    ['Resignation', 'resignation'], ['Termination', 'termination'],
    ['Retirement', 'retirement'], ['Redundancy', 'redundancy'],
    ['Contract Completion', 'contract-completion'], ['Absconding', 'absconding'],
    ['Death in Service', 'death-in-service'], ['Other', 'other'],
  ],
  qualification: [
    ['Below SSLC', 'below-sslc'], ['SSLC', 'sslc'], ['HSC', 'hsc'],
    ['ITI', 'iti'], ['Diploma', 'diploma'],
    ['BA', 'ba'], ['BSc', 'bsc'], ['BCom', 'bcom'], ['BBA', 'bba'],
    ['BE / BTech', 'be-btech'], ['LLB', 'llb'],
    ['MA', 'ma'], ['MSc', 'msc'], ['MCom', 'mcom'], ['MBA', 'mba'],
    ['ME / MTech', 'me-mtech'], ['PhD', 'phd'], ['Other', 'other'],
  ],
  physically_challenged_category: [
    ['Locomotor Disability', 'locomotor'], ['Visual Impairment', 'visual'],
    ['Hearing Impairment', 'hearing'], ['Speech Impairment', 'speech'],
    ['Intellectual Disability', 'intellectual'], ['Other', 'other'],
  ],
};

async function main() {
  // Normalize the pre-existing M/F gender rows to the values employee records
  // actually store ('male'/'female'), then add 'other'.
  await prisma.dropdownMaster.updateMany({
    where: { category: 'gender', value: 'M' }, data: { value: 'male' },
  });
  await prisma.dropdownMaster.updateMany({
    where: { category: 'gender', value: 'F' }, data: { value: 'female' },
  });

  let inserted = 0, existing = 0;
  for (const [category, pairs] of Object.entries(SEED)) {
    for (let i = 0; i < pairs.length; i++) {
      const [label, value] = pairs[i];
      const hit = await prisma.dropdownMaster.findFirst({
        where: { category, value },
      });
      if (hit) { existing++; continue; }
      await prisma.dropdownMaster.create({
        data: { category, label, value, sortOrder: i + 1, isActive: true },
      });
      inserted++;
    }
  }
  console.log(`inserted=${inserted} already-existed=${existing}`);
  const cats = await prisma.dropdownMaster.groupBy({ by: ['category'], _count: true });
  for (const c of cats.sort((a, b) => a.category.localeCompare(b.category))) {
    console.log(`  ${c.category}: ${c._count}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
