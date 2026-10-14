import { redirect } from 'next/navigation';

// "Visitor Dashboard" is now the admin/HR Visitor Overview — keep old links alive.
export default function VisitorDashboardRedirect() {
  redirect('/visitor/overview');
}
