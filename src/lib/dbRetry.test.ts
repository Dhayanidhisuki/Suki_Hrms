import { describe, expect, it, vi } from 'vitest';
import { isRetryableDbError, withDbRetry } from './dbRetry';

const err = (code: string) => Object.assign(new Error(code), { code });

describe('withDbRetry', () => {
  it('retries a "never reached the server" error and then succeeds', async () => {
    const fn = vi.fn().mockRejectedValueOnce(err('P1001')).mockRejectedValueOnce(err('P2024')).mockResolvedValue('ok');
    const onRetry = vi.fn();
    await expect(withDbRetry(fn, { delaysMs: [1, 1], onRetry })).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
    expect(onRetry).toHaveBeenCalledTimes(2);
  });
  it('gives up after the allowed retries and rethrows the last error', async () => {
    const fn = vi.fn().mockRejectedValue(err('P1002'));
    await expect(withDbRetry(fn, { delaysMs: [1, 1] })).rejects.toMatchObject({ code: 'P1002' });
    expect(fn).toHaveBeenCalledTimes(3);
  });
  it('never retries other errors — the query may already have run', async () => {
    for (const code of ['P2002', 'P2025', 'P1017', 'P2034']) {
      const fn = vi.fn().mockRejectedValue(err(code));
      await expect(withDbRetry(fn, { delaysMs: [1, 1] })).rejects.toMatchObject({ code });
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });
  it('does not retry plain errors without a code', async () => {
    const fn = vi.fn().mockRejectedValue(new Error('boom'));
    await expect(withDbRetry(fn, { delaysMs: [1] })).rejects.toThrow('boom');
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it('also retries a first-connect failure (PrismaClientInitializationError uses errorCode)', async () => {
    const init = Object.assign(new Error("Can't reach database server"), { errorCode: 'P1001' });
    const fn = vi.fn().mockRejectedValueOnce(init).mockResolvedValue('ok');
    await expect(withDbRetry(fn, { delaysMs: [1] })).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('retries a first-connect failure that carries no code at all', async () => {
    const init = Object.assign(new Error("Can't reach database server"), { name: 'PrismaClientInitializationError', errorCode: undefined });
    const fn = vi.fn().mockRejectedValueOnce(init).mockResolvedValue('ok');
    await expect(withDbRetry(fn, { delaysMs: [1] })).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it('recognises the retryable codes only', () => {
    expect(isRetryableDbError(err('P1001'))).toBe(true);
    expect(isRetryableDbError(err('P2024'))).toBe(true);
    expect(isRetryableDbError(err('P2002'))).toBe(false);
    expect(isRetryableDbError(null)).toBe(false);
  });
});
