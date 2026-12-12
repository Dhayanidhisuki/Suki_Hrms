/**
 * Announcement acknowledgement (2026-12-12).
 *
 * HR marks an announcement NONE / REQUESTED / REQUIRED. REQUIRED opens full
 * screen after login (desktop and mobile) until the employee agrees;
 * REQUESTED shows a banner and can wait. Each acceptance is one permanent
 * AnnouncementAcknowledgement row: the content fingerprint, the agreement line
 * exactly as shown, the language, time spent, whether it was listened to in
 * full (device read-aloud or HR's recorded voice note), and where it came from.
 *
 * A published announcement is frozen (PUT refuses non-drafts), so the
 * announcement itself is the version: a changed policy is a new announcement.
 */

import { createHash } from 'crypto';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { announcementAudienceEmployeeWhere } from '@/lib/employee/scope';

export const ACK_MODES = ['NONE', 'REQUESTED', 'REQUIRED'] as const;
export type AckMode = (typeof ACK_MODES)[number];

/** Languages an announcement can be given in; English is the announcement's own text. */
export const ACK_LANGUAGES = [
  { code: 'en', label: 'English', speech: 'en-IN' },
  { code: 'ta', label: 'தமிழ் (Tamil)', speech: 'ta-IN' },
  { code: 'hi', label: 'हिन्दी (Hindi)', speech: 'hi-IN' },
] as const;
export type AckLanguage = (typeof ACK_LANGUAGES)[number]['code'];
export const ACK_LANGUAGE_CODES = ACK_LANGUAGES.map((l) => l.code) as AckLanguage[];
export const isAckLanguage = (v: unknown): v is AckLanguage => typeof v === 'string' && (ACK_LANGUAGE_CODES as string[]).includes(v);
export const languageLabel = (code: string) => ACK_LANGUAGES.find((l) => l.code === code)?.label ?? code;

export const ACK_CHANNELS = ['DESKTOP', 'MOBILE', 'ASSISTED'] as const;
export type AckChannel = (typeof ACK_CHANNELS)[number];

export interface Translation { title?: string; body?: string; ackText?: string }
export type Translations = Partial<Record<AckLanguage, Translation>>;
export interface VoiceNote { path: string; fileName: string; mimeType: string }
export type VoiceNotes = Partial<Record<AckLanguage, VoiceNote>>;

