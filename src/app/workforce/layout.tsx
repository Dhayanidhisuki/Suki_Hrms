import ModuleTabStrip from '@/components/layout/ModuleTabStrip';

/**
 * Workforce segment layout: only adds the combined-link tab strip above each
 * page (see ModuleTabStrip). Every page below renders exactly as before.
 */
export default function WorkforceLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ModuleTabStrip moduleKey="workforce" />
      {children}
    </>
  );
}
