import { redirect } from 'next/navigation';

/** My OT now lives on the OT report page (OT 360 view, scoped to the viewer). */
export default function Page() {
  redirect('/reports/attendance/overtime');
}
