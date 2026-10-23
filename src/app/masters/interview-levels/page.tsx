/**
 * The Levels master is retired: an Interview Process now defines its own
 * numbered levels ("Number of levels" on the process form). Level records are
 * still kept behind the scenes for scheduling, scoring and panels, so this old
 * address just opens the Process page.
 */

import { redirect } from 'next/navigation';

export default function Page() {
  redirect('/masters/interview-process');
}
