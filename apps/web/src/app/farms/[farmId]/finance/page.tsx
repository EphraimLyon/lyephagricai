'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import { CATEGORIES, categoryLabel, livestockEmoji, money, todayISO } from '@/lib/format';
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
  TrashIcon,
  fmtDate,
  inputCls,
} from '@/components/ui';

type TxType = 'EXPENSE' | 'INCOME';
type Tx = {
  id: string;
  type: TxType;
  category: string;
  amount: string;
  date: string;
  description?: string | null;
  cropCycle?: { id: string; cropName: string } | null;
  livestockBatch?: { id: string; name: string; type: string } | null;
};
type Breakdown = { category: string; amount: string }[];
type Summary = {
  income: string;
  expenses: string;
  profit: string;
  marginPercent: string | null;
  expensesByCategory: Breakdown;
  incomeByCategory: Breakdown;
};
type TxPage = { items: Tx[]; total: number; page: number; pages: number };
type Cycle = { id: string; cropName: string; status: string; plot: { name: string } };
type Batch = { id: string; name: string; type: string };

// A scope is '' (whole farm), 'crop:<id>' or 'batch:<id>'.
function scopeParams(scope: string, params: URLSearchParams) {
  if (scope.startsWith('crop:')) params.set('cropCycleId', scope.slice(5));
  if (scope.startsWith('batch:')) params.set('livestockBatchId', scope.slice(6));
}

