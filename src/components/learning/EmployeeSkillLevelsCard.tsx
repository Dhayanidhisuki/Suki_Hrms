'use client';

/** Read-only Learning skill levels on the employee profile — the ones Skill Matrix, training and sign-off keep. */

import { useEffect, useState } from 'react';
import { DataTable, SectionCard, type Column } from '@/components/ui';

interface Level { levelNumber: number; name: string }
interface Row {
  id: number;
  skill: { name: string; category: string | null };
  currentLevel: Level | null;
  targetLevel: Level | null;
  levelAchievedAt: string | null;
  expiredAt: string | null;
}

const level = (l: Level | null) => (l ? `L${l.levelNumber} · ${l.name}` : '—');

const columns: Column<Row>[] = [
  { key: 'skill', label: 'Skill', render: (r) => r.skill.name },
  { key: 'category', label: 'Category', render: (r) => r.skill.category ?? '—' },
  { key: 'currentLevel', label: 'Current level', render: (r) => level(r.currentLevel) },
  { key: 'targetLevel', label: 'Target', render: (r) => level(r.targetLevel) },
  { key: 'levelAchievedAt', label: 'Reached on', render: (r) => r.levelAchievedAt?.slice(0, 10) ?? '—' },
  { key: 'expiredAt', label: 'Lapsed on', render: (r) => r.expiredAt?.slice(0, 10) ?? '—' },
];

export default function EmployeeSkillLevelsCard({ employeeId }: { employeeId: number | string }) {
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const res = await fetch(`/api/employee-skill-levels?employeeId=${employeeId}`);
      const body = res.ok ? await res.json().catch(() => null) : null;
      if (mounted) setRows(body?.data ?? []);
    })();
    return () => { mounted = false; };
  }, [employeeId]);

  // Nothing to show (or no access to Learning): leave the tab as it was.
  if (!rows?.length) return null;
  return (
    <SectionCard title="Skill levels from Learning" count={rows.length} description="Updated by training, courses and sign-offs. Change them in Learning → Skill Matrix." flush>
      <DataTable variant="card" columns={columns} data={rows} />
    </SectionCard>
  );
}
