'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import { LIVESTOCK_TYPES, livestockEmoji, todayISO } from '@/lib/format';
import {
  Alert,
  AppShell,
  Badge,
  Breadcrumb,
  Button,
  Card,
  EmptyState,
  Field,
  PlusIcon,
  Spinner,
  Stat,
  fmtDate,
  inputCls,
  titleCase,
} from '@/components/ui';

type Batch = {
  id: string;
  name: string;
  type: string;
  breed?: string | null;
  acquiredDate: string;
  status: string;
  stats: { initialCount: number; current: number; mortality: number; sold: number; mortalityRate: number };
};

export default function LivestockListPage({ params }: { params: { farmId: string } }) {
  const router = useRouter();
  const farmId = params.farmId;
  const [farmName, setFarmName] = useState('');
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [farm, list] = await Promise.all([
        api<{ name: string }>(`/farms/${farmId}`),
        api<Batch[]>(`/farms/${farmId}/livestock`),
      ]);
      setFarmName(farm.name);
      setBatches(list);
      setError('');
    } catch (e) {
      setError((e as Error).message);
      setBatches([]);
    }
  }, [farmId]);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/login');
    else load();
  }, [load, router]);

  async function addBatch(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api(`/farms/${farmId}/livestock`, {
        method: 'POST',
        body: JSON.stringify({
          name: str(f.get('name')),
          type: str(f.get('type')),
          breed: str(f.get('breed')),
          initialCount: num(f.get('initialCount')),
          acquiredDate: str(f.get('acquiredDate')),
          source: str(f.get('source')),
        }),
      });
      form.reset();
      setShowForm(false);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (batches === null) {
    return <AppShell>{error ? <Alert>{error}</Alert> : <Spinner />}</AppShell>;
  }

  const active = batches.filter((b) => b.status === 'ACTIVE');
  const totalAnimals = active.reduce((s, b) => s + b.stats.current, 0);

  return (
    <AppShell>
      <Breadcrumb
        items={[
          { label: 'My farms', href: '/dashboard' },
          { label: farmName || 'Farm', href: `/farms/${farmId}` },
          { label: 'Livestock' },
        ]}
      />
      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Livestock</h1>
          <p className="mt-1 text-gray-500">Batches of animals on this farm and their health records.</p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          <PlusIcon /> {showForm ? 'Close' : 'Add a batch'}
        </Button>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-3">
        <Stat label="Batches" value={batches.length} />
        <Stat label="Active" value={active.length} />
        <Stat label="Animals alive" value={totalAnimals} />
      </div>

      {showForm && (
        <Card className="mt-6">
          <h2 className="mb-4 text-lg font-bold text-gray-900">New batch</h2>
          <form onSubmit={addBatch} className="grid gap-4 sm:grid-cols-2">
            <Field label="Batch name">
              <input name="name" required maxLength={100} placeholder="e.g. Broilers - March" className={inputCls} />
            </Field>
            <Field label="Type">
              <select name="type" defaultValue="POULTRY" className={inputCls}>
                {LIVESTOCK_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {livestockEmoji[t]} {titleCase(t)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Breed">
              <input name="breed" placeholder="Optional (e.g. Cobb 500)" className={inputCls} />
            </Field>
            <Field label="Number of animals">
              <input name="initialCount" type="number" min="1" step="1" required className={inputCls} />
            </Field>
            <Field label="Date acquired">
              <input name="acquiredDate" type="date" required defaultValue={todayISO()} className={inputCls} />
            </Field>
            <Field label="Source">
              <input name="source" placeholder="Optional (e.g. hatchery name)" className={inputCls} />
            </Field>
            <div className="sm:col-span-2">
              <Button>Save batch</Button>
            </div>
          </form>
        </Card>
      )}

      <h2 className="mb-4 mt-10 text-xl font-bold text-gray-900">Your batches</h2>
      {batches.length === 0 ? (
        <EmptyState
          emoji="🐔"
          title="No livestock yet"
          text="Add a batch of animals to track their health, feed and sales."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {batches.map((b) => (
            <Link
              key={b.id}
              href={`/farms/${farmId}/livestock/${b.id}`}
              className="group rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3">
                  <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-2xl">
                    {livestockEmoji[b.type] ?? '🐾'}
                  </span>
                  <div>
                    <h3 className="text-lg font-bold text-gray-900 group-hover:text-emerald-700">{b.name}</h3>
                    <p className="text-sm text-gray-500">
                      {titleCase(b.type)}
                      {b.breed ? ` · ${b.breed}` : ''}
                    </p>
                  </div>
                </div>
                <Badge tone={b.status === 'ACTIVE' ? 'GROWING' : b.status === 'SOLD' ? 'HARVESTED' : undefined}>
                  {titleCase(b.status)}
                </Badge>
              </div>
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-gray-100 pt-3 text-sm">
                <div>
                  <p className="text-gray-500">Alive</p>
                  <p className="font-bold text-gray-900">
                    {b.stats.current} <span className="font-normal text-gray-400">/ {b.stats.initialCount}</span>
                  </p>
                </div>
                <div>
                  <p className="text-gray-500">Mortality</p>
                  <p className="font-bold text-gray-900">{b.stats.mortalityRate}%</p>
                </div>
                <div>
                  <p className="text-gray-500">Acquired</p>
                  <p className="font-bold text-gray-900">{fmtDate(b.acquiredDate)}</p>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </AppShell>
  );
}