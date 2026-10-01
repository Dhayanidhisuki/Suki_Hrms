'use client';
import LetterIssuePage from '@/components/letters/LetterIssuePage';
export default function Page() {
  return (
    <LetterIssuePage
      letterType="CONFIRMATION"
      title="Confirmation letter"
      description="Issued at the end of probation — confirms the employee's services."
      ownerKind="EMPLOYEE"
    />
  );
}
