import { redirect } from "next/navigation";

// `/api/workforce/my-dashboard` is the data endpoint; the screen lives at
// /ess/dashboard. Redirect stale links/bookmarks instead of showing the 404.
export default function WorkforceMyDashboardRedirect() {
  redirect("/ess/dashboard");
}
