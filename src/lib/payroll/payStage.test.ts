import { describe, expect, it } from 'vitest';
import { batchStatus, countStages, payStage, summariseBatch } from './payStage';

describe('payStage', () => {
  it('maps line status + payment status to one stage', () => {
    expect(payStage({ status: 'OK' })).toBe('PENDING');
    expect(payStage({ status: 'HOLD' })).toBe('HOLD');
    expect(payStage({ status: 'PROCESSED', payStatus: 'IN_PROGRESS' })).toBe('IN_PROGRESS');
    expect(payStage({ status: 'PROCESSED', payStatus: 'HOLD' })).toBe('PAY_HOLD');
    expect(payStage({ status: 'PROCESSED', payStatus: 'CREDITED' })).toBe('CREDITED');
  });

  it('treats a line processed before batches existed as credited', () => {
    expect(payStage({ status: 'PROCESSED', payStatus: null })).toBe('CREDITED');
  });
});

describe('batches', () => {
  const line = (payStatus: string, net = 100, circulated = false) => ({
    status: 'PROCESSED',
    payStatus,
    netSalary: net,
    circulatedAt: circulated ? new Date() : null,
  });

  it('a batch is In Progress until every employee is credited', () => {
    expect(batchStatus(['CREDITED', 'PAY_HOLD'])).toBe('IN_PROGRESS');
    expect(batchStatus(['CREDITED', 'CREDITED'])).toBe('COMPLETED');
    expect(batchStatus([])).toBe('IN_PROGRESS');
  });

  it('10 employees: 8 credited, 2 on hold → In Progress, then Completed once the 2 are credited', () => {
    const lines = [...Array.from({ length: 8 }, () => line('CREDITED')), line('HOLD'), line('HOLD')];
    const b = summariseBatch({ id: 1, batchNo: 1, createdAt: new Date(), lines });
    expect(b.employees).toBe(10);
    expect(b.counts.CREDITED).toBe(8);
    expect(b.counts.PAY_HOLD).toBe(2);
    expect(b.status).toBe('IN_PROGRESS');
    expect(b.net).toBe(1000);

    const done = summariseBatch({ id: 1, batchNo: 1, createdAt: new Date(), lines: lines.map((l) => ({ ...l, payStatus: 'CREDITED' })) });
    expect(done.status).toBe('COMPLETED');
  });

  it('counts each stage', () => {
    const c = countStages([{ status: 'OK' }, { status: 'HOLD' }, { status: 'PROCESSED', payStatus: 'IN_PROGRESS' }]);
    expect(c).toEqual({ PENDING: 1, HOLD: 1, IN_PROGRESS: 1, PAY_HOLD: 0, CREDITED: 0 });
  });
});
