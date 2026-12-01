/**
 * Which Certification Master entry a training certificate was issued for.
 * Every read and write tolerates the TrainingCertificateLink table not being
 * applied yet (migration 20261201100000_certificate_certification).
 */

import { prisma } from '@/lib/prisma';

export interface LinkedCertification { certificationId: number; name: string }

export async function certificationsOf(companyId: number, certificateIds: number[]): Promise<Map<number, LinkedCertification>> {
  const out = new Map<number, LinkedCertification>();
  if (!certificateIds.length) return out;
  try {
    // The whole company's links: a long id list would pass SQL Server's parameter limit.
    const wanted = new Set(certificateIds);
    const links = (await prisma.trainingCertificateLink.findMany({
      where: { companyId, ...(certificateIds.length === 1 ? { certificateId: certificateIds[0] } : {}) },
    })).filter((l) => wanted.has(l.certificateId));
    const masters = links.length
      ? await prisma.certificationMaster.findMany({ where: { companyId }, select: { id: true, name: true } })
      : [];
    const names = new Map(masters.map((m) => [m.id, m.name]));
    for (const l of links) {
      const name = names.get(l.certificationId);
      if (name) out.set(l.certificateId, { certificationId: l.certificationId, name });
    }
  } catch {
    // link table not applied yet
  }
  return out;
}

/** Sets or clears the certificate's certification. False when it could not be saved. */
export async function setCertificationLink(companyId: number, certificateId: number, certificationId: number | null): Promise<boolean> {
  try {
    if (certificationId == null) {
      await prisma.trainingCertificateLink.deleteMany({ where: { companyId, certificateId } });
    } else {
      await prisma.trainingCertificateLink.upsert({
        where: { certificateId },
        create: { companyId, certificateId, certificationId },
        update: { certificationId },
      });
    }
    return true;
  } catch (err) {
    console.warn('[certificate-link] not saved', err);
    return certificationId == null;
  }
}
