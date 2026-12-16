const API = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

// Auth routes that never need a session (and must never trigger a refresh).
const PUBLIC_AUTH = /^\/auth\/(login|register|refresh|logout|forgot-password|reset-password|verify-email|resend-verification)/;

let refreshing: Promise<boolean> | null = null;

// Asks the API for a new access token using the httpOnly cookie.
// If several requests fail at once, they all share one refresh call.
function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch(`${API}/auth/refresh`, { method: 'POST', credentials: 'include' })
      .then(async (res) => {
        if (!res.ok) return false;
        const data = await res.json();
        localStorage.setItem('token', data.accessToken);
        if (data.user) localStorage.setItem('user', JSON.stringify(data.user));
        return true;
      })
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

function endSession() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = '/login';
}

export async function api<T>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  const token = typeof window !== 'undefined' ? localStorage.getItem('token') : null;

  const res = await fetch(`${API}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });

  // Access token expired: refresh quietly, then repeat the request once.
  if (res.status === 401 && retry && typeof window !== 'undefined' && !PUBLIC_AUTH.test(path)) {
    const refreshed = await refreshSession();
    const current = localStorage.getItem('token');
    const otherTabRefreshed = !refreshed && !!current && current !== token;

    if (refreshed || otherTabRefreshed) return api<T>(path, options, false);

    endSession();
    throw new Error('Your session has expired. Please log in again.');
  }

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = Array.isArray(data?.message) ? data.message.join(', ') : data?.message;
    throw new Error(msg ?? 'Request failed');
  }
  return data as T;
}

export const str = (v: FormDataEntryValue | null) => (v ? String(v) : undefined);
export const num = (v: FormDataEntryValue | null) => (v ? Number(v) : undefined);