function parseJsonObject(json: string | null | undefined): Record<string, unknown> {
  if (!json) return {};
  try {
    const v = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** Stored translations, keeping only known languages (not English) and non-empty text. */
export function parseTranslations(json: string | null | undefined | object): Translations {
  const raw = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : parseJsonObject(json as string | null);
  const out: Translations = {};
  for (const code of ACK_LANGUAGE_CODES) {
    if (code === 'en') continue;
    const t = raw[code];
    if (!t || typeof t !== 'object') continue;
    const r = t as Record<string, unknown>;
    const clean: Translation = { title: str(r.title, 200), body: str(r.body, 20000), ackText: str(r.ackText, 1000) };
    if (clean.title || clean.body || clean.ackText) out[code] = clean;
  }
  return out;
}

export function parseVoiceNotes(json: string | null | undefined): VoiceNotes {
  const raw = parseJsonObject(json);
  const out: VoiceNotes = {};
  for (const code of ACK_LANGUAGE_CODES) {
    const v = raw[code] as Record<string, unknown> | undefined;
    if (v && typeof v.path === 'string' && typeof v.fileName === 'string') {
      out[code] = { path: v.path, fileName: v.fileName, mimeType: typeof v.mimeType === 'string' ? v.mimeType : 'audio/mpeg' };
    }
  }
  return out;
}

/** The agreement line when HR left it blank. */
export function defaultAckText(title: string): string {
  return `I have read and understood "${title}" and agree to follow it.`;
}

interface AckSource {
  title: string;
  body: string;
  ackText: string | null;
  translationsJson: string | null;
  voiceNotesJson: string | null;
  attachmentPath: string | null;
}

/** The text the employee sees in a language: the translation where HR gave one, else English. */
export function contentIn(a: AckSource, language: string): { title: string; body: string; ackText: string; translated: boolean } {
  const t = language !== 'en' && isAckLanguage(language) ? parseTranslations(a.translationsJson)[language] : undefined;
  const ackText = a.ackText?.trim() || defaultAckText(a.title);
  return {
    title: t?.title || a.title,
    body: t?.body || a.body,
    ackText: t?.ackText || ackText,
    translated: !!t && !!(t.title || t.body || t.ackText),
  };
}

/** Languages the employee can choose: English plus every language HR translated or recorded. */
export function availableLanguages(a: Pick<AckSource, 'translationsJson' | 'voiceNotesJson'>): AckLanguage[] {
  const tr = parseTranslations(a.translationsJson);
  const vn = parseVoiceNotes(a.voiceNotesJson);
  return ACK_LANGUAGE_CODES.filter((c) => c === 'en' || !!tr[c] || !!vn[c]);
}

/** sha256 fingerprint of everything the employee agreed to. */
export function contentHash(a: AckSource): string {
  const canonical = JSON.stringify({
    title: a.title,
    body: a.body,
    ackText: a.ackText?.trim() || defaultAckText(a.title),
    translations: parseTranslations(a.translationsJson),
    attachment: a.attachmentPath ?? null,
    voiceNotes: Object.fromEntries(Object.entries(parseVoiceNotes(a.voiceNotesJson)).map(([k, v]) => [k, v?.path])),
  });
  return createHash('sha256').update(canonical).digest('hex');
}

/** The caller's IP from the proxy headers (first hop), trimmed to the column size. */
export function clientIp(request: NextRequest): string | null {
  const fwd = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || request.headers.get('x-real-ip') || null;
  return ip ? ip.slice(0, 64) : null;
}

/** DESKTOP or MOBILE as the page reports it, else guessed from the browser. */
export function channelOf(reported: unknown, userAgent: string | null): Exclude<AckChannel, 'ASSISTED'> {
  if (reported === 'MOBILE' || reported === 'DESKTOP') return reported;
  return /Android|iPhone|iPad|Mobile/i.test(userAgent ?? '') ? 'MOBILE' : 'DESKTOP';
}

/** Whether an employee is in an announcement's audience (company-wide or the targeted subset). */
export async function inAudience(
  companyId: number,
  employeeId: number,
  a: { audienceScopeType: string | null; audienceScopeValues: string | null },
): Promise<boolean> {
  const scopeWhere = announcementAudienceEmployeeWhere(a.audienceScopeType, a.audienceScopeValues);
  const n = await prisma.employee.count({ where: { id: employeeId, companyId, deletedAt: null, ...(scopeWhere ?? {}) } });
  return n > 0;
}

/** Active employees an announcement is for. */
export async function audienceEmployees(companyId: number, a: { audienceScopeType: string | null; audienceScopeValues: string | null }) {
  const scopeWhere = announcementAudienceEmployeeWhere(a.audienceScopeType, a.audienceScopeValues);
  return prisma.employee.findMany({
    where: { companyId, deletedAt: null, isActive: true, ...(scopeWhere ?? {}) },
    select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, userId: true },
  });
}

export interface AckInput {
  language: AckLanguage;
  listenedInFull: boolean;
  listenSource: 'TTS' | 'VOICE_NOTE' | null;
  openedAt: Date | null;
  secondsSpent: number | null;
  channel: AckChannel;
  userAgent: string | null;
  ipAddress: string | null;
  userId: number | null;
  assistedByName?: string | null;
  witnessName?: string | null;
  remarks?: string | null;
}

/** Pure: clean the client's report of how the announcement was read. */
export function cleanAckBody(body: Record<string, unknown>, now = new Date()): Pick<AckInput, 'language' | 'listenedInFull' | 'listenSource' | 'openedAt' | 'secondsSpent'> {
  const language = isAckLanguage(body.language) ? body.language : 'en';
  const listenedInFull = body.listenedInFull === true;
  const listenSource = listenedInFull && (body.listenSource === 'TTS' || body.listenSource === 'VOICE_NOTE') ? body.listenSource : null;
  let openedAt: Date | null = null;
  if (typeof body.openedAt === 'string') {
    const d = new Date(body.openedAt);
    // A time in the future or more than a day back is not believable — drop it.
    if (!Number.isNaN(d.getTime()) && d <= now && now.getTime() - d.getTime() < 86_400_000) openedAt = d;
  }
  const secondsSpent = openedAt ? Math.round((now.getTime() - openedAt.getTime()) / 1000) : null;
  return { language, listenedInFull, listenSource, openedAt, secondsSpent };
}

/**
 * Saves one acceptance. Idempotent: a second call returns the first record
 * unchanged (unique announcement + employee), so the proof is never rewritten.
 */
export async function recordAcknowledgement(
  companyId: number,
  employeeId: number,
  a: AckSource & { id: number },
  input: AckInput,
) {
  const existing = await prisma.announcementAcknowledgement.findUnique({
    where: { announcementId_employeeId: { announcementId: a.id, employeeId } },
  });
  if (existing) return { record: existing, created: false };
  const shown = contentIn(a, input.language);
  try {
    const record = await prisma.announcementAcknowledgement.create({
      data: {
        companyId,
        announcementId: a.id,
        employeeId,
        contentHash: contentHash(a),
        ackText: shown.ackText.slice(0, 1000),
        language: input.language,
        openedAt: input.openedAt,
        secondsSpent: input.secondsSpent,
        listenedInFull: input.listenedInFull,
        listenSource: input.listenSource,
        channel: input.channel,
        userAgent: input.userAgent?.slice(0, 500) ?? null,
        ipAddress: input.ipAddress,
        userId: input.userId,
        assistedByName: input.assistedByName?.slice(0, 150) || null,
        witnessName: input.witnessName?.slice(0, 150) || null,
        remarks: input.remarks?.slice(0, 500) || null,
      },
    });
    // Agreeing to it means it was read too.
    await prisma.announcementRead.upsert({
      where: { announcementId_employeeId: { announcementId: a.id, employeeId } },
      create: { announcementId: a.id, employeeId },
      update: {},
    });
    return { record, created: true };
  } catch (err) {
    // Two tabs agreeing at once: the unique index lets one through; return it.
    const again = await prisma.announcementAcknowledgement.findUnique({
      where: { announcementId_employeeId: { announcementId: a.id, employeeId } },
    });
    if (again) return { record: again, created: false };
    throw err;
  }
}

export const ACK_SELECT = {
  ackMode: true, ackText: true, ackDueAt: true, translationsJson: true, voiceNotesJson: true,
} as const;
