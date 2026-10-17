/**
 * Sub Category master (Masters > Employee Categories > Sub Categories tab):
 * the SUB001… code allocator shared by the create handler.
 */

import { prisma } from '@/lib/prisma';
import { nextSequentialCode } from '@/lib/master-code';

/**
 * The next sub-category code (SUB001, SUB002, …), scanning every row —
 * deleted included — since a code stays unique after a soft delete.
 */
export async function nextSubCategoryCode(): Promise<string> {
  const existing = await prisma.subCategory.findMany({ select: { code: true } });
  return nextSequentialCode(existing.map((r) => r.code), 'SUB');
}
