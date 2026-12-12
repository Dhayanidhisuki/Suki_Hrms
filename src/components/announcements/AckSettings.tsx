'use client';

/**
 * The "Acknowledgement" part of the announcement form (2026-12-12): whether
 * employees must agree, the agreement line, a due date, Tamil / Hindi
 * translations, and recorded voice notes per language (upload a file or
 * record in the browser). Voice notes need a saved draft to attach to.
 */

import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Trash2, Upload } from 'lucide-react';
import { Button, DateInput, SearchableSelect, useToast } from '@/components/ui';

export type AckLang = 'en' | 'ta' | 'hi';
export interface AckTranslation { title: string; body: string; ackText: string }
export interface AckFormState {
  ackMode: string;
  ackText: string;
  ackDueAt: string; // yyyy-mm-dd
  translations: Record<'ta' | 'hi', AckTranslation>;
}
export interface VoiceNoteInfo { fileName: string; mimeType: string; path: string }

export const EMPTY_TRANSLATION: AckTranslation = { title: '', body: '', ackText: '' };
export const EMPTY_ACK: AckFormState = {
  ackMode: 'NONE',
  ackText: '',
  ackDueAt: '',
  translations: { ta: { ...EMPTY_TRANSLATION }, hi: { ...EMPTY_TRANSLATION } },
};

export const ACK_MODE_OPTIONS = [
  { value: 'NONE', label: 'Not needed' },
  { value: 'REQUESTED', label: 'Requested — a banner and reminders, can wait' },
  { value: 'REQUIRED', label: 'Required — must agree before using HRMS' },
];

export const LANGS: Array<{ code: AckLang; label: string }> = [
  { code: 'en', label: 'English' },
  { code: 'ta', label: 'Tamil' },
  { code: 'hi', label: 'Hindi' },
];

export const defaultAckLine = (title: string) => `I have read and understood "${title || 'this announcement'}" and agree to follow it.`;

/** API payload fields from the form state. */
export function ackPayload(s: AckFormState) {
  const tr = (t: AckTranslation) => ({ title: t.title.trim() || undefined, body: t.body.trim() || undefined, ackText: t.ackText.trim() || undefined });
  return {
    ackMode: s.ackMode,
    ackText: s.ackMode === 'NONE' ? null : s.ackText.trim() || null,
    // The due date means "by the end of that day".
    ackDueAt: s.ackMode !== 'NONE' && s.ackDueAt ? new Date(`${s.ackDueAt}T23:59:59`).toISOString() : null,
    translations: { ta: tr(s.translations.ta), hi: tr(s.translations.hi) },
  };
}

/** Form state from a stored announcement. */
export function ackFormFrom(a: { ackMode?: string; ackText?: string | null; ackDueAt?: string | null; translationsJson?: string | null }): AckFormState {
  let parsed: Record<string, Partial<AckTranslation>> = {};
  try { parsed = a.translationsJson ? JSON.parse(a.translationsJson) : {}; } catch { parsed = {}; }
  const t = (code: 'ta' | 'hi') => ({ title: parsed[code]?.title ?? '', body: parsed[code]?.body ?? '', ackText: parsed[code]?.ackText ?? '' });
  const due = a.ackDueAt ? new Date(a.ackDueAt) : null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    ackMode: a.ackMode ?? 'NONE',
    ackText: a.ackText ?? '',
    ackDueAt: due ? `${due.getFullYear()}-${pad(due.getMonth() + 1)}-${pad(due.getDate())}` : '',
    translations: { ta: t('ta'), hi: t('hi') },
  };
}

export function parseVoiceNotes(json: string | null | undefined): Partial<Record<AckLang, VoiceNoteInfo>> {
  try { return json ? JSON.parse(json) : {}; } catch { return {}; }
}

