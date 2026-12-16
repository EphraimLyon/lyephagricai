'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { api } from '@/lib/api';

/* ---------- helpers ---------- */
export const inputCls =
  'w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 shadow-sm transition focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-100';

export const fmtDate = (v?: string | null) =>
  v ? new Date(v).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';

export const titleCase = (s: string) =>
  s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

export const farmEmoji: Record<string, string> = {
  CROP: '🌾',
  LIVESTOCK: '🐄',
  MIXED: '🚜',
  FISH: '🐟',
};

/* ---------- icons ---------- */
const icon = (d: string) =>
  function Icon({ className = 'h-4 w-4' }: { className?: string }) {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={className}
        aria-hidden="true"
      >
        <path d={d} />
      </svg>
    );
  };

export const LeafIcon = icon(
  'M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12',
);
export const PlusIcon = icon('M12 5v14M5 12h14');
export const TrashIcon = icon('M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6');
export const PencilIcon = icon('M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z');
export const ArrowLeftIcon = icon('M19 12H5M12 19l-7-7 7-7');

/* ---------- brand ---------- */
export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        className={`flex h-9 w-9 items-center justify-center rounded-xl text-white ${
          light ? 'bg-white/20' : 'bg-emerald-600'
        }`}
      >
        <LeafIcon className="h-5 w-5" />
      </span>
      <span className={`text-lg font-bold tracking-tight ${light ? 'text-white' : 'text-gray-900'}`}>
        Lyeph<span className={light ? 'text-lime-200' : 'text-emerald-600'}>AgricAI</span>
      </span>
    </span>
  );
}

/* ---------- layout ---------- */

export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [roles, setRoles] = useState<string[]>([]);

  useEffect(() => {
    try {
      const user = JSON.parse(localStorage.getItem('user') ?? 'null');

      if (Array.isArray(user?.roles)) {
        setRoles(user.roles);
      }
    } catch {
      setRoles([]);
    }
  }, []);

  const isFarmer = roles.includes('FARMER');
  const isAdmin = roles.includes('ADMIN');

  const links = [
    ...(isFarmer ? [{ href: '/dashboard', label: 'My farms' }] : []),
    { href: '/marketplace', label: 'Marketplace' },
    ...(isFarmer ? [{ href: '/marketplace/my-listings', label: 'My listings' }] : []),
    ...(isFarmer ? [{ href: '/payouts', label: 'Payouts' }] : []),
    { href: '/marketplace/requests', label: 'Orders' },
    { href: '/disputes', label: 'Disputes' },

    // Only administrators can see this navigation link.
    ...(isAdmin
      ? [{ href: '/admin/disputes', label: 'Admin Disputes' }]
      : []),

    { href: '/account', label: 'Account' },
  ];

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {}

    localStorage.removeItem('token');
    localStorage.removeItem('user');
    router.push('/login');
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-20 border-b border-emerald-100 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <Link href={isFarmer ? '/dashboard' : '/marketplace'} className="shrink-0">
            <Logo />
          </Link>

          <nav className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                    className="whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-emerald-50 hover:text-emerald-800"              >
                {l.label}
              </Link>
            ))}

            <button
              onClick={logout}
                className="whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-red-50 hover:text-red-700"            >
              Log out
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8">
        {children}
      </main>
    </div>
  );
}


export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-emerald-700 via-emerald-600 to-lime-500 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-white/10" />
        <Logo light />
        <div className="relative">
          <h2 className="text-4xl font-bold leading-tight">Smarter farming starts with better records.</h2>
          <p className="mt-4 max-w-md text-emerald-50/90">
            Manage your farms, plots and crops in one place, and get ready for AI-powered insights.
          </p>
        </div>
        <p className="relative text-sm text-emerald-100/80">© LyephAgricAI</p>
      </div>

      <div className="flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          <h1 className="text-3xl font-bold text-gray-900">{title}</h1>
          <p className="mt-2 text-gray-500">{subtitle}</p>
          <div className="mt-8">{children}</div>
          <p className="mt-6 text-center text-sm text-gray-500">{footer}</p>
        </div>
      </div>
    </div>
  );
}

/* ---------- building blocks ---------- */
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-gray-100 bg-white p-5 shadow-sm ${className}`}>{children}</div>
  );
}

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';
const variants: Record<Variant, string> = {
  primary: 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 focus:ring-emerald-200',
  secondary: 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 focus:ring-gray-100',
  danger: 'border border-red-100 bg-red-50 text-red-700 hover:bg-red-100 focus:ring-red-100',
  ghost: 'text-gray-600 hover:bg-gray-100 focus:ring-gray-100',
};

export function Button({
  variant = 'primary',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-60 ${variants[variant]} ${className}`}
    />
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-gray-700">{label}</span>
      {children}
    </label>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
      {children}
    </div>
  );
}

const tones: Record<string, string> = {
  PLANNED: 'bg-sky-50 text-sky-700 ring-sky-200',
  GROWING: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  HARVESTED: 'bg-amber-50 text-amber-700 ring-amber-200',
  FAILED: 'bg-red-50 text-red-700 ring-red-200',
};

export function Badge({ tone, children }: { tone?: string; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
        tones[tone ?? ''] ?? 'bg-gray-50 text-gray-700 ring-gray-200'
      }`}
    >
      {children}
    </span>
  );
}

export function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-xl bg-emerald-50/60 px-4 py-3">
      <p className="text-xs font-medium uppercase tracking-wide text-emerald-800/70">{label}</p>
      <p className="mt-1 text-xl font-bold text-gray-900">{value}</p>
    </div>
  );
}

export function EmptyState({ emoji, title, text }: { emoji: string; title: string; text: string }) {
  return (
    <div className="rounded-2xl border-2 border-dashed border-emerald-200 bg-white/60 px-6 py-12 text-center">
      <div className="text-4xl">{emoji}</div>
      <p className="mt-3 font-semibold text-gray-900">{title}</p>
      <p className="mt-1 text-sm text-gray-500">{text}</p>
    </div>
  );
}

export function Spinner() {
  return (
    <div className="flex justify-center py-24">
      <div className="h-8 w-8 animate-spin rounded-full border-4 border-emerald-200 border-t-emerald-600" />
    </div>
  );
}

export function Breadcrumb({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav className="mb-5 flex flex-wrap items-center gap-1.5 text-sm text-gray-500">
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && <span className="text-gray-300">/</span>}
          {item.href ? (
            <Link href={item.href} className="font-medium text-emerald-700 hover:underline">
              {item.label}
            </Link>
          ) : (
            <span className="text-gray-700">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="mb-4 mt-10 flex items-center justify-between gap-3">
      <h2 className="text-xl font-bold text-gray-900">{title}</h2>
      {action}
    </div>
  );
}