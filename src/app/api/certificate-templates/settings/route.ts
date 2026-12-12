/**
 * PUT (multipart) — certificate setup: signatoryName, signatoryTitle,
 * showLogo, showSeal, numberFormat, defaultValidityMonths, skillLevelCertificate, and the signature
 * image (`signature` file, or removeSignature=true).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { auditLearning, learningAuth } from '@/lib/learning/shared';
import { notCertificateAdmin } from '@/lib/learning/certificateAdmin';
import { isValidNumberFormat } from '@/lib/learning/certificateConfig';
import { logoTypeOf } from '@/lib/document-placeholders';
import { saveUploadedFile } from '@/lib/file-storage';
import { safeErrorMessage } from '@/lib/safeError';

const MAX_IMAGE = 1024 * 1024;

export async function PUT(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const denied = await notCertificateAdmin(request);
    if (denied) return denied;
    const { companyId, actor } = auth;
    const form = await request.formData().catch(() => null);
    if (!form) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });
    const value = (k: string, max: number) => String(form.get(k) ?? '').trim().slice(0, max) || null;

    const numberFormat = value('numberFormat', 40);
    if (numberFormat && !isValidNumberFormat(numberFormat)) {
      return NextResponse.json({ error: 'The number format needs {SEQ4} and may use {YYYY}, letters, digits, / - _' }, { status: 400 });
    }
    const months = value('defaultValidityMonths', 4);
    if (months && !(Number.isInteger(Number(months)) && Number(months) >= 1 && Number(months) <= 600)) {
      return NextResponse.json({ error: 'Validity is a number of months between 1 and 600' }, { status: 400 });
    }

    let signaturePath: string | null | undefined;
    const file = form.get('signature');
    if (file instanceof File && file.size > 0) {
      if (file.size > MAX_IMAGE) return NextResponse.json({ error: 'The signature image is larger than 1 MB' }, { status: 400 });
      const bytes = Buffer.from(await file.arrayBuffer());
      const type = logoTypeOf(new Uint8Array(bytes));
      if (!type) return NextResponse.json({ error: 'Upload the signature as a PNG or JPG' }, { status: 400 });
      signaturePath = await saveUploadedFile(bytes, `certificate-templates/${companyId}`, `signature.${type}`);
    } else if (form.get('removeSignature') === 'true') {
      signaturePath = null;
    }

    const data = {
      signatoryName: value('signatoryName', 100),
      signatoryTitle: value('signatoryTitle', 100),
      showLogo: form.get('showLogo') !== 'false',
      showSeal: form.get('showSeal') !== 'false',
      skillLevelCertificate: form.get('skillLevelCertificate') === 'true',
      numberFormat,
      defaultValidityMonths: months ? Number(months) : null,
      ...(signaturePath !== undefined ? { signaturePath } : {}),
    };
    const saved = await prisma.certificateSetting.upsert({ where: { companyId }, create: { companyId, ...data }, update: data });
    await auditLearning(companyId, actor, 'CertificateSetting', saved.id, 'UPDATE', null, data);
    return NextResponse.json({ saved: true });
  } catch (err) {
    console.error('[certificate-templates] settings failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the setup') }, { status: 500 });
  }
}
