/**
 * Validation for course / module / learning-path bodies (plain checks, no zod,
 * so the same rules read easily from the route handlers).
 */

import { prisma } from '@/lib/prisma';
import { MODULE_TYPES, parseQuiz, validateQuiz, type QuizQuestion } from './courses';

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const int = (v: unknown) => (v === '' || v == null ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);
const bool = (v: unknown) => v === true || v === 'true';

export async function parseCourseHeader(companyId: number, body: unknown) {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = str(b.title, 200);
  if (!title) return { error: 'Title is required' };
  const code = str(b.code, 30)?.toUpperCase().replace(/[^A-Z0-9_-]/g, '-') ?? null;
  const skillId = int(b.skillId);
  const levelId = int(b.skillLevelOnCompletionId);
  const minutes = int(b.estimatedMinutes);
  const validity = int(b.validityMonths);
  if ([skillId, levelId, minutes, validity].some((n) => Number.isNaN(n))) return { error: 'Numbers only for skill, level, minutes and validity' };
  if (skillId) {
    const ok = await prisma.skill.findFirst({ where: { id: skillId, companyId, deletedAt: null }, select: { id: true } });
    if (!ok) return { error: 'Unknown skill' };
  }
  if (levelId) {
    const ok = await prisma.skillLevel.findFirst({ where: { id: levelId, companyId, deletedAt: null }, select: { id: true } });
    if (!ok) return { error: 'Unknown skill level' };
  }
  const level = str(b.level, 20);
  const status = str(b.status, 20);
  if (status && !['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) return { error: 'Unknown status' };
  return {
    data: {
      code,
      title,
      description: str(b.description, 2000),
      category: str(b.category, 50),
      level,
      skillId: skillId || null,
      skillLevelOnCompletionId: skillId && levelId ? levelId : null,
      estimatedMinutes: Math.max(0, minutes ?? 0),
      isMandatory: bool(b.isMandatory),
      validityMonths: validity && validity > 0 ? validity : null,
      issueCertificate: bool(b.issueCertificate),
      ...(status ? { status } : {}),
    },
  };
}

export interface ModuleInput {
  id: number | null;
  title: string;
  contentType: string;
  url: string | null;
  body: string | null;
  quiz: QuizQuestion[];
  passMark: number | null;
  durationMinutes: number;
}

export function parseModules(raw: unknown): { data: ModuleInput[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'modules must be a list' };
  const out: ModuleInput[] = [];
  for (const [i, m] of raw.entries()) {
    const r = (m ?? {}) as Record<string, unknown>;
    const title = str(r.title, 200);
    const type = String(r.contentType ?? '').toUpperCase();
    if (!title) return { error: `Module ${i + 1} needs a title` };
    if (!(MODULE_TYPES as readonly string[]).includes(type)) return { error: `Module ${i + 1}: choose Video, Document, Link, Text or Quiz` };
    const url = str(r.url, 1000);
    if ((type === 'VIDEO' || type === 'DOCUMENT' || type === 'LINK') && !url) return { error: `Module ${i + 1} (${title}) needs a URL` };
    if (url && !/^https?:\/\//i.test(url) && !url.startsWith('/')) return { error: `Module ${i + 1}: URL must start with http(s):// or /` };
    const body = typeof r.body === 'string' ? r.body.slice(0, 20000) : null;
    if (type === 'TEXT' && !body?.trim()) return { error: `Module ${i + 1} (${title}) needs the text to read` };
    const quiz = type === 'QUIZ' ? (Array.isArray(r.quiz) ? parseQuiz(JSON.stringify(r.quiz)) : parseQuiz(String(r.quizJson ?? ''))) : [];
    if (type === 'QUIZ') {
      const err = validateQuiz(quiz);
      if (err) return { error: `Module ${i + 1} (${title}): ${err}` };
    }
    const pass = int(r.passMark);
    out.push({
      id: Number.isInteger(Number(r.id)) && Number(r.id) > 0 ? Number(r.id) : null,
      title,
      contentType: type,
      url: type === 'TEXT' || type === 'QUIZ' ? null : url,
      body: type === 'TEXT' ? body : body?.trim() ? body : null,
      quiz,
      passMark: type === 'QUIZ' ? Math.min(100, Math.max(1, Number.isNaN(pass) || pass == null ? 70 : pass)) : null,
      durationMinutes: Math.max(0, Number(int(r.durationMinutes)) || 0),
    });
  }
  return { data: out };
}
