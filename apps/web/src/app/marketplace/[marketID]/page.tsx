'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import { money } from '@/lib/format';
import {
  Alert,
  AppShell,
  Badge,
  Breadcrumb,
  Button,
  Card,
  Field,
  Spinner,
  Stat,
  fmtDate,
  inputCls,
} from '@/components/ui';

type Listing = {
  id: string;
  cropName: string;
  description?: string | null;
  unit: string;
  quantity: string;
  availableQuantity: string;
  pricePerUnit: string;
  state: string;
  lga?: string | null;
  status: string;
  createdAt: string;
  isMine: boolean;
  seller: { firstName: string; lastName: string };
};

// CHANGED: the route parameter is now marketID
export default function ListingPage({ params }: { params: { marketID: string } }) {
  const router = useRouter();
  const [listing, setListing] = useState<Listing | null>(null);
  const [canBuy, setCanBuy] = useState(false);
  const [qty, setQty] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }
    try {
      const user = JSON.parse(localStorage.getItem('user') ?? 'null');
      const roles: string[] = Array.isArray(user?.roles) ? user.roles : [];
      setCanBuy(roles.includes('BUYER') || roles.includes('PROCESSOR'));
    } catch {}

    // CHANGED: params.marketID
    api<Listing>(`/marketplace/listings/${params.marketID}`)
      .then(setListing)
      .catch((e: Error) => setError(e.message));
  }, [params.marketID, router]); // CHANGED: dependency

  async function sendRequest(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setLoading(true);
    setError('');
    try {
      // CHANGED: params.marketID
      await api(`/marketplace/listings/${params.marketID}/requests`, {
        method: 'POST',
        body: JSON.stringify({ quantity: num(f.get('quantity')), message: str(f.get('message')) }),
      });
      router.push('/marketplace/requests');
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  if (!listing) {
    return <AppShell>{error ? <Alert>{error}</Alert> : <Spinner />}</AppShell>;
  }

  const available = Number(listing.availableQuantity);
  const price = Number(listing.pricePerUnit);
  const total = Math.max(0, Number(qty) || 0) * price;
  const open = listing.status === 'ACTIVE' && available > 0;

  return (
    <AppShell>
      <Breadcrumb items={[{ label: 'Marketplace', href: '/marketplace' }, { label: listing.cropName }]} />
      {error && <Alert>{error}</Alert>}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{listing.cropName}</h1>
            <p className="mt-1 text-sm text-gray-500">
              📍 {listing.state}
              {listing.lga ? `, ${listing.lga}` : ''} · 🧑‍🌾 {listing.seller.firstName} {listing.seller.lastName} ·
              Listed {fmtDate(listing.createdAt)}
            </p>
          </div>
          {!open && <Badge>{listing.status === 'SOLD_OUT' ? 'Sold out' : 'Closed'}</Badge>}
        </div>

        {listing.description && <p className="mt-4 text-sm text-gray-700">{listing.description}</p>}

        <div className="mt-5 grid grid-cols-3 gap-3">
          <Stat label="Price" value={<span className="text-base">{money(listing.pricePerUnit)} / {listing.unit}</span>} />
          <Stat label="Available" value={<span className="text-base">{available} {listing.unit}</span>} />
          <Stat label="Listed in total" value={<span className="text-base">{Number(listing.quantity)} {listing.unit}</span>} />
        </div>
      </Card>

      <div className="mt-6">
        {listing.isMine ? (
          <Card>
            <p className="text-sm text-gray-600">This is your listing. Manage it from the My listings page.</p>
          </Card>
        ) : !canBuy ? (
          <Card>
            <p className="text-sm text-gray-600">
              Only accounts with the Buyer or Food Processor role can send purchase requests.
            </p>
          </Card>
        ) : !open ? (
          <Card>
            <p className="text-sm text-gray-600">This listing is no longer accepting requests.</p>
          </Card>
        ) : (
          <Card>
            <h2 className="mb-4 text-lg font-bold text-gray-900">Request to buy</h2>
            <form onSubmit={sendRequest} className="space-y-4">
              <Field label={`Quantity (${listing.unit})`}>
                <input
                  name="quantity"
                  type="number"
                  min="0.01"
                  max={available}
                  step="0.01"
                  required
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  className={inputCls}
                />
              </Field>
              <Field label="Message to the farmer (optional)">
                <input name="message" maxLength={500} placeholder="e.g. I can collect on Friday" className={inputCls} />
              </Field>
              <div className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
                Estimated total: <strong>{money(total)}</strong>
                <p className="mt-1 text-xs text-emerald-800/80">
                  The farmer must accept before the deal is confirmed. Contact details are shared once they accept.
                </p>
              </div>
              <Button disabled={loading}>{loading ? 'Sending...' : 'Send request'}</Button>
            </form>
          </Card>
        )}
      </div>
    </AppShell>
  );
}