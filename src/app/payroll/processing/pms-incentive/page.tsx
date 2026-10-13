import { redirect } from 'next/navigation';

// Moved: Performance Incentive entry lives under Workforce > Benefits.
export default function Moved() {
  redirect('/workforce/benefits/performance-incentive');
}
