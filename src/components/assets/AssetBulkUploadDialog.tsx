/**
 * ESS Asset Desk → Asset Register → Bulk Upload (2026-12-04). Pick the filled
 * template → the page reads it (assetRegisterTemplate.ts) and the server
 * checks every row (POST /api/ess/asset-desk/items/bulk, commit false) → a
 * list of what each row adds or its problems → "Add N assets" saves the ready
 * rows (commit true). "Download rows with problems" gives the same template
 * back with a Problems column.
 */

'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { Alert, Button, DataTable, OverlayModal, ValueChip, type Column } from '@/components/ui';
import FilePicker from '@/components/ui/FilePicker';
import type { BulkRowIn } from '@/lib/assetRegisterBulk';
import { downloadAssetTemplate, readAssetFile, type TemplateLists } from '@/lib/assetRegisterTemplate';

interface CheckedRow {
  rowNo: number;
  problems: string[];
  warnings: string[];
  assetTypeName: string;
  branchName: string;
  holderName: string | null;
  statusLabel: string;
  serialNumber: string | null;
  tags: string[];
  linked: boolean;
}
interface Result {
  added: number;
  allocated: number;
  linked: number;
}

const dash = <span style={{ color: 'var(--text-muted)' }}>—</span>;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

async function post(rows: BulkRowIn[], commit: boolean) {
  const res = await fetch('/api/ess/asset-desk/items/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rows, commit }),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json: json as { rows?: CheckedRow[]; result?: Result; error?: string } };
}

export default function AssetBulkUploadDialog({ open, onClose, onDone, lists }: { open: boolean; onClose: () => void; onDone: () => void; lists: TemplateLists }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [input, setInput] = useState<BulkRowIn[]>([]);
  const [checked, setChecked] = useState<CheckedRow[] | null>(null);
  const [busy, setBusy] = useState<'reading' | 'saving' | 'template' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const reset = () => {
    setFileName(null);
    setInput([]);
    setChecked(null);
    setError(null);
    setResult(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  const pick = async (file: File | null) => {
    reset();
    if (!file) return;
    setFileName(file.name);
    setBusy('reading');
    try {
      const read = await readAssetFile(file);
      if (read.error) {
        setError(read.error);
        return;
      }
      setInput(read.rows);
      const { ok, json } = await post(read.rows, false);
      if (!ok) throw new Error(json.error ?? 'Could not check the file');
      setChecked(json.rows ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not check the file');
    } finally {
      setBusy(null);
    }
  };

  const ready = (checked ?? []).filter((r) => !r.problems.length);
  const bad = (checked ?? []).filter((r) => r.problems.length);
  const readyUnits = ready.reduce((n, r) => n + r.tags.length, 0);

  const save = async () => {
    setBusy('saving');
    setError(null);
    try {
      const { ok, json } = await post(input, true);
      if (json.rows) setChecked(json.rows);
      if (!ok || !json.result) throw new Error(json.error ?? 'Upload failed');
      setResult(json.result);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(null);
    }
  };

  const template = async (withProblems: boolean) => {
    setBusy('template');
    try {
      const byRow = new Map(input.map((r) => [r.rowNo, r]));
      await downloadAssetTemplate(
        lists,
        withProblems ? bad.flatMap((r) => (byRow.get(r.rowNo) ? [{ input: byRow.get(r.rowNo) as BulkRowIn, problems: r.problems }] : [])) : undefined,
      );
    } finally {
      setBusy(null);
    }
  };

  const columns: Column<CheckedRow>[] = [
    { key: 'rowNo', label: 'Row', sortValue: (r) => r.rowNo, render: (r) => <span className="tabular-nums">{r.rowNo}</span> },
    { key: 'assetType', label: 'Asset Type', render: (r) => r.assetTypeName || dash },
    {
      key: 'tags',
      label: 'Asset Tag',
      render: (r) =>
        r.tags.length === 0 ? dash : r.tags.length === 1 ? r.tags[0] : `${r.tags[0]} … ${r.tags[r.tags.length - 1]} (${r.tags.length})`,
    },
    { key: 'serial', label: 'Serial', render: (r) => r.serialNumber || dash },
    { key: 'branch', label: 'Branch', render: (r) => r.branchName || dash },
    { key: 'status', label: 'Status', render: (r) => (r.problems.length ? dash : r.statusLabel) },
    { key: 'holder', label: 'With', render: (r) => r.holderName || dash },
    {
      key: 'result',
      label: 'Check',
      sortValue: (r) => (r.problems.length ? 0 : 1),
      render: (r) =>
        r.problems.length ? (
          <ul className="list-disc space-y-0.5 pl-4 text-xs" style={{ color: 'var(--color-danger)' }}>
            {r.problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : (
          <span className="flex flex-col gap-0.5">
            <ValueChip value={r.linked ? 'Ready · links Assets tab' : 'Ready'} color="var(--color-success)" />
            {r.warnings.map((w) => (
              <span key={w} className="text-[11px]" style={{ color: 'var(--color-warning)' }}>
                {w}
              </span>
            ))}
          </span>
        ),
    },
  ];

  const footer = result ? (
    <Button onClick={close}>Done</Button>
  ) : (
    <>
      <Button variant="ghost" onClick={close} disabled={busy === 'saving'}>
        Cancel
      </Button>
      {bad.length > 0 && (
        <Button variant="secondary" onClick={() => template(true)} disabled={busy !== null}>
          <Download size={15} className="mr-1.5" />
          Download rows with problems ({bad.length})
        </Button>
      )}
      <Button onClick={save} disabled={busy !== null || readyUnits === 0}>
        {busy === 'saving' ? 'Adding…' : `Add ${plural(readyUnits, 'asset')}`}
      </Button>
    </>
  );

  return (
    <OverlayModal open={open} onClose={close} title="Bulk Upload — Asset Register" subtitle="Add many assets at once from the Excel template." size="7xl" footer={footer}>
      <div className="space-y-4">
        {!result && (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto] md:items-center">
            <FilePicker
              accept=".xlsx,.xls"
              fileName={fileName}
              hint="The filled Asset Register template (.xlsx). Rows are checked first — nothing is saved until you press Add."
              onChange={pick}
            />
            <Button variant="ghost" onClick={() => template(false)} disabled={busy !== null}>
              <Download size={15} className="mr-1.5" />
              {busy === 'template' ? 'Preparing…' : 'Download Template'}
            </Button>
          </div>
        )}

        {busy === 'reading' && <Alert tone="info">Reading and checking the file…</Alert>}
        {error && <Alert tone="danger">{error}</Alert>}

        {result && (
          <Alert tone="success">
            Added {plural(result.added, 'asset')} to the register
            {result.allocated > 0 && ` · ${result.allocated} given to employees`}
            {result.linked > 0 && ` · ${result.linked} linked to allocations already on the Assets tab`}.
            {bad.length > 0 && ` ${plural(bad.length, 'row')} with problems were not added.`}
          </Alert>
        )}

        {checked && (
          <>
            {!result && (
              <div className="flex flex-wrap gap-2 text-sm">
                <ValueChip value={`${plural(checked.length, 'row')} read`} />
                <ValueChip value={`${ready.length} ready · ${plural(readyUnits, 'asset')}`} color="var(--color-success)" />
                {bad.length > 0 && <ValueChip value={`${bad.length} with problems — not added`} color="var(--color-danger)" />}
              </div>
            )}
            <DataTable<CheckedRow>
              columns={columns}
              data={[...bad, ...ready]}
              rowKey={(r) => r.rowNo}
              clientPaging
              clientPageSize={20}
              emptyMessage="No rows."
            />
          </>
        )}
      </div>
    </OverlayModal>
  );
}
