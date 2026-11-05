import { describe, expect, it } from 'vitest';
import { defaultModeForType, modeProblem, scheduleTimeProblem } from './interview-rules';

describe('what each interview Mode needs', () => {
  it('Online needs a link', () => {
    expect(modeProblem({ mode: 'Online', locationOrLink: '' })).toMatch(/meeting link/);
    expect(modeProblem({ mode: 'Online', locationOrLink: 'https://meet.example.com/x' })).toBeNull();
  });

  it('In-person needs a Unit, not a link', () => {
    expect(modeProblem({ mode: 'In-person', unitId: null })).toMatch(/Unit/);
    expect(modeProblem({ mode: 'In-person', unitId: 10 })).toBeNull();
  });

  it('Phone needs nothing', () => {
    expect(modeProblem({ mode: 'Phone' })).toBeNull();
  });

  it('refuses anything else', () => {
    expect(modeProblem({ mode: 'Carrier pigeon' })).toMatch(/Mode must be/);
  });

  it('the type only suggests the Mode', () => {
    expect(defaultModeForType('Physical')).toBe('In-person');
    expect(defaultModeForType('Phone')).toBe('Phone');
    expect(defaultModeForType('Online')).toBe('Online');
    expect(defaultModeForType(null)).toBe('Online');
  });
});

describe('interview date and time', () => {
  // 4 Nov 2026, 15:00 in India.
  const now = new Date('2026-11-04T09:30:00Z');
  const day = (d: string) => new Date(`${d}T00:00:00Z`);

  it('refuses a past date', () => {
    expect(scheduleTimeProblem({ scheduledDate: day('2026-11-03'), startTime: '10:00' }, now)).toMatch(/past/);
  });

  it('refuses a start time already gone today, allows a later one', () => {
    expect(scheduleTimeProblem({ scheduledDate: day('2026-11-04'), startTime: '14:30' }, now)).toMatch(/already passed/);
    expect(scheduleTimeProblem({ scheduledDate: day('2026-11-04'), startTime: '15:30' }, now)).toBeNull();
  });

  it('allows any time on a later date', () => {
    expect(scheduleTimeProblem({ scheduledDate: day('2026-11-05'), startTime: '09:00' }, now)).toBeNull();
  });

  it('End must be after Start', () => {
    expect(scheduleTimeProblem({ scheduledDate: day('2026-11-05'), startTime: '10:00', endTime: '09:00' }, now)).toMatch(/End time/);
    expect(scheduleTimeProblem({ scheduledDate: day('2026-11-05'), startTime: '10:00', endTime: '10:00' }, now)).toMatch(/End time/);
  });
});
