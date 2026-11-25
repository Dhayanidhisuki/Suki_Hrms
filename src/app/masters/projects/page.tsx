import { redirect } from 'next/navigation';

/** Projects now share one page with Cost Centres; old links open it on the Projects list. */
export default function ProjectsPage() {
  redirect('/masters/cost-centres?view=project');
}
