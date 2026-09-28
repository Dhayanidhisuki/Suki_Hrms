'use client';

import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';

// Web Speech API isn't in the standard TS lib — minimal shape for what we use.
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface VoiceSearchButtonProps {
  onTranscript: (text: string) => void;
  /** Called with partial text while the user is still speaking — lets the
   *  parent mirror it into the input so it's obvious the mic heard something. */
  onInterim?: (text: string) => void;
  className?: string;
}

const ERROR_TEXT: Record<string, string> = {
  'not-allowed': 'Microphone permission denied — allow mic access for this site and try again.',
  'permission-denied': 'Microphone permission denied — allow mic access for this site and try again.',
  'no-speech': 'Couldn\'t hear anything — try again.',
  network: 'Voice search needs internet access to the speech service.',
  'service-not-allowed': 'Voice search service isn\'t allowed in this browser.',
};

/**
 * Mic icon for the global search bar — browser-native speech-to-text only,
 * no server round trip. Activates only on explicit click (never auto-starts),
 * shows interim words via onInterim, and surfaces recognition errors visibly
 * below the button instead of hiding them in a tooltip.
 */
export default function VoiceSearchButton({ onTranscript, onInterim, className }: VoiceSearchButtonProps) {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSupported(!!getSpeechRecognitionCtor());
    return () => {
      if (errorTimer.current) clearTimeout(errorTimer.current);
      recognitionRef.current?.stop();
    };
  }, []);

  const showError = (msg: string) => {
    setError(msg);
    if (errorTimer.current) clearTimeout(errorTimer.current);
    errorTimer.current = setTimeout(() => setError(null), 5000);
  };

  const handleClick = () => {
    if (listening) {
      recognitionRef.current?.stop();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setSupported(false);
      return;
    }
    setError(null);
    const recognition = new Ctor();
    recognition.lang = 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (e) => {
      const last = e.results[e.results.length - 1];
      const transcript = last?.[0]?.transcript;
      if (!transcript) return;
      if (last.isFinal) {
        onTranscript(transcript);
      } else {
        onInterim?.(transcript);
      }
    };
    recognition.onerror = (e) => {
      showError(ERROR_TEXT[e.error] ?? 'Voice search failed — try again.');
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      showError('Voice search failed to start — try again.');
      setListening(false);
    }
  };

  if (!supported) {
    return (
      <span
        title="Voice search isn't supported in this browser"
        className={`flex h-6 w-6 shrink-0 items-center justify-center text-[var(--text-muted)] opacity-40 ${className ?? ''}`}
      >
        <MicOff className="h-3.5 w-3.5" />
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        title={error ?? (listening ? 'Listening… click to stop' : 'Search by voice')}
        aria-label="Voice search"
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors ${
          listening ? 'animate-pulse bg-red-100 text-red-600' : 'text-[var(--text-muted)] hover:text-[var(--primary)]'
        } ${className ?? ''}`}
      >
        <Mic className="h-3.5 w-3.5" />
      </button>
      {error && (
        <div className="absolute right-0 top-full z-50 mt-1 w-56 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 shadow-lg">
          {error}
        </div>
      )}
    </>
  );
}
