'use client';
import LetterIssuePage from '@/components/letters/LetterIssuePage';
export default function Page() {
  return (
    <LetterIssuePage
      letterType="INTERNAL_TRANSFER"
      title="Internal job transfer letter"
      description="Transfer to another unit, location or department."
      ownerKind="EMPLOYEE"
    />
  );
}
