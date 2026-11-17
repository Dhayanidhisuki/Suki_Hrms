import { redirect } from 'next/navigation';

/**
 * The Learning masters moved to Masters → Learning (2026-11-17). This old
 * tabbed page now just forwards there so bookmarks keep working.
 */
export default function LearningMastersPage() {
  redirect('/masters/learning/programs');
}
