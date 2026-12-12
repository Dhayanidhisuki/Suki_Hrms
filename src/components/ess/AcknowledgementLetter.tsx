'use client';

/**
 * The acknowledgement letter (2026-12-12): an announcement that asks the
 * employee to agree, like the terms screen of a phone app — on desktop a
 * centred letter, on a phone a full-screen sheet with the agree bar pinned to
 * the bottom.
 *
 *   sealed envelope (company seal) → tap → the letter opens
 *   → read or Listen (HR's voice note, else the device's voice), in English /
 *     Tamil / Hindi where HR gave a translation
 *   → scroll to the end (or listen in full) → tick the agreement line → I agree
 *   → "Acknowledged" with the time and a PDF copy.
 *
 * REQUIRED cannot be closed until agreed; REQUESTED offers "Later".
 * The server stamps the time, wording, fingerprint, IP and device.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, Eye, FileText, Pause, Play, RotateCcw, Volume2, X } from 'lucide-react';
import { Button, FilePreviewModal, StatusBadge } from '@/components/ui';
import { fetchCurrentUser } from '@/lib/currentUser';
import { useReadAloud } from './useReadAloud';

export interface AckLanguageView {
  code: string;
  title: string;
  body: string;
  ackText: string;
  translated: boolean;
  voiceNoteUrl: string | null;
}

export interface AckRecord {
  id: number;
  acknowledgedAt: string;
  language: string;
  listenedInFull: boolean;
}

export interface AckAnnouncement {
  id: number;
  title: string;
  body: string;
  category: string;
  priority: string;
  publishedAt: string | null;
  attachmentUrl?: string | null;
  attachmentMimeType?: string | null;
  ackMode?: string;
  ackText?: string;
  ackDueAt?: string | null;
  languages?: AckLanguageView[];
  acknowledgement?: AckRecord | null;
}

const LANG_NAME: Record<string, string> = { en: 'English', ta: 'தமிழ்', hi: 'हिन्दी' };
const LANG_EN: Record<string, string> = { en: 'English', ta: 'Tamil', hi: 'Hindi' };
const RATES = [0.75, 1, 1.25, 1.5];
const LANG_PREF = 'hrms.ack.language';

const dateOnly = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : null;
const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const initials = (name: string | null) =>
  (name ?? 'HR').split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || 'HR';

function deviceChannel(): 'MOBILE' | 'DESKTOP' {
  if (typeof window === 'undefined') return 'DESKTOP';
  return window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768 ? 'MOBILE' : 'DESKTOP';
}

export function isAckPending(a: AckAnnouncement) {
  return !!a.ackMode && a.ackMode !== 'NONE' && !a.acknowledgement;
}

interface Props {
  item: AckAnnouncement;
  /** Start on the sealed envelope (the login popup) rather than the open letter. */
  sealed?: boolean;
  /** The login popup: a REQUIRED one cannot be closed until agreed. Opened from the list it can. */
  blocking?: boolean;
  /** False for a login with no employee record: it can read but not agree. */
  canAcknowledge?: boolean;
  onAcknowledged: (ack: AckRecord) => void;
  /** Close without agreeing — offered for REQUESTED, and once already agreed. */
  onClose?: () => void;
  /** "Later" label for the close button while still pending (REQUESTED). */
  laterLabel?: string;
  /** "3 of 5" when several are queued. */
  position?: string;
}

