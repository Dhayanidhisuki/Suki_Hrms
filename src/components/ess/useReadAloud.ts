'use client';

/**
 * Read an announcement aloud (2026-12-12), for the acknowledgement letter.
 *
 * Two sources, best first:
 *   1. HR's recorded voice note for the chosen language (a person's voice —
 *      works on every phone, including ones with no Tamil/Hindi voice).
 *   2. The device's own read-aloud (Web Speech `speechSynthesis`), when it has
 *      a voice for the language.
 * `listenedInFull` turns true only when playback reaches the end without the
 * listener skipping ahead (voice note: at least 90% of it actually played).
 *
 * The device voice speaks one short piece at a time (Chrome cuts off long
 * utterances), and "pause" stops after the current piece and resumes from it —
 * `speechSynthesis.pause()` is unreliable on Android.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

export type ListenSource = 'TTS' | 'VOICE_NOTE';

/** One spoken piece; `para` is the paragraph to highlight (-1 title, -2 agreement line). */
interface Piece { para: number; text: string }

const SPEECH_LANG: Record<string, string> = { en: 'en-IN', ta: 'ta-IN', hi: 'hi-IN' };

const EMPTY: SpeechSynthesisVoice[] = [];
let voiceCache: SpeechSynthesisVoice[] = EMPTY;
const hasSpeech = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
function voicesSnapshot() {
  if (!hasSpeech()) return EMPTY;
  if (voiceCache.length === 0) {
    const v = window.speechSynthesis.getVoices();
    if (v.length) voiceCache = v;
  }
  return voiceCache;
}
function subscribeVoices(cb: () => void) {
  if (!hasSpeech()) return () => {};
  const on = () => { voiceCache = window.speechSynthesis.getVoices(); cb(); };
  window.speechSynthesis.addEventListener('voiceschanged', on);
  return () => window.speechSynthesis.removeEventListener('voiceschanged', on);
}

