import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { verifyTokenNode } from '@/lib/jwt';
import { isReportingManagerRole } from '@/lib/dashboardRole';

/**
 * HR Overview is company-wide. A Reporting Manager's dashboard is their own
 * My Dashboard (with their team), so that role is sent there — the menu
 * hides HR Overview for it as well.
 */
export default async function HrOverviewLayout({ children }: { children: React.ReactNode }) {
  const token = (await cookies()).get('hrms-token');
  if (!token) redirect('/login');
  const payload = verifyTokenNode(token.value);
  if (!payload) redirect('/login');
  if (await isReportingManagerRole(payload.roleId)) redirect('/ess/dashboard');
  return <>{children}</>;
}