function ScopeOptions({ cycles, batches, emptyLabel }: { cycles: Cycle[]; batches: Batch[]; emptyLabel: string }) {
  return (
    <>
      <option value="">{emptyLabel}</option>
      {cycles.length > 0 && (
        <optgroup label="Crops">
          {cycles.map((c) => (
            <option key={c.id} value={`crop:${c.id}`}>
              🌱 {c.cropName} · {c.plot.name}
            </option>
          ))}
        </optgroup>
      )}
      {batches.length > 0 && (
        <optgroup label="Livestock">
          {batches.map((b) => (
            <option key={b.id} value={`batch:${b.id}`}>
              {livestockEmoji[b.type] ?? '🐾'} {b.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}

export default function FinancePage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const farmId = params.id;

  const [farmName, setFarmName] = useState('');
  const [cycles, setCycles] = useState<Cycle[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [txPage, setTxPage] = useState<TxPage | null>(null);
  const [scope, setScope] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | TxType>('');
  const [pageNo, setPageNo] = useState(1);
  const [formType, setFormType] = useState<TxType>('EXPENSE');
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');

  // Farm name, crop cycles and livestock batches (loaded once)
  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }
    Promise.all([
      api<{ name: string }>(`/farms/${farmId}`),
      api<Cycle[]>(`/farms/${farmId}/crop-cycles`),
      api<Batch[]>(`/farms/${farmId}/livestock`),
    ])
      .then(([farm, c, b]) => {
        setFarmName(farm.name);
        setCycles(c);
        setBatches(b);
      })
      .catch((e: Error) => setError(e.message));
  }, [farmId, router]);

  // Summary and transactions (reload when filters change)
  const load = useCallback(async () => {
    const base = new URLSearchParams();
    scopeParams(scope, base);

    const list = new URLSearchParams(base);
    if (typeFilter) list.set('type', typeFilter);
    list.set('page', String(pageNo));
    list.set('limit', '10');

    try {
      const [s, t] = await Promise.all([
        api<Summary>(`/farms/${farmId}/finance/summary?${base}`),
        api<TxPage>(`/farms/${farmId}/transactions?${list}`),
      ]);
      setSummary(s);
      setTxPage(t);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [farmId, scope, typeFilter, pageNo]);

  useEffect(() => {
    if (localStorage.getItem('token')) load();
  }, [load]);

  async function addTransaction(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const link = String(f.get('link') ?? '');
    try {
      await api(`/farms/${farmId}/transactions`, {
        method: 'POST',
        body: JSON.stringify({
          type: formType,
          category: str(f.get('category')),
          amount: num(f.get('amount')),
          date: str(f.get('date')),
          cropCycleId: link.startsWith('crop:') ? link.slice(5) : undefined,
          livestockBatchId: link.startsWith('batch:') ? link.slice(6) : undefined,
          description: str(f.get('description')),
        }),
      });
      form.reset();
      setShowForm(false);
      if (pageNo !== 1) setPageNo(1);
      else load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function removeTransaction(id: string) {
    if (!confirm('Delete this transaction?')) return;
    try {
      await api(`/farms/${farmId}/transactions/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!summary || !txPage) {
    return <AppShell>{error ? <Alert>{error}</Alert> : <Spinner />}</AppShell>;
  }

  const profitNum = Number(summary.profit);
  const totalExpenses = Number(summary.expenses);

  return (
    <AppShell>
      <Breadcrumb
        items={[
          { label: 'My farms', href: '/dashboard' },
          { label: farmName || 'Farm', href: `/farms/${farmId}` },
          { label: 'Finance' },
        ]}
      />
      {error && <Alert>{error}</Alert>}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Finance</h1>
          <p className="mt-1 text-gray-500">Track expenses and income, and see your profit.</p>
        </div>
        <Button onClick={() => setShowForm((v) => !v)}>
          <PlusIcon /> {showForm ? 'Close' : 'Add transaction'}
        </Button>
      </div>

      {/* Filter by crop or livestock batch */}
      <div className="mt-6 max-w-xs">
        <Field label="Show figures for">
          <select
            value={scope}
            onChange={(e) => {
              setScope(e.target.value);
              setPageNo(1);
            }}
            className={inputCls}
          >
            <ScopeOptions cycles={cycles} batches={batches} emptyLabel="Whole farm" />
          </select>
        </Field>
      </div>

      {/* Summary cards */}
      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl bg-emerald-50/60 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-800/70">Income</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{money(summary.income)}</p>
        </div>
        <div className="rounded-xl bg-red-50/60 px-4 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-red-800/70">Expenses</p>
          <p className="mt-1 text-lg font-bold text-gray-900">{money(summary.expenses)}</p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-gray-100">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Profit</p>
          <p className={`mt-1 text-lg font-bold ${profitNum >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
            {money(summary.profit)}
          </p>
        </div>
        <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-gray-100">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Margin</p>
          <p className="mt-1 text-lg font-bold text-gray-900">
            {summary.marginPercent !== null ? `${summary.marginPercent}%` : '—'}
          </p>
        </div>
      </div>

      {/* Add form */}
      {showForm && (
        <Card className="mt-6">
          <div className="mb-4 flex gap-2">
            {(['EXPENSE', 'INCOME'] as TxType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFormType(t)}
                className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  formType === t
                    ? t === 'EXPENSE'
                      ? 'bg-red-600 text-white'
                      : 'bg-emerald-600 text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {t === 'EXPENSE' ? 'Expense' : 'Income'}
              </button>
            ))}
          </div>
          <form onSubmit={addTransaction} className="grid gap-4 sm:grid-cols-2">
            <Field label="Category">
              <select key={formType} name="category" className={inputCls} defaultValue={CATEGORIES[formType][0]}>
                {CATEGORIES[formType].map((c) => (
                  <option key={c} value={c}>
                    {categoryLabel(c)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Amount (₦)">
              <input name="amount" type="number" step="0.01" min="0.01" required className={inputCls} />
            </Field>
            <Field label="Date">
              <input name="date" type="date" required defaultValue={todayISO()} className={inputCls} />
            </Field>
            <Field label="Link to (optional)">
              <select name="link" className={inputCls} defaultValue="">
                <ScopeOptions cycles={cycles} batches={batches} emptyLabel="Not linked to a crop or batch" />
              </select>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Description (optional)">
                <input name="description" maxLength={255} placeholder="e.g. 10 bags NPK fertiliser" className={inputCls} />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Button>Save transaction</Button>
            </div>
          </form>
        </Card>
      )}

      {/* Where the money goes */}
      {summary.expensesByCategory.length > 0 && (
        <>
          <SectionTitle title="Where your money goes" />
          <Card>
            <div className="space-y-4">
              {summary.expensesByCategory.map((c) => {
                const pct = totalExpenses > 0 ? (Number(c.amount) / totalExpenses) * 100 : 0;
                return (
                  <div key={c.category}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span className="font-medium text-gray-700">{categoryLabel(c.category)}</span>
                      <span className="text-gray-500">
                        {money(c.amount)} · {pct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-red-100">
                      <div className="h-full rounded-full bg-red-400" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}

      {/* Transactions */}
      <SectionTitle
        title="Transactions"
        action={
          <div className="flex gap-1 rounded-xl bg-gray-100 p-1 text-sm">
            {([
              ['', 'All'],
              ['EXPENSE', 'Expenses'],
              ['INCOME', 'Income'],
            ] as const).map(([value, label]) => (
              <button
                key={label}
                onClick={() => {
                  setTypeFilter(value);
                  setPageNo(1);
                }}
                className={`rounded-lg px-3 py-1.5 font-medium transition ${
                  typeFilter === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      {txPage.items.length === 0 ? (
        <EmptyState
          emoji="💰"
          title="No transactions yet"
          text="Record your first expense or sale to start seeing your profit."
        />
      ) : (
        <div className="space-y-3">
          {txPage.items.map((t) => (
            <div
              key={t.id}
              className="flex items-center gap-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm"
            >
              <span
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-lg ${
                  t.type === 'INCOME' ? 'bg-emerald-50' : 'bg-red-50'
                }`}
              >
                {t.type === 'INCOME' ? '⬆️' : '⬇️'}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-gray-900">{categoryLabel(t.category)}</p>
                  {t.cropCycle && <Badge>🌱 {t.cropCycle.cropName}</Badge>}
                  {t.livestockBatch && (
                    <Badge>
                      {livestockEmoji[t.livestockBatch.type] ?? '🐾'} {t.livestockBatch.name}
                    </Badge>
                  )}
                </div>
                <p className="text-sm text-gray-500">
                  {fmtDate(t.date)}
                  {t.description ? ` · ${t.description}` : ''}
                </p>
              </div>
              <p className={`font-bold ${t.type === 'INCOME' ? 'text-emerald-700' : 'text-red-600'}`}>
                {t.type === 'INCOME' ? '+' : '−'}
                {money(t.amount)}
              </p>
              <button
                onClick={() => removeTransaction(t.id)}
                aria-label="Delete transaction"
                className="rounded-lg p-2 text-gray-400 transition hover:bg-red-50 hover:text-red-600"
              >
                <TrashIcon />
              </button>
            </div>
          ))}

          {txPage.pages > 1 && (
            <div className="flex items-center justify-between pt-2">
              <Button variant="secondary" disabled={pageNo <= 1} onClick={() => setPageNo((p) => p - 1)}>
                Previous
              </Button>
              <span className="text-sm text-gray-500">
                Page {txPage.page} of {txPage.pages}
              </span>
              <Button variant="secondary" disabled={pageNo >= txPage.pages} onClick={() => setPageNo((p) => p + 1)}>
                Next
              </Button>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}