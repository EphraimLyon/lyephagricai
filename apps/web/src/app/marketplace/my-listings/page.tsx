'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import { LISTING_UNITS, money, normalizeUnit } from '@/lib/format';
import {
  Alert,
  AppShell,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PlusIcon,
  SectionTitle,
  Spinner,
  fmtDate,
  inputCls,
  titleCase,
} from '@/components/ui';

type Listing = {
  id: string;
  cropName: string;
  unit: string;
  quantity: string;
  availableQuantity: string;
  pricePerUnit: string;
  state: string;
  status: string;
  createdAt: string;
  _count: { requests: number };
};
type Farm = { id: string; name: string; state: string };

const statusTone: Record<string, string | undefined> = { ACTIVE: 'GROWING', SOLD_OUT: 'HARVESTED' };

function MyListings() {
  const router = useRouter();
  const params = useSearchParams();

  // Values passed from the "Sell this harvest" button on a crop page
  const prefill = {
    open: params.get('new') === '1',
    crop: params.get('crop') ?? '',
    qty: params.get('qty') ?? '',
    unit: normalizeUnit(params.get('unit')),
    farm: params.get('farm') ?? '',
    desc: params.get('desc') ?? '',
    kind: params.get('kind') === 'LIVESTOCK' ? 'LIVESTOCK' : 'CROP',
  };

  const [listings, setListings] = useState<Listing[] | null>(null);
  const [farms, setFarms] = useState<Farm[]>([]);
  const [showForm, setShowForm] = useState(prefill.open);
  const [farmId, setFarmId] = useState(prefill.farm);
  const [stateValue, setStateValue] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [l, f] = await Promise.all([api<Listing[]>('/marketplace/my-listings'), api<Farm[]>('/farms')]);
      setListings(l);
      setFarms(f);
      setError('');
    } catch (e) {
      setError((e as Error).message);
      setListings([]);
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/login');
    else load();
  }, [load, router]);

  // Fill in the state from the chosen farm (without overwriting something already typed)
  useEffect(() => {
    const farm = farms.find((f) => f.id === farmId);
    if (farm) setStateValue((prev) => prev || farm.state);
  }, [farms, farmId]);

  async function addListing(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api('/marketplace/listings', {
        method: 'POST',
        body: JSON.stringify({
          cropName: str(f.get('cropName')),
          description: str(f.get('description')),
          quantity: num(f.get('quantity')),
          unit: str(f.get('unit')),
          pricePerUnit: num(f.get('pricePerUnit')),
          state: stateValue.trim(),
          lga: str(f.get('lga')),
          farmId: farmId || undefined,
          kind: str(f.get('kind')),
        }),
      });
      form.reset();
      setStateValue('');
      setFarmId('');
      setShowForm(false);
      router.replace('/marketplace/my-listings'); // clear the prefill values from the address
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function patch(id: string, body: object) {
    try {
      await api(`/marketplace/listings/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function changePrice(l: Listing) {
    const value = prompt(`New price per ${l.unit} (₦)`, String(Number(l.pricePerUnit)));
    if (value === null) return;
    const price = Number(value);
    if (!(price > 0)) {
      setError('Enter a price greater than zero.');
      return;
    }
    patch(l.id, { pricePerUnit: price });
  }

  return (
    <AppShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">My listings</h1>
          <p className="mt-1 text-gray-500">Produce you are selling on the marketplace.</p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          <PlusIcon /> {showForm ? 'Close' : 'List produce'}
        </Button>
      </div>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      {showForm && (
        <Card className="mt-6">
          {prefill.open && prefill.crop && (
            <div className="mb-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              We filled this in from your harvest. Check the details and set your price.
            </div>
          )}
          <form onSubmit={addListing} className="grid gap-4 sm:grid-cols-2">
            <Field label="Produce">
              <input name="cropName" required maxLength={100} defaultValue={prefill.crop} placeholder="e.g. Maize" className={inputCls} />
            </Field>
            <Field label="Type">
              <select name="kind" defaultValue={prefill.kind} className={inputCls}>
                <option value="CROP">Crop</option>
                <option value="LIVESTOCK">Livestock, eggs or meat</option>
              </select>
            </Field>
            <Field label="From farm (optional)">
              <select
                value={farmId}
                onChange={(e) => {
                  setFarmId(e.target.value);
                  const farm = farms.find((x) => x.id === e.target.value);
                  if (farm) setStateValue(farm.state);
                }}
                className={inputCls}
              >
                <option value="">Not linked to a farm</option>
                {farms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Quantity">
              <input name="quantity" type="number" min="0.01" step="0.01" required defaultValue={prefill.qty} className={inputCls} />
            </Field>
            <Field label="Unit">
              <select name="unit" defaultValue={prefill.unit} className={inputCls}>
                {LISTING_UNITS.map((u: string) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Price per unit (₦)">
              <input name="pricePerUnit" type="number" min="0.01" step="0.01" required className={inputCls} />
            </Field>
            <Field label="State">
              <input
                required
                value={stateValue}
                onChange={(e) => setStateValue(e.target.value)}
                placeholder="e.g. Osun"
                className={inputCls}
              />
            </Field>
            <Field label="Local government area">
              <input name="lga" placeholder="Optional" className={inputCls} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Description (optional)">
                <input name="description" maxLength={1000} defaultValue={prefill.desc} placeholder="Quality, harvest date, packaging..." className={inputCls} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Button>Publish listing</Button>
            </div>
          </form>
        </Card>
      )}

      <SectionTitle title="Your listings" />
      {listings === null ? (
        <Spinner />
      ) : listings.length === 0 ? (
        <EmptyState emoji="🧺" title="Nothing listed yet" text="List some produce and buyers will be able to find it." />
      ) : (
        <div className="space-y-3">
          {listings.map((l) => (
            <div key={l.id} className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/marketplace/${l.id}`} className="text-lg font-bold text-gray-900 hover:text-emerald-700">
                      {l.cropName}
                    </Link>
                    <Badge tone={statusTone[l.status]}>{titleCase(l.status)}</Badge>
                    {l._count.requests > 0 && <Badge tone="PLANNED">{l._count.requests} pending</Badge>}
                  </div>
                  <p className="mt-1 text-sm text-gray-500">
                    {money(l.pricePerUnit)} / {l.unit} · {Number(l.availableQuantity)} of {Number(l.quantity)} {l.unit} left
                    · 📍 {l.state} · Listed {fmtDate(l.createdAt)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={() => changePrice(l)}>
                    Change price
                  </Button>
                  {l.status === 'ACTIVE' && (
                    <Button variant="danger" onClick={() => patch(l.id, { status: 'CLOSED' })}>
                      Close
                    </Button>
                  )}
                  {l.status === 'CLOSED' && (
                    <Button variant="secondary" onClick={() => patch(l.id, { status: 'ACTIVE' })}>
                      Reopen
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

export default function MyListingsPage() {
  return (
    <Suspense>
      <MyListings />
    </Suspense>
  );
}