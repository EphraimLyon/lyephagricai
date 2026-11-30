'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { AuthLayout } from '@/components/ui';

function VerifyEmail() {
  const router = useRouter();
  const token = useSearchParams().get('token');
  const started = useRef(false);
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    if (started.current) return; // the link can only be used once
    started.current = true;

    if (!token) {
      setStatus('error');
      setError('This verification link is missing its token.');
      return;
    }

    api('/auth/verify-email', { method: 'POST', body: JSON.stringify({ token }) })
      .then(() => {
        setStatus('success');
        setTimeout(() => router.push('/login?verified=1'), 3000);
      })
      .catch((err: Error) => {
        setStatus('error');
        setError(err.message);
      });
  }, [token, router]);

  const linkBtn =
    'inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700';

  return (
    <AuthLayout
      title={status === 'success' ? 'Email verified' : status === 'error' ? 'Verification failed' : 'Verifying...'}
      subtitle={
        status === 'success'
          ? 'Your account is now active.'
          : status === 'error'
            ? 'We could not verify your email.'
            : 'Please wait a moment.'
      }
      footer={<>&nbsp;</>}
    >
      {status === 'loading' && (
        <div className="flex justify-center py-8">
          <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600" />
        </div>
      )}

      {status === 'success' && (
        <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-6 text-center">
          <div className="text-5xl">✅</div>
          <p className="mt-3 text-sm text-gray-700">Redirecting you to the login page in a few seconds...</p>
          <div className="mt-5">
            <Link href="/login?verified=1" className={linkBtn}>
              Go to login now
            </Link>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div className="rounded-2xl border border-red-100 bg-red-50 p-6 text-center">
          <div className="text-5xl">⚠️</div>
          <p className="mt-3 text-sm text-red-700">{error}</p>
          <p className="mt-2 text-xs text-gray-500">
            If you already verified your email, just log in. Otherwise, log in to request a new link.
          </p>
          <div className="mt-5">
            <Link href="/login" className={linkBtn}>
              Go to login
            </Link>
          </div>
        </div>
      )}
    </AuthLayout>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <VerifyEmail />
    </Suspense>
  );
}