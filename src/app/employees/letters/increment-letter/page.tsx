'use client';
import LetterIssuePage from '@/components/letters/LetterIssuePage';
export default function Page() {
  return (
    <LetterIssuePage
      letterType="INCREMENT_LETTER"
      title="Increment letter"
      description="Salary increment letter for a current employee."
      ownerKind="EMPLOYEE"
    />
  );
}
