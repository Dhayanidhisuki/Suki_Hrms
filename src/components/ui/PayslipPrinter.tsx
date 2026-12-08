'use client';

/**
 * PayslipPrinter — the login card's hero scene (2026-12-08).
 *
 * Our own take on a "receipt printer": a low thermal printer whose paper
 * feeds upward, line by line, as a payslip — pay heads the way our payroll
 * prints them (Basic + DA, HRA, Conveyance, Special, OT; PF, ESI,
 * Professional Tax, Loan EMI; Net Pay). The HRMS inputs that feed a salary
 * sit either side as chips: attendance, leave and OT on the left, deductions
 * on the right. Each slip holds for a moment, tears off, and the next
 * employee's prints. A click on the paper tears it off early.
 *
 * Every figure and name is a fixed SAMPLE — /login is public, so nothing
 * here is fetched or real. prefers-reduced-motion shows one printed slip.
 *
 * Sizes are in em off a font size tied to the scene's height and width
 * (container query units), so the whole payslip always fits above the
 * printer and the chips keep their room beside it.
 */

import { useEffect, useState } from 'react';
import { useReducedMotion } from './useReducedMotion';

type Row = [label: string, amount: number];

interface Slip {
  id: string;
  name: string;
  dept: string;
  /** Paid days / working days. */
  paid: string;
  leave: string;
  ot: string;
  earn: Row[];
  ded: Row[];
}

/** Sample slips only. PF 12% of ₹15,000; ESI 0.75% of fixed gross up to ₹21,000. */
const SLIPS: Slip[] = [
  {
    id: '100248',
    name: 'A. KUMAR',
    dept: 'PRODUCTION',
    paid: '26 / 26',
    leave: '0 LOP',
    ot: '12.5 h',
    earn: [['BASIC + DA', 15000], ['HRA', 3000], ['CONVEYANCE', 1000], ['SPECIAL ALLOW.', 1000], ['OT 12.5 H', 1250]],
    ded: [['PF', 1800], ['ESI', 150], ['PROF. TAX', 200]],
  },
  {
    id: '100112',
    name: 'S. PRIYA',
    dept: 'FINANCE',
    paid: '26 / 26',
    leave: '1 CL',
    ot: '0 h',
    earn: [['BASIC + DA', 24000], ['HRA', 9600], ['CONVEYANCE', 1600], ['SPECIAL ALLOW.', 10800]],
    ded: [['PF', 1800], ['PROF. TAX', 200], ['LOAN EMI', 2000]],
  },
  {
    id: '100305',
    name: 'M. RAVI',
    dept: 'QUALITY',
    paid: '26 / 26',
    leave: '0 LOP',
    ot: '6 h',
    earn: [['BASIC + DA', 15000], ['HRA', 2500], ['CONVEYANCE', 800], ['SPECIAL ALLOW.', 700], ['OT 6 H', 600]],
    ded: [['PF', 1800], ['ESI', 143], ['PROF. TAX', 200]],
  },
];

const num = (v: number) => v.toLocaleString('en-IN');
const sum = (rows: Row[]) => rows.reduce((s, [, v]) => s + v, 0);

type Phase = 'boot' | 'load' | 'print' | 'hold' | 'tear';

const FEED_MS = 2300;
const TEAR_MS = 460;

const PAPER = '#f4f1ea';
const INK = '#25252a';

export interface PayslipPrinterProps {
  /** Pay month printed on the slip. */
  month?: string;
  /** Seconds before the first slip feeds (e.g. to follow the card's entrance). */
  delay?: number;
  /** Milliseconds a finished slip stays before it tears off. */
  hold?: number;
  /** For a dark surface: glass chips with white text and a lit edge on the printer. */
  dark?: boolean;
  className?: string;
}

