'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import Link from 'next/link';

type Farm = {
  id: string;
  name: string;
  state: string;
  sizeHectares: number;
  farmType: string;
  _count?: { plots: number };
};
const input = 'w-full border rounded px-3 py-2';

export default function Dashboard() {
  const router = useRouter();
  const [farms, setFarms] = useState<Farm[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setFarms(await api<Farm[]>('/farms'));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/login');
    else load();
  }, [load, router]);

  async function addFarm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    try {
      await api('/farms', {
        method: 'POST',
        body: JSON.stringify({
          name: f.get('name'),
          state: f.get('state'),
          sizeHectares: Number(f.get('sizeHectares')),
          farmType: f.get('farmType'),
          ownership: f.get('ownership'),
        }),
      });
      form.reset();
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function logout() {
    localStorage.removeItem('token');
    router.push('/login');
  }

  return (
    <main className="max-w-2xl mx-auto p-4">
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold">My Farms</h1>
        <button onClick={logout} className="text-sm underline">Logout</button>
      </div>

      {error && <p className="text-red-600 text-sm mb-3">{error}</p>}

      <form onSubmit={addFarm} className="space-y-2 border rounded p-3 mb-6 bg-white">
        <h2 className="font-semibold">Register a farm</h2>
        <input name="name" placeholder="Farm name" required className={input} />
        <input name="state" placeholder="State (e.g. Osun)" required className={input} />
        <input name="sizeHectares" type="number" step="0.01" placeholder="Size (hectares)" required className={input} />
        <select name="farmType" className={input} defaultValue="CROP">
          <option value="CROP">Crop</option>
          <option value="LIVESTOCK">Livestock</option>
          <option value="MIXED">Mixed</option>
          <option value="FISH">Fish</option>
        </select>
        <select name="ownership" className={input} defaultValue="OWNED">
          <option value="OWNED">Owned</option>
          <option value="LEASED">Leased</option>
          <option value="FAMILY">Family land</option>
          <option value="COMMUNAL">Communal</option>
        </select>
        <button className="bg-green-700 text-white px-4 py-2 rounded">Save farm</button>
      </form>

      {farms.length === 0 && <p>No farms yet.</p>}
            {farms.map((farm) => (
        <Link
          key={farm.id}
          href={`/farms/${farm.id}`}
          className="block border rounded p-3 mb-2 bg-white hover:bg-green-50"
        >
          <p className="font-semibold">{farm.name}</p>
          <p className="text-sm">
            {farm.state} · {farm.sizeHectares} ha · {farm.farmType} · {farm._count?.plots ?? 0} plots
          </p>
        </Link>
      ))}
    </main>
  );
}
