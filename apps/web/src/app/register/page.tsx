'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';

const ROLES = [
  ['FARMER', 'Farmer'],
  ['BUYER', 'Agricultural Buyer'],
  ['SUPPLIER', 'Input Supplier'],
  ['PROCESSOR', 'Food Processor'],
  ['MACHINERY_PROVIDER', 'Machinery Provider'],
  ['LOGISTICS_PROVIDER', 'Logistics Provider'],
  ['EXPERT', 'Agricultural Expert'],
];

const input = 'w-full border rounded px-3 py-2';

export default function RegisterPage() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [roles, setRoles] = useState<string[]>(['FARMER']);

  function toggle(code: string) {
    setRoles((r) => (r.includes(code) ? r.filter((x) => x !== code) : [...r, code]));
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      const res = await api<{ accessToken: string }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          firstName: f.get('firstName'),
          lastName: f.get('lastName'),
          email: f.get('email') || undefined,
          phone: f.get('phone') || undefined,
          password: f.get('password'),
          roles,
        }),
      });
      localStorage.setItem('token', res.accessToken);
      router.push('/dashboard');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <main className="max-w-md mx-auto p-4">
      <h1 className="text-2xl font-bold mb-4">Create your account</h1>
      <form onSubmit={onSubmit} className="space-y-3">
        <input name="firstName" placeholder="First name" required className={input} />
        <input name="lastName" placeholder="Last name" required className={input} />
        <input name="email" type="email" placeholder="Email" className={input} />
        <input name="phone" placeholder="Phone number" className={input} />
        <input name="password" type="password" placeholder="Password (min 8)" required className={input} />
        <fieldset>
          <legend className="font-medium mb-1">I am a... (select all that apply)</legend>
          {ROLES.map(([code, label]) => (
            <label key={code} className="block">
              <input type="checkbox" checked={roles.includes(code)} onChange={() => toggle(code)} /> {label}
            </label>
          ))}
        </fieldset>
        {error && <p className="text-red-600 text-sm">{error}</p>}
        <button className="w-full bg-green-700 text-white py-2 rounded">Register</button>
      </form>
      <p className="mt-3 text-sm">
        Have an account? <Link href="/login" className="underline">Login</Link>
      </p>
    </main>
  );
}
