/**
 * Cost centre × project table for one payroll run. Only rows and columns that
 * carry money are drawn; the first column stays in view while the projects
 * scroll sideways on a small screen.
 */

'use client';

import { useMemo } from 'react';
import { EmptyState } from '@/components/ui';
import { costMatrix } from '@/lib/masters/costStructure';
import { inr } from '@/lib/payrollSummaryTypes';
import type { CostCentreRow, CostRunLine, ProjectRow } from './types';

interface Props {
  costCentres: CostCentreRow[];
  projects: ProjectRow[];
  lines: CostRunLine[];
  onPick: (kind: 'cc' | 'project', id: number) => void;
}

export default function CostMatrix({ costCentres, projects, lines, onPick }: Props) {
  const { rows, cols, cell, rowTotal, colTotal, total } = useMemo(() => {
    const cells = costMatrix(lines);
    const ccIds = new Set<number>();
    const projectIds = new Set<number>();
    const rowSum = new Map<number, number>();
    const colSum = new Map<number, number>();
    let sum = 0;
    for (const [key, amount] of cells) {
      const [cc, project] = key.split(':').map(Number);
      ccIds.add(cc);
      projectIds.add(project);
      rowSum.set(cc, (rowSum.get(cc) ?? 0) + amount);
      colSum.set(project, (colSum.get(project) ?? 0) + amount);
      sum += amount;
    }
    // Money may sit on a master deleted since the run — keep it visible.
    const named = <T extends { id: number; name: string }>(list: T[], ids: Set<number>, none: string) => [
      ...list.filter((x) => ids.has(x.id)).map((x) => ({ id: x.id, name: x.name })),
      ...[...ids].filter((id) => id !== 0 && !list.some((x) => x.id === id)).map((id) => ({ id, name: `Deleted (${id})` })),
      ...(ids.has(0) ? [{ id: 0, name: none }] : []),
    ];
    return {
      rows: named(costCentres, ccIds, 'No cost centre'),
      cols: named(projects, projectIds, 'No project'),
      cell: (cc: number, project: number) => cells.get(`${cc}:${project}`) ?? 0,
      rowTotal: rowSum,
      colTotal: colSum,
      total: sum,
    };
  }, [costCentres, projects, lines]);

  if (total === 0) {
    return <EmptyState compact title="No salary in this month yet" description="The table fills once this month's payroll has calculated lines." />;
  }

  const head = 'whitespace-nowrap px-4 py-2.5 text-xs font-semibold';
  const num = 'whitespace-nowrap px-4 py-2.5 text-right text-sm tabular-nums';
  const sticky = 'sticky left-0 z-[1]';

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-max border-collapse">
        <thead>
          <tr style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
            <th scope="col" className={`${head} ${sticky} text-left`} style={{ backgroundColor: 'var(--bg-subtle)' }}>
              Cost centre
            </th>
            {cols.map((c) => (
              <th key={c.id} scope="col" className={`${head} text-right`}>
                <button type="button" className="hover:underline" onClick={() => onPick('project', c.id)}>
                  {c.name}
                </button>
              </th>
            ))}
            <th scope="col" className={`${head} text-right`}>
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t" style={{ borderColor: 'var(--border-main)' }}>
              <th scope="row" className={`${sticky} px-4 py-2.5 text-left text-sm font-medium`} style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)' }}>
                <button type="button" className="text-left hover:underline" onClick={() => onPick('cc', r.id)}>
                  {r.name}
                </button>
              </th>
              {cols.map((c) => {
                const v = cell(r.id, c.id);
                return (
                  <td key={c.id} className={num} style={{ color: v ? 'var(--text-primary)' : 'var(--text-muted)' }}>
                    {v ? inr(v) : '—'}
                  </td>
                );
              })}
              <td className={`${num} font-semibold`} style={{ color: 'var(--text-primary)' }}>
                {inr(rowTotal.get(r.id) ?? 0)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-primary)' }}>
            <th scope="row" className={`${sticky} px-4 py-2.5 text-left text-sm font-semibold`} style={{ backgroundColor: 'var(--bg-subtle)' }}>
              Total
            </th>
            {cols.map((c) => (
              <td key={c.id} className={`${num} font-semibold`}>
                {inr(colTotal.get(c.id) ?? 0)}
              </td>
            ))}
            <td className={`${num} font-semibold`}>{inr(total)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
