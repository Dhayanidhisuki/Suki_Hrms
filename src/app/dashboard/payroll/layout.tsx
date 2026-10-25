import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { verifyTokenNode } from '@/lib/jwt';
import { hasAnyPermissionInModule } from '@/lib/rbac';

/**
 * Payroll Overview is for roles with Administration access (Company Admin),
 * like Admin Overview. Any other HR-side role lands on HR Overview instead —
 * the menu hides the entry for them as well.
 */
export default async function PayrollOverviewLayout({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get('hrms-token');
  if (!token) redirect('/login');
  const payload = verifyTokenNode(token.value);
  if (!payload) redirect('/login');
  if (payload.roleId === undefined || !(await hasAnyPermissionInModule(payload.roleId, 'admin'))) {
    redirect('/dashboard/hr');
  }
  return <>{children}</>;
}
