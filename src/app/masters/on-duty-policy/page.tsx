'use client';

import SingleConfigPage from '@/components/SingleConfigPage';
import MasterGroupTabs from '@/components/masters/MasterGroupTabs';
import type { FieldDef } from '@/components/ui';
import { MapPin } from 'lucide-react';
import { PlainWords } from '@/components/masters-ui/SideCards';

const num = (v: unknown) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

/** The policy on screen (saved or not) as short sentences — display only. */
function onDutyWords(v: Record<string, string | number | boolean | null>): string[] {
  const out: string[] = [];
  const tol = num(v.toleranceM) ?? 0;
  if (v.geoMode === 'BLOCK') out.push(`Start OD is refused when the phone is farther than the site's radius plus ${tol} m from the site picked.`);
  else if (v.geoMode === 'FLAG') out.push(`The phone's location is compared with the site picked (radius plus ${tol} m) and approvers see the result. Nothing is refused.`);
  else out.push('The location is not compared with the site.');
  out.push(v.startCountsAsCheckIn === true ? 'An employee with no check-in can start OD: it checks them in too, with the same face check as a punch-in.' : 'Start OD needs a check-in first.');
  out.push(v.requireLocation === true || v.geoMode === 'BLOCK' ? 'Start OD needs the phone location. End OD never does.' : 'Start OD works without the phone location.');
  if (v.geoMode && v.geoMode !== 'OFF') out.push(`A reading weaker than ${num(v.maxAccuracyM) ?? '—'} m is marked weak GPS.`);
  return out;
}

export default function OnDutyPolicyPage() {
  return (
    <div className="space-y-4">
      <MasterGroupTabs groupLabel="Workforce" />
      <SingleConfigPage
        title="On-Duty Policy"
        icon={<MapPin />}
        description="How the location of a live On-Duty (Start OD / End OD in ESS) is checked against the site the employee picked."
        apiPath="/api/masters/on-duty-policy"
        stacked
        cards={{ geoMode: { OFF: 'Not checked', FLAG: 'Shown to approvers', BLOCK: 'Start OD refused outside' } }}
        side={(v) => <PlainWords items={onDutyWords(v)} />}
        sections={[
          {
            title: 'Location check',
            description: 'Sites need coordinates in Masters › Sites. A site without them cannot be checked and is shown as such.',
            icon: <MapPin />,
            fields: [
              {
                name: 'geoMode', label: 'Check the location', type: 'select', required: true, defaultValue: 'OFF',
                options: [
                  { value: 'OFF', label: 'Do not check' },
                  { value: 'FLAG', label: 'Check and show approvers' },
                  { value: 'BLOCK', label: 'Check and refuse Start OD outside the site' },
                ],
                helpText: 'Refusing also makes the phone location compulsory for Start OD. "Others" has no site to compare, so only the location is needed.',
              },
              { name: 'requireLocation', label: 'Start OD needs the phone location', type: 'checkbox', defaultValue: false, helpText: 'Off: the OD starts even when location is denied, and the employee is warned. Always needed when Start OD is refused outside the site.' },
              { name: 'toleranceM', label: 'Extra distance allowed (metres)', type: 'number', required: true, min: 0, max: 5000, defaultValue: 100, helpText: 'Added to each site\'s radius (200 m when the site has none), to allow for phone GPS error.' },
              { name: 'maxAccuracyM', label: 'Weak GPS above (metres)', type: 'number', required: true, min: 10, max: 5000, defaultValue: 200, helpText: 'A reading with an error above this is marked weak GPS.' },
            ] as FieldDef[],
          },
          {
            title: 'Check-in',
            description: 'For field staff who go straight to a customer. Needs HRMS attendance punch enabled for the company.',
            icon: <MapPin />,
            fields: [
              { name: 'startCountsAsCheckIn', label: 'Start OD can check the employee in', type: 'checkbox', defaultValue: false, helpText: 'Off: the employee must check in first. On: with no check-in, Start OD asks for the face check and records the check-in at the OD out time.' },
            ] as FieldDef[],
          },
        ]}
      />
    </div>
  );
}
