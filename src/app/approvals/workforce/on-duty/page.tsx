import { redirectToRemoteField } from '@/lib/remoteFieldRoute';

// Moved into the combined Remote & Field Work page; kept so old links resolve.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await redirectToRemoteField('on-duty-approval', searchParams);
}
