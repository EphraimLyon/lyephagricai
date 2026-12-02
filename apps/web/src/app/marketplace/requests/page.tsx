'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import {
  Alert,
  AppShell,
  Badge,
  Button,
  EmptyState,
  SectionTitle,
  Spinner,
  fmtDate,
  titleCase,
} from '@/components/ui';

type Person = { firstName: string; lastName: string; email?: string | null; phone?: string | null };
type Base = {
  id: string;
  quantity: string;
  unitPrice: string;
  totalAmount: string;
  message?: string | null;
  status: string;
  paidAt?: string | null;
  deliveredAt?: string | null;
  createdAt: string;
};
type Incoming = Base & {
  listing: { id: string; cropName: string; unit: string; availableQuantity: string; farmId?: string | null };
  buyer: Person;
};
type Mine = Base & {
  listing: { id: string; cropName: string; unit: string; state: string; seller: Person };
};

const tone: Record<string, string | undefined> = {
  PENDING: 'PLANNED',
  ACCEPTED: 'GROWING',
  DECLINED: 'FAILED',
};

function Contact({ p }: { p: Person }) {
  if (!p.email && !p.phone) return null;
  return (
    <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
      Contact {p.firstName} {p.lastName}
      {p.email ? ` · ${p.email}` : ''}
      {p.phone ? ` · ${p.phone}` : ''}
    </div>
  );
}

