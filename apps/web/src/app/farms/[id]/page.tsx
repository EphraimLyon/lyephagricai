'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';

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

const input = 'w-full border rounded px-3 py-2';

export default function FarmPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [farm, setFarm] = useState<Farm | null>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setFarm(await api<Farm>(`/farms/${params.id}`));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [params.id]);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/login');
    else load();
  }, [load, router]);

  async function saveFarm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api(`/farms/${params.id}`, {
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
    if (!confirm('Delete this farm and all its plots and crops? This cannot be undone.')) return;
    try {
      await api(`/farms/${params.id}`, { method: 'DELETE' });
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
      await api(`/farms/${params.id}/plots`, {
        method: 'POST',
        body: JSON.stringify({
          name: str(f.get('name')),
          sizeHectares: num(f.get('sizeHectares')),
          soilType: str(f.get('soilType')),
          irrigation: str(f.get('irrigation')),
        }),
      });
      form.reset();
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deletePlot(plotId: string) {
    if (!confirm('Delete this plot and its crop records?')) return;
    try {
      await api(`/farms/${params.id}/plots/${plotId}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!farm) {
    return (
      <main className="max-w-2xl mx-auto p-4">
        {error ? <p className="text-red-600">{error}</p> : <p>Loading...</p>}
      </main>
    );
  }

  return (
    <main className="max-w-2xl mx-auto p-4">
      <Link href="/dashboard" className="text-sm underline">← Back to farms</Link>

      {error && <p className="text-red-600 text-sm my-3">{error}</p>}

      {!editing ? (
        <div className="bg-white border rounded p-4 my-4">
          <h1 className="text-2xl font-bold">{farm.name}</h1>
          <p className="text-sm mt-1">
            {farm.state}{farm.lga ? `, ${farm.lga}` : ''} · {farm.sizeHectares} ha · {farm.farmType} · {farm.ownership}
          </p>
          <div className="flex gap-3 mt-3 text-sm">
            <button onClick={() => setEditing(true)} className="underline">Edit farm</button>
            <button onClick={deleteFarm} className="underline text-red-600">Delete farm</button>
          </div>
        </div>
      ) : (
        <form onSubmit={saveFarm} className="space-y-2 bg-white border rounded p-4 my-4">
          <h2 className="font-semibold">Edit farm</h2>
          <input name="name" defaultValue={farm.name} required className={input} />
          <input name="state" defaultValue={farm.state} required className={input} />
          <input name="lga" defaultValue={farm.lga ?? ''} placeholder="Local government area" className={input} />
          <input name="sizeHectares" type="number" step="0.01" defaultValue={farm.sizeHectares} required className={input} />
          <select name="farmType" defaultValue={farm.farmType} className={input}>
            <option value="CROP">Crop</option>
            <option value="LIVESTOCK">Livestock</option>
            <option value="MIXED">Mixed</option>
            <option value="FISH">Fish</option>
          </select>
          <select name="ownership" defaultValue={farm.ownership} className={input}>
            <option value="OWNED">Owned</option>
            <option value="LEASED">Leased</option>
            <option value="FAMILY">Family land</option>
            <option value="COMMUNAL">Communal</option>
          </select>
          <div className="flex gap-2">
            <button className="bg-green-700 text-white px-4 py-2 rounded">Save</button>
            <button type="button" onClick={() => setEditing(false)} className="px-4 py-2 underline">Cancel</button>
          </div>
        </form>
      )}

      <h2 className="text-xl font-semibold mb-2">Plots</h2>
      <form onSubmit={addPlot} className="space-y-2 bg-white border rounded p-3 mb-4">
        <input name="name" placeholder="Plot name (e.g. Plot A)" required className={input} />
        <input name="sizeHectares" type="number" step="0.01" placeholder="Size (hectares)" required className={input} />
        <input name="soilType" placeholder="Soil type (optional)" className={input} />
        <input name="irrigation" placeholder="Irrigation (optional)" className={input} />
        <button className="bg-green-700 text-white px-4 py-2 rounded">Add plot</button>
      </form>

      {farm.plots.length === 0 && <p>No plots yet.</p>}
      {farm.plots.map((plot) => (
        <div key={plot.id} className="bg-white border rounded p-3 mb-2 flex justify-between items-center">
          <Link href={`/farms/${farm.id}/plots/${plot.id}`} className="flex-1">
            <p className="font-semibold">{plot.name}</p>
            <p className="text-sm">
              {plot.sizeHectares} ha
              {plot.soilType ? ` · ${plot.soilType}` : ''}
              {plot.irrigation ? ` · ${plot.irrigation}` : ''}
            </p>
          </Link>
          <button onClick={() => deletePlot(plot.id)} className="text-sm underline text-red-600">Delete</button>
        </div>
      ))}
    </main>
  );
}