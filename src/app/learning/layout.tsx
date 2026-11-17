import ModuleTabStrip from '@/components/layout/ModuleTabStrip';

/**
 * Learning segment layout: only adds the combined-link tab strip (e.g.
 * Online Courses → Courses · Learning Paths, Other Programs → Induction · OJT
 * · …) above the pages that belong to one. Every other page renders as before.
 */
export default function LearningLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ModuleTabStrip moduleKey="learning" />
      {children}
    </>
  );
}
