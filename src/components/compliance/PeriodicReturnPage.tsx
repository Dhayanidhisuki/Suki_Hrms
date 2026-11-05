/**
 * Compliance periodic return — shared by Form 21 (half-yearly) and
 * Form 22 (annual). Figures come from GET /api/compliance/periodic-return
 * (headcount bounds, joins/exits, man-days, leave days, OT hours). The
 * official prescribed form layout still needs the state spec — this shows
 * the data each form asks for.
 */

'use client';

import { useState, useEffect, useCallback } from 'react';
import { Alert, Button, PageHeader, PreviewButton, SectionCard, Spinner, useToast } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { usePersistedState } from '@/hooks/usePersistedState';
import DateInput from '@/components/ui/DateInput';

interface ReturnData {
  period: { from: string; to: string };
  headStart: number;
  headEnd: number;
  joined: number;
  exited: number;
  manDaysWorked: number;
  leaveDaysAvailed: number;
  overtimeHours: number;
  factory?: { registrationNumber: string | null; name: string | null; address: string | null };
  daysWorked?: number;
  averageDailyWorkers?: number;
  employmentSplit?: { male: number; female: number };
  months?: { month: string; daysWorked: number; manDays: number }[];
}

const YEAR = new Date().getUTCFullYear();

export default function PeriodicReturnPage({ halfYearly }: { halfYearly: boolean }) {
  const toast = useToast();
  const [from, setFrom] = usePersistedState('from', halfYearly ? `${YEAR}-04-01` : `${YEAR}-04-01`);
  const [to, setTo] = usePersistedState('to', halfYearly ? `${YEAR}-09-30` : `${YEAR + 1}-03-31`);
  const [data, setData] = useState<ReturnData | null>(null);
  const [loading, setLoading] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);

  const title = halfYearly ? 'Form 21 — Half-Yearly Return' : 'Form 22 — Annual Return';

  const load = useCallback(async (f: string, t: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/compliance/periodic-return?from=${f}&to=${t}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load return data');
      setData(j);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    queueMicrotask(() => void load(from, to));
  }, [from, to, load]);

  const items = data
    ? [
        { label: 'Workers on roll — start', value: data.headStart },
        { label: 'Workers on roll — end', value: data.headEnd },
        { label: 'Joined in period', value: data.joined },
        { label: 'Exited in period', value: data.exited },
        { label: 'Man-days worked', value: data.manDaysWorked },
        { label: 'Leave days availed', value: data.leaveDaysAvailed },
        { label: 'Overtime hours', value: data.overtimeHours },
        ...(data.daysWorked !== undefined ? [{ label: 'Days worked in period', value: data.daysWorked }] : []),
        ...(data.averageDailyWorkers !== undefined ? [{ label: 'Average daily workers', value: data.averageDailyWorkers }] : []),
        ...(data.employmentSplit ? [
          { label: 'Adults — Male', value: data.employmentSplit.male },
          { label: 'Adults — Female', value: data.employmentSplit.female },
        ] : []),
      ]
    : [];

  const pdfName = data ? `${halfYearly ? 'form-21' : 'form-22'}-${data.period.from}-to-${data.period.to}.pdf` : '';

  // jsPDF is loaded on click so it stays out of the page bundle. Download and
  // Preview both build the document here.
  const buildPdf = async (d: ReturnData) => {
    const [{ jsPDF }, autoTable] = await Promise.all([import('jspdf'), import('jspdf-autotable').then((m) => m.default)]);
    const doc = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
    doc.setFontSize(14);
    doc.text(title, 14, 16);
    doc.setFontSize(10);
    doc.text(`Period: ${d.period.from} to ${d.period.to}`, 14, 23);
    let y = 29;
    if (d.factory) {
      const line = [d.factory.name, d.factory.address].filter(Boolean).join(' — ');
      doc.text(`Registration No.: ${d.factory.registrationNumber ?? '—'}`, 14, y);
      y += 5;
      if (line) {
        const wrapped = doc.splitTextToSize(`Factory: ${line}`, 182);
        doc.text(wrapped, 14, y);
        y += wrapped.length * 5;
      }
    }
    autoTable(doc, {
      startY: y + 2,
      head: [['Particulars', 'Value']],
      body: items.map((i) => [i.label, String(i.value)]),
      theme: 'grid',
      styles: { fontSize: 10, cellPadding: 2.5 },
      columnStyles: { 1: { halign: 'right' } },
    });
    if (d.months?.length) {
      autoTable(doc, {
        head: [['Month', 'Days Worked', 'Man-Days']],
        body: d.months.map((m) => [
          new Date(`${m.month}-01`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }),
          String(m.daysWorked),
          String(m.manDays),
        ]),
        theme: 'grid',
        styles: { fontSize: 10, cellPadding: 2.5 },
        columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' } },
      });
    }
    return doc;
  };

  const downloadPdf = async () => {
    if (!data) return;
    setPdfBusy(true);
    try {
      (await buildPdf(data)).save(pdfName);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create PDF');
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title={title}
        description={`Aggregate figures for the ${halfYearly ? 'half-yearly' : 'annual'} return over the chosen period.`}
      />

      <Alert tone="info">
        Register of the Form {halfYearly ? '21' : '22'} fields derivable from live data — factory registration, period headcount, movement, man-days, days worked, average daily employment and the male/female split. Occupier, manager and nature of industry are legal signatory details written on the printed form.
      </Alert>

      {data?.factory && (
        <SectionCard title="Factory Identification">
          <dl className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <dt className="text-xs" style={{ color: 'var(--text-muted)' }}>Registration Number</dt>
              <dd className="mt-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{data.factory.registrationNumber ?? '—'}</dd>
            </div>
            <div className="rounded-xl border p-4 sm:col-span-2" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
              <dt className="text-xs" style={{ color: 'var(--text-muted)' }}>Name &amp; Address</dt>
              <dd className="mt-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{[data.factory.name, data.factory.address].filter(Boolean).join(' — ') || '—'}</dd>
            </div>
          </dl>
        </SectionCard>
      )}

      <SectionCard
        title="Period"
        actions={
          <>
            <PreviewButton
              disabled={!data || loading}
              source={data ? async () => (await buildPdf(data)).output('blob') : null}
              title={title}
              fileName={pdfName}
              onDownload={downloadPdf}
            />
            <Button variant="secondary" size="sm" disabled={!data || loading || pdfBusy} onClick={() => void downloadPdf()} leftIcon={<Icon name="export" size={14} />}>
              {pdfBusy ? 'Preparing…' : 'Download PDF'}
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>From</div>
            <DateInput className="form-control" value={from} onChange={(e: { target: { value: string } }) => setFrom(e.target.value)} />
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold" style={{ color: 'var(--text-secondary)' }}>To</div>
            <DateInput className="form-control" value={to} onChange={(e: { target: { value: string } }) => setTo(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            {(halfYearly
              ? [{ label: 'Apr–Sep', f: `${YEAR}-04-01`, t: `${YEAR}-09-30` }, { label: 'Oct–Mar', f: `${YEAR}-10-01`, t: `${YEAR + 1}-03-31` }]
              : [{ label: `FY ${YEAR}–${(YEAR + 1) % 100}`, f: `${YEAR}-04-01`, t: `${YEAR + 1}-03-31` }, { label: `CY ${YEAR}`, f: `${YEAR}-01-01`, t: `${YEAR}-12-31` }]
            ).map((p) => (
              <button
                key={p.label}
                className="rounded-full border px-3 py-1 text-xs font-medium"
                style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)' }}
                onClick={() => { setFrom(p.f); setTo(p.t); }}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </SectionCard>

      <SectionCard title={`Return Figures — ${data?.period.from ?? ''} → ${data?.period.to ?? ''}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : !data ? (
          <p className="py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No data for this period.</p>
        ) : (
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {items.map((i) => (
              <div key={i.label} className="rounded-xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
                <dt className="text-xs" style={{ color: 'var(--text-muted)' }}>{i.label}</dt>
                <dd className="mt-1 text-xl font-bold" style={{ color: 'var(--text-primary)' }}>{i.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </SectionCard>

      {data && (data.months?.length ?? 0) > 0 && (
        <SectionCard title="Working Days — month-wise" description="Days the establishment ran and total man-days, per month.">
          <table className="text-xs" style={{ minWidth: 420 }}>
            <thead>
              <tr style={{ backgroundColor: 'var(--bg-hover)' }}>
                <th className="px-3 py-2 text-left text-[11px] font-semibold">Month</th>
                <th className="px-3 py-2 text-right text-[11px] font-semibold">Days Worked</th>
                <th className="px-3 py-2 text-right text-[11px] font-semibold">Man-Days</th>
              </tr>
            </thead>
            <tbody>
              {data.months!.map((m) => (
                <tr key={m.month} style={{ borderTop: '1px solid var(--border-main)' }}>
                  <td className="px-3 py-1.5">{new Date(`${m.month}-01`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{m.daysWorked}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{m.manDays}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </SectionCard>
      )}
    </div>
  );
}
