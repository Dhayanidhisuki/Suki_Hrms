import { redirect } from 'next/navigation';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/**
 * The old per-type screens forward to the combined Remote & Field Work page.
 * `?open=<id>` deep links from notifications keep working through the hop.
 */
export async function redirectToRemoteField(
  type: string,
  searchParams: SearchParams,
): Promise<never> {
  const sp = await searchParams;
  const query = new URLSearchParams({ type });
  const open = Array.isArray(sp.open) ? sp.open[0] : sp.open;
  if (open) query.set('open', open);
  redirect(`/ess/remote-field?${query.toString()}`);
}
