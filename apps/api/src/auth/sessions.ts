// Pure helpers for login sessions. No database, no framework.

export const ACCESS_TTL_SECONDS = 15 * 60; // access tokens last 15 minutes
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000; // refresh tokens last 30 days
export const REFRESH_COOKIE = 'lyeph_refresh';
export const RACE_WINDOW_MS = 10_000;

// Reads the Cookie header ("a=1; b=2") into an object.
export function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;

  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export type RefreshCheck = 'OK' | 'INVALID' | 'EXPIRED' | 'RACE' | 'REUSED';

// Decides what to do with a refresh token that was just presented.
//   RACE   = it was replaced a moment ago (two tabs refreshing together): refuse, but change nothing
//   REUSED = a long-retired token came back, so it was probably stolen: end the whole session family
export function checkRefresh(
  record: { expiresAt: Date; revokedAt: Date | null } | null,
  now: Date = new Date(),
): RefreshCheck {
  if (!record) return 'INVALID';
  if (record.revokedAt) {
    return now.getTime() - record.revokedAt.getTime() < RACE_WINDOW_MS ? 'RACE' : 'REUSED';
  }
  if (record.expiresAt <= now) return 'EXPIRED';
  return 'OK';
}