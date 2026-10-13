'use client';

/**
 * Clock-dial time picker — pick hours then minutes on the face (click or
 * drag), with an AM/PM toggle. Emits "HH:MM" (24h).
 *
 * Times before `min` (or at/under it when `strict`) are greyed out on the dial
 * and can't be confirmed. `notBeforeNow` keeps `min` pinned to the live clock
 * while the picker is open, and adds a "Now" shortcut.
 */

import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';
import { localHHMM } from '@/lib/localTime';

interface Props {
  value?: string;
  onChange: (value: string) => void;
  min?: string;
  /** strict=true also rejects the min itself (check-out must be AFTER in). */
  strict?: boolean;
  /** Reject anything before the current time (live — re-checked every 20s). */
  notBeforeNow?: boolean;
  placeholder?: string;
  disabled?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const SIZE = 224;
const C = SIZE / 2;
const R = 84;

export default function TimeSelect({ value, onChange, min, strict, notBeforeNow, placeholder = '--:--', disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<'hour' | 'minute'>('hour');
  const [pm, setPm] = useState(false);
  const [h, setH] = useState(9);
  const [m, setM] = useState(0);
  const [now, setNow] = useState(() => localHHMM());
  const ref = useRef<HTMLDivElement>(null);
  const dialRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  // Effective lower bound: the live clock (inclusive) or the caller's min.
  const lower = notBeforeNow ? (min && min > now ? min : now) : min;
  const lowerStrict = !notBeforeNow || (!!min && min > now) ? !!strict : false;

  const isBad = (t: string) => !!lower && (lowerStrict ? t <= lower : t < lower);

  useEffect(() => {
    if (!open) return;
    const tick = setInterval(() => setNow(localHHMM()), 20_000);
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      clearInterval(tick);
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const openPicker = () => {
    const fresh = localHHMM();
    setNow(fresh);
    const base = value && /^\d{2}:\d{2}$/.test(value) ? value : fresh;
    const [vh, vm] = base.split(':').map(Number);
    setH(vh); setM(vm); setPm(vh >= 12);
    setStage('hour');
    setOpen(true);
  };

  const cur = `${pad(h)}:${pad(m)}`;
  const curBad = isBad(cur);
  const valueBad = !!value && isBad(value);

  const confirm = () => {
    if (curBad) return;
    onChange(cur);
    setOpen(false);
  };

  const useNow = () => {
    const fresh = localHHMM();
    const [nh, nm] = fresh.split(':').map(Number);
    setNow(fresh);
    setH(nh); setM(nm); setPm(nh >= 12);
    setStage('minute');
  };

  // Hour face n (1-12) → 24h hour under the current AM/PM.
  const hourFor = (n: number, isPm: boolean) => (n === 12 ? (isPm ? 12 : 0) : isPm ? n + 12 : n);
  // Whole hour is unusable when even its last minute is before the bound.
  const hourBad = (hr: number) => !!lower && (lowerStrict ? `${pad(hr)}:59` <= lower : `${pad(hr)}:59` < lower);
  const halfBad = (isPm: boolean) => Array.from({ length: 12 }, (_, i) => hourBad(isPm ? 12 + i : i)).every(Boolean);

  const faceDisabled = (n: number) => {
    if (stage === 'hour') return hourBad(hourFor(n, pm));
    return isBad(`${pad(h)}:${pad(n === 12 ? 0 : n * 5)}`);
  };

  const pointToValue = (clientX: number, clientY: number) => {
    const rect = dialRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
    return deg;
  };

  const applyDeg = (deg: number) => {
    if (stage === 'hour') {
      const n = Math.round(deg / 30) % 12 || 12;
      const hr = hourFor(n, pm);
      if (hourBad(hr)) return;
      setH(hr);
      // Land on a usable minute — e.g. the current hour only allows minutes from now.
      if (isBad(`${pad(hr)}:${pad(m)}`)) {
        const ok = Array.from({ length: 60 }, (_, i) => i).find((mm) => !isBad(`${pad(hr)}:${pad(mm)}`));
        if (ok !== undefined) setM(ok);
      }
    } else {
      const mm = Math.round(deg / 6) % 60;
      if (!isBad(`${pad(h)}:${pad(mm)}`)) setM(mm);
    }
  };

  const onPointerDown = (e: React.PointerEvent) => {
    dragging.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const deg = pointToValue(e.clientX, e.clientY);
    if (deg !== null) applyDeg(deg);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragging.current) return;
    const deg = pointToValue(e.clientX, e.clientY);
    if (deg !== null) applyDeg(deg);
  };
  const onPointerUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    if (stage === 'hour') setStage('minute');
  };

  const hh12 = h % 12 === 0 ? 12 : h % 12;
  const angle = stage === 'hour' ? (hh12 / 12) * 360 : (m / 60) * 360;
  const hx = C + R * Math.sin((angle * Math.PI) / 180);
  const hy = C - R * Math.cos((angle * Math.PI) / 180);
  const onFace = stage === 'hour' || m % 5 === 0;

  const hint = !lower
    ? null
    : curBad
      ? notBeforeNow && lower === now
        ? `Pick ${now} (now) or later`
        : `Must be ${lowerStrict ? 'after' : 'at or after'} ${lower}`
      : null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="flex h-9 w-full items-center justify-between rounded-lg border px-3 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)] disabled:opacity-50"
        style={{
          borderColor: valueBad ? 'var(--color-danger)' : 'var(--border-main)',
          backgroundColor: 'var(--bg-card)',
          color: valueBad ? 'var(--color-danger)' : value ? 'var(--text-primary)' : 'var(--text-muted)',
        }}
      >
        <span className="tabular-nums">{value || placeholder}</span>
        <Clock className="h-4 w-4" style={{ color: valueBad ? 'var(--color-danger)' : 'var(--text-muted)' }} />
      </button>
      {valueBad && !open && (
        <span className="mt-0.5 block text-[11px]" style={{ color: 'var(--color-danger)' }}>
          Already passed — pick {notBeforeNow ? 'a time from now onwards' : `after ${lower}`}
        </span>
      )}

      {open && (
        <div
          role="dialog"
          className="absolute z-50 mt-1 w-[272px] rounded-2xl border p-4 shadow-2xl"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
        >
          {/* Header — HH : MM + AM/PM */}
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-1 text-3xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
              {(['hour', 'minute'] as const).map((s, i) => (
                <span key={s} className="flex items-center gap-1">
                  {i === 1 && <span style={{ color: 'var(--text-muted)' }}>:</span>}
                  <button
                    type="button"
                    onClick={() => setStage(s)}
                    className="rounded-xl px-2.5 py-1 transition-colors"
                    style={stage === s
                      ? { backgroundColor: 'var(--primary)', color: '#fff' }
                      : { backgroundColor: 'var(--bg-subtle)' }}
                  >
                    {pad(s === 'hour' ? hh12 : m)}
                  </button>
                </span>
              ))}
            </div>
            <div className="flex flex-col overflow-hidden rounded-lg border" style={{ borderColor: 'var(--border-main)' }}>
              {(['AM', 'PM'] as const).map((p) => {
                const isPm = p === 'PM';
                const dis = halfBad(isPm);
                const on = isPm === pm;
                return (
                  <button
                    key={p}
                    type="button"
                    disabled={dis}
                    onClick={() => {
                      setPm(isPm);
                      setH((x) => (isPm ? (x % 12) + 12 : x % 12));
                    }}
                    className="px-2.5 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-35"
                    style={on
                      ? { backgroundColor: 'var(--primary)', color: '#fff' }
                      : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="mb-1 text-center text-[11px] font-medium" style={{ color: 'var(--text-muted)' }}>
            {stage === 'hour' ? 'Select hour' : 'Select minute'}
          </p>

          {/* Dial */}
          <div
            ref={dialRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className="relative mx-auto touch-none select-none rounded-full"
            style={{ width: SIZE, height: SIZE, backgroundColor: 'var(--bg-subtle)', cursor: 'pointer' }}
          >
            <svg className="pointer-events-none absolute inset-0" width={SIZE} height={SIZE}>
              <line x1={C} y1={C} x2={hx} y2={hy} stroke="var(--primary)" strokeWidth={2} />
              <circle cx={C} cy={C} r={4} fill="var(--primary)" />
              <circle cx={hx} cy={hy} r={18} fill="var(--primary)" />
              {!onFace && <circle cx={hx} cy={hy} r={3} fill="#fff" />}
            </svg>
            {Array.from({ length: 12 }, (_, i) => {
              const n = i + 1;
              const a = ((n / 12) * 360 - 90) * (Math.PI / 180);
              const label = stage === 'hour' ? String(n) : pad(n === 12 ? 0 : n * 5);
              const active = onFace && (stage === 'hour' ? hh12 === n : m === (n === 12 ? 0 : n * 5));
              const dis = faceDisabled(n);
              return (
                <span
                  key={n}
                  className="pointer-events-none absolute flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-sm font-semibold tabular-nums"
                  style={{
                    left: C + R * Math.cos(a),
                    top: C + R * Math.sin(a),
                    color: active ? '#fff' : dis ? 'var(--text-muted)' : 'var(--text-primary)',
                    opacity: dis && !active ? 0.35 : 1,
                    textDecoration: dis && !active ? 'line-through' : undefined,
                  }}
                >
                  {label}
                </span>
              );
            })}
          </div>

          <p
            className="mt-2 min-h-[16px] text-center text-[11px] font-medium"
            style={{ color: hint ? 'var(--color-danger)' : 'var(--text-muted)' }}
          >
            {hint ?? (notBeforeNow ? `Now ${now} — earlier times are disabled` : ' ')}
          </p>

          {/* Actions */}
          <div className="mt-2 flex items-center justify-between">
            {notBeforeNow ? (
              <button
                type="button"
                onClick={useNow}
                className="rounded-lg px-2 py-1.5 text-xs font-semibold"
                style={{ color: 'var(--primary)' }}
              >
                Now
              </button>
            ) : <span />}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg px-3 py-1.5 text-xs font-semibold"
                style={{ color: 'var(--text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirm}
                disabled={curBad}
                className="rounded-lg px-4 py-1.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
                style={{ backgroundColor: 'var(--primary)' }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
