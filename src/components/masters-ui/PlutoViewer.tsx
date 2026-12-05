'use client';

/**
 * Pluto's visual viewer (2026-12-04) — the "Preview how it works" screen used
 * on Masters pages (Leave Policy's sandwich rule, Bonus): the page dims like
 * the tutorial, a panel pops up with a worked example, and Pluto explains the
 * result in a speech bubble, hopping each time it changes.
 *
 *   <PlutoViewerButton title="…"><MyViewerBody /></PlutoViewerButton>   (body uses <PlutoSays>)
 *
 * Nothing in a viewer is saved: it only shows what the settings do.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Eye, X } from 'lucide-react';
import { Button } from '@/components/ui';
import AssistantRobot from '@/components/assistant/AssistantRobot';
import { bounceParts, playParts, plutoBody } from '@/components/assistant/plutoMotion';
import '@/components/assistant/pluto.css';
import './plutoViewer.css';

/** The dimmed screen and its panel. Esc, the X, "Got it" and a click outside close it. */
export function PlutoViewer({
  title,
  subtitle,
  onClose,
  footerNote = 'Nothing is saved here.',
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  footerNote?: ReactNode;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  return createPortal(
    <div className="pluto-viewer" role="dialog" aria-modal="true" aria-labelledby="pluto-viewer-title">
      <button type="button" className="pluto-viewer__backdrop" aria-label="Close preview" onClick={onClose} />
      <div className="pluto-viewer__panel">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 id="pluto-viewer-title" className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
            {subtitle && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="pluto-viewer__close" aria-label="Close preview">
            <X size={18} />
          </button>
        </div>
        <div className="space-y-3">{children}</div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>{footerNote}</span>
          <Button size="sm" variant="primary" onClick={onClose}>Got it</Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/**
 * Pluto with a speech bubble. It drops in the first time and hops whenever
 * `sayKey` changes (same bounces as the page tutorial, plutoMotion.ts).
 */
export function PlutoSays({ sayKey, headline, tone = 'primary', children }: { sayKey: string; headline: ReactNode; tone?: 'primary' | 'success' | 'warning'; children?: ReactNode }) {
  const plutoRef = useRef<HTMLDivElement>(null);
  const firstHop = useRef(true);
  const [hopping, setHopping] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const live = new Set<Animation>();
    let done = false;
    const t = setTimeout(() => {
      const body = plutoRef.current && plutoBody(plutoRef.current);
      if (!body) return;
      const b = firstHop.current ? bounceParts(body, [46 * body.k, 16 * body.k], 150 * body.k) : bounceParts(body, [40 * body.k, 14 * body.k]);
      firstHop.current = false;
      setHopping(true);
      void playParts(b.parts, live).then(() => {
        if (!done) setHopping(false);
      });
    }, firstHop.current ? 120 : 0);
    return () => {
      done = true;
      clearTimeout(t);
      live.forEach((a) => a.cancel());
    };
  }, [sayKey]);

  return (
    <div className="pluto-viewer__talk">
      <div ref={plutoRef} className="pluto-viewer__pluto" aria-hidden="true">
        <AssistantRobot className="assistant-launcher__robot" moving={hopping} />
      </div>
      <div key={sayKey} className={`pluto-viewer__bubble is-${tone}`} aria-live="polite">
        <div className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{headline}</div>
        {children}
      </div>
    </div>
  );
}

/** A section of a viewer: a bordered box with a heading and an optional note on the right. */
export function ViewerSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border p-3.5" style={{ borderColor: 'var(--border-main)' }}>
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** The eye button that opens a viewer; `children` is mounted only while it is open (so its state starts fresh). */
export function PlutoViewerButton({
  label = 'Preview how it works',
  title,
  subtitle,
  footerNote,
  children,
}: {
  label?: string;
  title: string;
  subtitle?: ReactNode;
  footerNote?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <Button size="sm" variant="secondary" leftIcon={<Eye size={15} aria-hidden="true" />} onClick={() => setOpen(true)}>
        {label}
      </Button>
      {open && (
        <PlutoViewer title={title} subtitle={subtitle} footerNote={footerNote} onClose={close}>
          {children}
        </PlutoViewer>
      )}
    </>
  );
}
