/**
 * TrackedVideo — a course video that reports what was actually played
 * (Online Learning BRD FR-6–8).
 *
 *   Video file: the browser's own `played` ranges — seeking never adds to them.
 *   YouTube: the IFrame Player API, polled once a second; a second counts only
 *   when playback moved forward by about that much (a jump is a seek).
 *
 *   The ranges go to the watch endpoint every 10 s while playing, on pause and
 *   end, and when the page is hidden; the server merges them and answers with
 *   the watch %.
 *
 *   The video starts at the resume position saved when the lesson opened (from
 *   the beginning when that is within the last few seconds). Mount one player
 *   per lesson (key it): later changes to `startAt` are ignored, so a progress
 *   refresh never rebuilds or restarts the video.
 *
 *   The YouTube iframe is created here, not by React, because the API's
 *   destroy() removes the element from the page. It sets its own referrer
 *   policy: the app sends no referrer to other sites (Referrer-Policy:
 *   same-origin), and YouTube refuses to play without one (Error 153).
 *
 *   A video that cannot be played says why under the player.
 */

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from '@/components/ui';
import { mergeSegments, type Segment } from '@/lib/learning/videoWatch';
import { videoSource } from '@/lib/learning/videoSource';

export interface WatchResponse {
  watchPct: number;
  requiredWatchPct: number;
  positionSeconds: number;
  accepted: boolean;
  completed: boolean;
  justCompleted: boolean;
  progressPct: number | null;
  courseCompleted: boolean;
}

interface Props {
  /** POST target: /api/my-courses/{enrollmentId}/modules/{moduleId}/watch */
  endpoint: string;
  url: string;
  title: string;
  startAt: number;
  initialPct: number;
  requiredPct: number;
  onReport?: (r: WatchResponse) => void;
  onError?: (message: string) => void;
  /** Playing or not — Pluto stays quiet while the video plays. */
  onPlayingChange?: (playing: boolean) => void;
}

const REPORT_EVERY_MS = 10_000;
/** A saved position this close to the end opens the video from the beginning instead. */
const END_MARGIN_SECONDS = 5;

/* ── YouTube IFrame API (loaded once, on demand) ─────────────────────────── */
interface YtPlayer {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  cueVideoById(videoId: string, startSeconds?: number): void;
  destroy(): void;
}
type YtNamespace = { Player: new (el: HTMLIFrameElement, opts: { events?: Record<string, (e: { data: number }) => void> }) => YtPlayer };
declare global {
  interface Window { YT?: YtNamespace; onYouTubeIframeAPIReady?: () => void }
}
let ytReady: Promise<YtNamespace> | null = null;
export function loadYouTubeApi(): Promise<YtNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytReady) return ytReady;
  ytReady = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); if (window.YT) resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { ytReady = null; reject(new Error('Could not load the YouTube player')); };
    document.head.appendChild(s);
  });
  return ytReady;
}
const YT_PLAYING = 1;
const YT_PAUSED = 2;
const YT_ENDED = 0;

/** Why YouTube refused the video (IFrame API onError codes). */
export function youTubeProblem(code: number): string {
  // 101 / 150: embedding turned off by the owner — YouTube also sends it for some unavailable videos.
  if (code === 101 || code === 150) return 'YouTube will not play this video inside the app (its owner may have turned that off, or it is unavailable). Please ask HR to change the video link.';
  if (code === 100) return 'This YouTube video was removed or made private. Please ask HR to change the video link.';
  return 'This YouTube video could not be played. Reload the page; if it still fails, ask HR to check the link.';
}

