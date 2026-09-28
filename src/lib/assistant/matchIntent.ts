/**
 * Deterministic keyword/alias matching over the route registry — no LLM,
 * no external calls. Scores a free-text query against each entry's page
 * label, module, group, and authored aliases, and returns either a single
 * confident match, a short list of candidates to disambiguate, or nothing.
 */

import type { RegistryEntry } from './routeRegistry';

export interface MatchResult {
  entry: RegistryEntry;
  score: number;
}

function normalize(text: string): string {
  return text.toLowerCase().trim().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ');
}

/** Words voice users naturally add ("open services holiday") that only inflate every Services row equally. */
const FILLER_WORDS = new Set(['open', 'go', 'goto', 'show', 'take', 'me', 'to', 'the', 'a', 'an', 'my', 'please', 'page', 'want', 'i']);

/**
 * Word-overlap + substring score — cheap, dependency-free, good enough for a
 * small curated registry. Page label and aliases describe what the user is
 * after and outweigh module/group context 3:1, so "services holiday" picks
 * Holiday Calendar instead of tying with every other Services row.
 */
function scoreEntry(queryWords: string[], queryNorm: string, entry: RegistryEntry): number {
  const strong = [entry.page, ...entry.aliases].map(normalize);
  const weak = [entry.module, entry.group].map(normalize);
  let score = 0;
  const scoreField = (field: string, weight: number) => {
    if (!field) return;
    if (field === queryNorm) score += 10 * weight;
    else if (queryNorm.includes(field) || field.includes(queryNorm)) score += 6 * weight;
    const fieldWords = field.split(' ');
    const overlap = queryWords.filter((w) => fieldWords.includes(w)).length;
    score += overlap * 2 * weight;
  };
  strong.forEach((f) => scoreField(f, 3));
  weak.forEach((f) => scoreField(f, 1));
  return score;
}

export interface MatchOutcome {
  best: MatchResult | null;
  /** Populated only when the top matches are too close to call — ask the user to pick. */
  candidates: MatchResult[];
}

const CONFIDENT_THRESHOLD = 6;
const AMBIGUOUS_GAP = 3;

export function matchIntent(query: string, registry: RegistryEntry[]): MatchOutcome {
  const queryNorm = normalize(query);
  if (!queryNorm) return { best: null, candidates: [] };
  // Keep at least one word even if the whole query was filler ("open", "go").
  const meaningful = queryNorm.split(' ').filter((w) => !FILLER_WORDS.has(w));
  const queryWords = meaningful.length > 0 ? meaningful : queryNorm.split(' ');

  const scored = registry
    .map((entry) => ({ entry, score: scoreEntry(queryWords, queryNorm, entry) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return { best: null, candidates: [] };

  const [top, second] = scored;
  if (top.score >= CONFIDENT_THRESHOLD && (!second || top.score - second.score >= AMBIGUOUS_GAP)) {
    return { best: top, candidates: [] };
  }

  // Ambiguous — offer the closely-scored options instead of guessing.
  return { best: null, candidates: scored.slice(0, 4) };
}
