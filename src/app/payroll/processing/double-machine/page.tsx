import { redirect } from 'next/navigation';

// Moved: Other Incentives entry lives under Workforce > Benefits.
export default function Moved() {
  redirect('/workforce/benefits/other-incentives');
}
