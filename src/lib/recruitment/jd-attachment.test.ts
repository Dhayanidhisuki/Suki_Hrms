import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { Prisma } from '@prisma/client';
import { jdPdf } from './jd-attachment';
import { beforeSignOff } from './mailer';

describe('beforeSignOff', () => {
  const note = 'The job description for this role is attached.';

  it('puts the note above the last sign-off', () => {
    const body = 'Dear A,\n\nYour interview is set.\n\nThanks for applying.\n\nRegards,\nHR Team\nAcme';
    expect(beforeSignOff(body, note)).toBe(
      'Dear A,\n\nYour interview is set.\n\nThanks for applying.\n\nThe job description for this role is attached.\n\nRegards,\nHR Team\nAcme',
    );
  });

  it('handles "Best regards" and extra spaces', () => {
    const body = 'Hi,\n\nDetails below.\n  \n Best regards,\nHR';
    expect(beforeSignOff(body, note)).toBe(`Hi,\n\nDetails below.\n\n${note}\n  \n Best regards,\nHR`);
  });

  it('appends when there is no sign-off', () => {
    expect(beforeSignOff('Dear A,\n\nSee you soon.\n', note)).toBe(`Dear A,\n\nSee you soon.\n\n${note}`);
  });
});

describe('jdPdf', () => {
  const jd = {
    id: 1, jdCode: 'JD0001', title: 'Graduate Engineer Trainee — Quality', jdFileUrl: null, departmentId: 5,
    minExperienceYears: new Prisma.Decimal(0), maxExperienceYears: new Prisma.Decimal(1),
    department: { name: 'QUALITY' }, designation: { name: 'GRADUATE ENGINEER TRAINEE' },
    description: `Role summary\nInspect parts — salary ₹3,00,000 – ₹3,60,000.\n\n${'• A long responsibility line that wraps across the page width. '.repeat(120)}`,
  };

  it('builds a readable PDF, over more pages when the text is long, with characters Helvetica cannot draw swapped out', async () => {
    const bytes = await jdPdf(jd);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
    expect(doc.getTitle()).toBe('Job Description — Graduate Engineer Trainee — Quality');
  });
});
