'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import { Alert, AppShell, Button, EmptyState, Field, Spinner, inputCls } from '@/components/ui';

type Listing = {
  id: string;
  cropName: string;
  unit: string;
  availableQuantity: string;
  pricePerUnit: string;
  state: string;
  lga?: string | null;
  seller: { firstName: string; lastName: string };
};
type ListingPage = { items: Listing[]; total: number; page: number; pages: number };

export default function MarketplacePage() {
  const router = useRouter();
  const [data, setData] = useState<ListingPage | null>(null);
  const [filters, setFilters] = useState({ search: '', state: '' });
  const [pageNo, setPageNo] = useState(1);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const p = new URLSearchParams({ page: String(pageNo), limit: '12' });
    if (filters.search) p.set('search', filters.search);
    if (filters.state) p.set('state', filters.state);
    try {
      setData(await api<ListingPage>(`/marketplace/listings?${p}`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [filters, pageNo]);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }
    load();
  }, [load, router]);

  function applyFilters(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setPageNo(1);
    setFilters({ search: String(f.get('search') ?? '').trim(), state: String(f.get('state') ?? '').trim() });
  }

  return (
    <AppShell>
      <h1 className="text-3xl font-bold text-gray-900">Marketplace</h1>
      <p className="mt-1 text-gray-500">Fresh produce listed directly by farmers.</p>

      <form onSubmit={applyFilters} className="mt-6 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Search produce">
          <input name="search" placeholder="e.g. Maize" className={inputCls} />
        </Field>
        <Field label="State">
          <input name="state" placeholder="e.g. Osun" className={inputCls} />
        </Field>
        <Button>Search</Button>
      </form>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      {!data && !error && <Spinner />}

      {data && (
        <>
          <p className="mb-4 mt-6 text-sm text-gray-500">
            {data.total} listing{data.total === 1 ? '' : 's'} available
          </p>

          {data.items.length === 0 ? (
            <EmptyState emoji="🧺" title="Nothing listed yet" text="Try a different search, or check back soon." />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {data.items.map((l) => (
                <Link
                  key={l.id}
                  href={`/marketplace/${l.id}`}
                  className="group rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
                >
                  <h3 className="text-lg font-bold text-gray-900 group-hover:text-emerald-700">{l.cropName}</h3>
                  <p className="mt-1 text-2xl font-bold text-emerald-700">
                    {money(l.pricePerUnit)}
                    <span className="text-sm font-medium text-gray-500"> / {l.unit}</span>
                  </p>
                  <p className="mt-2 text-sm text-gray-600">
                    {Number(l.availableQuantity)} {l.unit} available
                  </p>
                  <div className="mt-4 border-t border-gray-100 pt-3 text-sm text-gray-500">
                    <p>
                      📍 {l.state}
                      {l.lga ? `, ${l.lga}` : ''}
                    </p>
                    <p>🧑‍🌾 {l.seller.firstName}</p>
                  </div>
                </Link>
              ))}
            </div>
          )}

          {data.pages > 1 && (
            <div className="mt-6 flex items-center justify-between">
              <Button variant="secondary" disabled={pageNo <= 1} onClick={() => setPageNo((p) => p - 1)}>
                Previous
              </Button>
              <span className="text-sm text-gray-500">
                Page {data.page} of {data.pages}
              </span>
              <Button variant="secondary" disabled={pageNo >= data.pages} onClick={() => setPageNo((p) => p + 1)}>
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}