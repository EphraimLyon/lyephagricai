
'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import {
  Alert,
  AppShell,
  Badge,
  Breadcrumb,
  Button,
  Card,
  EmptyState,
  Field,
  PencilIcon,
  PlusIcon,
  SectionTitle,
  Spinner,
  Stat,
  TrashIcon,
  farmEmoji,
  inputCls,
  titleCase,
} from '@/components/ui';

type Plot = {
  id: string;
  name: string;
  sizeHectares: number;
  soilType?: string | null;
  irrigation?: string | null;
};

type Farm = {
  id: string;
  name: string;
  state: string;
  lga?: string | null;
  sizeHectares: number;
  farmType: string;
  ownership: string;
  plots: Plot[];
};

export default function FarmPage({
  params,
}: {
  params: { farmId: string };
}) {
  const router = useRouter();

  const [farm, setFarm] = useState<Farm | null>(null);
  const [editing, setEditing] = useState(false);
  const [showPlotForm, setShowPlotForm] = useState(false);
  const [error, setError] = useState('');

  const farmId = params.farmId;

  const load = useCallback(async () => {
    if (!farmId) {
      setError('Farm ID is missing from the URL.');
      return;
    }

    try {
      setFarm(await api<Farm>(`/farms/${farmId}`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [farmId]);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
    } else {
      load();
    }
  }, [load, router]);

  async function saveFarm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const f = new FormData(e.currentTarget);

    try {
      await api(`/farms/${farmId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: str(f.get('name')),
          state: str(f.get('state')),
          lga: str(f.get('lga')),
          sizeHectares: num(f.get('sizeHectares')),
          farmType: str(f.get('farmType')),
          ownership: str(f.get('ownership')),
        }),
      });

      setEditing(false);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deleteFarm() {
    if (!confirm('Delete this farm and all its plots and crops? This cannot be undone.')) {
      return;
    }

    try {
      await api(`/farms/${farmId}`, { method: 'DELETE' });
      router.push('/dashboard');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function addPlot(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const form = e.currentTarget;
    const f = new FormData(form);

    try {
      await api(`/farms/${farmId}/plots`, {
        method: 'POST',
        body: JSON.stringify({
          name: str(f.get('name')),
          sizeHectares: num(f.get('sizeHectares')),
          soilType: str(f.get('soilType')),
          irrigation: str(f.get('irrigation')),
        }),
      });

      form.reset();
      setShowPlotForm(false);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deletePlot(plotId: string) {
    if (!confirm('Delete this plot and its crop records?')) {
      return;
    }

    try {
      await api(`/farms/${farmId}/plots/${plotId}`, {
        method: 'DELETE',
      });

      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!farm) {
    return (
      <AppShell>
        {error ? <Alert>{error}</Alert> : <Spinner />}
      </AppShell>
    );
  }

  const plotArea = farm.plots.reduce(
    (s, p) => s + p.sizeHectares,
    0
  );

  return (
    <AppShell>
      <Breadcrumb
        items={[
          { label: 'My farms', href: '/dashboard' },
          { label: farm.name },
        ]}
      />

      {error && <Alert>{error}</Alert>}

      <div className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">
        <div className="h-24 bg-gradient-to-r from-emerald-600 to-lime-500" />

        <div className="relative -mt-9 px-5 pb-5">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white text-3xl shadow-md ring-4 ring-white">
            {farmEmoji[farm.farmType] ?? '🌾'}
          </div>

          <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">
                {farm.name}
              </h1>

              <p className="mt-1 text-sm text-gray-500">
                📍 {farm.state}
                {farm.lga ? `, ${farm.lga}` : ''}
              </p>

              <div className="mt-2 flex gap-2">
                <Badge>{titleCase(farm.farmType)}</Badge>
                <Badge>{titleCase(farm.ownership)}</Badge>
              </div>
            </div>

            <div className="flex gap-2">
              <Link
                href={`/farms/${farmId}/finance`}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
              >
                💰 Finance
              </Link>

              <Link
                href={`/farms/${farmId}/livestock`}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 shadow-sm transition hover:bg-gray-50"
              >
                🐄 Livestock
              </Link>

              <Button
                variant="secondary"
                onClick={() => setEditing((v) => !v)}
              >
                <PencilIcon /> {editing ? 'Cancel' : 'Edit'}
              </Button>

              <Button variant="danger" onClick={deleteFarm}>
                <TrashIcon /> Delete
              </Button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-3">
            <Stat label="Farm size" value={`${farm.sizeHectares} ha`} />
            <Stat label="Plots" value={farm.plots.length} />
            <Stat
              label="Plot area"
              value={`${Number(plotArea.toFixed(2))} ha`}
            />
          </div>
        </div>
      </div>

      {editing && (
        <Card className="mt-6">
          <h2 className="mb-4 text-lg font-bold text-gray-900">
            Edit farm
          </h2>

          <form onSubmit={saveFarm} className="grid gap-4 sm:grid-cols-2">
            <Field label="Farm name">
              <input
                name="name"
                defaultValue={farm.name}
                required
                className={inputCls}
              />
            </Field>

            <Field label="State">
              <input
                name="state"
                defaultValue={farm.state}
                required
                className={inputCls}
              />
            </Field>

            <Field label="Local government area">
              <input
                name="lga"
                defaultValue={farm.lga ?? ''}
                className={inputCls}
              />
            </Field>

            <Field label="Size (hectares)">
              <input
                name="sizeHectares"
                type="number"
                step="0.01"
                defaultValue={farm.sizeHectares}
                required
                className={inputCls}
              />
            </Field>

            <Field label="Farm type">
              <select
                name="farmType"
                defaultValue={farm.farmType}
                className={inputCls}
              >
                <option value="CROP">Crop</option>
                <option value="LIVESTOCK">Livestock</option>
                <option value="MIXED">Mixed</option>
                <option value="FISH">Fish</option>
              </select>
            </Field>

            <Field label="Ownership">
              <select
                name="ownership"
                defaultValue={farm.ownership}
                className={inputCls}
              >
                <option value="OWNED">Owned</option>
                <option value="LEASED">Leased</option>
                <option value="FAMILY">Family land</option>
                <option value="COMMUNAL">Communal</option>
              </select>
            </Field>

            <div className="sm:col-span-2">
              <Button>Save changes</Button>
            </div>
          </form>
        </Card>
      )}

      <SectionTitle
        title="Plots"
        action={
          <Button onClick={() => setShowPlotForm((v) => !v)}>
            <PlusIcon /> {showPlotForm ? 'Close' : 'Add plot'}
          </Button>
        }
      />

      {showPlotForm && (
        <Card className="mb-4">
          <form onSubmit={addPlot} className="grid gap-4 sm:grid-cols-2">
            <Field label="Plot name">
              <input
                name="name"
                required
                placeholder="e.g. Plot A"
                className={inputCls}
              />
            </Field>

            <Field label="Size (hectares)">
              <input
                name="sizeHectares"
                type="number"
                step="0.01"
                min="0.01"
                required
                className={inputCls}
              />
            </Field>

            <Field label="Soil type">
              <input
                name="soilType"
                placeholder="Optional (e.g. Loamy)"
                className={inputCls}
              />
            </Field>

            <Field label="Irrigation">
              <input
                name="irrigation"
                placeholder="Optional (e.g. Drip, Rain-fed)"
                className={inputCls}
              />
            </Field>

            <div className="sm:col-span-2">
              <Button>Save plot</Button>
            </div>
          </form>
        </Card>
      )}

      {farm.plots.length === 0 ? (
        <EmptyState
          emoji="🗺️"
          title="No plots yet"
          text="Divide your farm into plots to track what you grow where."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {farm.plots.map((plot) => (
            <div
              key={plot.id}
              className="group relative rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:border-emerald-200 hover:shadow-md"
            >
              <Link
                href={`/farms/${farmId}/plots/${plot.id}`}
                className="block"
              >
                <h3 className="text-lg font-bold text-gray-900 group-hover:text-emerald-700">
                  {plot.name}
                </h3>

                <p className="text-sm text-gray-500">
                  {plot.sizeHectares} hectares
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  {plot.soilType && <Badge>🪨 {plot.soilType}</Badge>}
                  {plot.irrigation && <Badge>💧 {plot.irrigation}</Badge>}
                </div>

                <p className="mt-4 text-sm font-semibold text-emerald-700">
                  View crops →
                </p>
              </Link>

              <button
                onClick={() => deletePlot(plot.id)}
                aria-label={`Delete ${plot.name}`}
                className="absolute right-3 top-3 rounded-lg p-2 text-gray-400 transition hover:bg-red-50 hover:text-red-600"
              >
                <TrashIcon />
              </button>
            </div>
          ))}
        </div>
      )}
    </AppShell>
  );
}
