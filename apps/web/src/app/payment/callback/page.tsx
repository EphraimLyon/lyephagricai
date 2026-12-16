'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { AppShell, Button, Card, Spinner } from '@/components/ui';

type State = 'checking' | 'success' | 'failed' | 'pending' | 'error';

const MAX_TRIES = 6; // check up to 6 times, 3 seconds apart

function Callback() {
  const router = useRouter();
  const params = useSearchParams();
  // Paystack adds both ?trxref= and ?reference= to the address
  const reference = params.get('reference') ?? params.get('trxref');

  const [state, setState] = useState<State>('checking');
  const [message, setMessage] = useState('');
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }
    if (!reference) {
      setState('error');
      setMessage('This page needs a payment reference.');
      return;
    }

    let cancelled = false;
    setState('checking');

    async function run() {
      for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
        try {
          const res = await api<{ status: 'SUCCESS' | 'PENDING' | 'FAILED' }>(
            `/payments/verify/${encodeURIComponent(reference!)}`,
          );
          if (cancelled) return;
          if (res.status === 'SUCCESS') return setState('success');
          if (res.status === 'FAILED') return setState('failed');
        } catch (err) {
          if (cancelled) return;
          setMessage((err as Error).message);
          return setState('error');
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));
      }
      if (!cancelled) setState('pending');
    }

    run();
    return () => {
      cancelled = true;
    };
  }, [reference, router, retryKey]);

  const linkBtn =
    'inline-flex items-center justify-center rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700';

  return (
    <AppShell>
      <div className="mx-auto max-w-md">
        <Card className="text-center">
          {state === 'checking' && (
            <>
              <Spinner />
              <p className="text-sm text-gray-600">Confirming your payment. Please do not close this page.</p>
            </>
          )}

          {state === 'success' && (
            <>
              <div className="text-5xl">✅</div>
              <h1 className="mt-3 text-2xl font-bold text-gray-900">Payment received</h1>
              <p className="mt-2 text-sm text-gray-600">
                Thank you. The farmer has been told, and a receipt is on its way to your email.
              </p>
              <div className="mt-5">
                <Link href="/marketplace/requests" className={linkBtn}>
                  View my orders
                </Link>
              </div>
            </>
          )}

          {state === 'failed' && (
            <>
              <div className="text-5xl">⚠️</div>
              <h1 className="mt-3 text-2xl font-bold text-gray-900">Payment not completed</h1>
              <p className="mt-2 text-sm text-gray-600">
                Your payment did not go through and you have not been charged. You can try again from your orders.
              </p>
              <div className="mt-5">
                <Link href="/marketplace/requests" className={linkBtn}>
                  Back to my orders
                </Link>
              </div>
            </>
          )}

          {state === 'pending' && (
            <>
              <div className="text-5xl">⏳</div>
              <h1 className="mt-3 text-2xl font-bold text-gray-900">Still waiting for confirmation</h1>
              <p className="mt-2 text-sm text-gray-600">
                We have not heard back from your bank yet. If you were charged, your order will update on its own.
              </p>
              <div className="mt-5 flex flex-col gap-2">
                <Button onClick={() => setRetryKey((k) => k + 1)}>Check again</Button>
                <Link href="/marketplace/requests" className="text-sm font-semibold text-emerald-700 hover:underline">
                  Back to my orders
                </Link>
              </div>
            </>
          )}

          {state === 'error' && (
            <>
              <div className="text-5xl">⚠️</div>
              <h1 className="mt-3 text-2xl font-bold text-gray-900">We could not check your payment</h1>
              <p className="mt-2 text-sm text-red-600">{message}</p>
              <div className="mt-5 flex flex-col gap-2">
                <Button onClick={() => setRetryKey((k) => k + 1)}>Try again</Button>
                <Link href="/marketplace/requests" className="text-sm font-semibold text-emerald-700 hover:underline">
                  Back to my orders
                </Link>
              </div>
            </>
          )}
        </Card>
      </div>
    </AppShell>
  );
}

export default function PaymentCallbackPage() {
  return (
    <Suspense>
      <Callback />
    </Suspense>
  );
}