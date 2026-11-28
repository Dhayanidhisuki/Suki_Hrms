'use client';

/**
 * Online Course Settings — the defaults every online course lesson test and
 * final test starts from (Online Learning BRD §3). Each lesson can change any
 * of them in the course builder.
 */

import SingleConfigPage from '@/components/SingleConfigPage';
import type { FieldDef } from '@/components/ui';
import { ClipboardCheck, PlayCircle, ShieldCheck } from 'lucide-react';
import { DEFAULT_TEST_SETTINGS } from '@/lib/learning/courseTest';

const DEFAULTS = { ...DEFAULT_TEST_SETTINGS } as Record<string, string | number | boolean | null>;

export default function OnlineCourseSettingsPage() {
  return (
    <div className="space-y-4">
      <SingleConfigPage
        title="Online Course Settings"
        icon={<ClipboardCheck />}
        description="Defaults for every online course lesson test and final test. A lesson can change any of these in the course builder."
        apiPath="/api/masters/online-course-settings"
        defaults={DEFAULTS}
        sections={[
          {
            title: 'Video',
            icon: <PlayCircle />,
            fields: [
              { name: 'requiredWatchPct', label: 'Video watch required before questions (%)', type: 'number', required: true, min: 1, max: 100, helpText: 'Only the parts actually played count — skipping ahead does not.', info: 'How much of the lesson video the employee must watch before its questions open. Example: 90 means a 10-minute safety video must be played for 9 minutes first.' },
            ] as FieldDef[],
          },
          {
            title: 'Questions & scoring',
            icon: <ClipboardCheck />,
            fields: [
              { name: 'questionsMode', label: 'Questions asked', type: 'select', required: true, options: [{ label: 'All questions', value: 'ALL' }, { label: 'A random number', value: 'RANDOM' }], info: 'All = every question of the test, every time. A random number = a fresh set picked from the lesson\'s questions on each attempt, so people retaking it see different questions.' },
              { name: 'randomCount', label: 'How many at random', type: 'number', min: 1, showIf: (v) => v.questionsMode === 'RANDOM', helpText: 'Picked again for every attempt.', info: 'How many questions to pick. Example: 10 picked from a pool of 30. If the pool has fewer, all are asked.' },
              { name: 'shuffle', label: 'Shuffle questions and options', type: 'checkbox', helpText: '"All of the above" always stays the last option.', info: 'Ticked = questions and their answer options come in a different order for each person and attempt, so answers cannot be copied by position.' },
              { name: 'passMarkPct', label: 'Pass mark (%)', type: 'number', required: true, min: 1, max: 100, helpText: 'Score % = marks obtained ÷ total marks. Marks and negative marks come from each question.', info: 'The lowest score that counts as a pass. Example: 70 — scoring 14 out of 20 marks passes. The score also sets the skill level through Score Bands.' },
              { name: 'attemptsAllowed', label: 'Attempts allowed', type: 'number', required: true, min: 1, max: 20, helpText: 'In total, including the first.', info: 'How many tries an employee gets. Example: 3 — after three failed attempts the test is closed and HR has to follow up.' },
              { name: 'showAnswers', label: 'Show correct answers', type: 'select', required: true, options: [{ label: 'Never', value: 'NEVER' }, { label: 'After passing', value: 'AFTER_PASS' }, { label: 'After each attempt', value: 'AFTER_EACH' }], info: 'When the employee may see the right answers on the result screen. "After passing" keeps answers hidden while they still have attempts left to retry.' },
            ] as FieldDef[],
          },
          {
            title: 'Test screen',
            icon: <ShieldCheck />,
            fields: [
              { name: 'timeLimitMinutes', label: 'Time limit (minutes)', type: 'number', min: 1, max: 600, placeholder: 'None', helpText: 'Blank = no time limit. The test submits itself when time runs out.', info: 'Total minutes for one attempt. Example: 15 for a 10-question test. Leave empty if people may take as long as they need.' },
              { name: 'screenExitLimit', label: 'Screen exits before auto-submit', type: 'number', required: true, min: 1, max: 20, helpText: 'Leaving the test screen this many times submits it and flags it for HR.', info: 'Stops people looking up answers in another tab or app. Example: 3 — switching away a third time ends the attempt.' },
            ] as FieldDef[],
          },
        ]}
      />
    </div>
  );
}
