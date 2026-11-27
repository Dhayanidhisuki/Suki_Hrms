'use client';

/**
 * Loads every section of every Recruitment Setup tab (the step cards need all
 * of them for "N of 3 ready") and does the writes, through each master's own
 * existing API:
 *   - inline edits and toggles: optimistic, PUT of the whole merged row (the
 *     update APIs validate the full record), reverted with a toast on failure;
 *   - reorder: PUT only the rows whose position changed; any failure puts
 *     the whole list back (there is no bulk endpoint, so it can't be atomic).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useToast, type FieldOption } from '@/components/ui';
import type { KeyedRow, OptionMap, Row, SectionConfig, TabConfig } from './types';

export interface SectionState {
  rows: Row[];
  loading: boolean;
  error: string | null;
  keyed: KeyedRow[];
}

const EMPTY: SectionState = { rows: [], loading: true, error: null, keyed: [] };

/** The server's own reason, in words a person can act on. */
export async function reasonOf(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown; details?: { fieldErrors?: Record<string, string[]> } };
    const fields = body.details?.fieldErrors ?? {};
    const first = Object.entries(fields).find(([, m]) => Array.isArray(m) && m.length);
    if (first) return `${first[0]}: ${first[1][0]}`;
    if (res.status === 403) return typeof body.error === 'string' ? body.error : 'Your role cannot change this.';
    if (typeof body.error === 'string' && body.error) return body.error;
  } catch {
    /* no JSON body */
  }
  return `${fallback} (${res.status})`;
}

async function loadRows(api: string): Promise<Row[]> {
  const res = await fetch(`${api}?limit=500`);
  if (!res.ok) throw new Error(await reasonOf(res, 'Could not load'));
  const json = (await res.json()) as { data?: Row[] };
  return json.data ?? [];
}

/** Strip relation objects and audit columns; the update APIs take plain fields only. */
function payloadOf(row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (['id', 'createdAt', 'updatedAt', 'deletedAt'].includes(k)) continue;
    if (v !== null && typeof v === 'object') continue;
    out[k] = v;
  }
  return out;
}

