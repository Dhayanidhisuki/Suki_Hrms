import { PageLoader } from "@/components/ui/PageLoader";

/** Login is always blue — its loader must not follow the user's last-picked theme. */
export default function Loading() {
  return <PageLoader blue />;
}
