'use client';

/**
 * Clock-dial time picker — click the face to pick hours then minutes, with
 * an AM/PM toggle. Shows "--:--" until picked; options before `min` (or
 * at/under min when strict) are rejected on OK. Emits "HH:MM" (24h).
 */

import { useEffect, useRef, useState } from 'react';
import { Clock } from 'lucide-react';

interface Props {
  value?: string;
  onChange: (value: string) => void;
  min?: string;
  /** strict=true also rejects the min itself (check-out must be AFTER in). */
  strict?: boolean;
  placeholder?: string;
  disabled?: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');

export default function TimeSelect({ value, onChange, min, strict, placeholder = '--:--', disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<'hour' | 'minute'>('hour');
  const [pm, setPm] = useState(false);
  const [h, setH] = useState(9);
  const [m, setM] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const openPicker = () => {
    const [vh, vm] = (value ?? '').split(':').map(Number);
    if (!Number.isNaN(vh)) { setH(vh); setM(Number.isNaN(vm) ? 0 : vm); setPm(vh >= 12); }
    else setPm(new Date().getHours() >= 12);
    setStage('hour');
    setOpen(true);
  };

  const invalid = () => {
    const t = `${pad(h)}:${pad(m)}`;
    return !!min && (strict ? t <= min : t < min);
  };

  const confirm = () => {
    if (invalid()) return;
    onChange(`${pad(h)}:${pad(m)}`);
    setOpen(false);
  };

  const pickFace = (n: number) => {
    if (stage === 'hour') {
      // Face number 1-12 → 24h via the AM/PM toggle.
      setH(n === 12 ? (pm ? 12 : 0) : pm ? n + 12 : n);
      setStage('minute');
    } else {
      setM(n === 12 ? 0 : n * 5);
    }
  };

  const selFace = stage === 'hour'
    ? (h % 12 === 0 ? 12 : h % 12)
    : (m === 0 ? 12 : m / 5);
  const angle = (selFace / 12) * 360;

  const hh12 = h % 12 === 0 ? 12 : h % 12;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        disabled={disabled}
        onClick={openPicker}
        className="flex h-9 w-full items-center justify-between rounded-lg border px-3 text-sm focus:outline-none focus:ring-1 focus:ring-[var(--primary)] disabled:opacity-50"
        style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', color: value ? 'var(--text-primary)' : 'var(--text-muted)' }}
      >
        <span className="tabular-nums">{value || placeholder}</span>
        <Clock className="h-4 w-4" style={{ color: 'var(--text-muted)' }} />
      </button>

      {open && (
        <div
          className="absolute z-50 mt-1 w-60 rounded-2xl border p-3 shadow-xl"
          style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
        >
          {/* Header — HH : MM + AM/PM */}
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-baseline gap-1 text-2xl font-bold tabular-nums" style={{ color: 'var(--text-primary)' }}>
              <button
                type="button"
                onClick={() => setStage('hour')}
                className="rounded-lg px-2 py-0.5"
                style={stage === 'hour' ? { backgroundColor: 'var(--primary)', color: '#fff' } : { backgroundColor: 'var(--bg-subtle)' }}
              >
                {pad(hh12)}
              </button>
              <span>:</span>
              <button
                type="button"
                onClick={() => setStage('minute')}
                className="rounded-lg px-2 py-0.5"
                style={stage === 'minute' ? { backgroundColor: 'var(--primary)', color: '#fff' } : { backgroundColor: 'var(--bg-subtle)' }}
              >
                {pad(m)}
              </button>
            </div>
            <div className="flex flex-col gap-1">
              {(['AM', 'PM'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPm(p === 'PM')}
                  className="rounded-md px-2 py-0.5 text-[11px] font-bold"
                  style={(p === 'PM') === pm
                    ? { backgroundColor: 'var(--primary)', color: '#fff' }
                    : { backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}
                >
                  {p}
                </button>
              ))}
            </div>
          </div>

          {/* Dial */}
          <div className="relative mx-auto h-44 w-44 rounded-full" style={{ backgroundColor: 'var(--bg-subtle)' }}>
            {/* hand */}
            <div
              className="absolute left-1/2 top-1/2 h-[2px] origin-left"
              style={{
                width: 56,
                backgroundColor: 'var(--primary)',
                transform: `rotate(${angle - 90}deg)`,
              }}
            />
            <div className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full" style={{ backgroundColor: 'var(--primary)' }} />
            {Array.from({ length: 12 }, (_, i) => {
              const n = i + 1;
              const a = ((n / 12) * 360 - 90) * (Math.PI / 180);
              const r = 70;
              const label = stage === 'hour' ? String(n) : pad(n === 12 ? 0 : n * 5);
              const active = selFace === n;
              return (
                <button
                  key={n}
                  type="button"
                  onClick={() => pickFace(n)}
                  className="absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-xs font-semibold tabular-nums transition-colors"
                  style={{
                    left: 88 + r * Math.cos(a),
                    top: 88 + r * Math.sin(a),
                    backgroundColor: active ? 'var(--primary)' : 'transparent',
                    color: active ? '#fff' : 'var(--text-primary)',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {min && invalid() && (
            <p className="mt-1.5 text-center text-[10px]" style={{ color: 'var(--color-danger)' }}>
              Must be {strict ? 'after' : 'at or after'} {min}
            </p>
          )}

          {/* Actions */}
          <div className="mt-2 flex justify-end gap-2">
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
              disabled={invalid()}
              className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              style={{ backgroundColor: 'var(--primary)' }}
            >
              OK
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
