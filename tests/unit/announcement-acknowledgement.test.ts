/**
 * Announcement acknowledgement (2026-12-12): what gets stored as proof and how
 * the client's report of the reading is cleaned. No database — prisma is mocked.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  announcementAcknowledgement: { findUnique: vi.fn(), create: vi.fn() },
  announcementRead: { upsert: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: db }));

import {
  availableLanguages,
  channelOf,
  cleanAckBody,
  contentHash,
  contentIn,
  defaultAckText,
  parseTranslations,
  recordAcknowledgement,
} from '@/lib/platform/announcement/acknowledgement';
import { splitForSpeech } from '@/components/ess/useReadAloud';
import { ackFormFrom, ackPayload, EMPTY_ACK } from '@/components/announcements/AckSettings';

const base = {
  id: 7,
  title: 'Leave Policy 2027',
  body: 'Casual leave is 12 days.\n\nApply two days ahead.',
  ackText: null as string | null,
  translationsJson: JSON.stringify({ ta: { title: 'விடுப்பு கொள்கை 2027', body: 'தற்செயல் விடுப்பு 12 நாட்கள்.' } }),
  voiceNotesJson: JSON.stringify({ ta: { path: 'announcements/7/voice/ta.m4a', fileName: 'ta.m4a', mimeType: 'audio/mp4' } }),
  attachmentPath: null as string | null,
};

describe('content and languages', () => {
  it('falls back to English where a translation leaves a part blank, and to the default agreement line', () => {
    const ta = contentIn(base, 'ta');
    expect(ta.title).toBe('விடுப்பு கொள்கை 2027');
    expect(ta.ackText).toBe(defaultAckText('Leave Policy 2027'));
    expect(ta.translated).toBe(true);
    const hi = contentIn(base, 'hi');
    expect(hi.title).toBe('Leave Policy 2027');
    expect(hi.translated).toBe(false);
  });

  it('offers English plus every language with a translation or a voice note', () => {
    expect(availableLanguages(base)).toEqual(['en', 'ta']);
    expect(availableLanguages({ translationsJson: null, voiceNotesJson: JSON.stringify({ hi: { path: 'x', fileName: 'x.mp3' } }) })).toEqual(['en', 'hi']);
  });

  it('keeps only known languages with text', () => {
    expect(parseTranslations({ ta: { title: '  ' }, xx: { title: 'no' }, en: { title: 'no' }, hi: { body: 'हाँ' } })).toEqual({ hi: { title: undefined, body: 'हाँ', ackText: undefined } });
    expect(parseTranslations('not json')).toEqual({});
  });
});

describe('contentHash', () => {
  it('is stable for the same content and changes when anything agreed to changes', () => {
    const h = contentHash(base);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(contentHash({ ...base })).toBe(h);
    expect(contentHash({ ...base, body: `${base.body} ` })).not.toBe(h);
    expect(contentHash({ ...base, ackText: 'I agree.' })).not.toBe(h);
    expect(contentHash({ ...base, attachmentPath: 'announcements/7/a.pdf' })).not.toBe(h);
    expect(contentHash({ ...base, voiceNotesJson: null })).not.toBe(h);
  });
});

describe('cleanAckBody', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  it('takes language, listening and time spent from the client, within reason', () => {
    const r = cleanAckBody({ language: 'ta', listenedInFull: true, listenSource: 'VOICE_NOTE', openedAt: '2026-12-12T09:58:30Z' }, now);
    expect(r).toEqual({ language: 'ta', listenedInFull: true, listenSource: 'VOICE_NOTE', openedAt: new Date('2026-12-12T09:58:30Z'), secondsSpent: 90 });
  });
  it('drops an unknown language, a listen source without a full listen, and an unbelievable opened time', () => {
    expect(cleanAckBody({ language: 'fr', listenSource: 'TTS', openedAt: '2026-12-13T00:00:00Z' }, now))
      .toEqual({ language: 'en', listenedInFull: false, listenSource: null, openedAt: null, secondsSpent: null });
    expect(cleanAckBody({ openedAt: '2026-12-10T00:00:00Z' }, now).openedAt).toBeNull();
    expect(cleanAckBody({ listenedInFull: 'yes' }, now).listenedInFull).toBe(false);
  });
  it('reads the channel from the page, else from the browser', () => {
    expect(channelOf('MOBILE', null)).toBe('MOBILE');
    expect(channelOf('ASSISTED', 'Mozilla/5.0 (iPhone)')).toBe('MOBILE');
    expect(channelOf(undefined, 'Mozilla/5.0 (Macintosh)')).toBe('DESKTOP');
  });
});

describe('recordAcknowledgement', () => {
  const input = { language: 'ta' as const, listenedInFull: true, listenSource: 'TTS' as const, openedAt: null, secondsSpent: null, channel: 'MOBILE' as const, userAgent: 'UA', ipAddress: '10.0.0.5', userId: 3 };
  beforeEach(() => vi.resetAllMocks());

  it('stores the wording shown in the chosen language and marks it read', async () => {
    db.announcementAcknowledgement.findUnique.mockResolvedValue(null);
    db.announcementAcknowledgement.create.mockImplementation(async ({ data }) => ({ id: 1, ...data }));
    const { record, created } = await recordAcknowledgement(2, 40, base, input);
    expect(created).toBe(true);
    expect(db.announcementAcknowledgement.create.mock.calls[0][0].data).toMatchObject({
      companyId: 2, announcementId: 7, employeeId: 40, language: 'ta', ackText: defaultAckText('Leave Policy 2027'),
      contentHash: contentHash(base), listenedInFull: true, channel: 'MOBILE', ipAddress: '10.0.0.5',
    });
    expect(record.id).toBe(1);
    expect(db.announcementRead.upsert).toHaveBeenCalledOnce();
  });

  it('never rewrites an existing acknowledgement', async () => {
    db.announcementAcknowledgement.findUnique.mockResolvedValue({ id: 9, language: 'en' });
    const { record, created } = await recordAcknowledgement(2, 40, base, input);
    expect(created).toBe(false);
    expect(record.id).toBe(9);
    expect(db.announcementAcknowledgement.create).not.toHaveBeenCalled();
  });

  it('returns the winner when two tabs agree at once', async () => {
    db.announcementAcknowledgement.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 11 });
    db.announcementAcknowledgement.create.mockRejectedValue(new Error('Unique constraint failed'));
    const { record, created } = await recordAcknowledgement(2, 40, base, input);
    expect(created).toBe(false);
    expect(record.id).toBe(11);
  });
});

describe('read-aloud pieces', () => {
  it('reads the title, each paragraph in short pieces, then the agreement line', () => {
    const long = `${'This sentence is part of a long paragraph. '.repeat(12)}`;
    const pieces = splitForSpeech('Title', ['Short one.', long], 'I agree.');
    expect(pieces[0]).toEqual({ para: -1, text: 'Title' });
    expect(pieces[1]).toEqual({ para: 0, text: 'Short one.' });
    expect(pieces.filter((p) => p.para === 1).length).toBeGreaterThan(1);
    expect(pieces.every((p) => p.text.length <= 260)).toBe(true);
    expect(pieces.at(-1)).toEqual({ para: -2, text: 'I agree.' });
  });
});

describe('HR form', () => {
  it('sends no agreement line or due date when acknowledgement is off, and the due date as end of day', () => {
    expect(ackPayload({ ...EMPTY_ACK, ackText: 'x', ackDueAt: '2026-12-20' })).toMatchObject({ ackMode: 'NONE', ackText: null, ackDueAt: null });
    const p = ackPayload({ ...EMPTY_ACK, ackMode: 'REQUIRED', ackDueAt: '2026-12-20' });
    expect(new Date(p.ackDueAt!).getHours()).toBe(23);
  });
  it('round-trips stored settings', () => {
    const due = new Date('2026-12-20T23:59:59').toISOString();
    const f = ackFormFrom({ ackMode: 'REQUESTED', ackText: 'I agree', ackDueAt: due, translationsJson: JSON.stringify({ ta: { title: 'த' } }) });
    expect(f).toMatchObject({ ackMode: 'REQUESTED', ackText: 'I agree', ackDueAt: '2026-12-20' });
    expect(f.translations.ta.title).toBe('த');
    expect(f.translations.hi).toEqual({ title: '', body: '', ackText: '' });
  });
});
