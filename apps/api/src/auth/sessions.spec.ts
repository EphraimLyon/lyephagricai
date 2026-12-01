import { describe, expect, it } from 'vitest';
import { checkRefresh, parseCookies } from './sessions';

describe('parseCookies', () => {
  it('returns nothing for a missing header', () => {
    expect(parseCookies(undefined)).toEqual({});
    expect(parseCookies('')).toEqual({});
  });

  it('reads several cookies', () => {
    expect(parseCookies('a=1; b=2; lyeph_refresh=abc')).toEqual({ a: '1', b: '2', lyeph_refresh: 'abc' });
  });

  it('keeps equals signs inside a value', () => {
    expect(parseCookies('token=abc=def==')).toEqual({ token: 'abc=def==' });
  });

  it('decodes URL-encoded values', () => {
    expect(parseCookies('name=Ada%20Obi')).toEqual({ name: 'Ada Obi' });
  });

  it('ignores malformed pieces', () => {
    expect(parseCookies('novalue; =x; ok=1')).toEqual({ ok: '1' });
  });
});

describe('checkRefresh', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const future = new Date('2026-12-20T00:00:00Z');
  const past = new Date('2026-11-01T00:00:00Z');

  it('rejects an unknown token', () => {
    expect(checkRefresh(null, now)).toBe('INVALID');
  });

  it('accepts a valid token', () => {
    expect(checkRefresh({ expiresAt: future, revokedAt: null }, now)).toBe('OK');
  });

  it('rejects an expired token', () => {
    expect(checkRefresh({ expiresAt: past, revokedAt: null }, now)).toBe('EXPIRED');
  });

  it('treats a token replaced a moment ago as a harmless race', () => {
    const revokedAt = new Date(now.getTime() - 3_000);
    expect(checkRefresh({ expiresAt: future, revokedAt }, now)).toBe('RACE');
  });

  it('treats a long-retired token as reuse', () => {
    const revokedAt = new Date(now.getTime() - 60_000);
    expect(checkRefresh({ expiresAt: future, revokedAt }, now)).toBe('REUSED');
  });
});