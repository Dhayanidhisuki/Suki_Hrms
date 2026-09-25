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
  className?: string;
}

/**
 * Mic icon for the global search bar — browser-native speech-to-text only,
 * no server round trip. Activates only on explicit click (never auto-starts),
 * and degrades to a disabled, titled button when the browser doesn't support
 * the Web Speech API at all (e.g. Firefox).
 */
export default function VoiceSearchButton({ onTranscript, className }: VoiceSearchButtonProps) {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    setSupported(!!getSpeechRecognitionCtor());
  }, []);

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
    recognition.interimResults = false;
    recognition.onresult = (e) => {
      const transcript = e.results[e.results.length - 1]?.[0]?.transcript;
      if (transcript) onTranscript(transcript);
    };
    recognition.onerror = (e) => {
      setError(
        e.error === 'not-allowed' || e.error === 'permission-denied'
          ? 'Microphone permission denied.'
          : 'Could not hear that — try again.'
      );
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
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
  );
}
