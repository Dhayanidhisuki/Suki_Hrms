import { redirect } from 'next/navigation';

/** Attendance Bonus moved onto the Bonus page (2026-12-04) — old links land on its section there. */
export default function AttendanceBonusConfigMoved() {
  redirect('/masters/bonus-rates#attendance');
}
