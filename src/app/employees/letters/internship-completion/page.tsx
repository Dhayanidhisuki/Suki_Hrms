'use client';
import LetterIssuePage from '@/components/letters/LetterIssuePage';
export default function Page() {
  return (
    <LetterIssuePage
      letterType="INTERNSHIP_COMPLETION"
      title="Internship completion certificate"
      description="Certifies a completed internship period."
      ownerKind="EMPLOYEE"
    />
  );
}