export default function RequestsPage() {
  const router = useRouter();
  const [roles, setRoles] = useState<string[] | null>(null);
  const [incoming, setIncoming] = useState<Incoming[]>([]);
  const [mine, setMine] = useState<Mine[]>([]);
  const [recordIncome, setRecordIncome] = useState<Record<string, boolean>>({});
  const [payingId, setPayingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (r: string[]) => {
    const seller = r.includes('FARMER');
    const buyer = r.includes('BUYER') || r.includes('PROCESSOR');
    try {
      const [inc, my] = await Promise.all([
        seller ? api<Incoming[]>('/marketplace/incoming-requests') : Promise.resolve([] as Incoming[]),
        buyer ? api<Mine[]>('/marketplace/my-requests') : Promise.resolve([] as Mine[]),
      ]);
      setIncoming(inc);
      setMine(my);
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
    let r: string[] = [];
    try {
      const user = JSON.parse(localStorage.getItem('user') ?? 'null');
      if (Array.isArray(user?.roles)) r = user.roles;
    } catch {}
    setRoles(r);
    load(r);
  }, [load, router]);

  async function act(path: string, body?: object) {
    setNotice('');
    try {
      const res = await api<{ incomeRecorded?: boolean }>(`/marketplace/requests/${path}`, {
        method: 'PATCH',
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (res?.incomeRecorded) setNotice('Request accepted. The sale was recorded as income in Finance.');
      load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function accept(r: Incoming) {
    // The box is ticked unless the farmer unticked it
    const record = !!r.listing.farmId && recordIncome[r.id] !== false;
    act(`${r.id}/accept`, { recordIncome: record });
  }

  async function pay(id: string) {
    setError('');
    setPayingId(id);
    try {
      const res = await api<{ authorizationUrl: string }>(`/payments/requests/${id}/start`, { method: 'POST' });
      window.location.href = res.authorizationUrl; // Paystack's secure checkout page
    } catch (err) {
      setError((err as Error).message);
      setPayingId(null);
    }
  }

  async function confirmDelivery(id: string) {
    if (!confirm('Only confirm if you have received your order. The money will then be released to the farmer.')) return;
    setError('');
    setNotice('');
    setConfirmingId(id);
    try {
      await api(`/payouts/confirm-delivery/${id}`, { method: 'POST' });
      setNotice('Thank you. The farmer has been paid, or will be shortly.');
      await load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    }
    setConfirmingId(null);
  }

  if (!roles) {
    return (
      <AppShell>
        <Spinner />
      </AppShell>
    );
  }

  const isSeller = roles.includes('FARMER');
  const isBuyer = roles.includes('BUYER') || roles.includes('PROCESSOR');

  return (
    <AppShell>
      <h1 className="text-3xl font-bold text-gray-900">Orders</h1>
      <p className="mt-1 text-gray-500">Purchase requests you have sent or received.</p>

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

      {!isSeller && !isBuyer && (
        <div className="mt-6">
          <EmptyState
            emoji="📦"
            title="No orders for your account type yet"
            text="Orders are available to farmers, buyers and food processors."
          />
        </div>
      )}

      {isSeller && (
        <>
          <SectionTitle title="Requests for your produce" />
          {incoming.length === 0 ? (
            <EmptyState emoji="📭" title="No requests yet" text="When a buyer asks to buy your produce, it shows up here." />
          ) : (
            <div className="space-y-3">
              {incoming.map((r) => (
                <div key={r.id} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-lg font-bold text-gray-900">{r.listing.cropName}</p>
                        <Badge tone={tone[r.status]}>{titleCase(r.status)}</Badge>
                        {r.status === 'ACCEPTED' &&
                          (r.paidAt ? <Badge tone="GROWING">Paid</Badge> : <Badge tone="PLANNED">Awaiting payment</Badge>)}
                        {r.deliveredAt && <Badge tone="HARVESTED">Delivered</Badge>}
                      </div>
                      <p className="mt-1 text-sm text-gray-500">
                        {r.buyer.firstName} {r.buyer.lastName} wants {Number(r.quantity)} {r.listing.unit} at{' '}
                        {money(r.unitPrice)} = <strong className="text-gray-900">{money(r.totalAmount)}</strong>
                      </p>
                      <p className="text-xs text-gray-400">{fmtDate(r.createdAt)}</p>
                      {r.message && <p className="mt-2 text-sm text-gray-600">“{r.message}”</p>}
                      {r.paidAt && !r.deliveredAt && (
                        <p className="mt-2 text-sm text-gray-600">
                          Paid. Deliver the order, and your payout is released when the buyer confirms they received it.
                        </p>
                      )}
                      {r.deliveredAt && (
                        <p className="mt-2 text-sm">
                          <Link href="/payouts" className="font-semibold text-emerald-700 hover:underline">
                            See your payout →
                          </Link>
                        </p>
                      )}
                    </div>
                    {r.status === 'PENDING' && (
                      <div className="flex gap-2">
                        <Button onClick={() => accept(r)}>Accept</Button>
                        <Button variant="danger" onClick={() => act(`${r.id}/decline`)}>
                          Decline
                        </Button>
                      </div>
                    )}
                  </div>

                  {r.status === 'PENDING' && r.listing.farmId && (
                    <label className="mt-3 flex items-center gap-2 text-sm text-gray-600">
                      <input
                        type="checkbox"
                        checked={recordIncome[r.id] !== false}
                        onChange={(e) => setRecordIncome((s) => ({ ...s, [r.id]: e.target.checked }))}
                        className="h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                      />
                      Record this sale as income in Finance when I accept
                    </label>
                  )}

                  <Contact p={r.buyer} />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {isBuyer && (
        <>
          <SectionTitle title="Your requests" />
          {mine.length === 0 ? (
            <EmptyState
              emoji="🛒"
              title="No requests yet"
              text="Browse the marketplace and send a request to a farmer."
            />
          ) : (
            <div className="space-y-3">
              {mine.map((r) => (
                <div key={r.id} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/marketplace/${r.listing.id}`} className="text-lg font-bold text-gray-900 hover:text-emerald-700">
                          {r.listing.cropName}
                        </Link>
                        <Badge tone={tone[r.status]}>{titleCase(r.status)}</Badge>
                        {r.paidAt && <Badge tone="GROWING">Paid</Badge>}
                        {r.deliveredAt && <Badge tone="HARVESTED">Delivered</Badge>}
                      </div>
                      <p className="mt-1 text-sm text-gray-500">
                        {Number(r.quantity)} {r.listing.unit} at {money(r.unitPrice)} ={' '}
                        <strong className="text-gray-900">{money(r.totalAmount)}</strong> · from{' '}
                        {r.listing.seller.firstName} in {r.listing.state}
                      </p>
                      <p className="text-xs text-gray-400">{fmtDate(r.createdAt)}</p>
                      {r.paidAt && !r.deliveredAt && (
                        <p className="mt-2 text-sm text-gray-600">
                          When your order arrives, confirm it so the farmer can be paid.
                        </p>
                      )}
                    </div>

                    <div className="flex gap-2">
                      {r.status === 'PENDING' && (
                        <Button variant="secondary" onClick={() => act(`${r.id}/cancel`)}>
                          Cancel request
                        </Button>
                      )}
                      {r.status === 'ACCEPTED' && !r.paidAt && (
                        <Button disabled={payingId === r.id} onClick={() => pay(r.id)}>
                          {payingId === r.id ? 'Opening checkout...' : `Pay ${money(r.totalAmount)}`}
                        </Button>
                      )}
                      {r.paidAt && !r.deliveredAt && (
                        <Button disabled={confirmingId === r.id} onClick={() => confirmDelivery(r.id)}>
                          {confirmingId === r.id ? 'Confirming...' : 'I received my order'}
                        </Button>
                      )}
                    </div>
                  </div>
                  <Contact p={r.listing.seller} />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}