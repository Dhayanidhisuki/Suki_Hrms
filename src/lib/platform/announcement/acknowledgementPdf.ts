/**
 * The acknowledgement record as a PDF (2026-12-12): who agreed to which
 * announcement, when, how (desktop / mobile / assisted, listened or read) and
 * in which language, the agreement line, the content fingerprint, and the
 * announcement text it refers to. Built from the stored row, so the PDF is the
 * same however often it is downloaded.
 *
 * The PDF fonts carry Latin text only: an acknowledgement given in Tamil or
 * Hindi prints the English wording and names the language; the exact line
 * agreed to stays in the record (and its fingerprint is printed).
 */

import { generateSectionedPdf } from '@/lib/sectionedPdf';

export interface AckPdfInput {
  companyId: number;
  companyName: string;
  employee: { name: string; empId: string; department: string | null; designation: string | null };
  announcement: { title: string; body: string; category: string; publishedAt: Date | null; attachmentFileName: string | null; ackTextEnglish: string };
  ack: {
    acknowledgedAt: Date; openedAt: Date | null; secondsSpent: number | null; language: string; ackText: string;
    listenedInFull: boolean; listenSource: string | null; channel: string; ipAddress: string | null; userAgent: string | null;
    assistedByName: string | null; witnessName: string | null; remarks: string | null; contentHash: string;
  };
}

const IST = { timeZone: 'Asia/Kolkata' } as const;
const dt = (d: Date | null) => (d ? `${d.toLocaleDateString('en-IN', { ...IST, day: '2-digit', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-IN', { ...IST, hour: '2-digit', minute: '2-digit', second: '2-digit' })} IST` : '—');
const dur = (s: number | null) => (s == null ? '—' : s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`);
const LANGUAGE: Record<string, string> = { en: 'English', ta: 'Tamil', hi: 'Hindi' };
const langName = (code: string) => LANGUAGE[code] ?? code;
const CHANNEL: Record<string, string> = { DESKTOP: 'Web, desktop', MOBILE: 'Web, mobile', ASSISTED: 'In person, recorded by HR' };

export async function generateAcknowledgementPdf(input: AckPdfInput): Promise<Uint8Array> {
  const { ack, announcement: a, employee: e } = input;
  const listened = ack.listenedInFull ? `Yes — ${ack.listenSource === 'VOICE_NOTE' ? "HR's voice note" : ack.listenSource === 'TTS' ? 'read aloud by the device' : 'read out in person'}` : 'No (read on screen)';
  const english = ack.language === 'en';
  return generateSectionedPdf({
    companyId: input.companyId,
    companyName: input.companyName,
    title: 'Acknowledgement Record',
    date: dt(new Date()).split(',')[0],
    details: [
      ['Employee', e.name],
      ['Emp ID', e.empId],
      ['Department', e.department],
      ['Designation', e.designation],
      ['Announcement', a.title],
      ['Category', a.category],
      ['Published', dt(a.publishedAt)],
      ['Attachment', a.attachmentFileName],
    ],
    sections: [
      {
        title: 'Acknowledgement',
        columns: [{ label: 'Item', width: 2 }, { label: 'Recorded', width: 5 }],
        rows: [
          ['Agreed on', dt(ack.acknowledgedAt)],
          ['Opened on', dt(ack.openedAt)],
          ['Time spent', dur(ack.secondsSpent)],
          ['Language', langName(ack.language)],
          ['Listened in full', listened],
          ['Given from', CHANNEL[ack.channel] ?? ack.channel],
          ...(ack.assistedByName ? [['Explained by', ack.assistedByName]] : []),
          ...(ack.witnessName ? [['Witness', ack.witnessName]] : []),
          ...(ack.remarks ? [['Remarks', ack.remarks]] : []),
          ['IP address', ack.ipAddress ?? '—'],
          ['Content fingerprint', ack.contentHash],
        ],
      },
      {
        title: 'Agreement',
        paragraphs: english
          ? [`"${ack.ackText}"`]
          : [`"${a.ackTextEnglish}"`, `Agreed in ${langName(ack.language)}. The exact wording shown in that language is held in the HRMS record with the fingerprint above.`],
      },
      { title: 'Announcement text', paragraphs: a.body.split(/\n+/).map((p) => p.trim()).filter(Boolean) },
      ...(ack.userAgent ? [{ title: 'Device', paragraphs: [ack.userAgent] }] : []),
    ],
    fileTitle: `Acknowledgement ${e.empId} ${a.title}`,
  });
}
