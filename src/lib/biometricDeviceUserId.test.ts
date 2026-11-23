import { afterEach, describe, expect, it, vi } from 'vitest';
import { normaliseDeviceUserId } from './biometricSync';

afterEach(() => vi.unstubAllEnvs());

describe('normaliseDeviceUserId', () => {
  it('strips E prefix and zeros for the Suki controller', () => {
    vi.stubEnv('BIOMETRIC_SOURCE', '');
    expect(normaliseDeviceUserId('E062')).toBe('62');
    expect(normaliseDeviceUserId('099')).toBe('99');
  });

  it('keeps COSEC IDs exact by default', () => {
    vi.stubEnv('BIOMETRIC_SOURCE', 'matrix-api');
    vi.stubEnv('MATRIX_USER_STRIP_ZEROS', '');
    expect(normaliseDeviceUserId('0017')).toBe('0017');
  });

  it('drops only leading zeros when MATRIX_USER_STRIP_ZEROS=true', () => {
    vi.stubEnv('BIOMETRIC_SOURCE', 'matrix-api');
    vi.stubEnv('MATRIX_USER_STRIP_ZEROS', 'true');
    expect(normaliseDeviceUserId('0017')).toBe('17');
    expect(normaliseDeviceUserId(' 17 ')).toBe('17');
    expect(normaliseDeviceUserId('1441')).toBe('1441');
    expect(normaliseDeviceUserId('0')).toBe('0');
    expect(normaliseDeviceUserId('E017')).toBe('E017');
    expect(normaliseDeviceUserId('HK2')).toBe('HK2');
  });
});