export default function TrackedVideo({ endpoint, url, title, startAt, initialPct, requiredPct, onReport, onError, onPlayingChange }: Props) {
  const source = videoSource(url);
  const videoRef = useRef<HTMLVideoElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const ytRef = useRef<YtPlayer | null>(null);
  const segs = useRef<Segment[]>([]);
  const dirty = useRef(false);
  const durationRef = useRef(0);
  const sending = useRef(false);
  const [pct, setPct] = useState(initialPct);
  const [resumeAt] = useState(startAt);
  /** Why the video cannot be played, shown under the player. */
  const [problem, setProblem] = useState<string | null>(null);
  const cb = useRef({ onReport, onError, onPlayingChange });
  useEffect(() => { cb.current = { onReport, onError, onPlayingChange }; }, [onReport, onError, onPlayingChange]);

  const position = useCallback(() => {
    if (source.kind === 'file') return videoRef.current?.currentTime ?? 0;
    try { return ytRef.current?.getCurrentTime() ?? 0; } catch { return 0; }
  }, [source.kind]);

  /** File video: read the browser's played ranges. */
  const collectFile = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (Number.isFinite(v.duration) && v.duration > 0) durationRef.current = v.duration;
    const out: Segment[] = [];
    for (let i = 0; i < v.played.length; i++) out.push([v.played.start(i), v.played.end(i)]);
    const merged = mergeSegments([...segs.current, ...out]);
    if (JSON.stringify(merged) !== JSON.stringify(segs.current)) { segs.current = merged; dirty.current = true; }
  }, []);

  const report = useCallback(async (opts?: { beacon?: boolean; force?: boolean }) => {
    if (source.kind === 'file') collectFile();
    if (!durationRef.current || (!dirty.current && !opts?.force)) return;
    if (sending.current && !opts?.beacon) return;
    const body = JSON.stringify({ segments: segs.current, positionSeconds: position(), durationSeconds: durationRef.current });
    dirty.current = false;
    if (opts?.beacon) {
      void fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
      return;
    }
    sending.current = true;
    try {
      const res = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { dirty.current = true; cb.current.onError?.(data.error ?? 'Could not save video progress'); return; }
      // Not accepted (faster than real time): keep the ranges and try again next round.
      if (!data.accepted) dirty.current = true;
      setPct(data.watchPct);
      cb.current.onReport?.(data as WatchResponse);
    } catch {
      dirty.current = true;
    } finally {
      sending.current = false;
    }
  }, [endpoint, source.kind, collectFile, position]);

  // Periodic report + report when the page is hidden or the lesson is left.
  useEffect(() => {
    const t = window.setInterval(() => { void report(); }, REPORT_EVERY_MS);
    const onHide = () => { if (document.visibilityState === 'hidden') void report({ beacon: true }); };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
      void report({ beacon: true });
    };
  }, [report]);

  // YouTube: build the iframe on the client (needs the page origin), then attach the API.
  const ytId = source.kind === 'youtube' ? source.id : null;
  useEffect(() => {
    const box = boxRef.current;
    if (!ytId || !box) return;
    const q = new URLSearchParams({ enablejsapi: '1', rel: '0', playsinline: '1', modestbranding: '1', origin: window.location.origin });
    if (resumeAt > 0) q.set('start', String(Math.floor(resumeAt)));
    const frame = document.createElement('iframe');
    frame.title = title;
    frame.className = 'h-full w-full';
    frame.allow = 'accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.allowFullscreen = true;
    frame.src = `https://www.youtube-nocookie.com/embed/${ytId}?${q.toString()}`;
    box.appendChild(frame);

    let cancelled = false;
    let poll = 0;
    let last: number | null = null;
    // A saved position at the very end would open the video already finished.
    // Checked once, as soon as YouTube knows the length.
    let resumeChecked = resumeAt <= 0;
    const checkResume = () => {
      const p = ytRef.current;
      if (resumeChecked || !p || typeof p.getDuration !== 'function') return;
      const d = p.getDuration();
      if (!(d > 0)) return;
      resumeChecked = true;
      if (resumeAt >= d - END_MARGIN_SECONDS) p.cueVideoById(ytId, 0);
    };
    loadYouTubeApi().then((YT) => {
      if (cancelled) return;
      ytRef.current = new YT.Player(frame, {
        events: {
          onReady: checkResume,
          onStateChange: (e) => {
            checkResume();
            if (e.data === YT_PLAYING) setProblem(null);
            cb.current.onPlayingChange?.(e.data === YT_PLAYING);
            if (e.data === YT_PAUSED || e.data === YT_ENDED) void report({ force: true });
          },
          onError: (e) => setProblem(youTubeProblem(e.data)),
        },
      });
      poll = window.setInterval(() => {
        const p = ytRef.current;
        if (!p || typeof p.getPlayerState !== 'function') return;
        checkResume();
        const d = p.getDuration();
        if (d > 0) durationRef.current = d;
        const state = p.getPlayerState();
        const t = p.getCurrentTime();
        if (state === YT_PLAYING || state === YT_ENDED) {
          // Moved forward by a normal step (≤ 3 s covers 2× speed and timer jitter) → that stretch was played.
          if (last != null && t > last && t - last <= 3) {
            segs.current = mergeSegments([...segs.current, [last, t]]);
            dirty.current = true;
          }
          last = state === YT_PLAYING ? t : null;
        } else {
          last = null;
        }
      }, 1000);
    }).catch((err: Error) => cb.current.onError?.(err.message));
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      try { ytRef.current?.destroy(); } catch { /* already gone */ }
      ytRef.current = null;
      box.replaceChildren();
    };
  }, [ytId, resumeAt, title, report]);

  const reached = pct >= requiredPct;
  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-xl" style={{ backgroundColor: '#000' }}>
        {source.kind === 'youtube' ? (
          // Filled by the effect above — React renders nothing inside it.
          <div ref={boxRef} className="aspect-video w-full" />
        ) : (
          <video
            ref={videoRef}
            src={source.url}
            controls
            playsInline
            preload="metadata"
            controlsList="nodownload"
            className="w-full"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              durationRef.current = v.duration;
              if (resumeAt > 0 && resumeAt < v.duration - END_MARGIN_SECONDS) v.currentTime = resumeAt;
            }}
            onPlay={() => { setProblem(null); cb.current.onPlayingChange?.(true); }}
            onPause={() => { cb.current.onPlayingChange?.(false); void report({ force: true }); }}
            onEnded={() => { cb.current.onPlayingChange?.(false); void report({ force: true }); }}
            onError={() => setProblem('This video could not be played. Please ask HR to check the file or link.')}
          />
        )}
      </div>
      {problem && <Alert tone="danger">{problem}</Alert>}
      <div>
        <div className="mb-1 flex items-center justify-between text-xs">
          <span style={{ color: 'var(--text-muted)' }}>
            {reached ? 'Watched enough — the next lesson is open' : `Watch at least ${requiredPct}% — skipping ahead does not count`}
          </span>
          <span className="font-semibold tabular-nums" style={{ color: reached ? 'var(--color-success)' : 'var(--text-primary)' }}>
            {Math.floor(pct)}% watched
          </span>
        </div>
        <div className="relative h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <div
            className="h-full rounded-full transition-[width] duration-300 ease-out motion-reduce:transition-none"
            style={{ width: `${Math.min(100, pct)}%`, backgroundColor: reached ? 'var(--color-success)' : 'var(--primary)' }}
          />
          <div className="absolute top-0 h-full w-0.5" style={{ left: `${requiredPct}%`, backgroundColor: 'var(--text-muted)' }} aria-hidden />
        </div>
      </div>
    </div>
  );
}
