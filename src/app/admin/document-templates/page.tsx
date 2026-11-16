import { redirect } from 'next/navigation';

// Document Templates moved to Masters → Communication → Document Templates:
// editable letters, branding, and each document's own designed PDF (the
// uploads this page used to list) are all managed there now.
export default function DocumentTemplatesMovedPage() {
  redirect('/masters/document-templates');
}
