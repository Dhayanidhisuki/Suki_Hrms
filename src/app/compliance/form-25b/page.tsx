import { redirect } from 'next/navigation';

// Form 25B payslip & time card = the statutory payslip — Payroll > Outputs > Payslip.
export default function Page() {
  redirect('/payroll/outputs/payslip');
}
