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

/** Word-overlap + substring score — cheap, dependency-free, good enough for a small curated registry. */
function scoreEntry(queryWords: string[], queryNorm: string, entry: RegistryEntry): number {
  const fields = [entry.page, entry.module, entry.group, ...entry.aliases].map(normalize);
  let score = 0;
  for (const field of fields) {
    if (field === queryNorm) score += 10;
    else if (queryNorm.includes(field) || field.includes(queryNorm)) score += 6;
    const fieldWords = field.split(' ');
    const overlap = queryWords.filter((w) => fieldWords.includes(w)).length;
    score += overlap * 2;
  }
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
  const queryWords = queryNorm.split(' ');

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
