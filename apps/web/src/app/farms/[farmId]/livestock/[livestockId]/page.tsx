'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, num, str } from '@/lib/api';
import { livestockEmoji, money, todayISO } from '@/lib/format';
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

type LRecord = {
  id: string;
  type: string;
  date: string;
  count?: number | null;
  quantity?: number | null;
  unit?: string | null;
  notes?: string | null;
};
type Batch = {
  id: string;
  name: string;
  type: string;
  breed?: string | null;
  source?: string | null;
  initialCount: number;
  acquiredDate: string;
  status: string;
  farm: { id: string; name: string };
  records: LRecord[];
  stats: { initialCount: number; current: number; mortality: number; sold: number; mortalityRate: number };
};

type FinSummary = { income: string; expenses: string; profit: string };

const RECORD_TYPES = ['FEEDING', 'VACCINATION', 'TREATMENT', 'WEIGHT', 'MORTALITY', 'SALE', 'OTHER'];
const COUNT_TYPES = ['MORTALITY', 'SALE'];

const recordStyle: Record<string, { emoji: string; bg: string }> = {
  VACCINATION: { emoji: '💉', bg: 'bg-sky-50' },
  TREATMENT: { emoji: '💊', bg: 'bg-violet-50' },
  FEEDING: { emoji: '🌾', bg: 'bg-amber-50' },
  WEIGHT: { emoji: '⚖️', bg: 'bg-emerald-50' },
  MORTALITY: { emoji: '🕊️', bg: 'bg-red-50' },
  SALE: { emoji: '💰', bg: 'bg-lime-50' },
  OTHER: { emoji: '📝', bg: 'bg-gray-100' },
};

