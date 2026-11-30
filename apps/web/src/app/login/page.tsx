'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Alert, AuthLayout, Button, Field, inputCls } from '@/components/ui';

function Login() {
  const router = useRouter();
  const params = useSearchParams();
  const verified = params.get('verified') === '1';
  const reset = params.get('reset') === '1';
  const [identifier, setIdentifier] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsVerify, setNeedsVerify] = useState(false);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setLoading(true);
    setError('');
    setNotice('');
    setNeedsVerify(false);
    try {
      const res = await api<{ accessToken: string; user: unknown }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: f.get('identifier'), password: f.get('password') }),
      });
      localStorage.setItem('token', res.accessToken);
      localStorage.setItem('user', JSON.stringify(res.user));
            const roles = (res.user as { roles?: string[] }).roles ?? [];
      router.push(roles.includes('FARMER') ? '/dashboard' : '/marketplace');
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      setNeedsVerify(msg.toLowerCase().includes('verify your email'));
      setLoading(false);
    }
  }

  async function resend() {
    setNotice('');
    if (!identifier.includes('@')) {
      setError('Enter your email address in the first field, then try again.');
      return;
    }
    try {
      const res = await api<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: identifier.trim() }),
      });
      setError('');
      setNotice(res.message);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const success = 'mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800';

  return (
    <AuthLayout
      title="Welcome back"
      subtitle="Log in to manage your farms."
      footer={
        <>
          New to LyephAgricAI?{' '}
          <Link href="/register" className="font-semibold text-emerald-700 hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      {verified && !error && <div className={success}>Your email is verified. You can now log in.</div>}
      {reset && !error && <div className={success}>Your password was changed. Log in with the new one.</div>}
      {notice && <div className={success}>{notice}</div>}
      {error && <Alert>{error}</Alert>}

      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Email or phone number">
          <input
            name="identifier"
            required
            autoComplete="username"
            placeholder="you@example.com"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            className={inputCls}
          />
        </Field>
        <Field label="Password">
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            placeholder="••••••••"
            className={inputCls}
          />
        </Field>
        <div className="text-right">
          <Link href="/forgot-password" className="text-sm font-semibold text-emerald-700 hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button disabled={loading} className="w-full">
          {loading ? 'Logging in...' : 'Log in'}
        </Button>
      </form>

      {needsVerify && (
        <button
          type="button"
          onClick={resend}
          className="mt-4 w-full text-center text-sm font-semibold text-emerald-700 hover:underline"
        >
          Resend verification email
        </button>
      )}
    </AuthLayout>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <Login />
    </Suspense>
  );
}