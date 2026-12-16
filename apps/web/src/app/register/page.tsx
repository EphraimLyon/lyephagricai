'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, str } from '@/lib/api';
import { Alert, AuthLayout, Button, Field, inputCls } from '@/components/ui';

const ROLES = [
  ['FARMER', 'Farmer', '🧑‍🌾'],
  ['BUYER', 'Buyer', '🛒'],
  ['SUPPLIER', 'Input supplier', '📦'],
  ['PROCESSOR', 'Food processor', '🏭'],
  ['MACHINERY_PROVIDER', 'Machinery', '🚜'],
  ['LOGISTICS_PROVIDER', 'Logistics', '🚚'],
  ['EXPERT', 'Expert', '🎓'],
];

export default function RegisterPage() {
  const router = useRouter();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [roles, setRoles] = useState<string[]>(['FARMER']);

  function toggle(code: string) {
    setRoles((r) => (r.includes(code) ? r.filter((x) => x !== code) : [...r, code]));
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '').trim();
    setLoading(true);
    setError('');
    try {
      await api('/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          firstName: str(f.get('firstName')),
          lastName: str(f.get('lastName')),
          email,
          phone: str(f.get('phone')),
          password: str(f.get('password')),
          roles,
        }),
      });
      router.push(`/check-email?email=${encodeURIComponent(email)}`);
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Join LyephAgricAI and start managing your farm."
      footer={
        <>
          Already have an account?{' '}
          <Link href="/login" className="font-semibold text-emerald-700 hover:underline">
            Log in
          </Link>
        </>
      }
    >
      {error && <Alert>{error}</Alert>}
      <form onSubmit={onSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="First name">
            <input name="firstName" required className={inputCls} />
          </Field>
          <Field label="Last name">
            <input name="lastName" required className={inputCls} />
          </Field>
        </div>
        <Field label="Email">
          <input name="email" type="email" required placeholder="you@example.com" className={inputCls} />
        </Field>
        <Field label="Phone number (optional)">
          <input name="phone" placeholder="+234..." className={inputCls} />
        </Field>
        <Field label="Password">
          <input
            name="password"
            type="password"
            required
            minLength={8}
            placeholder="At least 8 characters"
            className={inputCls}
          />
        </Field>

        <div>
          <span className="mb-1.5 block text-sm font-medium text-gray-700">
            I am a... <span className="font-normal text-gray-400">(choose one or more)</span>
          </span>
          <div className="grid grid-cols-2 gap-2">
            {ROLES.map(([code, label, emoji]) => {
              const on = roles.includes(code);
              return (
                <button
                  key={code}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(code)}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition ${
                    on
                      ? 'border-emerald-500 bg-emerald-50 text-emerald-800 ring-2 ring-emerald-100'
                      : 'border-gray-200 bg-white text-gray-600 hover:border-emerald-300'
                  }`}
                >
                  <span className="text-lg">{emoji}</span>
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <Button disabled={loading || roles.length === 0} className="w-full">
          {loading ? 'Creating account...' : 'Create account'}
        </Button>
      </form>
    </AuthLayout>
  );
}