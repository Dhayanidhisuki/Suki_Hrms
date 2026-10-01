'use client';
import LetterIssuePage from '@/components/letters/LetterIssuePage';
export default function Page() {
  return (
    <LetterIssuePage
      letterType="PROMOTION"
      title="Promotion letter"
      description="Promotion to a new designation, with revised compensation text."
      ownerKind="EMPLOYEE"
    />
  );
}
