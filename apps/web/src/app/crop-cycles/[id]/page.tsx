'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import Link from 'next/link';
import GhsWave5Predictor from '@/components/GhsWave5Predictor';
import {
  Alert,
  AppShell,
  Badge,
  Breadcrumb,
  Button,
  Card,
  EmptyState,
  Field,
  SectionTitle,
  Spinner,
  Stat,
  TrashIcon,
  fmtDate,
  inputCls,
  titleCase,
} from '@/components/ui';

type CropRecord = {
  id: string;
  type: string;
  date: string;
  notes?: string | null;
  quantity?: number | null;
  unit?: string | null;
};
type Cycle = {
  id: string;
  plotId: string;
  cropName: string;
  variety?: string | null;
  plantingDate: string;
  expectedHarvestDate?: string | null;
  actualHarvestDate?: string | null;
  status: string;
  yieldQuantity?: number | null;
  yieldUnit?: string | null;
  plot: { name: string; farm: { id: string; name: string } };
  records: CropRecord[];
};

const recordStyle: Record<string, { emoji: string; bg: string }> = {
  FERTILISER: { emoji: '🧪', bg: 'bg-violet-50' },
  IRRIGATION: { emoji: '💧', bg: 'bg-sky-50' },
  PEST_DISEASE: { emoji: '🐛', bg: 'bg-red-50' },
  HARVEST: { emoji: '🌾', bg: 'bg-amber-50' },
  OTHER: { emoji: '📝', bg: 'bg-gray-100' },
};

