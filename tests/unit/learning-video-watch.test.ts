import { describe, expect, it } from 'vitest';
import { applyWatchReport, mergeSegments, requiredWatchPct, watchPercent, type Segment } from '@/lib/learning/videoWatch';
import { youTubeId } from '@/lib/learning/videoSource';
import { lockedReason } from '@/lib/learning/courses';

const t0 = new Date('2026-11-27T10:00:00Z');
const at = (s: number) => new Date(t0.getTime() + s * 1000);

describe('video watch % (FR-6)', () => {
  it('merges overlapping ranges so a replay counts once', () => {
    expect(mergeSegments([[0, 30], [20, 40], [10, 15]])).toEqual([[0, 40]]);
  });

  it('skipped parts do not count', () => {
    // Watched 0–10, skipped to 90, watched 90–100 of a 100 s video.
    expect(watchPercent([[0, 10], [90, 100]], 100)).toBe(20);
  });

  it('a full watch reads 100 % even when the last second never reported', () => {
    expect(watchPercent([[0, 99.4]], 100)).toBe(100);
  });

  it('defaults the required % to 90 and keeps 1–100', () => {
    expect(requiredWatchPct(null)).toBe(90);
    expect(requiredWatchPct(75)).toBe(75);
    expect(requiredWatchPct(0)).toBe(90);
    expect(requiredWatchPct(150)).toBe(90);
  });
});

describe('applyWatchReport', () => {
  const empty = { segments: [] as Segment[], durationSeconds: null, lastWatchAt: null };

  it('accepts real-time growth and keeps the resume position', () => {
    const first = applyWatchReport(empty, { segments: [[0, 10]], positionSeconds: 10, durationSeconds: 100 }, t0);
    expect(first.accepted).toBe(true);
    expect(first.watchPct).toBe(10);
    const second = applyWatchReport(
      { segments: first.segments, durationSeconds: first.durationSeconds, lastWatchAt: first.lastWatchAt },
      { segments: [[0, 20]], positionSeconds: 20, durationSeconds: 100 },
      at(10),
    );
    expect(second.accepted).toBe(true);
    expect(second.watchPct).toBe(20);
    expect(second.positionSeconds).toBe(20);
  });

  it('rejects a whole video posted at once, then accepts it once enough real time has passed', () => {
    const first = applyWatchReport(empty, { segments: [[0, 600]], positionSeconds: 600, durationSeconds: 600 }, t0);
    expect(first.accepted).toBe(false);
    expect(first.watchPct).toBe(0);
    expect(first.positionSeconds).toBe(600);
    const later = applyWatchReport(
      { segments: first.segments, durationSeconds: first.durationSeconds, lastWatchAt: first.lastWatchAt },
      { segments: [[0, 600]], positionSeconds: 600, durationSeconds: 600 },
      at(300), // 300 s × 2.5 = 750 s allowed ≥ 600 s
    );
    expect(later.accepted).toBe(true);
    expect(later.watchPct).toBe(100);
  });

  it('a smaller reported duration cannot shrink the video', () => {
    const out = applyWatchReport({ segments: [[0, 50]], durationSeconds: 100, lastWatchAt: t0 }, { segments: [[0, 5]], positionSeconds: 5, durationSeconds: 5 }, at(5));
    expect(out.durationSeconds).toBe(100);
    expect(out.watchPct).toBe(50);
  });

  it('clamps ranges to the duration and ignores junk', () => {
    const out = applyWatchReport(empty, { segments: [[-5, 8], ['x', 3], [9, 9], [5, 'y']], positionSeconds: -3, durationSeconds: 100 }, t0);
    expect(out.segments).toEqual([[0, 8]]);
    expect(out.positionSeconds).toBe(0);
  });
});

describe('YouTube links', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?t=10', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ&feature=share', 'dQw4w9WgXcQ'],
    ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('%s', (url, id) => expect(youTubeId(url)).toBe(id));

  it('a file link is not YouTube', () => {
    expect(youTubeId('https://cdn.example.com/fire-safety.mp4')).toBeNull();
    expect(youTubeId('https://notyoutube.com/watch?v=dQw4w9WgXcQ')).toBeNull();
  });
});

describe('lessons open in order (FR-9)', () => {
  const mods = [
    { id: 11, sortOrder: 0, title: 'Video 1' },
    { id: 12, sortOrder: 1, title: 'Quiz 1' },
    { id: 13, sortOrder: 2, title: 'Video 2' },
  ];
  it('the first lesson is always open', () => expect(lockedReason(mods, new Set(), 11)).toBeNull());
  it('a later lesson waits for every earlier one', () => {
    expect(lockedReason(mods, new Set(), 12)).toMatch(/Video 1/);
    expect(lockedReason(mods, new Set([11]), 13)).toMatch(/Quiz 1/);
    expect(lockedReason(mods, new Set([11, 12]), 13)).toBeNull();
  });
});
