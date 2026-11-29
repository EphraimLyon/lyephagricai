'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, str } from '@/lib/api';

type Cycle = {
  id: string;
  cropName: string;
  variety?: string | null;
  plantingDate: string;
  expectedHarvestDate?: string | null;
  status: string;
};
type Plot = { id: string; name: string; sizeHectares: number };
type Farm = { id: string; name: string; plots: Plot[] };

const input = 'w-full border rounded px-3 py-2';
const d = (v?: string | null) => (v ? new Date(v).toLocaleDateString() : '—');

export default function PlotPage({ params }: { params: { id: string; plotId: string } }) {
  const router = useRouter();
  const [farm, setFarm] = useState<Farm | null>(null);
  const [cycles, setCycles] = useState<Cycle[]>([]);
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
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const plot = farm?.plots.find((p) => p.id === params.plotId);

  return (
    <main className="max-w-2xl mx-auto p-4">
      <Link href={`/farms/${params.id}`} className="text-sm underline">
        ← Back to {farm?.name ?? 'farm'}
      </Link>
      <h1 className="text-2xl font-bold mt-2 mb-1">{plot?.name ?? 'Plot'}</h1>
      {plot && <p className="text-sm mb-4">{plot.sizeHectares} ha</p>}

      {error && <p className="text-red-600 text-sm mb-3">{error}</p>}

      <h2 className="text-xl font-semibold mb-2">Plant a crop</h2>
      <form onSubmit={addCycle} className="space-y-2 bg-white border rounded p-3 mb-6">
        <input name="cropName" placeholder="Crop (e.g. Maize)" required className={input} />
        <input name="variety" placeholder="Variety (optional)" className={input} />
        <label className="block text-sm">
          Planting date
          <input name="plantingDate" type="date" required className={input} />
        </label>
        <label className="block text-sm">
          Expected harvest date
          <input name="expectedHarvestDate" type="date" className={input} />
        </label>
        <button className="bg-green-700 text-white px-4 py-2 rounded">Save crop</button>
      </form>

      <h2 className="text-xl font-semibold mb-2">Crop cycles</h2>
      {cycles.length === 0 && <p>No crops planted on this plot yet.</p>}
      {cycles.map((c) => (
        <Link
          key={c.id}
          href={`/crop-cycles/${c.id}`}
          className="block bg-white border rounded p-3 mb-2 hover:bg-green-50"
        >
          <div className="flex justify-between">
            <p className="font-semibold">
              {c.cropName}{c.variety ? ` (${c.variety})` : ''}
            </p>
            <span className="text-xs bg-green-100 text-green-800 px-2 py-1 rounded">{c.status}</span>
          </div>
          <p className="text-sm">
            Planted {d(c.plantingDate)} · Expected harvest {d(c.expectedHarvestDate)}
          </p>
        </Link>
      ))}
    </main>
  );
}