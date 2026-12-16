'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import { money } from '@/lib/format';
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
  Stat,
  farmEmoji,
  inputCls,
  titleCase,
} from '@/components/ui';

type FarmRow = {
  id: string;
  name: string;
  state: string;
  farmType: string;
  sizeHectares: number;
  plots: number;
  income: string;
  expenses: string;
  profit: string;
};

type Overview = {
  farms: { count: number; totalHectares: number; plots: number };
  crops: { planned: number; growing: number; harvested: number; failed: number };
  livestock: { activeBatches: number; animalsAlive: number };
  finance: { income: string; expenses: string; profit: string; marginPercent: string | null };
  trend: { month: string; income: string; expenses: string }[];
  farmList: FarmRow[];
};

const monthLabel = (key: string) =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' });

export default function Dashboard() {
  const router = useRouter();
  const [data, setData] = useState<Overview | null>(null);
  const [name, setName] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await api<Overview>('/dashboard/overview'));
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
    try {
      const user = JSON.parse(localStorage.getItem('user') ?? 'null');
      if (user && Array.isArray(user.roles) && !user.roles.includes('FARMER')) {
        router.push('/marketplace');
        return;
      }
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

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold text-gray-900">{name ? `Welcome back, ${name} 👋` : 'Dashboard'}</h1>
        <p className="mt-1 text-gray-500">Here is an overview of all your farming operations.</p>
      </div>
      <Button onClick={() => setShowForm((v) => !v)}>
        <PlusIcon /> {showForm ? 'Close form' : 'Register a farm'}
      </Button>
    </div>
  );

  if (!data) {
    return (
      <AppShell>
        {header}
        <div className="mt-6">{error ? <Alert>{error}</Alert> : <Spinner />}</div>
      </AppShell>
    );
  }

  const profit = Number(data.finance.profit);
  const maxValue = Math.max(1, ...data.trend.flatMap((t) => [Number(t.income), Number(t.expenses)]));
  const barHeight = (v: string) => {
    const n = Number(v);
    return n > 0 ? `${Math.max(3, (n / maxValue) * 100)}%` : '0%';
  };

  return (
    <AppShell>
      {header}
      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      {/* Operations overview */}
      <div className="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Farms" value={data.farms.count} />
        <Stat label="Total land" value={`${data.farms.totalHectares} ha`} />
        <Stat label="Plots" value={data.farms.plots} />
        <Stat label="Crops growing" value={data.crops.growing} />
        <Stat label="Animals alive" value={data.livestock.animalsAlive} />
      </div>

      {/* Money */}
      <SectionTitle title="Finances (all farms)" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl bg-emerald-50/60 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-800/70">Income</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{money(data.finance.income)}</p>
        </div>
        <div className="rounded-xl bg-red-50/60 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-red-800/70">Expenses</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{money(data.finance.expenses)}</p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-gray-100">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Profit</p>
          <p className={`mt-1 text-lg font-bold ${profit >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
            {money(data.finance.profit)}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-gray-100">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Margin</p>
          <p className="mt-1 text-lg font-bold text-gray-900">
            {data.finance.marginPercent !== null ? `${data.finance.marginPercent}%` : '—'}
          </p>
        </div>
      </div>

      {/* Six-month chart (plain CSS bars, no chart library) */}
      <Card className="mt-4">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-bold text-gray-900">Last 6 months</h3>
          <div className="flex gap-4 text-xs text-gray-500">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Income
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-red-400" /> Expenses
            </span>
          </div>
        </div>
        <div className="flex gap-3">
          {data.trend.map((t) => (
            <div key={t.month} className="flex flex-1 flex-col items-center gap-2">
              <div className="flex h-32 w-full items-end justify-center gap-1">
                <div
                  className="w-1/3 rounded-t bg-emerald-500"
                  style={{ height: barHeight(t.income) }}
                  title={`Income ${money(t.income)}`}
                />
                <div
                  className="w-1/3 rounded-t bg-red-400"
                  style={{ height: barHeight(t.expenses) }}
                  title={`Expenses ${money(t.expenses)}`}
                />
              </div>
              <span className="text-xs text-gray-500">{monthLabel(t.month)}</span>
            </div>
          ))}
        </div>
      </Card>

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

      {/* Farms */}
      <h2 className="mb-4 mt-10 text-xl font-bold text-gray-900">Your farms</h2>
      {data.farmList.length === 0 ? (
        <EmptyState
          emoji="🌱"
          title="No farms yet"
          text="Register your first farm to start tracking plots, crops, animals and money."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.farmList.map((farm) => {
            const p = Number(farm.profit);
            return (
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
                <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3 text-sm">
                  <span className="text-gray-600">
                    <strong className="text-gray-900">{farm.sizeHectares}</strong> ha ·{' '}
                    <strong className="text-gray-900">{farm.plots}</strong> plots
                  </span>
                  <span className={`font-bold ${p >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {money(farm.profit)}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}