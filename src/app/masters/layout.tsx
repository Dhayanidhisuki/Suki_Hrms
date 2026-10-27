import ModuleTabStrip from '@/components/layout/ModuleTabStrip';

/**
 * Masters segment layout: only adds the combined-link tab strip above each
 * page (see ModuleTabStrip). Every page below renders exactly as before.
 */
export default function MastersLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ModuleTabStrip moduleKey="masters" />
      {children}
    </>
  );
}
