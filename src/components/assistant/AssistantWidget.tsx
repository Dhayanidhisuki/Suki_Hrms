'use client';

import { useTestMode } from '@/lib/learning/testMode';
import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Bot, BookOpen, Send, Volume2, VolumeX, X } from 'lucide-react';
import { fetchCurrentUser, type CurrentUser } from '@/lib/currentUser';
import { buildRouteRegistry, type RegistryEntry } from '@/lib/assistant/routeRegistry';
import { matchIntent } from '@/lib/assistant/matchIntent';
import { findPageContext } from '@/lib/assistant/pageContext';
import VoiceSearchButton from './VoiceSearchButton';
import AssistantRobot from './AssistantRobot';
import ReadingText from './ReadingText';
import './pluto.css';
import { usePlutoStatus } from './usePlutoStatus';
import { usePlutoRoam } from './usePlutoRoam';
import { usePlutoEntrance } from './usePlutoEntrance';

interface ChatMessage {
  id: number;
  from: 'user' | 'assistant';
  text: string;
  goTo?: { label: string; route: string };
  candidates?: RegistryEntry[];
}

const PAGE_QUESTION = /what can i do here|explain this page|explain here|help.*this page/;
const GREETING_TEXT = 'Hi! Ask me things like "how do I apply leave" or "what can I do here".';
const GREETING = /^(hi+|hello+|hey+|good (morning|afternoon|evening)|namaste)[.! ]*$/;
const POLITE = /^(thanks?|thank you|thx|bye|goodbye|ok|okay)[.! ]*$/;

/** How long Pluto leafs through the book before it starts reading an answer. */
const LOOKUP_MS = 1_100;

function answerFor(query: string, registry: RegistryEntry[], pathname: string): ChatMessage {
  const norm = query.toLowerCase();

  if (GREETING.test(norm)) {
    return { id: Date.now(), from: 'assistant', text: GREETING_TEXT };
  }
  if (POLITE.test(norm)) {
    return { id: Date.now(), from: 'assistant', text: "Happy to help! Ask me anything about navigating the app." };
  }

  if (PAGE_QUESTION.test(norm)) {
    const ctx = findPageContext(pathname, registry);
    if (!ctx) {
      return { id: Date.now(), from: 'assistant', text: "I don't have details on this specific page yet, but you can use the sidebar to explore its actions." };
    }
    return {
      id: Date.now(),
      from: 'assistant',
      text: [ctx.purpose, ...ctx.actions.map((a) => `• ${a}`)].join('\n'),
      goTo: { label: ctx.page, route: ctx.route },
    };
  }

  const { best, candidates } = matchIntent(query, registry);
  if (best) {
    const { entry } = best;
    const text = entry.actions.length
      ? [entry.purpose, ...entry.actions.map((a) => `• ${a}`)].join('\n')
      : entry.purpose;
    return { id: Date.now(), from: 'assistant', text, goTo: { label: entry.page, route: entry.route } };
  }

  if (candidates.length > 0) {
    return {
      id: Date.now(),
      from: 'assistant',
      text: "I found a few things that might match — which did you mean?",
      candidates: candidates.map((c) => c.entry),
    };
  }

  return {
    id: Date.now(),
    from: 'assistant',
    text: "I'm not sure about that one yet. Try asking things like \"how do I apply leave\" or \"what can I do here\".",
  };
}

/**
 * Floating bottom-right assistant — shown to every signed-in user; its
 * answers stay scoped because the route registry filters out pages the
 * caller can't see. Purely deterministic: matches the question against the
 * app's own route registry, no LLM call.
 */
