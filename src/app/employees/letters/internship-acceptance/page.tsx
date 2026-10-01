'use client';
import LetterIssuePage from '@/components/letters/LetterIssuePage';
export default function Page() {
  return (
    <LetterIssuePage
      letterType="INTERNSHIP_ACCEPTANCE"
      title="Internship acceptance letter"
      description="Offers an internship to a candidate; not an employment offer."
      ownerKind="CANDIDATE"
    />
  );
}
