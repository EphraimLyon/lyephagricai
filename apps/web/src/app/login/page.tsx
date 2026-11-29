'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

const input = 'w-full border rounded px-3 py-2';

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState('');

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const res = await api<{ accessToken: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: f.get('identifier'), password: f.get('password') }),
      });
      localStorage.setItem('token', res.accessToken);
      router.push('/dashboard');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="max-w-md mx-auto p-4">
      <h1 className="text-2xl font-bold mb-4">Login</h1>
      <form onSubmit={onSubmit} className="space-y-3">
        <input name="identifier" placeholder="Email or phone" required className={input} />
        <input name="password" type="password" placeholder="Password" required className={input} />
        {error && <p className="text-red-600 text-sm">{error}</p>}
        <button className="w-full bg-green-700 text-white py-2 rounded">Login</button>
      </form>
      <p className="mt-3 text-sm">
        New here? <Link href="/register" className="underline">Create an account</Link>
      </p>
    </main>
  );
}
