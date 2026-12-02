'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import {
  Alert,
  AppShell,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  SectionTitle,
  Spinner,
  Stat,
  fmtDate,
  inputCls,
  titleCase,
} from '@/components/ui';

type Account = { bankName: string; accountName: string; accountNumber: string };
type Payout = {
  id: string;
  status: 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED';
  amount: string;
  grossAmount: string;
  feeAmount: string;
  failureReason?: string | null;
  paidAt?: string | null;
  createdAt: string;
  request: { quantity: string; listing: { cropName: string; unit: string } };
};
type Summary = { account: Account | null; items: Payout[]; totals: { paid: string; onTheWay: string } };
type Bank = { name: string; code: string };

const tone: Record<Payout['status'], string | undefined> = {
  PENDING: 'PLANNED',
  PROCESSING: 'PLANNED',
  PAID: 'GROWING',
  FAILED: 'FAILED',
};

export default function PayoutsPage() {
  const router = useRouter();
  const [data, setData] = useState<Summary | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [editing, setEditing] = useState(false);
  const [bankCode, setBankCode] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [password, setPassword] = useState('');
  const [resolvedName, setResolvedName] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await api<Summary>('/payouts/mine'));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }
    load();
    api<Bank[]>('/payouts/banks')
      .then(setBanks)
      .catch((e: Error) => setError(e.message));
  }, [load, router]);

  async function checkName() {
    setError('');
    setResolvedName('');
    setBusy('check');
    try {
      const res = await api<{ accountName: string }>('/payouts/account/resolve', {
        method: 'POST',
        body: JSON.stringify({ bankCode, accountNumber }),
      });
      setResolvedName(res.accountName);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  }

  async function saveAccount(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy('save');
    try {
      await api('/payouts/account', {
        method: 'PUT',
        body: JSON.stringify({ bankCode, accountNumber, password }),
      });
      setPassword('');
      setAccountNumber('');
      setResolvedName('');
      setEditing(false);
      setNotice('Bank account saved. Any payouts that were waiting will be sent now.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  }

  async function act(id: string, path: 'retry' | 'refresh') {
    setError('');
    setNotice('');
    setBusy(id);
    try {
      await api(`/payouts/${id}/${path}`, { method: 'POST' });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  }

  if (!data) {
    return <AppShell>{error ? <Alert>{error}</Alert> : <Spinner />}</AppShell>;
  }

  const showForm = editing || !data.account;

  return (
    <AppShell>
      <h1 className="text-3xl font-bold text-gray-900">Payouts</h1>
      <p className="mt-1 text-gray-500">Money from your sales, paid to your bank account once the buyer confirms delivery.</p>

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

      <div className="mt-6 grid grid-cols-2 gap-3">
        <Stat label="Paid to you" value={money(data.totals.paid)} />
        <Stat label="On its way" value={money(data.totals.onTheWay)} />
      </div>

      <SectionTitle title="Bank account" />
      <Card>
        {data.account && !editing && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-gray-900">{data.account.accountName}</p>
              <p className="text-sm text-gray-500">
                {data.account.bankName} · {data.account.accountNumber}
              </p>
            </div>
            <Button variant="secondary" onClick={() => setEditing(true)}>
              Change account
            </Button>
          </div>
        )}

        {showForm && (
          <form onSubmit={saveAccount} className="grid gap-4 sm:grid-cols-2">
            {!data.account && (
              <p className="text-sm text-gray-600 sm:col-span-2">
                Add the bank account where you want to receive your money.
              </p>
            )}
            <Field label="Bank">
              <select
                required
                value={bankCode}
                onChange={(e) => {
                  setBankCode(e.target.value);
                  setResolvedName('');
                }}
                className={inputCls}
              >
                <option value="">Choose your bank</option>
                {banks.map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Account number">
              <input
                required
                inputMode="numeric"
                pattern="\d{10}"
                maxLength={10}
                placeholder="10 digits"
                value={accountNumber}
                onChange={(e) => {
                  setAccountNumber(e.target.value.replace(/\D/g, ''));
                  setResolvedName('');
                }}
                className={inputCls}
              />
            </Field>

            <div className="sm:col-span-2">
              <Button
                type="button"
                variant="secondary"
                disabled={busy === 'check' || !bankCode || accountNumber.length !== 10}
                onClick={checkName}
              >
                {busy === 'check' ? 'Checking...' : 'Check account name'}
              </Button>
              {resolvedName && (
                <p className="mt-2 text-sm text-emerald-800">
                  Account name: <strong>{resolvedName}</strong>. Is this you?
                </p>
              )}
            </div>

            <div className="sm:col-span-2">
              <Field label="Your password (to confirm this change)">
                <input
                  required
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={inputCls}
                />
              </Field>
            </div>

            <div className="flex gap-2 sm:col-span-2">
              <Button disabled={busy === 'save'}>{busy === 'save' ? 'Saving...' : 'Save bank account'}</Button>
              {data.account && (
                <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
              )}
            </div>
          </form>
        )}
      </Card>

      <SectionTitle title="Your payouts" />
      {data.items.length === 0 ? (
        <EmptyState
          emoji="💸"
          title="No payouts yet"
          text="When a buyer pays for an order and confirms they received it, your money appears here."
        />
      ) : (
        <div className="space-y-3">
          {data.items.map((p) => (
            <div key={p.id} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-lg font-bold text-gray-900">{p.request.listing.cropName}</p>
                    <Badge tone={tone[p.status]}>{titleCase(p.status)}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-gray-500">
                    {Number(p.request.quantity)} {p.request.listing.unit} ·{' '}
                    <strong className="text-gray-900">{money(p.amount)}</strong>
                    {Number(p.feeAmount) > 0 && <> (after a {money(p.feeAmount)} platform fee)</>}
                  </p>
                  <p className="text-xs text-gray-400">
                    {p.paidAt ? `Paid ${fmtDate(p.paidAt)}` : `Started ${fmtDate(p.createdAt)}`}
                  </p>
                  {p.failureReason && p.status !== 'PAID' && (
                    <p className="mt-2 text-sm text-amber-700">{p.failureReason}</p>
                  )}
                </div>

                <div className="flex gap-2">
                  {p.status === 'PROCESSING' && (
                    <Button variant="secondary" disabled={busy === p.id} onClick={() => act(p.id, 'refresh')}>
                      {busy === p.id ? 'Checking...' : 'Check status'}
                    </Button>
                  )}
                  {(p.status === 'PENDING' || p.status === 'FAILED') && data.account && (
                    <Button disabled={busy === p.id} onClick={() => act(p.id, 'retry')}>
                      {busy === p.id ? 'Sending...' : 'Try again'}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}