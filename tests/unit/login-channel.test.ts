/**
 * Login access (src/lib/loginChannel.ts): Web only / App only / Web and App.
 */

import { describe, it, expect } from 'vitest';
import { channelFromParts, channelParts, loginChannelError, normalizeLoginChannel, requestChannel } from '@/lib/loginChannel';

describe('Web / App buttons ↔ stored login access', () => {
  it('both buttons on = Web and App; one on = that one; none = not allowed', () => {
    expect(channelFromParts(['WEB', 'APP'])).toBe('BOTH');
    expect(channelFromParts(['APP', 'WEB'])).toBe('BOTH');
    expect(channelFromParts(['WEB'])).toBe('WEB');
    expect(channelFromParts(['APP'])).toBe('APP');
    expect(channelFromParts([])).toBeNull();
    expect(channelFromParts(undefined)).toBeNull();
  });
  it('stored value back to buttons', () => {
    expect(channelParts('BOTH')).toEqual(['WEB', 'APP']);
    expect(channelParts('WEB')).toEqual(['WEB']);
    expect(channelParts('APP')).toEqual(['APP']);
  });
});

const h = (v?: string) => new Headers(v === undefined ? {} : { 'X-HRMS-Client': v });

describe('requestChannel', () => {
  it('the app header marks an app sign-in', () => {
    expect(requestChannel(h('app'))).toBe('APP');
    expect(requestChannel(h(' APP '))).toBe('APP');
  });
  it('anything else is the web', () => {
    expect(requestChannel(h())).toBe('WEB');
    expect(requestChannel(h('web'))).toBe('WEB');
    expect(requestChannel(h('mobile'))).toBe('WEB');
  });
});

describe('loginChannelError', () => {
  it('BOTH signs in from web and app', () => {
    expect(loginChannelError('BOTH', 'WEB')).toBeNull();
    expect(loginChannelError('BOTH', 'APP')).toBeNull();
  });
  it('WEB only: web yes, app no', () => {
    expect(loginChannelError('WEB', 'WEB')).toBeNull();
    expect(loginChannelError('WEB', 'APP')).toMatch(/only on the web/);
  });
  it('APP only: app yes, web no', () => {
    expect(loginChannelError('APP', 'APP')).toBeNull();
    expect(loginChannelError('APP', 'WEB')).toMatch(/only in the HRMS mobile app/);
  });
  it('a missing or unknown stored value behaves as BOTH (never locks anyone out)', () => {
    expect(loginChannelError(null, 'WEB')).toBeNull();
    expect(loginChannelError('', 'APP')).toBeNull();
    expect(loginChannelError('xyz', 'WEB')).toBeNull();
    expect(normalizeLoginChannel('web')).toBe('WEB');
  });
});