export default function AssistantWidget() {
  const router = useRouter();
  const pathname = usePathname();
  const testMode = useTestMode();
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [teaserVisible, setTeaserVisible] = useState(true);
  const [teaserFading, setTeaserFading] = useState(false);
  const [input, setInput] = useState('');
  const [speaking, setSpeaking] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 0, from: 'assistant', text: GREETING_TEXT },
  ]);
  /** Pluto is leafing through the book for the last question. */
  const [lookingUp, setLookingUp] = useState(false);
  /** The answer being read out word by word. */
  const [reading, setReading] = useState<number | null>(null);
  const pending = useRef<{ timer: ReturnType<typeof setTimeout>; deliver: () => void } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nextMsgId = useRef(1);

  // Edge-docked launcher: parked half off the right screen edge — only its
  // curved face shows — so it never covers content. Hover (or an open
  // panel) slides it out fully; the motion gives the "runs out from the
  // edge" effect.
  const launchRef = useRef<HTMLButtonElement>(null);
  // Idle a minute → Pluto plays along the bottom of the screen; back → home fast.
  const roaming = usePlutoRoam(launchRef, open);
  // Just signed in → Pluto drops in from the top and bounces twice.
  const dropping = usePlutoEntrance(launchRef);

  useEffect(() => {
    let cancelled = false;
    fetchCurrentUser().then((data) => {
      if (!cancelled) setMe(data);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, open, lookingUp, reading]);

  useEffect(() => () => clearTimeout(pending.current?.timer), []);

  // What Pluto knows about the signed-in employee right now (pending
  // requests, a fresh decision, clock-in/out, the next holiday).
  const pluto = usePlutoStatus(me);
  const [tipIndex, setTipIndex] = useState(0);
  const tip = pluto.tips[tipIndex % pluto.tips.length];
  // Hover label: explains what Pluto is pointing at, else just its name.
  const waiting = pluto.pending;
  const hoverLabel = waiting > 0 ? `Pluto · ${waiting} request${waiting === 1 ? '' : 's'} waiting for approval` : 'Pluto';

  // Tip bubble: pops up every 25 seconds with the next tip, stays ~7s, fades
  // out. (Hidden while the chat is open — see the render below.)
  useEffect(() => {
    let fade: ReturnType<typeof setTimeout>;
    let gone: ReturnType<typeof setTimeout>;
    let first = true;
    const show = () => {
      if (!first) setTipIndex((i) => i + 1);
      first = false;
      setTeaserFading(false);
      setTeaserVisible(true);
      fade = setTimeout(() => setTeaserFading(true), 7_000);
      gone = setTimeout(() => setTeaserVisible(false), 7_500);
    };
    show();
    const every = setInterval(show, 25_000);
    return () => {
      clearInterval(every);
      clearTimeout(fade);
      clearTimeout(gone);
    };
  }, []);

  const registry = buildRouteRegistry(me);

  const send = (text: string, viaVoice = false) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const userMsg: ChatMessage = { id: nextMsgId.current++, from: 'user', text: trimmed };
    const reply: ChatMessage = { ...answerFor(trimmed, registry, pathname), id: nextMsgId.current++ };
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // A question asked while the last one is still being looked up: put that
    // answer on the page first so the two stay in order.
    if (pending.current) {
      clearTimeout(pending.current.timer);
      pending.current.deliver();
    }
    setReading(null);
    setInput('');
    setMessages((prev) => [...prev, userMsg]);
    // Asked by speaking → answer by speaking too, by default. Typed
    // questions stay silent unless the reader clicks "Read aloud" themselves.
    const deliver = () => {
      pending.current = null;
      setLookingUp(false);
      setMessages((prev) => [...prev, reply]);
      if (!calm) setReading(reply.id);
      if (viaVoice) speak(reply);
    };
    if (calm) {
      deliver();
      return;
    }
    setLookingUp(true);
    pending.current = { timer: setTimeout(deliver, LOOKUP_MS), deliver };
  };

  const close = () => {
    setOpen(false);
    setReading(null); // reopening shows the answer in full
  };

  const speak = (msg: ChatMessage) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(msg.text.replace(/•/g, ''));
    // A cancelled utterance ends late — it must not clear the one after it.
    const finished = () => setSpeaking((id) => (id === msg.id ? null : id));
    utterance.onend = finished;
    utterance.onerror = finished;
    setSpeaking(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeaking(null);
  };

  const busy = lookingUp || reading !== null || speaking !== null;

  // Switched off while an online course test is open (Learning BRD FR-15).
  if (testMode) return null;

  return (
    <>
      <button
        ref={launchRef}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={open ? 'Close Pluto' : hoverLabel}
        data-label={hoverLabel}
        className="assistant-launcher assistant-launcher--robot fixed bottom-2 right-0 z-50 flex items-center justify-center transition-transform duration-300 ease-out"
        // Only `transform` (hover, hiding) eases by CSS; the idle play animates `translate` itself.
        style={{ transitionProperty: 'transform' }}
      >
        <AssistantRobot className="assistant-launcher__robot" excited={hovered} reading={open} busy={open && busy} moving={roaming || dropping} />
      </button>

      {!open && !roaming && !dropping && teaserVisible && tip && (
        <button
          type="button"
          onClick={() => (tip.href ? router.push(tip.href) : setOpen(true))}
          title={tip.href ? 'Open' : 'Ask Pluto'}
          className={`assistant-teaser fixed bottom-[6.25rem] right-4 z-50${teaserFading ? ' assistant-teaser--hide' : ''}`}
        >
          <span className="assistant-teaser__dot" aria-hidden="true" />
          {tip.text}
        </button>
      )}

      {open && (
        <div
          className="fixed right-6 z-50 flex h-[28rem] w-80 flex-col overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl"
          style={{ bottom: '8.25rem', maxHeight: 'calc(100vh - 9.25rem)' }}
        >
          <div className="flex items-center gap-2 border-b border-[var(--border-main)] px-4 py-3">
            <Bot className="h-4 w-4 text-[var(--primary)]" />
            <span className="text-sm font-bold text-[var(--text-primary)]">Pluto</span>
            {busy && (
              <span className="flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
                <BookOpen className="h-3 w-3" /> {lookingUp ? 'Looking it up…' : 'Reading…'}
              </span>
            )}
            <button
              type="button"
              onClick={close}
              aria-label="Close chat"
              className="ml-auto flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--bg-hover)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] whitespace-pre-line rounded-xl px-3 py-2 text-xs font-medium ${
                    m.from === 'user' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'
                  }`}
                >
                  {reading === m.id ? <ReadingText text={m.text} onDone={() => setReading(null)} /> : m.text}

                  {m.from === 'assistant' && reading !== m.id && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {m.goTo && (
                        <button
                          type="button"
                          onClick={() => router.push(m.goTo!.route)}
                          className="rounded-full bg-[var(--primary)] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          Go to {m.goTo.label} →
                        </button>
                      )}
                      {speaking === m.id ? (
                        <button type="button" onClick={stopSpeaking} className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                          <VolumeX className="h-3 w-3" /> Stop
                        </button>
                      ) : (
                        <button type="button" onClick={() => speak(m)} className="flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                          <Volume2 className="h-3 w-3" /> Read aloud
                        </button>
                      )}
                    </div>
                  )}

                  {reading !== m.id && m.candidates && m.candidates.length > 0 && (
                    <div className="mt-1.5 flex flex-col gap-1">
                      {m.candidates.map((c) => (
                        <button
                          key={c.route}
                          type="button"
                          onClick={() => router.push(c.route)}
                          className="rounded-lg border border-[var(--border-main)] px-2 py-1 text-left text-[11px] hover:bg-[var(--bg-hover)]"
                        >
                          {c.page}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {lookingUp && (
              <div className="flex w-fit items-center gap-1.5 rounded-xl bg-green-50 px-3 py-2 text-xs font-medium text-green-700">
                <BookOpen className="h-3.5 w-3.5" /> Turning the pages
                <span className="pluto-dots" aria-hidden="true"><i /><i /><i /></span>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
            className="flex items-center gap-2 border-t border-[var(--border-main)] p-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about a page or workflow, or use the mic…"
              className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
            />
            <VoiceSearchButton onInterim={(text) => setInput(text)} onTranscript={(text) => send(text, true)} />
            <button type="submit" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--primary)] text-white">
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
