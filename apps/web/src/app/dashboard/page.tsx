'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import {
  Alert,
  AppShell,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PlusIcon,
  Spinner,
  Stat,
  farmEmoji,
  inputCls,
  titleCase,
} from '@/components/ui';

type Farm = {
  id: string;
  name: string;
  state: string;
  sizeHectares: number;
  farmType: string;
  _count?: { plots: number };
};

export default function Dashboard() {
  const router = useRouter();
  const [farms, setFarms] = useState<Farm[] | null>(null);
  const [name, setName] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setFarms(await api<Farm[]>('/farms'));
      setError('');
    } catch (e) {
      setError((e as Error).message);
      setFarms([]);
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }
    try {
      const user = JSON.parse(localStorage.getItem('user') ?? 'null');
      if (user?.firstName) setName(user.firstName);
    } catch {}
    load();
  }, [load, router]);

  async function addFarm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api('/farms', {
        method: 'POST',
        body: JSON.stringify({
          name: str(f.get('name')),
          state: str(f.get('state')),
          lga: str(f.get('lga')),
          sizeHectares: num(f.get('sizeHectares')),
          farmType: str(f.get('farmType')),
          ownership: str(f.get('ownership')),
        }),
      });
      form.reset();
      setShowForm(false);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const totalHa = (farms ?? []).reduce((s, x) => s + x.sizeHectares, 0);
  const totalPlots = (farms ?? []).reduce((s, x) => s + (x._count?.plots ?? 0), 0);

  return (
    <AppShell>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">{name ? `Welcome back, ${name} 👋` : 'My farms'}</h1>
          <p className="mt-1 text-gray-500">Here is an overview of your farming operations.</p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          <PlusIcon /> {showForm ? 'Close form' : 'Register a farm'}
        </Button>
      </div>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      {farms === null ? (
        <Spinner />
      ) : (
        <>
          <div className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Stat label="Farms" value={farms.length} />
            <Stat label="Total land" value={`${Number(totalHa.toFixed(2))} ha`} />
            <Stat label="Plots" value={totalPlots} />
          </div>

          {showForm && (
            <Card className="mt-6">
              <h2 className="mb-4 text-lg font-bold text-gray-900">Register a new farm</h2>
              <form onSubmit={addFarm} className="grid gap-4 sm:grid-cols-2">
                <Field label="Farm name">
                  <input name="name" required placeholder="e.g. Green Valley Farm" className={inputCls} />
                </Field>
                <Field label="State">
                  <input name="state" required placeholder="e.g. Osun" className={inputCls} />
                </Field>
                <Field label="Local government area">
                  <input name="lga" placeholder="Optional" className={inputCls} />
                </Field>
                <Field label="Size (hectares)">
                  <input name="sizeHectares" type="number" step="0.01" min="0.01" required className={inputCls} />
                </Field>
                <Field label="Farm type">
                  <select name="farmType" defaultValue="CROP" className={inputCls}>
                    <option value="CROP">Crop</option>
                    <option value="LIVESTOCK">Livestock</option>
                    <option value="MIXED">Mixed</option>
                    <option value="FISH">Fish</option>
                  </select>
                </Field>
                <Field label="Ownership">
                  <select name="ownership" defaultValue="OWNED" className={inputCls}>
                    <option value="OWNED">Owned</option>
                    <option value="LEASED">Leased</option>
                    <option value="FAMILY">Family land</option>
                    <option value="COMMUNAL">Communal</option>
                  </select>
                </Field>
                <div className="sm:col-span-2">
                  <Button>Save farm</Button>
                </div>
              </form>
            </Card>
          )}

          <h2 className="mb-4 mt-10 text-xl font-bold text-gray-900">Your farms</h2>
          {farms.length === 0 ? (
            <EmptyState
              emoji="🌱"
              title="No farms yet"
              text="Register your first farm to start tracking plots, crops and more."
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {farms.map((farm) => (
                <Link
                  key={farm.id}
                  href={`/farms/${farm.id}`}
                  className="group rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
                >
                  <div className="flex items-start justify-between">
                    <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-2xl">
                      {farmEmoji[farm.farmType] ?? '🌾'}
                    </span>
                    <Badge>{titleCase(farm.farmType)}</Badge>
                  </div>
                  <h3 className="mt-4 text-lg font-bold text-gray-900 group-hover:text-emerald-700">{farm.name}</h3>
                  <p className="text-sm text-gray-500">📍 {farm.state}</p>
                  <div className="mt-4 flex gap-4 border-t border-gray-100 pt-3 text-sm text-gray-600">
                    <span>
                      <strong className="text-gray-900">{farm.sizeHectares}</strong> ha
                    </span>
                    <span>
                      <strong className="text-gray-900">{farm._count?.plots ?? 0}</strong> plots
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}