function pickVoice(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | null {
  const norm = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-');
  const want = (SPEECH_LANG[lang] ?? lang).toLowerCase();
  const prefix = want.split('-')[0];
  return voices.find((v) => norm(v) === want)
    ?? voices.find((v) => norm(v).startsWith(`${prefix}-`) || norm(v) === prefix)
    ?? null;
}

/** Paragraphs → short pieces (sentences, at most ~220 characters). */
export function splitForSpeech(title: string, paragraphs: string[], ackText: string): Piece[] {
  const out: Piece[] = [{ para: -1, text: title }];
  paragraphs.forEach((p, i) => {
    const sentences = p.match(/[^.!?।]+[.!?।]*\s*/g) ?? [p];
    let buf = '';
    for (const s of sentences) {
      if ((buf + s).length > 220 && buf) { out.push({ para: i, text: buf.trim() }); buf = ''; }
      buf += s;
    }
    if (buf.trim()) out.push({ para: i, text: buf.trim() });
  });
  out.push({ para: -2, text: ackText });
  return out;
}

export function useReadAloud(opts: { language: string; title: string; paragraphs: string[]; ackText: string; voiceNoteUrl: string | null; rate: number }) {
  const { language, title, paragraphs, ackText, voiceNoteUrl, rate } = opts;
  const voices = useSyncExternalStore(subscribeVoices, voicesSnapshot, () => EMPTY);
  const voice = useMemo(() => pickVoice(voices, language), [voices, language]);
  const source: ListenSource | null = voiceNoteUrl ? 'VOICE_NOTE' : voice ? 'TTS' : null;
  const pieces = useMemo(() => splitForSpeech(title, paragraphs, ackText), [title, paragraphs, ackText]);

  const key = `${language}|${voiceNoteUrl ?? ''}`;
  // Each piece of state remembers the language it belongs to, so switching
  // language resets it without a state update inside an effect.
  const [playingFor, setPlayingFor] = useState<string | null>(null);
  const [activePara, setActivePara] = useState<number | null>(null);
  const [progressOf, setProgressOf] = useState<{ key: string; value: number }>({ key: '', value: 0 });
  const [listened, setListened] = useState<{ key: string; source: ListenSource } | null>(null);
  const setPlaying = useCallback((on: boolean) => setPlayingFor(on ? key : null), [key]);
  const setProgress = useCallback((value: number) => setProgressOf({ key, value }), [key]);

  const gen = useRef(0);
  const nextPiece = useRef(0);
  const rateRef = useRef(rate);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const played = useRef({ seconds: 0, last: 0 });

  useEffect(() => {
    rateRef.current = rate;
    if (audioRef.current) audioRef.current.playbackRate = rate;
  }, [rate]);

  const stopAll = useCallback(() => {
    gen.current += 1;
    if (hasSpeech()) window.speechSynthesis.cancel();
    audioRef.current?.pause();
  }, []);

  // A change of language (or leaving the letter) stops playback and starts the
  // next listen from the top.
  useEffect(() => {
    nextPiece.current = 0;
    played.current = { seconds: 0, last: 0 };
    const audio = audioRef.current;
    audioRef.current = null;
    return () => {
      gen.current += 1;
      if (hasSpeech()) window.speechSynthesis.cancel();
      audio?.pause();
      audioRef.current?.pause();
    };
  }, [key]);

  const play = useCallback(() => {
    if (!source) return;
    stopAll();
    const myGen = gen.current;
    setPlaying(true);

    if (source === 'TTS') {
      const speak = (i: number) => {
        if (myGen !== gen.current) return;
        if (i >= pieces.length) {
          setPlaying(false);
          setActivePara(null);
          setProgress(1);
          nextPiece.current = 0;
          setListened({ key, source: 'TTS' });
          return;
        }
        nextPiece.current = i;
        const u = new SpeechSynthesisUtterance(pieces[i].text);
        u.lang = voice?.lang ?? SPEECH_LANG[language] ?? language;
        if (voice) u.voice = voice;
        u.rate = rateRef.current;
        u.onstart = () => { if (myGen === gen.current) { setActivePara(pieces[i].para); setProgress(i / pieces.length); } };
        u.onend = () => speak(i + 1);
        u.onerror = (e) => {
          // 'interrupted' / 'canceled' come from our own stop; anything else ends the listen.
          if (myGen !== gen.current || e.error === 'interrupted' || e.error === 'canceled') return;
          setPlaying(false);
          setActivePara(null);
        };
        window.speechSynthesis.speak(u);
      };
      speak(nextPiece.current);
      return;
    }

    if (!audioRef.current) {
      const audio = new Audio(voiceNoteUrl!);
      audio.preload = 'auto';
      audio.addEventListener('play', () => { audio.playbackRate = rateRef.current; });
      audio.addEventListener('timeupdate', () => {
        const delta = audio.currentTime - played.current.last;
        // Only steady playback counts — a jump forward (seek) does not.
        if (delta > 0 && delta < 1.5) played.current.seconds += delta;
        played.current.last = audio.currentTime;
        if (audio.duration) setProgress(audio.currentTime / audio.duration);
      });
      audio.addEventListener('ended', () => {
        setPlaying(false);
        setProgress(1);
        if (audio.duration && played.current.seconds >= audio.duration * 0.9) setListened({ key, source: 'VOICE_NOTE' });
        played.current = { seconds: 0, last: 0 };
      });
      audio.addEventListener('pause', () => setPlaying(false));
      audio.addEventListener('error', () => setPlaying(false));
      audioRef.current = audio;
    }
    audioRef.current.play().catch(() => setPlaying(false));
  }, [source, stopAll, pieces, voice, language, voiceNoteUrl, key, setPlaying, setProgress]);

  const pause = useCallback(() => {
    stopAll();
    setPlaying(false);
    setActivePara(null);
  }, [stopAll, setPlaying]);

  const restart = useCallback(() => {
    stopAll();
    nextPiece.current = 0;
    played.current = { seconds: 0, last: 0 };
    if (audioRef.current) audioRef.current.currentTime = 0;
    setProgress(0);
    setActivePara(null);
    setPlaying(false);
  }, [stopAll, setPlaying, setProgress]);

  const done = listened?.key === key ? listened.source : null;
  const playing = playingFor === key;
  const progress = progressOf.key === key ? progressOf.value : 0;
  return {
    /** Where the voice comes from, or null when this device cannot read this language aloud. */
    source,
    playing,
    activePara: playing ? activePara : null,
    progress,
    /** Set once playback reached the end in this language: the source it was heard from. */
    listenedInFull: done,
    play,
    pause,
    restart,
  };
}