export function AcknowledgementLetter({ item, sealed = false, blocking = false, canAcknowledge = true, onAcknowledged, onClose, laterLabel = 'Later', position }: Props) {
  const languages = useMemo<AckLanguageView[]>(
    () => item.languages?.length ? item.languages : [{ code: 'en', title: item.title, body: item.body, ackText: item.ackText ?? '', translated: true, voiceNoteUrl: null }],
    [item],
  );
  const [lang, setLang] = useState(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem(LANG_PREF) : null;
    return languages.some((l) => l.code === saved) ? saved! : 'en';
  });
  const view = languages.find((l) => l.code === lang) ?? languages[0];
  const paragraphs = useMemo(() => view.body.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean), [view.body]);

  const [stage, setStage] = useState<'envelope' | 'opening' | 'letter' | 'done'>(sealed && isAckPending(item) ? 'envelope' : 'letter');
  const openedAt = useRef<string | null>(sealed ? null : new Date().toISOString());
  const [company, setCompany] = useState<string | null>(null);
  const logo = useCompanyLogo();
  const [rate, setRate] = useState(1);
  const [ticked, setTicked] = useState(false);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [saved, setSaved] = useState<AckRecord | null>(item.acknowledgement ?? null);
  const endRef = useRef<HTMLDivElement>(null);

  const pending = !saved && item.ackMode !== 'NONE';
  const required = item.ackMode === 'REQUIRED';
  const canClose = !!onClose && (!pending || !required || !blocking);

  const voice = useReadAloud({ language: lang, title: view.title, paragraphs, ackText: view.ackText, voiceNoteUrl: view.voiceNoteUrl, rate });

  useEffect(() => {
    let live = true;
    fetchCurrentUser().then((u) => { if (live) setCompany(u?.companyName ?? null); });
    return () => { live = false; };
  }, []);

  // "Read to the end": the last line of the letter has come into view.
  useEffect(() => {
    const el = endRef.current;
    if (!el || stage !== 'letter') return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setReachedEnd(true); }, { threshold: 0.6 });
    io.observe(el);
    return () => io.disconnect();
  }, [stage]);

  // Escape closes only what may be closed.
  useEffect(() => {
    if (!canClose) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canClose, onClose]);

  const openEnvelope = () => {
    openedAt.current = new Date().toISOString();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setStage(reduced ? 'letter' : 'opening');
    if (!reduced) window.setTimeout(() => setStage('letter'), 900);
  };

  const chooseLanguage = (code: string) => {
    setLang(code);
    window.localStorage.setItem(LANG_PREF, code);
  };

  const agree = useCallback(async () => {
    if (!ticked || busy) return;
    setBusy(true);
    setError(null);
    voice.pause();
    try {
      const res = await fetch(`/api/workforce/my-announcements/${item.id}/acknowledge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          language: lang,
          listenedInFull: !!voice.listenedInFull,
          listenSource: voice.listenedInFull,
          openedAt: openedAt.current,
          channel: deviceChannel(),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not record your acknowledgement — please try again');
      const ack: AckRecord = json.acknowledgement;
      setSaved(ack);
      setStage('done');
      onAcknowledged(ack);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not record your acknowledgement — please try again');
    } finally {
      setBusy(false);
    }
  }, [ticked, busy, voice, item.id, lang, onAcknowledged]);

  if (previewing && item.attachmentUrl) {
    return (
      <FilePreviewModal
        open
        onClose={() => setPreviewing(false)}
        title={item.title}
        source={item.attachmentUrl}
        fileName={decodeURIComponent(item.attachmentUrl.split('?')[0].split('/').pop() || 'attachment')}
      />
    );
  }

  const due = dateOnly(item.ackDueAt);
  const overdue = !!item.ackDueAt && pending && new Date(item.ackDueAt) < new Date();
  const canAgree = canAcknowledge && ticked && !busy;
  const agreeUnlocked = reachedEnd || !!voice.listenedInFull;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-stretch justify-center sm:items-center sm:p-6 backdrop-blur-sm"
      style={{ background: 'rgba(15, 17, 20, 0.6)' }}
      role="dialog"
      aria-modal="true"
      aria-label={`${pending ? 'Acknowledgement' : 'Announcement'}: ${item.title}`}
      onClick={canClose && stage !== 'envelope' ? onClose : undefined}
    >
      {(stage === 'envelope' || stage === 'opening') && (
        <div className="flex w-full items-center justify-center p-5" onClick={(e) => e.stopPropagation()}>
          <Envelope
            logo={logo}
            company={company}
            title={item.title}
            category={item.category}
            due={due}
            required={required}
            opening={stage === 'opening'}
            position={position}
            onOpen={openEnvelope}
          />
        </div>
      )}

      {(stage === 'letter' || stage === 'done') && (
        <div
          className="ack-letter flex h-full w-full flex-col overflow-hidden sm:h-auto sm:max-h-[90vh] sm:max-w-[680px] sm:rounded-2xl"
          style={{ background: 'var(--bg-card)', boxShadow: '0 30px 60px -20px rgba(0,0,0,0.45)' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Letterhead */}
          <div className="flex items-start gap-3 border-b px-5 pb-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-7 sm:pt-5" style={{ borderColor: 'var(--border-main)' }}>
            <Seal logo={logo} text={initials(company)} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: 'var(--text-muted)' }}>
                {company ?? 'Human Resources'} · {item.category}
              </p>
              <h2 className="mt-0.5 text-lg font-bold leading-snug sm:text-xl" style={{ color: 'var(--text-primary)' }}>{view.title}</h2>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                {item.publishedAt && <span>Issued {dateOnly(item.publishedAt)}</span>}
                {pending && (
                  <StatusBadge tone={overdue ? 'danger' : required ? 'warning' : 'info'}>
                    {required ? 'Acknowledgement required' : 'Please acknowledge'}{due ? ` · by ${due}` : ''}
                  </StatusBadge>
                )}
                {saved && <StatusBadge tone="success" dot>Acknowledged {dateOnly(saved.acknowledgedAt)}</StatusBadge>}
                {position && <span>{position}</span>}
              </div>
            </div>
            {canClose && (
              <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 rounded-lg p-2 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-muted)' }}>
                <X size={18} />
              </button>
            )}
          </div>

          {stage === 'done' && saved ? (
            <DonePanel saved={saved} title={view.title} onClose={onClose} />
          ) : (
            <>
              {/* Language and read-aloud */}
              <div className="flex flex-wrap items-center gap-2 border-b px-5 py-2.5 sm:px-7" style={{ borderColor: 'var(--border-light)', background: 'var(--bg-subtle)' }}>
                {languages.length > 1 && (
                  <div className="flex rounded-lg border p-0.5" role="group" aria-label="Language" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
                    {languages.map((l) => (
                      <button
                        key={l.code}
                        type="button"
                        onClick={() => chooseLanguage(l.code)}
                        aria-pressed={l.code === lang}
                        className="min-h-[32px] rounded-md px-2.5 text-xs font-semibold"
                        style={l.code === lang ? { background: 'var(--text-primary)', color: 'var(--bg-card)' } : { color: 'var(--text-secondary)' }}
                      >
                        {LANG_NAME[l.code] ?? l.code}
                      </button>
                    ))}
                  </div>
                )}
                {voice.source ? (
                  <>
                    <button
                      type="button"
                      onClick={voice.playing ? voice.pause : voice.play}
                      className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-3 text-xs font-bold"
                      style={{ background: 'var(--text-primary)', color: 'var(--bg-card)' }}
                    >
                      {voice.playing ? <Pause size={14} /> : voice.progress > 0 && voice.progress < 1 ? <Play size={14} /> : <Volume2 size={14} />}
                      {voice.playing ? 'Pause' : voice.progress > 0 && voice.progress < 1 ? 'Resume' : 'Listen'}
                    </button>
                    {voice.progress > 0 && (
                      <button type="button" onClick={voice.restart} aria-label="Start again" className="rounded-lg p-2 hover:bg-[var(--bg-hover)]" style={{ color: 'var(--text-secondary)' }}>
                        <RotateCcw size={14} />
                      </button>
                    )}
                    <select
                      value={rate}
                      onChange={(e) => setRate(Number(e.target.value))}
                      aria-label="Reading speed"
                      className="min-h-[32px] rounded-md border bg-transparent px-1.5 text-xs"
                      style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
                    >
                      {RATES.map((r) => <option key={r} value={r}>{r}×</option>)}
                    </select>
                    <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                      {voice.listenedInFull
                        ? <span className="inline-flex items-center gap-1" style={{ color: 'var(--color-success-text)' }}><CheckCircle2 size={12} /> Listened in full</span>
                        : voice.source === 'VOICE_NOTE' ? 'Recorded by HR' : 'Read by this device'}
                    </span>
                  </>
                ) : (
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    <Volume2 size={12} className="mr-1 inline" />
                    This device has no {LANG_EN[lang] ?? lang} voice to read aloud{languages.length > 1 && lang !== 'en' ? ' — try English, or ask HR for a voice note' : ''}.
                  </span>
                )}
                {voice.progress > 0 && voice.progress < 1 && (
                  <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: 'var(--border-light)' }}>
                    <div className="h-full transition-[width] duration-300" style={{ width: `${Math.round(voice.progress * 100)}%`, background: 'var(--text-primary)' }} />
                  </div>
                )}
              </div>

              {/* The letter */}
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-7" style={{ color: 'var(--text-primary)' }}>
                {!view.translated && lang !== 'en' && (
                  <p className="mb-3 rounded-lg px-3 py-2 text-xs" style={{ background: 'var(--color-info-bg)', color: 'var(--color-info-text)' }}>
                    HR has not given this in {LANG_EN[lang]}; it is shown in English.
                  </p>
                )}
                <div className="space-y-3 text-[15px] leading-relaxed sm:text-[14.5px]">
                  {paragraphs.map((p, i) => (
                    <p
                      key={i}
                      className="-mx-2 rounded-md px-2 py-0.5 transition-colors"
                      style={voice.activePara === i ? { background: 'var(--color-warning-bg)', boxShadow: 'inset 3px 0 0 var(--color-warning)' } : undefined}
                    >
                      {p}
                    </p>
                  ))}
                </div>

                {item.attachmentUrl && (
                  <div className="mt-4">
                    {item.attachmentMimeType?.startsWith('image/') && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.attachmentUrl} alt="" className="mb-2 max-h-48 w-full rounded-xl border object-cover" style={{ borderColor: 'var(--border-light)' }} />
                    )}
                    <button
                      type="button"
                      onClick={() => setPreviewing(true)}
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border px-3 text-sm font-semibold"
                      style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
                    >
                      {item.attachmentMimeType === 'application/pdf' ? <FileText size={15} /> : <Eye size={15} />} View the attached document
                    </button>
                  </div>
                )}
                <div ref={endRef} className="h-px" />
              </div>

              {/* Agree bar */}
              {pending ? (
                <div className="border-t px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-7 sm:pb-5" style={{ borderColor: 'var(--border-main)', background: 'var(--bg-card)' }}>
                  <label
                    className={`flex min-h-[44px] items-start gap-3 rounded-xl border px-3 py-2.5 ${agreeUnlocked && canAcknowledge ? 'cursor-pointer' : 'cursor-not-allowed opacity-60'}`}
                    style={{ borderColor: ticked ? 'var(--text-primary)' : 'var(--border-main)', background: ticked ? 'var(--bg-subtle)' : undefined }}
                  >
                    <input
                      type="checkbox"
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--text-primary)]"
                      checked={ticked}
                      disabled={!agreeUnlocked || !canAcknowledge}
                      onChange={(e) => setTicked(e.target.checked)}
                    />
                    <span
                      className="text-sm font-medium leading-snug rounded"
                      style={{ color: 'var(--text-primary)', background: voice.activePara === -2 ? 'var(--color-warning-bg)' : undefined }}
                    >
                      {view.ackText}
                    </span>
                  </label>
                  <p className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {!canAcknowledge
                      ? 'This login has no employee record, so it cannot acknowledge.'
                      : agreeUnlocked
                        ? 'Your agreement is recorded with the date, time and language, and kept in your HR records.'
                        : 'Read to the end of the letter, or listen to it in full, to agree.'}
                  </p>
                  {error && <p className="mt-1.5 text-xs font-semibold" style={{ color: 'var(--color-danger-text)' }}>{error}</p>}
                  <div className="mt-3 flex gap-2">
                    {canClose && (
                      <Button variant="secondary" onClick={onClose} className="flex-1 sm:flex-none">{laterLabel}</Button>
                    )}
                    <Button variant="primary" onClick={() => void agree()} disabled={!canAgree} loading={busy} className="flex-1">
                      I agree
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex justify-end border-t px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-7 sm:pb-4" style={{ borderColor: 'var(--border-main)' }}>
                  {saved && (
                    <a href={`/api/platform/announcement-acknowledgements/${saved.id}/pdf`} className="mr-auto inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                      <Download size={15} /> Acknowledgement PDF
                    </a>
                  )}
                  {onClose && <Button variant="secondary" onClick={onClose}>Close</Button>}
                </div>
              )}
            </>
          )}
        </div>
      )}

      <style jsx global>{`
        @keyframes ack-envelope-in { from { opacity: 0; transform: translateY(18px) scale(0.96); } to { opacity: 1; transform: none; } }
        @keyframes ack-flap-open { from { transform: rotateX(0deg); } to { transform: rotateX(180deg); } }
        @keyframes ack-letter-rise { 0% { transform: translateY(0); } 100% { transform: translateY(-46%); } }
        @keyframes ack-seal-pulse { 0%, 100% { box-shadow: 0 0 0 0 rgba(0,0,0,0.25); } 50% { box-shadow: 0 0 0 10px rgba(0,0,0,0); } }
        @keyframes ack-letter-in { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: none; } }
        .ack-letter { animation: ack-letter-in 0.35s ease-out; }
        @media (prefers-reduced-motion: reduce) {
          .ack-letter, .ack-envelope, .ack-flap, .ack-paper, .ack-seal { animation: none !important; }
        }
      `}</style>
    </div>
  );
}

/** The company's logo as an object URL, fetched once per page; null when it has none. */
let logoRequest: Promise<string | null> | null = null;
function loadCompanyLogo(): Promise<string | null> {
  logoRequest ??= fetch('/api/workforce/company-logo')
    .then(async (res) => (res.ok ? URL.createObjectURL(await res.blob()) : null))
    .catch(() => null);
  return logoRequest;
}

/** undefined while loading, then the logo URL or null. */
function useCompanyLogo(): string | null | undefined {
  const [logo, setLogo] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadCompanyLogo().then((url) => { if (live) setLogo(url); });
    return () => { live = false; };
  }, []);
  return logo;
}

/**
 * The company's mark: its own logo on a white badge (wide wordmarks fit), or —
 * for a company with no logo uploaded — its initials on a round seal.
 */
function Seal({ logo, text, size, pulse = false }: { logo: string | null | undefined; text: string; size: number; pulse?: boolean }) {
  const pulseAnim = pulse ? 'ack-seal-pulse 2s ease-in-out infinite' : undefined;
  if (logo !== null) {
    return (
      <span
        className="ack-seal flex shrink-0 items-center justify-center rounded-2xl"
        style={{
          height: size,
          minWidth: size,
          maxWidth: size * 2.8,
          padding: Math.round(size * 0.14),
          background: '#ffffff',
          border: '1px solid var(--border-main)',
          boxShadow: '0 6px 16px -6px rgba(0,0,0,0.35)',
          animation: pulseAnim,
        }}
      >
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} alt="Company logo" className="h-full w-auto max-w-full object-contain" />
        ) : (
          <span className="h-full w-full" />
        )}
      </span>
    );
  }
  return (
    <span
      className="ack-seal flex shrink-0 items-center justify-center rounded-full font-bold tracking-wide"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.32,
        color: 'var(--bg-card)',
        background: 'radial-gradient(circle at 35% 30%, color-mix(in srgb, var(--text-primary) 70%, white) 0%, var(--text-primary) 62%)',
        border: `${Math.max(2, size / 22)}px solid color-mix(in srgb, var(--text-primary) 80%, white)`,
        animation: pulseAnim,
      }}
    >
      {text}
    </span>
  );
}

function Envelope({ logo, company, title, category, due, required, opening, position, onOpen }: {
  logo: string | null | undefined; company: string | null; title: string; category: string; due: string | null; required: boolean; opening: boolean; position?: string; onOpen: () => void;
}) {
  return (
    <div className="ack-envelope w-full max-w-[420px] text-center" style={{ animation: 'ack-envelope-in 0.45s ease-out' }}>
      <p className="mb-4 text-xs font-semibold uppercase tracking-[0.14em]" style={{ color: 'rgba(255,255,255,0.8)' }}>
        {required ? 'Please read and acknowledge' : 'A letter for you'}{position ? ` · ${position}` : ''}
      </p>
      <button
        type="button"
        onClick={onOpen}
        disabled={opening}
        aria-label={`Open: ${title}`}
        className="relative block w-full focus:outline-none"
        style={{ perspective: 900 }}
      >
        {/* Body */}
        <div className="relative mx-auto aspect-[3/2] w-full overflow-hidden rounded-2xl" style={{ background: 'var(--bg-card)', boxShadow: '0 30px 60px -18px rgba(0,0,0,0.55)' }}>
          {/* The letter inside, rising when opened */}
          <div
            className="ack-paper absolute inset-x-[7%] top-[14%] h-[80%] rounded-lg border px-4 pt-4 text-left"
            style={{ background: 'var(--bg-surface, var(--bg-card))', borderColor: 'var(--border-light)', animation: opening ? 'ack-letter-rise 0.7s 0.35s ease-out forwards' : undefined }}
          >
            <div className="h-2 w-1/3 rounded" style={{ background: 'var(--border-main)' }} />
            <div className="mt-2 h-2 w-2/3 rounded" style={{ background: 'var(--border-light)' }} />
            <div className="mt-1.5 h-2 w-1/2 rounded" style={{ background: 'var(--border-light)' }} />
          </div>
          {/* Front pocket */}
          <div className="absolute inset-0" style={{ background: 'linear-gradient(160deg, transparent 49.6%, var(--bg-subtle) 50%), linear-gradient(200deg, transparent 49.6%, var(--bg-subtle) 50%)' }} />
          <div className="absolute inset-x-0 bottom-0 px-5 pb-4 text-left">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: 'var(--text-muted)' }}>From {company ?? 'Human Resources'} · {category}</p>
            <p className="mt-0.5 line-clamp-2 text-[15px] font-bold leading-snug" style={{ color: 'var(--text-primary)' }}>{title}</p>
            {due && <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>Acknowledge by {due}</p>}
          </div>
        </div>
        {/* Flap */}
        <div
          className="ack-flap pointer-events-none absolute inset-x-0 top-0 h-[56%] origin-top"
          style={{ transformStyle: 'preserve-3d', animation: opening ? 'ack-flap-open 0.5s ease-in forwards' : undefined }}
        >
          <div
            className="absolute inset-0 rounded-t-2xl"
            style={{ background: 'var(--bg-subtle)', clipPath: 'polygon(0 0, 100% 0, 50% 100%)', filter: 'drop-shadow(0 2px 2px rgba(0,0,0,0.08))', backfaceVisibility: 'hidden' }}
          />
        </div>
        {/* Seal on the flap tip */}
        {!opening && (
          <span className="absolute left-1/2 top-[56%] -translate-x-1/2 -translate-y-1/2">
            <Seal logo={logo} text={initials(company)} size={64} pulse />
          </span>
        )}
      </button>
      <p className="mt-5 text-sm font-semibold" style={{ color: '#fff' }}>{opening ? 'Opening…' : 'Tap the seal to open'}</p>
    </div>
  );
}

function DonePanel({ saved, title, onClose }: { saved: AckRecord; title: string; onClose?: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
      <span className="flex h-16 w-16 items-center justify-center rounded-full" style={{ background: 'var(--color-success-bg)', color: 'var(--color-success-text)' }}>
        <CheckCircle2 size={34} />
      </span>
      <h3 className="mt-4 text-lg font-bold" style={{ color: 'var(--text-primary)' }}>Acknowledged</h3>
      <p className="mt-1 max-w-sm text-sm" style={{ color: 'var(--text-secondary)' }}>
        You agreed to “{title}” on {dateTime(saved.acknowledgedAt)}{saved.listenedInFull ? ', after listening to it in full' : ''}.
      </p>
      <div className="mt-6 flex w-full max-w-xs flex-col gap-2 pb-[env(safe-area-inset-bottom)] sm:flex-row sm:justify-center">
        <a
          href={`/api/platform/announcement-acknowledgements/${saved.id}/pdf`}
          className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-4 text-sm font-semibold"
          style={{ borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}
        >
          <Download size={15} /> Download a copy
        </a>
        {onClose && <Button variant="primary" onClick={onClose}>Continue</Button>}
      </div>
    </div>
  );
}
