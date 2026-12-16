'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { Alert, AppShell, Button, Card, Field, SectionTitle, inputCls } from '@/components/ui';

type User = { firstName: string; lastName: string; email?: string | null; roles?: string[] };

export default function AccountPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }
    try {
      setUser(JSON.parse(localStorage.getItem('user') ?? 'null'));
    } catch {}
  }, [router]);

  async function changePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const next = String(f.get('newPassword') ?? '');

    setError('');
    setNotice('');
    if (next !== String(f.get('confirm') ?? '')) {
      setError('The two new passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await api<{ accessToken: string; user: User }>('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: f.get('currentPassword'), newPassword: next }),
      });
      // This device gets a fresh session. Every other device is signed out.
      localStorage.setItem('token', res.accessToken);
      localStorage.setItem('user', JSON.stringify(res.user));
      form.reset();
      setNotice('Password changed. You have been signed out on all your other devices.');
    } catch (err) {
      setError((err as Error).message);
    }
    setLoading(false);
  }

  async function logoutAll() {
    if (!confirm('Sign out of every device, including this one?')) return;
    try {
      await api('/auth/logout-all', { method: 'POST' });
    } catch {}
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    router.push('/login');
  }

  return (
    <AppShell>
      <h1 className="text-3xl font-bold text-gray-900">Account</h1>
      {user && (
        <p className="mt-1 text-gray-500">
          {user.firstName} {user.lastName}
          {user.email ? ` · ${user.email}` : ''}
        </p>
      )}

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}
      {notice && (
        <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <SectionTitle title="Change password" />
      <Card>
        <form onSubmit={changePassword} className="max-w-md space-y-4">
          <Field label="Current password">
            <input name="currentPassword" type="password" required autoComplete="current-password" className={inputCls} />
          </Field>
          <Field label="New password">
            <input
              name="newPassword"
              type="password"
              required
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              className={inputCls}
            />
          </Field>
          <Field label="Confirm new password">
            <input
              name="confirm"
              type="password"
              required
              minLength={8}
              maxLength={72}
              autoComplete="new-password"
              className={inputCls}
            />
          </Field>
          <Button disabled={loading}>{loading ? 'Saving...' : 'Change password'}</Button>
        </form>
      </Card>

      <SectionTitle title="Sessions" />
      <Card>
        <p className="text-sm text-gray-600">
          Lost a phone, or used a shared computer? Sign out everywhere to end every active login on this account.
        </p>
        <div className="mt-4">
          <Button variant="danger" onClick={logoutAll}>
            Sign out of all devices
          </Button>
        </div>
      </Card>
    </AppShell>
  );
}