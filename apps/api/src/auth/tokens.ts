import { createHash, randomBytes } from 'crypto';

// Pure helpers for one-time links. Only the hash is ever stored in the database.
export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

export function generateToken() {
  const token = randomBytes(32).toString('hex'); // 64 characters, sent to the user
  return { token, tokenHash: hashToken(token) }; // the hash is what we store
}