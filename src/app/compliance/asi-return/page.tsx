/**
 * Compliance > ASI Return — Annual Survey of Industries monthly figures:
 * working days, male/female workers on the first and last day of each month,
 * mandays, absent days and trainees on roll.
 */

'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { Alert, Button, DataTable, PageHeader, PreviewButton, SearchableSelect, SectionCard, Spinner, useToast, type Column } from '@/components/ui';
import Icon from '@/components/layout/NavIcons';
import { csvTableBlob, exportCsv } from '@/lib/downloadUrl';
import { usePersistedState } from '@/hooks/usePersistedState';

interface AsiMonth {
  id: number;
  label: string;
  workingDays: number;
  maleFirstDay: number;
  femaleFirstDay: number;
  maleLastDay: number;
  femaleLastDay: number;
  mandays: number;
  absentDays: number;
  traineesOnRoll: number;
}

const CURRENT_FY = (() => {
  const d = new Date();
  return d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
})();

export default function AsiReturnPage() {
  const toast = useToast();
  const [fy, setFy] = usePersistedState('fy', CURRENT_FY);
  const [months, setMonths] = useState<AsiMonth[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (year: number) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/compliance/asi-return?financialYear=${year}`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? 'Failed to load ASI return');
      setMonths(j.months ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load');
      setMonths([]);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void load(fy);
  }, [fy, load]);

  const columns = useMemo<Column<AsiMonth>[]>(() => [
    { key: 'label', label: 'Month', sortable: true },
    { key: 'workingDays', label: 'Working Days', numeric: true, numericValue: (m) => m.workingDays },
    { key: 'maleFirstDay', label: 'Male (1st)', numeric: true, numericValue: (m) => m.maleFirstDay },
    { key: 'femaleFirstDay', label: 'Female (1st)', numeric: true, numericValue: (m) => m.femaleFirstDay },
    { key: 'maleLastDay', label: 'Male (Last)', numeric: true, numericValue: (m) => m.maleLastDay },
    { key: 'femaleLastDay', label: 'Female (Last)', numeric: true, numericValue: (m) => m.femaleLastDay },
    { key: 'mandays', label: 'Mandays', numeric: true, numericValue: (m) => m.mandays },
    { key: 'absentDays', label: 'Absent Days', numeric: true, numericValue: (m) => m.absentDays },
    { key: 'traineesOnRoll', label: 'Trainees', numeric: true, numericValue: (m) => m.traineesOnRoll },
  ], []);

  const exportHeaders = ['Month', 'Working Days', 'Male (1st)', 'Female (1st)', 'Male (Last)', 'Female (Last)', 'Mandays', 'Absent Days', 'Trainees'];
  const exportRows = () => months.map((m) => [m.label, m.workingDays, m.maleFirstDay, m.femaleFirstDay, m.maleLastDay, m.femaleLastDay, m.mandays, m.absentDays, m.traineesOnRoll]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Compliance"
        title="ASI Return"
        description="Annual Survey of Industries figures per month — working days, workers by gender at month bounds, mandays, absent days and trainees."
      />

      <Alert tone="info">
        Contract-worker and office-staff classifications are pending the client's rules — the derivable figures are shown here.
      </Alert>

      <SectionCard
        title="Financial Year"
        actions={
          <>
            <PreviewButton
              source={async () => csvTableBlob(exportHeaders, exportRows())}
              disabled={loading || months.length === 0}
              title={`ASI Return — FY ${fy}–${(fy + 1) % 100}`}
              fileName={`asi-return-fy-${fy}-${(fy + 1) % 100}.csv`}
            />
            <Button
              variant="secondary"
              size="sm"
              disabled={loading || months.length === 0}
              onClick={() => exportCsv(`asi-return-fy-${fy}-${(fy + 1) % 100}`, exportHeaders, exportRows())}
              leftIcon={<Icon name="export" size={14} />}
            >
              Export CSV
            </Button>
          </>
        }
      >
        <div className="w-48">
          <SearchableSelect
            options={[CURRENT_FY, CURRENT_FY - 1].map((y) => ({ label: `FY ${y}–${(y + 1) % 100}`, value: y }))}
            value={fy}
            onChange={(v) => setFy(Number(v))}
          />
        </div>
      </SectionCard>

      <SectionCard title={`ASI Return — FY ${fy}–${(fy + 1) % 100}`}>
        {loading ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : (
          <DataTable columns={columns} data={months} emptyMessage="No attendance data for this financial year." />
        )}
      </SectionCard>
    </div>
  );
}