export default function CropCyclePage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [cycle, setCycle] = useState<Cycle | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setCycle(await api<Cycle>(`/crop-cycles/${params.id}`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [params.id]);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/login');
    else load();
  }, [load, router]);

  async function updateStatus(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api(`/crop-cycles/${params.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: str(f.get('status')),
          actualHarvestDate: str(f.get('actualHarvestDate')),
          yieldQuantity: num(f.get('yieldQuantity')),
          yieldUnit: str(f.get('yieldUnit')),
        }),
      });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function addRecord(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api(`/crop-cycles/${params.id}/records`, {
        method: 'POST',
        body: JSON.stringify({
          type: str(f.get('type')),
          date: str(f.get('date')),
          notes: str(f.get('notes')),
          quantity: num(f.get('quantity')),
          unit: str(f.get('unit')),
        }),
      });
      form.reset();
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deleteRecord(recordId: string) {
    try {
      await api(`/crop-cycles/${params.id}/records/${recordId}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deleteCycle() {
    if (!cycle || !confirm('Delete this crop cycle and its records?')) return;
    try {
      await api(`/crop-cycles/${params.id}`, { method: 'DELETE' });
      router.push(`/farms/${cycle.plot.farm.id}/plots/${cycle.plotId}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!cycle) {
    return <AppShell>{error ? <Alert>{error}</Alert> : <Spinner />}</AppShell>;
  }

  const farm = cycle.plot.farm;

  return (
    <AppShell>
      <Breadcrumb
        items={[
          { label: 'My farms', href: '/dashboard' },
          { label: farm.name, href: `/farms/${farm.id}` },
          { label: cycle.plot.name, href: `/farms/${farm.id}/plots/${cycle.plotId}` },
          { label: cycle.cropName },
        ]}
      />
      {error && <Alert>{error}</Alert>}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-900">{cycle.cropName}</h1>
              <Badge tone={cycle.status}>{titleCase(cycle.status)}</Badge>
            </div>
            <p className="mt-1 text-sm text-gray-500">
              {cycle.variety ? `${cycle.variety} · ` : ''}
              {farm.name} · {cycle.plot.name}
            </p>
          </div>
          <Button variant="danger" onClick={deleteCycle}>
            <TrashIcon /> Delete
          </Button>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Planted" value={<span className="text-base">{fmtDate(cycle.plantingDate)}</span>} />
          <Stat label="Expected harvest" value={<span className="text-base">{fmtDate(cycle.expectedHarvestDate)}</span>} />
          <Stat label="Harvested" value={<span className="text-base">{fmtDate(cycle.actualHarvestDate)}</span>} />
          <Stat
            label="Yield"
            value={
              <span className="text-base">
                {cycle.yieldQuantity != null ? `${cycle.yieldQuantity} ${cycle.yieldUnit ?? ''}` : '—'}
              </span>
            }
          />
        </div>
      </Card>
      <GhsWave5Predictor farmId={farm.id} plotId={cycle.plotId} />
      {cycle.status === 'HARVESTED' && (cycle.yieldQuantity ?? 0) > 0 && (
        <Card className="mt-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Sell this harvest</h2>
              <p className="text-sm text-gray-500">
                List your {cycle.yieldQuantity} {cycle.yieldUnit ?? ''} of {cycle.cropName} on the marketplace.
              </p>
            </div>
            <Link
              href={`/marketplace/my-listings?${new URLSearchParams({
                new: '1',
                crop: cycle.cropName,
                qty: String(cycle.yieldQuantity ?? ''),
                unit: cycle.yieldUnit ?? '',
                farm: farm.id,
              })}`}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-700"
            >
              🧺 List on marketplace
            </Link>
          </div>
        </Card>
      )}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-4 text-lg font-bold text-gray-900">Update status / harvest</h2>
          <form key={cycle.id + cycle.status} onSubmit={updateStatus} className="space-y-4">
            <Field label="Status">
              <select name="status" defaultValue={cycle.status} className={inputCls}>
                <option value="PLANNED">Planned</option>
                <option value="GROWING">Growing</option>
                <option value="HARVESTED">Harvested</option>
                <option value="FAILED">Failed</option>
              </select>
            </Field>
            <Field label="Harvest date (if harvested)">
              <input name="actualHarvestDate" type="date" className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Yield amount">
                <input name="yieldQuantity" type="number" step="0.01" min="0" className={inputCls} />
              </Field>
              <Field label="Unit">
                <input name="yieldUnit" placeholder="kg, bags, tonnes" className={inputCls} />
              </Field>
            </div>
            <Button>Update</Button>
          </form>
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-bold text-gray-900">Add a record</h2>
          <form onSubmit={addRecord} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Type">
                <select name="type" defaultValue="FERTILISER" className={inputCls}>
                  <option value="FERTILISER">Fertiliser</option>
                  <option value="IRRIGATION">Irrigation</option>
                  <option value="PEST_DISEASE">Pest / disease</option>
                  <option value="HARVEST">Harvest</option>
                  <option value="OTHER">Other</option>
                </select>
              </Field>
              <Field label="Date">
                <input name="date" type="date" required className={inputCls} />
              </Field>
            </div>
            <Field label="Notes">
              <input name="notes" placeholder="e.g. NPK 15-15-15" className={inputCls} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity">
                <input name="quantity" type="number" step="0.01" min="0" className={inputCls} />
              </Field>
              <Field label="Unit">
                <input name="unit" placeholder="kg, litres" className={inputCls} />
              </Field>
            </div>
            <Button>Save record</Button>
          </form>
        </Card>
      </div>

      <SectionTitle title="Activity timeline" />
      {cycle.records.length === 0 ? (
        <EmptyState
          emoji="📋"
          title="No records yet"
          text="Log fertiliser, irrigation, pests and harvests to build a history for this crop."
        />
      ) : (
        <div className="space-y-3">
          {cycle.records.map((r) => {
            const style = recordStyle[r.type] ?? recordStyle.OTHER;
            return (
              <div key={r.id} className="flex items-start gap-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl ${style.bg}`}>
                  {style.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold text-gray-900">{titleCase(r.type).replace(' disease', ' / disease')}</p>
                    <span className="text-xs text-gray-500">{fmtDate(r.date)}</span>
                  </div>
                  {r.quantity != null && (
                    <p className="text-sm text-gray-600">
                      {r.quantity} {r.unit ?? ''}
                    </p>
                  )}
                  {r.notes && <p className="mt-1 text-sm text-gray-500">{r.notes}</p>}
                </div>
                <button
                  onClick={() => deleteRecord(r.id)}
                  aria-label="Delete record"
                  className="rounded-lg p-2 text-gray-400 transition hover:bg-red-50 hover:text-red-600"
                >
                  <TrashIcon />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}