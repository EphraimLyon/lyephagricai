import { describe, expect, it } from 'vitest';
import { generateToken, hashToken } from './tokens';

describe('tokens', () => {
  it('creates a 64 character token', () => {
    expect(generateToken().token).toHaveLength(64);
  });

  it('creates a different token every time', () => {
    expect(generateToken().token).not.toBe(generateToken().token);
  });

  it('hashes the same input to the same value', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
  });

  it('stores a hash that differs from the token', () => {
    const { token, tokenHash } = generateToken();
    expect(tokenHash).not.toBe(token);
    expect(tokenHash).toBe(hashToken(token));
  });
});