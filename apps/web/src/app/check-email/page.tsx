'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { Alert, AuthLayout, Button } from '@/components/ui';

function CheckEmail() {
  const email = useSearchParams().get('email') ?? '';
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function resend() {
    if (!email) return;
    setLoading(true);
    setMessage('');
    setError('');
    try {
      const res = await api<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setMessage(res.message);
    } catch (err) {
      setError((err as Error).message);
    }
    setLoading(false);
  }

  return (
    <AuthLayout
      title="Check your email"
      subtitle={email ? `We sent a verification link to ${email}.` : 'We sent you a verification link.'}
      footer={
        <>
          Already verified?{' '}
          <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-6 text-center">
        <div className="text-5xl">📬</div>
        <p className="mt-3 text-sm text-gray-700">
          Click the link in the email to activate your account. The link expires in 24 hours.
        </p>
        <p className="mt-2 text-xs text-gray-500">Can&apos;t find it? Check your spam or junk folder.</p>
      </div>

      <div className="mt-5">
        {error && <Alert>{error}</Alert>}
        {message && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {message}
          </div>
        )}
        <Button variant="secondary" onClick={resend} disabled={loading || !email} className="w-full">
          {loading ? 'Sending...' : 'Resend verification email'}
        </Button>
      </div>
    </AuthLayout>
  );
}

export default function CheckEmailPage() {
  return (
    <Suspense>
      <CheckEmail />
    </Suspense>
  );
}