export default function LivestockBatchPage({ params }: { params: { livestockId: string } }) {
  const router = useRouter();
  const livestockId = params.livestockId;
  const [batch, setBatch] = useState<Batch | null>(null);
  const [fin, setFin] = useState<FinSummary | null>(null);
  const [recType, setRecType] = useState('FEEDING');
  const [formKey, setFormKey] = useState(0);
  const [error, setError] = useState('');

const load = useCallback(async () => {
  if (!livestockId) {
    setError('Livestock ID is missing from the URL.');
    return;
  }

  try {
    setBatch(await api<Batch>(`/livestock/${livestockId}`));
    setError('');
  } catch (e) {
    setError((e as Error).message);
  }
}, [livestockId]);

  useEffect(() => {
    if (!localStorage.getItem('token')) router.push('/login');
    else load();
  }, [load, router]);

  useEffect(() => {
    if (!batch) return;
    api<FinSummary>(`/farms/${batch.farm.id}/finance/summary?livestockBatchId=${batch.id}`)
      .then(setFin)
      .catch(() => setFin(null));
  }, [batch?.id, batch?.farm.id]);

  async function addRecord(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const needsCount = COUNT_TYPES.includes(recType);
    try {
      await api(`/livestock/${livestockId}/records`, {
        method: 'POST',
        body: JSON.stringify({
          type: recType,
          date: str(f.get('date')),
          count: needsCount ? num(f.get('count')) : undefined,
          quantity: needsCount ? undefined : num(f.get('quantity')),
          unit: needsCount ? undefined : str(f.get('unit')),
          notes: str(f.get('notes')),
        }),
      });
      setRecType('FEEDING');
      setFormKey((k) => k + 1);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deleteRecord(recordId: string) {
    if (!confirm('Delete this record? Mortality and sales will be added back to the head count.')) return;
    try {
      await api(`/livestock/${params.livestockId}/records/${recordId}`, { method: 'DELETE' });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function changeStatus(status: string) {
    try {
      await api(`/livestock/${params.livestockId}`, { method: 'PATCH', body: JSON.stringify({ status }) });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function deleteBatch() {
    if (!batch || !confirm('Delete this batch and all its records? This cannot be undone.')) return;
    try {
      await api(`/livestock/${params.livestockId}`, { method: 'DELETE' });
      router.push(`/farms/${batch.farm.id}/livestock`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!batch) {
    return <AppShell>{error ? <Alert>{error}</Alert> : <Spinner />}</AppShell>;
  }

  const needsCount = COUNT_TYPES.includes(recType);
  const s = batch.stats;

  return (
    <AppShell>
      <Breadcrumb
        items={[
          { label: 'My farms', href: '/dashboard' },
          { label: batch.farm.name, href: `/farms/${batch.farm.id}` },
          { label: 'Livestock', href: `/farms/${batch.farm.id}/livestock` },
          { label: batch.name },
        ]}
      />
      {error && <Alert>{error}</Alert>}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-3xl">
              {livestockEmoji[batch.type] ?? '🐾'}
            </span>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{batch.name}</h1>
              <p className="mt-1 text-sm text-gray-500">
                {titleCase(batch.type)}
                {batch.breed ? ` · ${batch.breed}` : ''}
                {batch.source ? ` · from ${batch.source}` : ''}
              </p>
              <p className="text-sm text-gray-500">Acquired {fmtDate(batch.acquiredDate)}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={batch.status}
              onChange={(e) => changeStatus(e.target.value)}
              aria-label="Batch status"
              className="rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm font-medium"
            >
              <option value="ACTIVE">Active</option>
              <option value="SOLD">Sold</option>
              <option value="CLOSED">Closed</option>
            </select>
            <Button variant="danger" onClick={deleteBatch}>
              <TrashIcon /> Delete
            </Button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat label="Alive now" value={s.current} />
          <Stat label="Started with" value={s.initialCount} />
          <Stat label="Mortality" value={`${s.mortality} (${s.mortalityRate}%)`} />
          <Stat label="Sold" value={s.sold} />
        </div>
      </Card>
      {fin && (
        <>
          <SectionTitle
            title="Batch finances"
            action={
              <Link
                href={`/farms/${batch.farm.id}/finance`}
                className="text-sm font-semibold text-emerald-700 hover:underline"
              >
                Open finance →
              </Link>
            }
          />
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Income" value={<span className="text-base">{money(fin.income)}</span>} />
            <Stat label="Expenses" value={<span className="text-base">{money(fin.expenses)}</span>} />
            <Stat
              label="Profit"
              value={
                <span className={`text-base ${Number(fin.profit) >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                  {money(fin.profit)}
                </span>
              }
            />
          </div>
        </>
      )}
      <SectionTitle title="Add a record" />
      <Card>
        <form key={formKey} onSubmit={addRecord} className="grid gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select value={recType} onChange={(e) => setRecType(e.target.value)} className={inputCls}>
              {RECORD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {recordStyle[t].emoji} {titleCase(t)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date">
            <input name="date" type="date" required defaultValue={todayISO()} className={inputCls} />
          </Field>

          {needsCount ? (
            <Field label={recType === 'SALE' ? 'Number of animals sold' : 'Number of animals lost'}>
              <input
                name="count"
                type="number"
                min="1"
                max={s.current}
                step="1"
                required
                className={inputCls}
              />
            </Field>
          ) : (
            <>
              <Field label="Quantity (optional)">
                <input name="quantity" type="number" min="0" step="0.01" className={inputCls} />
              </Field>
              <Field label="Unit">
                <input name="unit" placeholder="kg, ml, doses" className={inputCls} />
              </Field>
            </>
          )}

          <div className="sm:col-span-2">
            <Field label="Notes">
              <input
                name="notes"
                maxLength={255}
                placeholder={
                  recType === 'VACCINATION'
                    ? 'e.g. Newcastle disease vaccine'
                    : recType === 'MORTALITY'
                      ? 'e.g. Heat stress'
                      : 'Optional'
                }
                className={inputCls}
              />
            </Field>
          </div>

          {recType === 'SALE' && (
            <p className="text-sm text-gray-500 sm:col-span-2">
              Remember to also record the money received under{' '}
              <Link href={`/farms/${batch.farm.id}/finance`} className="font-semibold text-emerald-700 hover:underline">
                Finance
              </Link>{' '}
              as livestock sales.
            </p>
          )}

          <div className="sm:col-span-2">
            <Button>Save record</Button>
          </div>
        </form>
      </Card>

      <SectionTitle title="Activity timeline" />
      {batch.records.length === 0 ? (
        <EmptyState
          emoji="📋"
          title="No records yet"
          text="Log feeding, vaccinations, treatments, weights, losses and sales for this batch."
        />
      ) : (
        <div className="space-y-3">
          {batch.records.map((r) => {
            const style = recordStyle[r.type] ?? recordStyle.OTHER;
            return (
              <div key={r.id} className="flex items-start gap-4 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-xl ${style.bg}`}>
                  {style.emoji}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-gray-900">{titleCase(r.type)}</p>
                      {r.count != null && <Badge tone={r.type === 'MORTALITY' ? 'FAILED' : 'HARVESTED'}>{r.count} animals</Badge>}
                    </div>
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