interface Props {
  value: AckFormState;
  onChange: (next: AckFormState) => void;
  title: string;
  /** The saved draft's id — voice notes attach to it. Null on a new, unsaved form. */
  draftId: number | null;
  voiceNotes: Partial<Record<AckLang, VoiceNoteInfo>>;
  onVoiceNotesChange: (next: Partial<Record<AckLang, VoiceNoteInfo>>) => void;
  onPreview: () => void;
}

const labelClass = 'mb-1 block text-xs font-medium';

export function AckSettings({ value, onChange, title, draftId, voiceNotes, onVoiceNotesChange, onPreview }: Props) {
  const [tab, setTab] = useState<'ta' | 'hi'>('ta');
  const on = value.ackMode !== 'NONE';
  const set = (patch: Partial<AckFormState>) => onChange({ ...value, ...patch });
  const setTr = (code: 'ta' | 'hi', patch: Partial<AckTranslation>) =>
    onChange({ ...value, translations: { ...value.translations, [code]: { ...value.translations[code], ...patch } } });
  const filled = (code: 'ta' | 'hi') => Object.values(value.translations[code]).some((v) => v.trim());

  return (
    <div className="rounded-lg border p-3" style={{ borderColor: 'var(--border-main)' }}>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[280px] flex-1">
          <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>Acknowledgement</span>
          <SearchableSelect value={value.ackMode} options={ACK_MODE_OPTIONS} onChange={(v) => v !== '' && set({ ackMode: String(v) })} />
        </div>
        {on && (
          <div>
            <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>Acknowledge by (optional)</span>
            <DateInput value={value.ackDueAt} onChange={(e) => set({ ackDueAt: e.target.value })} className="form-control" />
          </div>
        )}
        {on && <Button size="sm" variant="secondary" onClick={onPreview}>Preview as employee</Button>}
      </div>

      {on && (
        <div className="mt-3 space-y-3">
          <div>
            <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>Agreement line the employee ticks</span>
            <input
              value={value.ackText}
              onChange={(e) => set({ ackText: e.target.value })}
              placeholder={defaultAckLine(title)}
              maxLength={1000}
              className="form-control"
            />
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              {value.ackMode === 'REQUIRED'
                ? 'Opens full screen after login, on desktop and mobile, until the employee agrees. '
                : 'Shown once after login with a “Later” option, then as a banner on Announcements. '}
              Each agreement is stored with the time, wording, language and device, and cannot be changed.
            </p>
          </div>

          <div className="rounded-lg p-3" style={{ background: 'var(--bg-subtle)' }}>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>Other languages (optional)</span>
              {(['ta', 'hi'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setTab(code)}
                  className="rounded-md px-2.5 py-1 text-xs font-semibold"
                  style={tab === code ? { background: 'var(--text-primary)', color: 'var(--bg-card)' } : { color: 'var(--text-secondary)', border: '1px solid var(--border-main)' }}
                >
                  {code === 'ta' ? 'Tamil' : 'Hindi'}{filled(code) ? ' ✓' : ''}
                </button>
              ))}
            </div>
            <div className="space-y-2">
              <input value={value.translations[tab].title} onChange={(e) => setTr(tab, { title: e.target.value })} placeholder={`Title in ${tab === 'ta' ? 'Tamil' : 'Hindi'}`} className="form-control" maxLength={200} />
              <textarea value={value.translations[tab].body} onChange={(e) => setTr(tab, { body: e.target.value })} placeholder={`Announcement text in ${tab === 'ta' ? 'Tamil' : 'Hindi'}…`} rows={4} className="form-control" />
              <input value={value.translations[tab].ackText} onChange={(e) => setTr(tab, { ackText: e.target.value })} placeholder={`Agreement line in ${tab === 'ta' ? 'Tamil' : 'Hindi'}`} className="form-control" maxLength={1000} />
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--text-muted)' }}>
              Employees can switch language on the letter. Anything left blank shows in English.
            </p>
          </div>

          <div>
            <span className={labelClass} style={{ color: 'var(--text-secondary)' }}>Voice notes (optional)</span>
            {draftId ? (
              <div className="space-y-1.5">
                {LANGS.map((l) => (
                  <VoiceNoteRow key={l.code} draftId={draftId} lang={l} note={voiceNotes[l.code] ?? null} onChange={(n) => {
                    const next = { ...voiceNotes };
                    if (n) next[l.code] = n; else delete next[l.code];
                    onVoiceNotesChange(next);
                  }} />
                ))}
              </div>
            ) : (
              <p className="text-xs" style={{ color: 'var(--text-muted)' }}>Create the draft first, then record or upload a voice note for each language.</p>
            )}
            <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
              The Listen button plays your recording; without one the employee&apos;s device reads the text aloud (most phones have English, not all have Tamil or Hindi).
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

function VoiceNoteRow({ draftId, lang, note, onChange }: { draftId: number; lang: { code: AckLang; label: string }; note: VoiceNoteInfo | null; onChange: (n: VoiceNoteInfo | null) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const recRef = useRef<MediaRecorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!recording) return;
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [recording]);
  useEffect(() => () => { recRef.current?.stream.getTracks().forEach((t) => t.stop()); }, []);

  const upload = async (file: Blob, name: string) => {
    setBusy(true);
    try {
      const body = new FormData();
      body.append('file', file, name);
      const res = await fetch(`/api/platform/announcement/${draftId}/voice-note?lang=${lang.code}`, { method: 'POST', body });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Upload failed');
      onChange(json.voiceNotes?.[lang.code] ?? null);
      setVersion((v) => v + 1);
      toast.success(`${lang.label} voice note saved.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/platform/announcement/${draftId}/voice-note?lang=${lang.code}`, { method: 'DELETE' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Could not remove it');
      onChange(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not remove it');
    } finally {
      setBusy(false);
    }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const mime = (rec.mimeType || type || 'audio/webm').split(';')[0];
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
        void upload(new Blob(chunks, { type: mime }), `voice-${lang.code}.${ext}`);
      };
      recRef.current = rec;
      setSeconds(0);
      rec.start();
      setRecording(true);
    } catch {
      toast.error('The microphone is not available — allow it in the browser, or upload a recording.');
    }
  };

  const stopRecording = () => {
    recRef.current?.stop();
    recRef.current = null;
    setRecording(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2" style={{ borderColor: 'var(--border-light)' }}>
      <span className="w-16 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>{lang.label}</span>
      {note && !recording ? (
        <>
          <audio controls preload="none" className="h-8 max-w-[260px] flex-1" src={`/api/platform/announcement/${draftId}/voice-note?lang=${lang.code}&v=${version}`} />
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => void remove()} style={{ color: 'var(--color-danger)' }} aria-label={`Remove ${lang.label} voice note`}>
            <Trash2 size={14} />
          </Button>
        </>
      ) : recording ? (
        <>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--color-danger)' }}>
            <span className="h-2 w-2 animate-pulse rounded-full" style={{ background: 'var(--color-danger)' }} /> Recording {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
          </span>
          <Button size="xs" variant="danger" leftIcon={<Square size={12} />} onClick={stopRecording}>Stop and save</Button>
        </>
      ) : (
        <span className="text-xs" style={{ color: 'var(--text-muted)' }}>None</span>
      )}
      {!recording && (
        <span className="ml-auto flex gap-1.5">
          <Button size="xs" variant="secondary" leftIcon={<Mic size={12} />} disabled={busy} onClick={() => void startRecording()}>
            {note ? 'Re-record' : 'Record'}
          </Button>
          <Button size="xs" variant="secondary" leftIcon={<Upload size={12} />} disabled={busy} loading={busy} onClick={() => fileRef.current?.click()}>
            Upload
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,audio/webm"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f, f.name); }}
          />
        </span>
      )}
    </div>
  );
}
