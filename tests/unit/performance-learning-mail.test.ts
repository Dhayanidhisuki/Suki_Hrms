import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { EVENT_REGISTRY } from '@/lib/platform/notification/event-registry';
import { notificationGroup } from '@/lib/email/mail-catalog';
import { GOAL_SET_STATUS_EVENT } from '@/lib/performance/notify';
import { absoluteLinks, buildRenderContext, renderForChannel } from '@/lib/platform/notification/service';
import type { EmployeeInfo } from '@/lib/platform/notification/recipients';

const registered = new Map(EVENT_REGISTRY.map((e) => [e.code, e]));
const COURSE_EVENTS = ['COURSE_ASSIGNED', 'LEARNING_PATH_ASSIGNED', 'COURSE_COMPLETED', 'COURSE_RECERT_DUE', 'COURSE_TEST_REVIEW_DUE', 'COURSE_RETEST_ORDERED', 'SKILL_SIGNOFF_DUE'];
const KPI_REVISION_EVENTS = ['PMS_KPI_REVISION_REQUESTED', 'PMS_KPI_REVISION_APPROVED', 'PMS_KPI_REVISION_REJECTED'];

describe('Performance + e-learning mail events', () => {
  it('every goal-set status event, KPI revision event and course event is registered', () => {
    for (const code of [...Object.values(GOAL_SET_STATUS_EVENT), ...KPI_REVISION_EVENTS, ...COURSE_EVENTS]) {
      expect(registered.has(code), code).toBe(true);
    }
  });

  it('covers every goal-set status a route moves a set into', () => {
    for (const status of ['PENDING_ACCEPTANCE', 'ACCEPTED', 'RETURNED', 'SELF_ASSESSMENT', 'MANAGER_ASSESSMENT',
      'REVIEWER_ASSESSMENT', 'HR_FINALIZATION', 'ASSESSMENT_RETURNED', 'COMPLETED']) {
      expect(GOAL_SET_STATUS_EVENT[status], status).toBeTruthy();
    }
  });

  it('Performance events sit in their own group on Mail Templates', () => {
    for (const code of Object.values(GOAL_SET_STATUS_EVENT)) {
      const e = registered.get(code)!;
      expect(e.moduleCode).toBe('PERF');
      expect(notificationGroup(code, e.moduleCode)).toBe('Performance');
    }
    expect(notificationGroup('COURSE_ASSIGNED', 'TRDV')).toBe('Learning');
  });

  it('the seed wording covers exactly these events, with the registry recipients', async () => {
    const { EVENTS } = await loadWording();
    const expected = new Set([...Object.values(GOAL_SET_STATUS_EVENT), ...KPI_REVISION_EVENTS, ...COURSE_EVENTS]);
    expect(EVENTS.map((e) => e.code).sort()).toEqual([...expected].sort());
    for (const e of EVENTS) {
      // The seed and the registry must agree, or the page and the seed disagree.
      expect(e.recipients, e.code).toBe(registered.get(e.code)!.recipients);
      expect(e.moduleCode, e.code).toBe(registered.get(e.code)!.moduleCode);
    }
  });

  it('every mail renders fully — with data, and with every optional value missing', async () => {
    const { EVENTS } = await loadWording();
    const person = (id: number, first: string, last: string, code: string): EmployeeInfo => ({
      id, code, firstName: first, lastName: last, fullName: `${first} ${last}`, designation: 'Operator', designationCode: null,
      department: 'Production', departmentCode: null, plant: null, email: null, mobile: null, userId: null, status: 'ACTIVE', reportingManagerId: null,
    });
    const data = {
      Goal: { Cycle: 'FY2026-27', CycleCode: 'FY27', Template: 'CNC Operator — Manufacturing', KraCount: 3, KpiCount: 5, DueDate: new Date('2026-12-07T00:00:00Z'),
        EmployeeRemark: 'Target too high', ReturnRemark: 'Please add evidence', ReturnedTo: 'Self-assessment', ReturnedBy: 'Manager',
        Score: 98.08, KpiScore: 103.6, CompetencyScore: 76, Grade: 'A+', Rating: 'Outstanding' },
      Revision: { Kpi: 'Scrap %', Kra: 'Quality', Cycle: 'FY2026-27', Unit: '%', OldTarget: 2, NewTarget: 3, EffectiveFrom: '2026-12-01', Reason: 'New material', RejectionReason: 'Not justified' },
      Course: { Title: 'FOD prevention', Path: 'New operator induction', PathCourses: 3, Modules: 4, Minutes: 30, Mandatory: 'Yes', DueDate: '2026-11-30', Certificate: 'CERT0042' },
    };
    for (const withData of [true, false]) {
      const ctx = buildRenderContext({
        company: { id: 1, code: 'DEMO', name: 'Demo Industries' },
        subject: withData ? person(2, 'Gopi', 'Nath', 'DEMO049') : null,
        requester: withData ? person(3, 'Suresh', 'Babu', 'DEMO040') : null,
        recipient: withData ? person(3, 'Suresh', 'Babu', 'DEMO040') : null,
        ctx: { linkPath: '/performance/my-goals', data: withData ? data : {} },
        supportEmail: 'hr@demo.test',
      });
      for (const e of EVENTS) {
        for (const channel of ['EMAIL', 'INAPP']) {
          const out = renderForChannel({ subject: e.subject, bodyText: e.body, bodyHtml: null, smsText: null }, channel, ctx);
          const optional = new Set(e.optional);
          const mandatoryMissing = out.unresolved.filter((p) => !optional.has(p) && !p.startsWith('Link.'));
          expect(mandatoryMissing, `${e.code} ${channel} withData=${withData}`).toEqual([]);
          expect(`${out.subject}\n${out.body}`, e.code).not.toMatch(/\{\{|\}\}/);
          if (withData) expect(out.body, e.code).not.toMatch(/undefined|null|NaN|\[object/);
        }
      }
    }
  });
});

describe('mail links are full addresses', () => {
  it('turns app paths into full links and leaves everything else alone', () => {
    expect(absoluteLinks({ RequestDetail: '/performance/my-goals' }, 'https://hrms.example.com/')).toEqual({ RequestDetail: 'https://hrms.example.com/performance/my-goals' });
    expect(absoluteLinks({ A: 'https://other.example.com/x', B: '', C: '//evil.example.com', D: 7, E: 'not a path' }, 'https://hrms.example.com'))
      .toEqual({ A: 'https://other.example.com/x', B: '', C: '//evil.example.com', D: 7, E: 'not a path' });
    // No address configured: paths stay as they were.
    expect(absoluteLinks({ RequestDetail: '/ess/my-courses' }, null)).toEqual({ RequestDetail: '/ess/my-courses' });
  });

  it('a rendered mail carries the full link', () => {
    const ctx = buildRenderContext({
      company: null, subject: null, requester: null, recipient: null,
      ctx: { linkPath: '/ess/my-courses' }, baseUrl: 'https://hrms.example.com',
    });
    const out = renderForChannel({ subject: 'x', bodyText: 'Open: {{Link.RequestDetail}}', bodyHtml: '<p>Open: {{Link.RequestDetail}}</p>', smsText: null }, 'EMAIL', ctx);
    expect(out.body).toBe('<p>Open: https://hrms.example.com/ess/my-courses</p>');
  });
});

type WordingEvent ={ code: string; name: string; moduleCode: string; recipients: string; category: string; optional: string[]; subject: string; body: string };
async function loadWording(): Promise<{ EVENTS: WordingEvent[] }> {
  const file = path.resolve(__dirname, '../../scripts/lib/performance-learning-mail-wording.mjs');
  expect(readFileSync(file, 'utf8')).not.toMatch(/â€|Ã/); // no mangled characters
  return (await import(/* @vite-ignore */ pathToFileURL(file).href)) as { EVENTS: WordingEvent[] };
}
