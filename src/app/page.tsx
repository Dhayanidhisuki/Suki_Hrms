import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { verifyTokenNode } from "@/lib/jwt";
import { hasAnyPermission, hasAnyPermissionInModule, hasPermission } from "@/lib/rbac";
import OverviewDashboard from "@/components/dashboard/overview/OverviewDashboard";
import { isReportingManagerRole } from "@/lib/dashboardRole";

export default async function Home() {
  const cookieStore = await cookies();
  const token = cookieStore.get("hrms-token");

  if (!token) {
    redirect("/login");
  }

  const payload = verifyTokenNode(token.value);
  if (!payload) {
    redirect("/login");
  }
  if (payload.isSuperAdmin) {
    redirect("/superadmin/companies");
  }

  // The dashboard below is company-wide HR data — headcount, attendance,
  // payroll, statutory. An ESS-only login (a role holding no permissions at
  // all) has no business seeing any of it, so send them to their own
  // self-service dashboard instead. /api/dashboard/overview enforces the same
  // rule server-side (employees.view); this redirect is what stops the page
  // from rendering an error card at them.
  // A Reporting Manager's dashboard is My Dashboard (their team + self),
  // even though the role holds HR permissions.
  if (await isReportingManagerRole(payload.roleId)) {
    redirect("/ess/dashboard");
  }
  if (payload.roleId === undefined || !(await hasAnyPermission(payload.roleId))) {
    redirect("/ess/dashboard");
  }
  // A scoped role (e.g. Security — visitor permissions only) holds some
  // permissions but not employee.view, which the overview API needs; it
  // would only get a 403 card here. Land it on its own module's dashboard.
  if (!(await hasPermission(payload.roleId, { module: "employee", action: "view" }))) {
    redirect((await hasAnyPermissionInModule(payload.roleId, "visitor")) ? "/dashboard/security" : "/ess/dashboard");
  }

  // Admin Overview is for roles with Administration access. An HR Admin's
  // dashboard is HR Overview (the menu shows only that, too).
  if (!(await hasAnyPermissionInModule(payload.roleId, 'admin'))) {
    redirect('/dashboard/hr');
  }

  return <OverviewDashboard />;
}
