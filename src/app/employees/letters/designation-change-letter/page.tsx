'use client';
import LetterIssuePage from '@/components/letters/LetterIssuePage';
export default function Page() {
  return (
    <LetterIssuePage
      letterType="DESIGNATION_CHANGE"
      title="Designation change letter"
      description="Records a designation change without a salary revision."
      ownerKind="EMPLOYEE"
    />
  );
}
