'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';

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

const input = 'w-full border rounded px-3 py-2';
const d = (v?: string | null) => (v ? new Date(v).toLocaleDateString() : '—');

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
    return (
      <main className="max-w-2xl mx-auto p-4">
        {error ? <p className="text-red-600">{error}</p> : <p>Loading...</p>}
      </main>
    );
  }

  return (
    <main className="max-w-2xl mx-auto p-4">
      <Link href={`/farms/${cycle.plot.farm.id}/plots/${cycle.plotId}`} className="text-sm underline">
        ← Back to {cycle.plot.name}
      </Link>

      {error && <p className="text-red-600 text-sm my-3">{error}</p>}

      <div className="bg-white border rounded p-4 my-4">
        <h1 className="text-2xl font-bold">
          {cycle.cropName}{cycle.variety ? ` (${cycle.variety})` : ''}
        </h1>
        <p className="text-sm mt-1">
          {cycle.plot.farm.name} · {cycle.plot.name} · {cycle.status}
        </p>
        <p className="text-sm">
          Planted {d(cycle.plantingDate)} · Expected harvest {d(cycle.expectedHarvestDate)}
        </p>
        {cycle.status === 'HARVESTED' && (
          <p className="text-sm">
            Harvested {d(cycle.actualHarvestDate)}
            {cycle.yieldQuantity != null ? ` · Yield ${cycle.yieldQuantity} ${cycle.yieldUnit ?? ''}` : ''}
          </p>
        )}
        <button onClick={deleteCycle} className="text-sm underline text-red-600 mt-2">
          Delete cycle
        </button>
      </div>

      <h2 className="text-xl font-semibold mb-2">Update status / harvest</h2>
      <form
        key={cycle.id + cycle.status}
        onSubmit={updateStatus}
        className="space-y-2 bg-white border rounded p-3 mb-6"
      >
        <select name="status" defaultValue={cycle.status} className={input}>
          <option value="PLANNED">Planned</option>
          <option value="GROWING">Growing</option>
          <option value="HARVESTED">Harvested</option>
          <option value="FAILED">Failed</option>
        </select>
        <label className="block text-sm">
          Harvest date (if harvested)
          <input name="actualHarvestDate" type="date" className={input} />
        </label>
        <div className="flex gap-2">
          <input name="yieldQuantity" type="number" step="0.01" placeholder="Yield amount" className={input} />
          <input name="yieldUnit" placeholder="Unit (kg, bags, tonnes)" className={input} />
        </div>
        <button className="bg-green-700 text-white px-4 py-2 rounded">Update</button>
      </form>

      <h2 className="text-xl font-semibold mb-2">Add a record</h2>
      <form onSubmit={addRecord} className="space-y-2 bg-white border rounded p-3 mb-6">
        <select name="type" className={input} defaultValue="FERTILISER">
          <option value="FERTILISER">Fertiliser application</option>
          <option value="IRRIGATION">Irrigation</option>
          <option value="PEST_DISEASE">Pest / disease</option>
          <option value="HARVEST">Harvest</option>
          <option value="OTHER">Other</option>
        </select>
        <input name="date" type="date" required className={input} />
        <input name="notes" placeholder="Notes (e.g. NPK 15-15-15)" className={input} />
        <div className="flex gap-2">
          <input name="quantity" type="number" step="0.01" placeholder="Quantity" className={input} />
          <input name="unit" placeholder="Unit" className={input} />
        </div>
        <button className="bg-green-700 text-white px-4 py-2 rounded">Save record</button>
      </form>

      <h2 className="text-xl font-semibold mb-2">Records</h2>
      {cycle.records.length === 0 && <p>No records yet.</p>}
      {cycle.records.map((r) => (
        <div key={r.id} className="bg-white border rounded p-3 mb-2 flex justify-between">
          <div>
            <p className="font-semibold">{r.type.replace('_', ' / ')}</p>
            <p className="text-sm">
              {d(r.date)}
              {r.quantity != null ? ` · ${r.quantity} ${r.unit ?? ''}` : ''}
            </p>
            {r.notes && <p className="text-sm">{r.notes}</p>}
          </div>
          <button onClick={() => deleteRecord(r.id)} className="text-sm underline text-red-600">
            Delete
          </button>
        </div>
      ))}
    </main>
  );
}