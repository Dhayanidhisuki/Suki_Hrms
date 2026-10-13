'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Bot, Send, Volume2, VolumeX, X } from 'lucide-react';
import { fetchCurrentUser, type CurrentUser } from '@/lib/currentUser';
import { buildRouteRegistry, type RegistryEntry } from '@/lib/assistant/routeRegistry';
import { matchIntent } from '@/lib/assistant/matchIntent';
import { findPageContext } from '@/lib/assistant/pageContext';
import VoiceSearchButton from './VoiceSearchButton';
import AssistantRobot from './AssistantRobot';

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
  const [me, setMe] = useState<CurrentUser | null>(null);
  const [open, setOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [teaserVisible, setTeaserVisible] = useState(true);
  // Entrance: Pluto swings down from the top on a web thread after login, says
  // hello, lets go and settles into the corner. Replays after 30 min away.
  const [intro, setIntro] = useState<'off' | 'drop' | 'hang' | 'cut'>('off');
  const [teaserFading, setTeaserFading] = useState(false);
  const [input, setInput] = useState('');
  const [speaking, setSpeaking] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    { id: 0, from: 'assistant', text: GREETING_TEXT },
  ]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nextMsgId = useRef(1);

  // Edge-docked launcher: parked half off the right screen edge — only its
  // curved face shows — so it never covers content. Hover (or an open
  // panel) slides it out fully; the motion gives the "runs out from the
  // edge" effect.
  const launchRef = useRef<HTMLButtonElement>(null);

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
  }, [messages, open]);

  useEffect(() => {
    if (typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let last = 0;
    try { last = Number(sessionStorage.getItem('pluto-intro-at') ?? 0); } catch { /* storage blocked */ }
    if (Date.now() - last < 30 * 60 * 1000) return;
    // The "played" mark is written only when the drop really starts. Writing it up
    // front broke the intro in dev: React runs effects twice, the first run marked
    // it played, and the second run then skipped it.
    const timers = [
      setTimeout(() => {
        try { sessionStorage.setItem('pluto-intro-at', String(Date.now())); } catch { /* ignore */ }
        setIntro('drop');
      }, 400),
      setTimeout(() => setIntro('hang'), 3_400), // 0.4s delay + the 3s web descent
      setTimeout(() => setIntro('cut'), 5_600),
      setTimeout(() => setIntro('off'), 6_900),
    ];
    return () => timers.forEach(clearTimeout);
  }, []);

  // "Pluto is here!!!" bubble: pops up every 10 seconds, stays ~4s, fades out.
  // (Hidden while the chat is open — see the render below.)
  useEffect(() => {
    let fade: ReturnType<typeof setTimeout>;
    let gone: ReturnType<typeof setTimeout>;
    const show = () => {
      setTeaserFading(false);
      setTeaserVisible(true);
      fade = setTimeout(() => setTeaserFading(true), 4_000);
      gone = setTimeout(() => setTeaserVisible(false), 4_500);
    };
    show();
    const every = setInterval(show, 10_000);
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
    const reply = answerFor(trimmed, registry, pathname);
    setMessages((prev) => [...prev, userMsg, reply]);
    setInput('');
    // Asked by speaking → answer by speaking too, by default. Typed
    // questions stay silent unless the reader clicks "Read aloud" themselves.
    if (viaVoice) speak(reply);
  };

  const speak = (msg: ChatMessage) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(msg.text.replace(/•/g, ''));
    utterance.onend = () => setSpeaking(null);
    setSpeaking(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  const stopSpeaking = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    setSpeaking(null);
  };

  return (
    <>
      <button
        ref={launchRef}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Pluto"
        className={`assistant-launcher${intro !== 'off' ? ' assistant-launcher--hidden' : ''} fixed z-50 flex items-center justify-center transition-transform duration-300 ease-out ${
          open ? 'bottom-6 right-6' : 'assistant-launcher--robot bottom-2 right-0'
        }`}
      >
        {open ? <X className="h-6 w-6" /> : <AssistantRobot className="assistant-launcher__robot" excited={hovered} />}
      </button>

      {intro !== 'off' && (
        <div className={`pluto-intro pluto-intro--${intro}`} aria-hidden="true">
          <div className="pluto-intro__rig">
            <div className="pluto-intro__thread" />
            <div className="pluto-intro__bubble">Pluto is here!!!</div>
            <AssistantRobot className="pluto-intro__robot" forceMood={intro === 'cut' ? 'wave' : 'webshot'} />
          </div>
        </div>
      )}

      {!open && teaserVisible && intro === 'off' && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`assistant-teaser fixed bottom-[6.25rem] right-4 z-50${teaserFading ? ' assistant-teaser--hide' : ''}`}
        >
          <span className="assistant-teaser__dot" aria-hidden="true" />
          Pluto is here!!!
        </button>
      )}

      {open && (
        <div className="fixed bottom-24 right-6 z-50 flex h-[28rem] w-80 flex-col overflow-hidden rounded-2xl border border-[var(--border-main)] bg-[var(--bg-card)] shadow-2xl">
          <div className="flex items-center gap-2 border-b border-[var(--border-main)] px-4 py-3">
            <Bot className="h-4 w-4 text-[var(--primary)]" />
            <span className="text-sm font-bold text-[var(--text-primary)]">Pluto</span>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.from === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] whitespace-pre-line rounded-xl px-3 py-2 text-xs font-medium ${
                    m.from === 'user' ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'
                  }`}
                >
                  {m.text}

                  {m.from === 'assistant' && (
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

                  {m.candidates && m.candidates.length > 0 && (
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
              className="h-8 flex-1 rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-[var(--primary)]"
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
