import ModuleTabStrip from '@/components/layout/ModuleTabStrip';

/**
 * Employees segment layout: only adds the combined-link tab strip above each
 * page (see ModuleTabStrip). Every page below renders exactly as before; the
 * profile, Add Employee and Bulk Upload pages are no tab, so they get none.
 */
export default function EmployeesLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ModuleTabStrip moduleKey="employees" />
      {children}
    </>
  );
}
