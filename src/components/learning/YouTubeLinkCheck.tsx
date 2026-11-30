/**
 * Course builder: tries a YouTube link in a small player and says whether it
 * will play inside the app. Some owners turn that off, and learners would only
 * find out when the lesson will not play. Renders nothing for other links.
 */

'use client';

import { useEffect, useRef, useState } from 'react';
import { videoSource } from '@/lib/learning/videoSource';
import { loadYouTubeApi } from './TrackedVideo';

type State = 'checking' | 'ok' | 'blocked';

function Check({ id }: { id: string }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<State>('checking');

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const frame = document.createElement('iframe');
    frame.title = 'Video link check';
    frame.className = 'h-full w-full';
    frame.allow = 'autoplay; encrypted-media';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.src = `https://www.youtube-nocookie.com/embed/${id}?${new URLSearchParams({ enablejsapi: '1', rel: '0', playsinline: '1', origin: window.location.origin })}`;
    box.appendChild(frame);
    let cancelled = false;
    let player: { destroy(): void } | null = null;
    loadYouTubeApi().then((YT) => {
      if (cancelled) return;
      player = new YT.Player(frame, {
        events: {
          // Muted play is allowed without a click; a refusal arrives as onError.
          onReady: (e) => {
            const p = (e as unknown as { target: { mute(): void; playVideo(): void } }).target;
            p.mute();
            p.playVideo();
          },
          onStateChange: (e) => {
            if (e.data !== 1) return;
            setState('ok');
            (e as unknown as { target: { pauseVideo(): void } }).target.pauseVideo();
          },
          onError: () => setState('blocked'),
        },
      });
    }).catch(() => {});
    return () => {
      cancelled = true;
      try { player?.destroy(); } catch { /* already gone */ }
      box.replaceChildren();
    };
  }, [id]);

  return (
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <div ref={boxRef} className="aspect-video w-40 shrink-0 overflow-hidden rounded-lg" style={{ backgroundColor: '#000' }} />
      <p className="min-w-0 flex-1 text-xs" role="status"
        style={{ color: state === 'blocked' ? 'var(--color-danger)' : state === 'ok' ? 'var(--color-success)' : 'var(--text-muted)' }}>
        {state === 'blocked'
          ? 'This video will not play inside the app (its owner may have turned that off, or it is unavailable). Learners would be stuck — use another link.'
          : state === 'ok'
            ? 'Checked: this video plays inside the app.'
            : 'Checking the video… if nothing happens, press play on the preview.'}
      </p>
    </div>
  );
}

export default function YouTubeLinkCheck({ url }: { url: string }) {
  const source = url ? videoSource(url) : null;
  return source?.kind === 'youtube' ? <Check key={source.id} id={source.id} /> : null;
}