export default function PayslipPrinter({ month = 'DEC 2026', delay = 1.4, hold = 3200, dark = false, className }: PayslipPrinterProps) {
  const reduced = useReducedMotion();
  const [idx, setIdx] = useState(0);
  const [state, setState] = useState<Phase>('boot');
  const phase: Phase = reduced ? 'hold' : state;

  useEffect(() => {
    if (reduced) return;
    const ms = state === 'boot' ? delay * 1000 : state === 'load' ? 80 : state === 'print' ? FEED_MS : state === 'hold' ? hold : TEAR_MS;
    const id = window.setTimeout(() => {
      if (state === 'tear') {
        setIdx((i) => (i + 1) % SLIPS.length);
        setState('load');
      } else {
        setState(state === 'boot' ? 'load' : state === 'load' ? 'print' : state === 'print' ? 'hold' : 'tear');
      }
    }, ms);
    return () => window.clearTimeout(id);
  }, [state, reduced, delay, hold]);

  const slip = SLIPS[idx];
  const gross = sum(slip.earn);
  const deductions = sum(slip.ded);
  const printing = phase === 'load' || phase === 'print';

  const paperStyle: React.CSSProperties =
    phase === 'boot' || phase === 'load'
      ? { transform: 'translateY(100%)' }
      : phase === 'tear'
        ? { transform: 'translateY(-22%) rotate(-5deg)', opacity: 0, transition: `transform ${TEAR_MS}ms cubic-bezier(0.3,0.7,0.2,1), opacity ${TEAR_MS}ms ease` }
        : { transform: 'translateY(0)', transition: reduced ? undefined : `transform ${FEED_MS}ms steps(42)` };

  const status = phase === 'boot' ? 'STARTING' : printing ? `PRINTING ${slip.id}` : phase === 'hold' ? 'PAYSLIP READY' : 'NEXT';

  const left: Chip[] = [
    { icon: 'clock', label: 'ATTENDANCE', value: slip.paid },
    { icon: 'calendar', label: 'LEAVE', value: slip.leave },
    { icon: 'bolt', label: 'OVERTIME', value: slip.ot },
  ];
  const right: Chip[] = slip.ded.map(([label, v], i) => ({ icon: (['shield', 'plus', 'wallet'] as const)[i % 3], label, value: `₹${num(v)}` }));

  return (
    <div aria-hidden className={`relative ${className ?? ''}`} style={{ containerType: 'size' }}>
      <style>{`
        @keyframes pp-shake { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(0.5px); } }
        @keyframes pp-led { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
        @keyframes pp-chip { 0%, 100% { border-color: rgba(255,255,255,0.9); box-shadow: 0 6px 16px -12px rgba(12,78,163,0.35); } 35% { border-color: #38bdf8; box-shadow: 0 0 0 3px rgba(56,189,248,0.22), 0 6px 16px -12px rgba(12,78,163,0.35); } }
        @keyframes pp-flow { 0% { transform: translateX(0); opacity: 0; } 20% { opacity: 1; } 100% { transform: translateX(var(--pp-dx)); opacity: 0; } }
        .pp-printing { animation: pp-shake 90ms linear infinite; }
        .pp-led-blink { animation: pp-led 360ms steps(2) infinite; }
        @keyframes pp-chip-dark { 0%, 100% { border-color: rgba(255,255,255,0.16); box-shadow: none; } 35% { border-color: #67e8f9; box-shadow: 0 0 0 3px rgba(103,232,249,0.22), 0 0 18px -4px rgba(34,211,238,0.6); } }
        .pp-chip-on { animation: pp-chip 900ms ease-in-out both; }
        .pp-chip-on-dark { animation: pp-chip-dark 900ms ease-in-out both; }
        .pp-flow { animation: pp-flow 700ms ease-in both; }
        @media (prefers-reduced-motion: reduce) { .pp-printing, .pp-led-blink, .pp-chip-on, .pp-chip-on-dark, .pp-flow { animation: none; } .pp-flow { opacity: 0; } }
      `}</style>

      <div className="absolute inset-0" style={{ fontSize: 'clamp(7.5px, min(2.75cqh, 2.55cqw), 10.5px)' }}>
        {/* HRMS inputs either side of the paper. */}
        <ChipColumn side="left" title="INPUTS" chips={left} active={printing} slipKey={idx} dark={dark} />
        <ChipColumn side="right" title="DEDUCTIONS" chips={right} active={printing} slipKey={idx} dark={dark} />

        <div className="absolute inset-0 flex flex-col items-center justify-end">
          {/* Paper: feeds up out of the slot, leaning back a little. */}
          <div className="relative z-20 min-h-0 w-[21em] flex-1" style={{ filter: 'drop-shadow(0 0.9em 1.1em rgba(2,12,40,0.28))' }}>
            <div className="absolute inset-0 overflow-hidden" style={{ transform: 'perspective(46em) rotateX(6deg)', transformOrigin: '50% 100%' }}>
              <div
                key={idx}
                onClick={() => !reduced && (state === 'hold' || state === 'print') && setState('tear')}
                title="Tear off"
                className="absolute inset-x-0 bottom-0 cursor-pointer select-none font-mono leading-[1.3]"
                style={{ color: INK, ...paperStyle }}
              >
                {/* Torn top edge. */}
                <div
                  className="h-[0.5em]"
                  style={{
                    background: `linear-gradient(-45deg, ${PAPER} 0.36em, transparent 0), linear-gradient(45deg, ${PAPER} 0.36em, transparent 0)`,
                    backgroundSize: '0.72em 0.72em',
                    backgroundPosition: 'left bottom',
                    backgroundRepeat: 'repeat-x',
                  }}
                />
                <div className="px-[1.1em] pb-[1em] pt-[0.7em]" style={{ background: `linear-gradient(180deg, #e3dfd6 0%, ${PAPER} 18%, #f7f4ee 100%)` }}>
                  <div className="text-center text-[1.25em] font-bold tracking-[0.14em]">SUKI HRMS</div>
                  <div className="text-center tracking-[0.08em]">PAYSLIP · {month}</div>
                  <Rule />
                  <Line l={`EMP ${slip.id}`} r={slip.dept} />
                  <Line l={slip.name} r={`PAID ${slip.paid.replace(/\s/g, '')}`} />
                  <Rule />
                  {slip.earn.map(([l, v]) => (
                    <Line key={l} l={l} r={num(v)} />
                  ))}
                  <Line l="GROSS" r={num(gross)} bold />
                  <Rule />
                  {slip.ded.map(([l, v]) => (
                    <Line key={l} l={l} r={num(v)} />
                  ))}
                  <Line l="DEDUCTIONS" r={num(deductions)} bold />
                  <Rule double />
                  <div className="flex items-baseline justify-between font-bold">
                    <span className="text-[1.15em]">NET PAY</span>
                    <span className="text-[1.5em]">₹{num(gross - deductions)}</span>
                  </div>
                  <Barcode id={slip.id} />
                  <div className="mt-[0.3em] text-center text-[0.8em] tracking-[0.06em] opacity-70">SAMPLE · GENERATED BY SUKI HRMS</div>
                </div>
              </div>
            </div>
          </div>

          {/* Printer: top band with the slot, then the front face. */}
          <div className={`relative z-10 -mt-[0.75em] w-[25em] shrink-0 ${printing ? 'pp-printing' : ''}`}>
            <div
              className="relative h-[4.6em] rounded-[1em]"
              style={{
                background: 'linear-gradient(180deg, #34363d 0%, #23252b 22%, #17181c 100%)',
                boxShadow: `inset 0 1px 0 rgba(255,255,255,0.14), inset 0 -0.3em 0.6em rgba(0,0,0,0.45), 0 1.4em 1.8em -0.9em rgba(2,12,40,0.6)${dark ? ', 0 0 0 1px rgba(125,211,252,0.3), 0 0 2.4em -0.5em rgba(56,189,248,0.55)' : ''}`,
              }}
            >
              <div className="absolute inset-x-[1.6em] top-[0.55em] h-[0.4em] rounded-full bg-[#050608]" style={{ boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.9), 0 1px 0 rgba(255,255,255,0.07)' }} />
              <div className="absolute inset-x-[1.3em] bottom-[0.85em] flex items-center justify-between font-mono text-[0.85em] tracking-[0.12em]">
                <span className="font-bold text-[#7c818d]">SUKI HRMS · PAYROLL</span>
                <span className="flex items-center gap-[0.6em] text-[#86efac]">
                  {status}
                  <span
                    className={`h-[0.6em] w-[0.6em] rounded-full bg-[#4ade80] ${printing ? 'pp-led-blink' : ''}`}
                    style={{ boxShadow: '0 0 0.6em 0.1em rgba(74,222,128,0.8)' }}
                  />
                </span>
              </div>
            </div>
            {/* Soft shadow on the "desk". */}
            <div className={`mx-auto -mt-[0.2em] h-[0.9em] w-[88%] rounded-[50%] blur-[6px] ${dark ? 'bg-[#22d3ee]/25' : 'bg-[#0b2a5c]/25'}`} />
          </div>
        </div>
      </div>
    </div>
  );
}

function Line({ l, r, bold }: { l: string; r: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between gap-[1em] ${bold ? 'font-bold' : ''}`}>
      <span className="truncate">{l}</span>
      <span className="shrink-0 tabular-nums">{r}</span>
    </div>
  );
}

function Rule({ double }: { double?: boolean }) {
  return <div className={`my-[0.4em] border-t border-dashed ${double ? 'border-t-2' : ''}`} style={{ borderColor: 'rgba(37,37,42,0.5)' }} />;
}

/** A barcode drawn from the employee id. */
function Barcode({ id }: { id: string }) {
  const bars = Array.from({ length: 40 }, (_, i) => ((id.charCodeAt(i % id.length) * (i + 3)) % 3) + 1);
  return (
    <div className="mt-[0.7em] flex h-[2em] items-stretch justify-center">
      {bars.map((w, i) => (
        <span key={i} style={{ width: `${w * 0.11}em`, marginRight: `${(((i * 7) % 3) + 1) * 0.1}em`, background: INK }} />
      ))}
    </div>
  );
}

interface Chip {
  icon: 'clock' | 'calendar' | 'bolt' | 'shield' | 'plus' | 'wallet';
  label: string;
  value: string;
}

function ChipColumn({ side, title, chips, active, slipKey, dark }: { side: 'left' | 'right'; title: string; chips: Chip[]; active: boolean; slipKey: number; dark: boolean }) {
  const left = side === 'left';
  return (
    <div
      className={`absolute top-[43%] flex -translate-y-1/2 flex-col gap-2 ${left ? 'left-0 items-start' : 'right-0 items-end'}`}
      style={{ width: 'calc((100cqw - 21em) / 2 - 0.9em)' }}
    >
      <span className={`px-0.5 font-mono text-[8px] font-bold tracking-[0.14em] ${dark ? 'text-white' : 'text-[#1d6fbf]/80'}`}>{title}</span>
      {chips.map((c, i) => (
        <div
          key={`${slipKey}-${c.label}`}
          className={`relative w-full rounded-xl border px-1.5 py-1.5 ${
            dark ? `border-white/15 bg-white/[0.09] ${active ? 'pp-chip-on-dark' : ''}` : `border-white bg-white/85 shadow-[0_6px_16px_-12px_rgba(12,78,163,0.35)] ${active ? 'pp-chip-on' : ''}`
          }`}
          style={{ animationDelay: `${i * 420}ms` }}
        >
          <div className={`truncate font-mono text-[8px] font-semibold leading-none tracking-[0.02em] ${dark ? 'text-white/75' : 'text-[#6b7280]'}`}>{c.label}</div>
          <div className="mt-1 flex items-center gap-1">
            <span className="grid h-4 w-4 shrink-0 place-items-center rounded-md text-white" style={{ background: left ? 'linear-gradient(135deg, #3b92f0, #1d6fbf)' : 'linear-gradient(135deg, #22d3ee, #0891b2)' }}>
              <ChipIcon name={c.icon} />
            </span>
            <span className={`truncate text-[11px] font-bold leading-tight tabular-nums ${dark ? 'text-white' : 'text-[#1f2a37]'}`}>{c.value}</span>
          </div>
          {/* A dot runs from the chip into the payslip while it prints. */}
          {active && (
            <span
              className={`pp-flow absolute top-1/2 h-1 w-1 rounded-full ${dark ? 'bg-[#67e8f9]' : 'bg-[#0ea5e9]'} ${left ? '-right-1' : '-left-1'}`}
              style={{ animationDelay: `${i * 420 + 200}ms`, ['--pp-dx' as string]: left ? '1.3em' : '-1.3em' }}
            />
          )}
        </div>
      ))}
    </div>
  );
}

function ChipIcon({ name }: { name: Chip['icon'] }) {
  const p = { width: 10, height: 10, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (name === 'clock') return <svg {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
  if (name === 'calendar') return <svg {...p}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></svg>;
  if (name === 'bolt') return <svg {...p}><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></svg>;
  if (name === 'shield') return <svg {...p}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z" /></svg>;
  if (name === 'plus') return <svg {...p}><path d="M12 5v14M5 12h14" /></svg>;
  return <svg {...p}><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M16 12h2M3 10h18" /></svg>;
}
