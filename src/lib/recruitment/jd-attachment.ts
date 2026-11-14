/**
 * The job description a candidate gets with their interview mail, so they can
 * prepare. Taken from JD Master: the JD the candidate's job posting was raised
 * against, else the newest Active JD for the candidate's designation (one in the
 * candidate's own department first). The uploaded JD document goes as it is;
 * a JD with no upload goes as a PDF made from its title and description.
 * Never throws — a JD that can't be read just means no attachment.
 */

import path from 'path';
import { PDFDocument, type PDFPage } from 'pdf-lib';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { INK, M, MUTED, PAGE, prepareChrome, wrapToWidth, type LetterChrome } from '@/lib/letter-template';

export interface JdAttachment { filename: string; content: Buffer; contentType: string }

const CONTENT_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const JD_SELECT = {
  id: true, jdCode: true, title: true, description: true, jdFileUrl: true, departmentId: true,
  minExperienceYears: true, maxExperienceYears: true,
  department: { select: { name: true } }, designation: { select: { name: true } },
} satisfies Prisma.JobDescriptionSelect;

type JdRow = Prisma.JobDescriptionGetPayload<{ select: typeof JD_SELECT }>;

/** The JD for this candidate, or null when JD Master has none for their role. */
export async function jdForCandidate(candidateId: number): Promise<JdRow | null> {
  const cand = await prisma.candidate.findUnique({
    where: { id: candidateId },
    select: { designationId: true, departmentId: true, jobPosting: { select: { jdId: true } } },
  });
  if (!cand) return null;
  const postingJd = cand.jobPosting?.jdId;
  if (postingJd) {
    const jd = await prisma.jobDescription.findFirst({ where: { id: postingJd, deletedAt: null }, select: JD_SELECT });
    if (jd) return jd;
  }
  if (!cand.designationId) return null;
  const jds = await prisma.jobDescription.findMany({
    where: { designationId: cand.designationId, status: 'Active', deletedAt: null },
    orderBy: { id: 'desc' },
    select: JD_SELECT,
  });
  return jds.find((j) => j.departmentId === cand.departmentId) ?? jds[0] ?? null;
}

/** Helvetica only draws WinAnsi characters; swap or drop the rest. */
function pdfSafe(s: string): string {
  return s
    .replace(/₹/g, 'Rs.')
    .replace(/[‐-‒]/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF–—‘’“”•…€™]/g, '');
}

/** A plain A4 PDF of the JD text, over as many pages as it needs. */
export async function jdPdf(jd: JdRow): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`Job Description — ${jd.title}`));
  const chrome: LetterChrome = await prepareChrome(doc);
  const width = M.right - M.left;
  let page: PDFPage = doc.addPage([PAGE.width, PAGE.height]);
  let y = M.top;
  const line = (text: string, size: number, bold = false, color = INK, gap = 4) => {
    for (const l of wrapToWidth(bold ? chrome.bold : chrome.font, pdfSafe(text), size, width)) {
      if (y < M.bottom + size) { page = doc.addPage([PAGE.width, PAGE.height]); y = M.top; }
      page.drawText(l, { x: M.left, y, size, font: bold ? chrome.bold : chrome.font, color });
      y -= size + gap;
    }
  };

  line('Job Description', 18, true);
  y -= 4;
  line(jd.title, 13, true);
  const min = jd.minExperienceYears != null ? Number(jd.minExperienceYears) : null;
  const max = jd.maxExperienceYears != null ? Number(jd.maxExperienceYears) : null;
  const exp = min != null || max != null ? `Experience: ${min ?? 0}${max != null ? `–${max}` : '+'} years` : '';
  for (const meta of [
    `Designation: ${jd.designation.name}`,
    `Department: ${jd.department.name}`,
    exp,
    `Reference: ${jd.jdCode}`,
  ].filter(Boolean)) line(meta, 10, false, MUTED, 3);
  y -= 12;
  for (const para of jd.description.replace(/\r\n/g, '\n').split('\n')) {
    if (!para.trim()) { y -= 8; continue; }
    line(para, 11);
  }
  return doc.save();
}

const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** The JD as a mail attachment, or null when there is none for this candidate's role. */
export async function jdAttachmentForCandidate(candidateId: number): Promise<JdAttachment | null> {
  try {
    const jd = await jdForCandidate(candidateId);
    if (!jd) return null;
    const base = `Job Description - ${fileSafe(jd.title) || jd.jdCode}`;
    if (jd.jdFileUrl) {
      const relative = jd.jdFileUrl.replace(/^\/api\/uploads\//, '');
      const ext = path.extname(relative).toLowerCase();
      if (CONTENT_TYPES[ext]) {
        try {
          return { filename: `${base}${ext}`, content: await readStoredFile(relative), contentType: CONTENT_TYPES[ext] };
        } catch (e) {
          // The upload is gone from storage; the text version still helps the candidate.
          console.error('[jd-attachment] JD file unreadable, sending the text instead', jd.id, e);
        }
      }
    }
    return { filename: `${base}.pdf`, content: Buffer.from(await jdPdf(jd)), contentType: 'application/pdf' };
  } catch (e) {
    console.error('[jd-attachment]', candidateId, e);
    return null;
  }
}
