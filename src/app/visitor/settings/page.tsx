import { redirect } from 'next/navigation';

// Visitor settings merged into the Directory page — keep this route as a
// redirect so old links/bookmarks don't break.
export default function VisitorSettingsPage() {
  redirect('/visitor/directory');
}