export function useSetupData(tabs: TabConfig[]) {
  const toast = useToast();
  const sections = useMemo(() => tabs.flatMap((t) => t.sections), [tabs]);
  const [state, setState] = useState<Record<string, SectionState>>({});
  const [options, setOptions] = useState<OptionMap>({});
  /** "section:id:field" → shown as a small Saved tick for a moment. */
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  const stateRef = useRef(state);
  useEffect(() => { stateRef.current = state; }, [state]);

  const patchSection = useCallback((key: string, next: Partial<SectionState> | ((s: SectionState) => Partial<SectionState>)) => {
    setState((prev) => {
      const cur = prev[key] ?? EMPTY;
      const p = typeof next === 'function' ? next(cur) : next;
      return { ...prev, [key]: { ...cur, ...p } };
    });
  }, []);

  const loadSection = useCallback(async (s: SectionConfig) => {
    patchSection(s.key, { loading: true, error: null });
    try {
      const [rows, keyed] = await Promise.all([loadRows(s.api), s.keyedRows ? s.keyedRows.load() : Promise.resolve([])]);
      patchSection(s.key, { rows, keyed, loading: false });
    } catch (e) {
      patchSection(s.key, { loading: false, error: e instanceof Error ? e.message : 'Could not load' });
    }
  }, [patchSection]);

  useEffect(() => {
    sections.forEach((s) => void loadSection(s));
    const loaders = sections.flatMap((s) => Object.entries(s.optionLoaders ?? {}));
    Promise.all(loaders.map(async ([name, load]) => [name, await load().catch(() => [] as FieldOption[])] as const))
      .then((pairs) => setOptions(Object.fromEntries(pairs)));
  }, [sections, loadSection]);

  const flashSaved = useCallback((key: string) => {
    setSaved((p) => ({ ...p, [key]: true }));
    window.setTimeout(() => setSaved((p) => { const n = { ...p }; delete n[key]; return n; }), 1800);
  }, []);

  /**
   * Inline edit / toggle: optimistic, whole-row PUT (or the column's own
   * request), revert + toast on failure.
   */
  const updateRow = useCallback(async (
    s: SectionConfig, row: Row, patch: Record<string, unknown>,
    request?: { url: string; method: string; body: unknown },
  ): Promise<boolean> => {
    const before = row;
    const after = { ...row, ...patch } as Row;
    patchSection(s.key, (cur) => ({ rows: cur.rows.map((r) => (r.id === row.id ? after : r)) }));
    try {
      const res = await fetch(request?.url ?? `${s.api}/${row.id}`, {
        method: request?.method ?? 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(request ? request.body : payloadOf(after)),
      });
      if (!res.ok) throw new Error(await reasonOf(res, 'Save failed'));
      if (!request) {
        const fresh = (await res.json()) as Row;
        patchSection(s.key, (cur) => ({ rows: cur.rows.map((r) => (r.id === row.id ? { ...r, ...fresh } : r)) }));
      }
      Object.keys(patch).forEach((f) => flashSaved(`${s.key}:${row.id}:${f}`));
      return true;
    } catch (e) {
      patchSection(s.key, (cur) => ({ rows: cur.rows.map((r) => (r.id === row.id ? before : r)) }));
      toast.error(`Couldn't save ${s.noun}: ${e instanceof Error ? e.message : 'unknown error'}`);
      return false;
    }
  }, [patchSection, flashSaved, toast]);

  /** Create. Throws with the server's reason so a form can show it. */
  const createRow = useCallback(async (s: SectionConfig, values: Record<string, unknown>): Promise<Row> => {
    const rows = stateRef.current[s.key]?.rows ?? [];
    let lastErr = 'Save failed';
    // A page-generated code can collide with a removed record the list can't see: try the next one.
    for (let attempt = 0; attempt < (s.generateCode ? 5 : 1); attempt++) {
      const body = { ...(s.createDefaults?.(rows) ?? {}), ...(s.generateCode?.(rows, attempt) ?? {}), ...values };
      const res = await fetch(s.api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (res.ok) {
        const created = (await res.json()) as Row;
        patchSection(s.key, (cur) => ({ rows: [created, ...cur.rows] }));
        flashSaved(`${s.key}:${created.id}:*`);
        return created;
      }
      lastErr = await reasonOf(res, 'Save failed');
      if (!s.generateCode || (res.status !== 409 && res.status < 500)) break;
    }
    throw new Error(lastErr);
  }, [patchSection, flashSaved]);

  /** Full edit from the drawer. Throws with the server's reason. */
  const saveRow = useCallback(async (s: SectionConfig, row: Row, values: Record<string, unknown>): Promise<Row> => {
    const res = await fetch(`${s.api}/${row.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadOf({ ...row, ...values } as Row)),
    });
    if (!res.ok) throw new Error(await reasonOf(res, 'Save failed'));
    const fresh = (await res.json()) as Row;
    patchSection(s.key, (cur) => ({ rows: cur.rows.map((r) => (r.id === row.id ? { ...r, ...fresh } : r)) }));
    flashSaved(`${s.key}:${row.id}:*`);
    return fresh;
  }, [patchSection, flashSaved]);

  const removeRow = useCallback(async (s: SectionConfig, row: Row): Promise<boolean> => {
    const before = stateRef.current[s.key]?.rows ?? [];
    patchSection(s.key, { rows: before.filter((r) => r.id !== row.id) });
    try {
      const res = await fetch(`${s.api}/${row.id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error(await reasonOf(res, 'Remove failed'));
      return true;
    } catch (e) {
      patchSection(s.key, { rows: before });
      toast.error(`Couldn't remove ${s.noun}: ${e instanceof Error ? e.message : 'unknown error'}`);
      return false;
    }
  }, [patchSection, toast]);

  /** ordered: `ids` is the new order. Saves only moved rows; reverts all on any failure. */
  const reorder = useCallback(async (s: SectionConfig, ids: number[]): Promise<boolean> => {
    const f = s.orderField;
    if (!f) return false;
    const before = stateRef.current[s.key]?.rows ?? [];
    const byId = new Map(before.map((r) => [r.id, r]));
    const next = ids.map((id, i) => ({ ...(byId.get(id) as Row), [f]: i + 1 }));
    const moved = next.filter((r) => Number(byId.get(r.id)?.[f]) !== r[f]);
    if (!moved.length) return true;
    const untouched = before.filter((r) => !ids.includes(r.id));
    patchSection(s.key, { rows: [...next, ...untouched] });
    const results = await Promise.all(moved.map(async (r) => {
      try {
        const res = await fetch(`${s.api}/${r.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payloadOf(r)) });
        return res.ok ? null : await reasonOf(res, 'Save failed');
      } catch {
        return 'network error';
      }
    }));
    const failed = results.find((x) => x !== null);
    if (failed) {
      // Rows that did save are put back to their old position too, so the list matches what it was.
      const ok = moved.filter((_, i) => results[i] === null);
      await Promise.all(ok.map((r) => fetch(`${s.api}/${r.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payloadOf(byId.get(r.id) as Row)),
      }).catch(() => null)));
      patchSection(s.key, { rows: before });
      toast.error(`Couldn't save the new order: ${failed}`);
      return false;
    }
    moved.forEach((r) => flashSaved(`${s.key}:${r.id}:${f}`));
    return true;
  }, [patchSection, flashSaved, toast]);

  const data = useMemo(() => Object.fromEntries(sections.map((s) => [s.key, state[s.key]?.rows ?? []])), [sections, state]);

  return {
    state: (key: string) => state[key] ?? EMPTY,
    data,
    options,
    saved,
    reload: loadSection,
    updateRow,
    createRow,
    saveRow,
    removeRow,
    reorder,
  };
}

export type SetupData = ReturnType<typeof useSetupData>;
