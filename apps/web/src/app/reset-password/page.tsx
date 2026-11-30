'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Alert, AuthLayout, Button, Field, inputCls } from '@/components/ui';

function ResetPassword() {
  const router = useRouter();
  const token = useSearchParams().get('token');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const password = String(f.get('password') ?? '');
    if (password !== String(f.get('confirm') ?? '')) {
      setError('The two passwords do not match.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await api('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) });
      setDone(true);
      setTimeout(() => router.push('/login?reset=1'), 2500);
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  const linkBtn =
    'inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700';

  if (!token) {
    return (
      <AuthLayout
        title="Link problem"
        subtitle="This reset link is missing its token."
        footer={<>&nbsp;</>}
      >
        <Link href="/forgot-password" className={linkBtn}>
          Request a new link
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title={done ? 'Password changed' : 'Choose a new password'}
      subtitle={done ? 'Redirecting you to the login page...' : 'Pick a strong password you have not used before.'}
      footer={
        <>
          <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
            Back to login
          </Link>
        </>
      }
    >
      {done ? (
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-6 text-center">
          <div className="text-5xl">✅</div>
          <p className="mt-3 text-sm text-gray-700">Your password has been updated.</p>
        </div>
      ) : (
        <>
          {error && (
            <Alert>
              {error}{' '}
              {error.toLowerCase().includes('expired') && (
                <Link href="/forgot-password" className="font-semibold underline">
                  Request a new link
                </Link>
              )}
            </Alert>
          )}
          <form onSubmit={onSubmit} className="space-y-4">
            <Field label="New password">
              <input
                name="password"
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
            <Button disabled={loading} className="w-full">
              {loading ? 'Saving...' : 'Change password'}
            </Button>
          </form>
        </>
      )}
    </AuthLayout>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPassword />
    </Suspense>
  );
}