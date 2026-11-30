'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, str } from '@/lib/api';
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
  SectionTitle,
  Spinner,
  Stat,
  fmtDate,
  inputCls,
  titleCase,
} from '@/components/ui';

type Cycle = {
  id: string;
  cropName: string;
  variety?: string | null;
  plantingDate: string;
  expectedHarvestDate?: string | null;
  status: string;
};
type Plot = {
  id: string;
  name: string;
  sizeHectares: number;
  soilType?: string | null;
  irrigation?: string | null;
};
type Farm = { id: string; name: string; plots: Plot[] };

function progress(c: Cycle) {
  if (c.status !== 'GROWING' || !c.expectedHarvestDate) return null;
  const start = new Date(c.plantingDate).getTime();
  const end = new Date(c.expectedHarvestDate).getTime();
  if (end <= start) return null;
  return Math.max(0, Math.min(100, Math.round(((Date.now() - start) / (end - start)) * 100)));
}

export default function PlotPage({ params }: { params: { id: string; plotId: string } }) {
  const router = useRouter();
  const [farm, setFarm] = useState<Farm | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [f, c] = await Promise.all([
        api<Farm>(`/farms/${params.id}`),
        api<Cycle[]>(`/plots/${params.plotId}/crop-cycles`),
      ]);
      setFarm(f);
      setCycles(c);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [params.id, params.plotId]);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/login');
    else load();
  }, [load, router]);

  async function addCycle(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api(`/plots/${params.plotId}/crop-cycles`, {
        method: 'POST',
        body: JSON.stringify({
          cropName: str(f.get('cropName')),
          variety: str(f.get('variety')),
          plantingDate: str(f.get('plantingDate')),
          expectedHarvestDate: str(f.get('expectedHarvestDate')),
        }),
      });
      form.reset();
      setShowForm(false);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const plot = farm?.plots.find((p) => p.id === params.plotId);

  if (!farm || !plot) {
    return <AppShell>{error ? <Alert>{error}</Alert> : <Spinner />}</AppShell>;
  }

  const growing = cycles.filter((c) => c.status === 'GROWING').length;
  const harvested = cycles.filter((c) => c.status === 'HARVESTED').length;

  return (
    <AppShell>
      <Breadcrumb
        items={[
          { label: 'My farms', href: '/dashboard' },
          { label: farm.name, href: `/farms/${farm.id}` },
          { label: plot.name },
        ]}
      />
      {error && <Alert>{error}</Alert>}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{plot.name}</h1>
            <p className="mt-1 text-sm text-gray-500">
              {plot.sizeHectares} hectares · part of {farm.name}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {plot.soilType && <Badge>🪨 {plot.soilType}</Badge>}
              {plot.irrigation && <Badge>💧 {plot.irrigation}</Badge>}
            </div>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3">
          <Stat label="Crop cycles" value={cycles.length} />
          <Stat label="Growing" value={growing} />
          <Stat label="Harvested" value={harvested} />
        </div>
      </Card>

      <SectionTitle
        title="Crop cycles"
        action={
          <Button onClick={() => setShowForm((v) => !v)}>
            <PlusIcon /> {showForm ? 'Close' : 'Plant a crop'}
          </Button>
        }
      />

      {showForm && (
        <Card className="mb-4">
          <form onSubmit={addCycle} className="grid gap-4 sm:grid-cols-2">
            <Field label="Crop">
              <input name="cropName" required placeholder="e.g. Maize" className={inputCls} />
            </Field>
            <Field label="Variety">
              <input name="variety" placeholder="Optional (e.g. SAMMAZ 15)" className={inputCls} />
            </Field>
            <Field label="Planting date">
              <input name="plantingDate" type="date" required className={inputCls} />
            </Field>
            <Field label="Expected harvest date">
              <input name="expectedHarvestDate" type="date" className={inputCls} />
            </Field>
            <div className="sm:col-span-2">
              <Button>Save crop</Button>
            </div>
          </form>
        </Card>
      )}

      {cycles.length === 0 ? (
        <EmptyState emoji="🌽" title="Nothing planted yet" text="Add your first crop to start tracking its growth." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {cycles.map((c) => {
            const pct = progress(c);
            return (
              <Link
                key={c.id}
                href={`/crop-cycles/${c.id}`}
                className="group rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-emerald-200 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold text-gray-900 group-hover:text-emerald-700">{c.cropName}</h3>
                    {c.variety && <p className="text-sm text-gray-500">{c.variety}</p>}
                  </div>
                  <Badge tone={c.status}>{titleCase(c.status)}</Badge>
                </div>
                <p className="mt-3 text-sm text-gray-600">
                  Planted {fmtDate(c.plantingDate)}
                  <br />
                  Harvest {fmtDate(c.expectedHarvestDate)}
                </p>
                {pct !== null && (
                  <div className="mt-4">
                    <div className="mb-1 flex justify-between text-xs text-gray-500">
                      <span>Growth progress</span>
                      <span>{pct}%</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-emerald-100">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}
              </Link>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}