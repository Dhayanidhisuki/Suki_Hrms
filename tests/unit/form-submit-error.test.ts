import { describe, expect, it } from 'vitest';
import { FormSubmitError, friendlyFieldMessage, saveError } from '@/components/ui/formSubmitError';
import { trainingPolicySchema, trainingProgramSchema } from '@/lib/validations/learning';

describe('saveError', () => {
  it('carries field messages from a Zod "Validation failed" answer', () => {
    const err = saveError(
      { error: 'Validation failed', details: { fieldErrors: { validityMonths: ['Too small: expected number to be >0'] }, formErrors: [] } },
      'Save failed',
    );
    expect(err).toBeInstanceOf(FormSubmitError);
    expect((err as FormSubmitError).fieldErrors).toEqual({ validityMonths: 'must be more than 0' });
  });

  it('a whole-form rule shows its own text', () => {
    const err = saveError({ error: 'Validation failed', details: { fieldErrors: {}, formErrors: ['Effective To must be after Effective From'] } }, 'Save failed');
    expect(err.message).toBe('Validation failed: Effective To must be after Effective From');
  });

  it('is a plain Error when there are no field details', () => {
    const err = saveError({ error: 'Program code already exists' }, 'Save failed');
    expect(err).not.toBeInstanceOf(FormSubmitError);
    expect(err.message).toBe('Program code already exists');
    expect(saveError(null, 'Save failed').message).toBe('Save failed');
  });

  it('turns Zod wording into plain words', () => {
    expect(friendlyFieldMessage('Too small: expected number to be >=1')).toBe('must be 1 or more');
    expect(friendlyFieldMessage('Too big: expected number to be <=100')).toBe('must be 100 or less');
    expect(friendlyFieldMessage('Too big: expected string to have <=100 characters')).toBe('can be at most 100 characters');
    expect(friendlyFieldMessage('Invalid input: expected number, received NaN')).toBe('must be a number');
  });
});

describe('Learning forms: a blank value means "not set"', () => {
  it('a program saved with "—" competency / skill and empty numbers passes', () => {
    const r = trainingProgramSchema.safeParse({
      name: 'Machine Safety Basics', competencyId: '', skillId: '', validityMonths: '', estimatedCost: '', duration: '',
      certificationRequired: true,
    });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.competencyId).toBeNull();
      expect(r.data.skillId).toBeNull();
      expect(r.data.validityMonths).toBeNull();
    }
  });

  it('the real server answer for a bad value names the field in plain words', () => {
    const r = trainingProgramSchema.safeParse({ name: 'X', validityMonths: 0, estimatedCost: 'abc' });
    expect(r.success).toBe(false);
    if (r.success) return;
    const err = saveError({ error: 'Validation failed', details: r.error.flatten() }, 'Save failed') as FormSubmitError;
    expect(err.fieldErrors.validityMonths).toBe('must be more than 0');
    expect(err.fieldErrors.estimatedCost).toBe('must be a number');
  });

  it('an empty date box means "no date"; a bad date names the field', () => {
    const empty = trainingPolicySchema.safeParse({ name: 'P', effectiveFrom: '2026-04-01', effectiveTo: '' });
    expect(empty.success).toBe(true);
    if (empty.success) expect(empty.data.effectiveTo).toBeNull();
    const bad = trainingPolicySchema.safeParse({ name: 'P', effectiveTo: 'not-a-date' });
    expect(bad.success).toBe(false);
    if (bad.success) return;
    const err = saveError({ error: 'Validation failed', details: bad.error.flatten() }, 'Save failed') as FormSubmitError;
    expect(err.fieldErrors.effectiveTo).toBe('must be a valid date');
  });

  it('still rejects a real bad value, and still accepts a real one', () => {
    expect(trainingProgramSchema.safeParse({ name: 'X', validityMonths: 0 }).success).toBe(false);
    const ok = trainingProgramSchema.safeParse({ name: 'X', validityMonths: '10', competencyId: '7' });
    expect(ok.success && ok.data.validityMonths === 10 && ok.data.competencyId === 7).toBe(true);
  });
});
