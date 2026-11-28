'use client';

/**
 * Auto-assign (Masters → Learning → Training Catalogue): when a supervisor's rating
 * leaves an employee below their job's required level, the matching training from
 * the catalogue is assigned automatically — the online course that takes them up
 * from their level, or, with "online and classroom", an approved classroom need
 * when no course fits. Off = HR assigns from the Skill Matrix by hand.
 */

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { Wand2 } from 'lucide-react';

const DEFAULTS = { enabled: false, dueDays: 30, mode: 'ONLINE' } as Record<string, string | number | boolean | null>;

export default function AutoAssignPage() {
  return (
    <SingleConfigPage
      title="Auto-assign"
      icon={<Wand2 />}
      description="When an employee is rated below the level their job needs, the matching training from the Training Catalogue is assigned automatically. Checked after every rating and once an hour."
      apiPath="/api/masters/learning-auto-assign"
      defaults={DEFAULTS}
      fields={[
        { name: 'enabled', label: 'Assign training automatically', type: 'checkbox', helpText: 'Off = HR or the manager assigns from the Skill Matrix.', info: 'Ticked = every time a supervisor rates someone below the level their job needs, the system enrols them in training for that skill on its own.' },
        { name: 'dueDays', label: 'Due in (days)', type: 'number', min: 1, max: 365, required: true, helpText: 'Counted from the day it is assigned.', info: 'Days the employee gets to finish the assigned training. Example: 30 — assigned on 1 March, due on 31 March.' },
        {
          name: 'mode', label: 'Training to use', type: 'select', required: true,
          options: [{ label: 'Online courses only', value: 'ONLINE' }, { label: 'Online, else classroom', value: 'BOTH' }],
          helpText: '"Online, else classroom": when no published course fits, the classroom program becomes an approved training need for planning.',
          info: 'Online courses only = only a published online course is assigned; with none, the gap waits for HR. The training picked is the catalogue entry that starts at or below the current level and takes the smallest step up.',
        },
      ] as FieldDef[]}
      renderBelow={(v) => (
        <div className="rounded-xl p-3 text-sm" style={{ backgroundColor: 'var(--bg-subtle)' }}>
          <strong>Example:</strong> Ravi is rated CNC Level 1; a CNC Operator needs Level 2. {v.enabled
            ? `The catalogue's CNC training that goes L1 → L2 is assigned to him, due in ${v.dueDays || 30} days${v.mode === 'BOTH' ? ' (online course first, else the classroom program)' : ''}. A gap that already has training under way is left alone.`
            : 'Auto-assign is off, so HR or his manager assigns it from the Skill Matrix.'}
        </div>
      )}
    />
  );
}
