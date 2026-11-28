/**
 * Recognises a course video URL. Client-safe (no server imports).
 * YouTube: watch?v=, youtu.be/, embed/, shorts/, live/ and m.youtube.com /
 * youtube-nocookie.com forms. Anything else is played as a video file.
 */

export type VideoSource = { kind: 'youtube'; id: string } | { kind: 'file'; url: string };

const YT_HOST = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com)$/i;
const ID = /^[\w-]{11}$/;

export function youTubeId(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (host === 'youtu.be') {
    const id = u.pathname.split('/')[1] ?? '';
    return ID.test(id) ? id : null;
  }
  if (!YT_HOST.test(host)) return null;
  const v = u.searchParams.get('v');
  if (v && ID.test(v)) return v;
  const [, first, second] = u.pathname.split('/');
  if (['embed', 'shorts', 'live', 'v', 'e'].includes((first ?? '').toLowerCase()) && second && ID.test(second)) return second;
  return null;
}

export function videoSource(url: string): VideoSource {
  const id = youTubeId(url);
  return id ? { kind: 'youtube', id } : { kind: 'file', url };
}
