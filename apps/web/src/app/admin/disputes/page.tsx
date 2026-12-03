
'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { AppShell } from '@/components/ui';

type DisputeStatus =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'AWAITING_SELLER'
  | 'RESOLVED'
  | 'CLOSED';

type DisputeResolution =
  | 'REFUND_BUYER'
  | 'RELEASE_SELLER_PAYOUT'
  | 'PARTIAL_REFUND'
  | 'NO_REFUND';

type Person = {
  id?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string | null;
};

type Dispute = {
  id: string;
  requestId: string;
  buyerId: string;
  sellerId: string;
  reason: string;
  description: string;
  evidenceUrls: string[];
  status: DisputeStatus;
  sellerResponse?: string | null;
  sellerRespondedAt?: string | null;
  resolution?: DisputeResolution | null;
  resolutionNote?: string | null;
  resolutionAmount?: string | number | null;
  payoutHold?: boolean;
  recoveryLimited?: boolean;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt?: string;

  buyer?: Person;
  seller?: Person;
  resolvedBy?: Person | null;

  request?: {
    id: string;
    quantity?: string | number;
    totalAmount?: string | number;
    status?: string;
    paidAt?: string | null;
    deliveredAt?: string | null;
    listing?: {
      cropName?: string;
      unit?: string;
    };
    payout?: {
      id?: string;
      status?: string;
      amount?: string | number;
      releaseAt?: string | null;
      paidAt?: string | null;
    } | null;
  };
};

type NormalizedDisputes = {
  items: Dispute[];
  total: number;
  totalPages: number;
};

const STATUSES: Array<'ALL' | DisputeStatus> = [
  'ALL',
  'OPEN',
  'UNDER_REVIEW',
  'AWAITING_SELLER',
  'RESOLVED',
  'CLOSED',
];

const RESOLUTIONS: {
  value: DisputeResolution;
  label: string;
}[] = [
  { value: 'REFUND_BUYER', label: 'Refund buyer' },
  { value: 'PARTIAL_REFUND', label: 'Partial refund' },
  { value: 'RELEASE_SELLER_PAYOUT', label: 'Release seller payout' },
  { value: 'NO_REFUND', label: 'No refund' },
];

function personName(person?: Person | null) {
  if (!person) return 'Unknown user';

  const name = `${person.firstName ?? ''} ${person.lastName ?? ''}`.trim();

  return name || person.email || 'Unknown user';
}

function formatDate(value?: string | null) {
  if (!value) return 'Not available';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return 'Not available';

  return new Intl.DateTimeFormat('en-NG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatMoney(value?: string | number | null) {
  if (value === null || value === undefined || value === '') {
    return '₦0.00';
  }

  const amount = Number(value);

  if (!Number.isFinite(amount)) return '₦0.00';

  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: 2,
  }).format(amount);
}

function titleCase(value?: string | null) {
  if (!value) return 'Unknown';

  return value
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function statusStyle(status: string) {
  switch (status) {
    case 'OPEN':
      return 'bg-red-100 text-red-700';

    case 'UNDER_REVIEW':
      return 'bg-blue-100 text-blue-700';

    case 'AWAITING_SELLER':
      return 'bg-amber-100 text-amber-800';

    case 'RESOLVED':
      return 'bg-emerald-100 text-emerald-700';

    case 'CLOSED':
      return 'bg-gray-100 text-gray-700';

    default:
      return 'bg-gray-100 text-gray-700';
  }
}

/**
 * Safely handles common API response formats:
 *
 * 1. [disputes]
 * 2. { items: [disputes], total, totalPages }
 * 3. { data: [disputes], total, meta }
 * 4. { data: { items: [disputes], meta } }
 * 5. { disputes: [disputes] }
 */
function normalizeList(response: unknown): NormalizedDisputes {
  if (Array.isArray(response)) {
    return {
      items: response as Dispute[],
      total: response.length,
      totalPages: 1,
    };
  }

  if (!response || typeof response !== 'object') {
    return {
      items: [],
      total: 0,
      totalPages: 1,
    };
  }

  let payload = response as Record<string, unknown>;

  // Support an API response wrapped in a data object.
  if (
    payload.data &&
    typeof payload.data === 'object' &&
    !Array.isArray(payload.data)
  ) {
    payload = payload.data as Record<string, unknown>;
  }

  const possibleItems =
    payload.items ??
    payload.disputes ??
    payload.data;

  const items = Array.isArray(possibleItems)
    ? (possibleItems as Dispute[])
    : [];

  const meta =
    payload.meta && typeof payload.meta === 'object'
      ? (payload.meta as Record<string, unknown>)
      : {};

  const total = Number(
    payload.total ?? meta.total ?? items.length,
  );

  const totalPages = Number(
    payload.totalPages ?? meta.totalPages ?? 1,
  );

  return {
    items,
    total: Number.isFinite(total) ? total : items.length,
    totalPages:
      Number.isFinite(totalPages) && totalPages > 0
        ? totalPages
        : 1,
  };
}

export default function AdminDisputesPage() {
  const router = useRouter();

  const requestId = useRef(0);

  const [authorized, setAuthorized] = useState(false);
  const [checkingAccess, setCheckingAccess] = useState(true);

  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [selected, setSelected] = useState<Dispute | null>(null);

  const [statusFilter, setStatusFilter] =
    useState<'ALL' | DisputeStatus>('ALL');

  const [search, setSearch] = useState('');

  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const limit = 15;

  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [resolution, setResolution] =
    useState<DisputeResolution>('REFUND_BUYER');

  const [resolutionNote, setResolutionNote] = useState('');
  const [resolutionAmount, setResolutionAmount] = useState('');

  // Check whether a user has a login session.
  // The backend remains responsible for enforcing ADMIN permissions.
  useEffect(() => {
    const token =
      localStorage.getItem('token') ||
      localStorage.getItem('accessToken');

    if (!token) {
      router.replace('/login');
      setCheckingAccess(false);
      return;
    }

    setAuthorized(true);
    setCheckingAccess(false);
  }, [router]);

  // Fetch the administrator's dispute queue.
  const loadDisputes = useCallback(async () => {
    const currentRequestId = ++requestId.current;

    setLoading(true);
    setError('');

    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(limit),
      });

      if (statusFilter !== 'ALL') {
        params.set('status', statusFilter);
      }

      const response = await api<unknown>(
        `/disputes/admin?${params.toString()}`,
      );

      const result = normalizeList(response);

      // Ignore an older response if another request has started.
      if (currentRequestId !== requestId.current) {
        return;
      }

      setDisputes(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      if (currentRequestId !== requestId.current) {
        return;
      }

      console.error('Admin disputes loading error:', err);

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load disputes.',
      );

      setDisputes([]);
      setTotal(0);
      setTotalPages(1);
    } finally {
      if (currentRequestId === requestId.current) {
        setLoading(false);
      }
    }
  }, [page, statusFilter]);

  // Fetch the queue when authorization or filters change.
  useEffect(() => {
    if (!authorized) return;

    void loadDisputes();

    return () => {
      // Prevent an outdated request from updating this page.
      requestId.current += 1;
    };
  }, [authorized, loadDisputes]);

  // Load complete information for one selected dispute.
  async function openDispute(dispute: Dispute) {
    setSelected(dispute);
    setDetailLoading(true);
    setError('');
    setNotice('');

    try {
      const detail = await api<Dispute>(
        `/disputes/${dispute.id}`,
      );

      setSelected(detail);
    } catch (err) {
      console.error('Dispute detail loading error:', err);

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load dispute details.',
      );
    } finally {
      setDetailLoading(false);
    }
  }

  // Record the administrator's decision.
  async function submitResolution() {
    if (!selected) return;

    if (!resolutionNote.trim()) {
      setError('Please provide an explanation for your decision.');
      return;
    }

    if (
      resolution === 'PARTIAL_REFUND' &&
      (!resolutionAmount || Number(resolutionAmount) <= 0)
    ) {
      setError('Enter a valid partial refund amount.');
      return;
    }

    if (
      resolution === 'PARTIAL_REFUND' &&
      Number(resolutionAmount) >
        Number(selected.request?.totalAmount ?? 0)
    ) {
      setError('The partial refund cannot exceed the purchase amount.');
      return;
    }

    const confirmed = window.confirm(
      `Are you sure you want to record "${titleCase(resolution)}" for this dispute?`,
    );

    if (!confirmed) return;

    setSaving(true);
    setError('');
    setNotice('');

    try {
      const body: {
        resolution: DisputeResolution;
        resolutionNote: string;
        resolutionAmount?: number;
      } = {
        resolution,
        resolutionNote: resolutionNote.trim(),
      };

      if (resolution === 'PARTIAL_REFUND') {
        body.resolutionAmount = Number(resolutionAmount);
      }

      const result = await api<{
        refundExecution?: string;
        message?: string;
      }>(`/disputes/${selected.id}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });

      if (
        resolution === 'REFUND_BUYER' ||
        resolution === 'PARTIAL_REFUND'
      ) {
        setNotice(
          result.refundExecution === 'NOT_PROCESSED'
            ? 'The refund decision has been recorded. The payment has NOT been refunded automatically. A separate verified refund process is still required.'
            : 'The dispute decision has been recorded. Check the payment record before communicating the outcome.',
        );
      } else {
        setNotice(
          'The dispute resolution decision has been recorded successfully.',
        );
      }

      setResolutionNote('');
      setResolutionAmount('');

      await loadDisputes();

      const refreshed = await api<Dispute>(
        `/disputes/${selected.id}`,
      );

      setSelected(refreshed);
    } catch (err) {
      console.error('Dispute resolution error:', err);

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to save the resolution.',
      );
    } finally {
      setSaving(false);
    }
  }

  // Search within the currently loaded disputes.
  const filteredDisputes = useMemo(() => {
    const term = search.trim().toLowerCase();

    if (!term) return disputes;

    return disputes.filter((dispute) => {
      const values = [
        dispute.id,
        dispute.requestId,
        dispute.reason,
        dispute.description,
        personName(dispute.buyer),
        personName(dispute.seller),
        dispute.buyer?.email,
        dispute.seller?.email,
      ];

      return values.some((value) =>
        String(value ?? '').toLowerCase().includes(term),
      );
    });
  }, [disputes, search]);

  if (checkingAccess) {
    return (
      <AppShell>
        <div className="flex min-h-[50vh] items-center justify-center">
          <p className="text-sm text-gray-500">
            Checking login...
          </p>
        </div>
      </AppShell>
    );
  }

  if (!authorized) {
    return null;
  }

  const isRefundDecision =
    resolution === 'REFUND_BUYER' ||
    resolution === 'PARTIAL_REFUND';

  return (
    <AppShell>
      <div className="space-y-6">

        {/* Page heading */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
              Administration
            </p>

            <h1 className="mt-1 text-3xl font-bold text-gray-900">
              Dispute Management
            </h1>

            <p className="mt-2 max-w-2xl text-sm text-gray-500">
              Review buyer complaints, investigate seller responses,
              monitor payout holds and record dispute decisions.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadDisputes()}
            disabled={loading}
            className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50"
          >
            {loading ? 'Refreshing...' : 'Refresh disputes'}
          </button>
        </div>

        {/* Summary cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-500">
              Disputes in current results
            </p>
            <p className="mt-2 text-3xl font-bold text-gray-900">
              {total}
            </p>
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-500">
              Open disputes on this page
            </p>
            <p className="mt-2 text-3xl font-bold text-red-600">
              {disputes.filter((d) => d.status === 'OPEN').length}
            </p>
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-500">
              Awaiting seller response
            </p>
            <p className="mt-2 text-3xl font-bold text-amber-600">
              {disputes.filter((d) => d.status === 'AWAITING_SELLER').length}
            </p>
          </div>

          <div className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
            <p className="text-sm text-gray-500">
              Under review
            </p>
            <p className="mt-2 text-3xl font-bold text-blue-600">
              {disputes.filter((d) => d.status === 'UNDER_REVIEW').length}
            </p>
          </div>
        </div>

        {/* Error and success messages */}
        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
            {error}
          </div>
        )}

        {notice && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            {notice}
          </div>
        )}

        {/* Main workspace */}
        <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.35fr)]">

          {/* Dispute queue */}
          <section className="overflow-hidden rounded-2xl border border-gray-100 bg-white shadow-sm">

            <div className="border-b border-gray-100 p-5">
              <h2 className="text-lg font-bold text-gray-900">
                Dispute queue
              </h2>

              <p className="mt-1 text-sm text-gray-500">
                Select a dispute to investigate.
              </p>

              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search ID, buyer, seller or reason..."
                className="mt-4 w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />

              <div className="mt-3">
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Filter by status
                </label>

                <select
                  value={statusFilter}
                  onChange={(event) => {
                    setPage(1);
                    setStatusFilter(
                      event.target.value as 'ALL' | DisputeStatus,
                    );
                    setSelected(null);
                  }}
                  className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-500"
                >
                  {STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status === 'ALL'
                        ? 'All statuses'
                        : titleCase(status)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Queue results */}
            <div className="max-h-[760px] overflow-y-auto">
              {loading ? (
                <div className="p-8 text-center text-sm text-gray-500">
                  Loading disputes...
                </div>
              ) : filteredDisputes.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="font-semibold text-gray-700">
                    No disputes found
                  </p>
                  <p className="mt-1 text-sm text-gray-500">
                    Try changing your search or status filter.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {filteredDisputes.map((dispute) => {
                    const active = selected?.id === dispute.id;

                    return (
                      <button
                        key={dispute.id}
                        type="button"
                        onClick={() => void openDispute(dispute)}
                        className={`block w-full p-5 text-left transition hover:bg-gray-50 ${
                          active
                            ? 'border-l-4 border-emerald-600 bg-emerald-50/50'
                            : 'border-l-4 border-transparent'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-bold text-gray-900">
                            {dispute.id.slice(0, 12)}...
                          </span>

                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusStyle(dispute.status)}`}
                          >
                            {titleCase(dispute.status)}
                          </span>
                        </div>

                        <p className="mt-2 font-semibold text-gray-800">
                          {titleCase(dispute.reason)}
                        </p>

                        <p className="mt-1 line-clamp-2 text-sm text-gray-500">
                          {dispute.description}
                        </p>

                        <div className="mt-3 flex flex-wrap justify-between gap-2 text-xs text-gray-500">
                          <span>
                            Buyer: {personName(dispute.buyer)}
                          </span>
                          <span>{formatDate(dispute.createdAt)}</span>
                        </div>

                        {dispute.recoveryLimited && (
                          <p className="mt-2 text-xs font-semibold text-red-600">
                            Recovery may be limited
                          </p>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between border-t border-gray-100 p-4">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() =>
                  setPage((current) => Math.max(1, current - 1))
                }
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Previous
              </button>

              <span className="text-xs text-gray-500">
                Page {page} of {totalPages}
              </span>

              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((current) => current + 1)}
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-gray-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </section>

          {/* Dispute details */}
          <section className="min-w-0 rounded-2xl border border-gray-100 bg-white shadow-sm">

            {!selected ? (
              <div className="flex min-h-[420px] flex-col items-center justify-center p-8 text-center">
                <div className="text-4xl">⚖️</div>

                <h2 className="mt-4 text-lg font-bold text-gray-900">
                  Select a dispute
                </h2>

                <p className="mt-2 max-w-sm text-sm text-gray-500">
                  Choose a dispute from the queue to view its evidence,
                  purchase information, payout status and resolution options.
                </p>
              </div>
            ) : detailLoading ? (
              <div className="p-10 text-center text-sm text-gray-500">
                Loading dispute details...
              </div>
            ) : (
              <div className="space-y-6 p-5 sm:p-6">

                {/* Detail heading */}
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Dispute reference
                    </p>

                    <h2 className="mt-1 break-all text-lg font-bold text-gray-900">
                      {selected.id}
                    </h2>

                    <p className="mt-1 text-xs text-gray-500">
                      Opened {formatDate(selected.createdAt)}
                    </p>
                  </div>

                  <span
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold ${statusStyle(selected.status)}`}
                  >
                    {titleCase(selected.status)}
                  </span>
                </div>

                {/* Recovery warning */}
                {(selected.recoveryLimited ||
                  selected.request?.payout?.status === 'PAID' ||
                  selected.request?.payout?.status === 'PROCESSING') && (
                  <div className="rounded-xl border border-red-200 bg-red-50 p-4">
                    <p className="font-bold text-red-800">
                      Payout recovery warning
                    </p>

                    <p className="mt-1 text-sm text-red-700">
                      The payout may already have been transferred or may
                      be processing. Recording a complaint does not
                      guarantee that funds can be recovered.
                    </p>
                  </div>
                )}

                {/* Complaint details */}
                <div>
                  <h3 className="font-bold text-gray-900">
                    Complaint details
                  </h3>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Info
                      label="Reason"
                      value={titleCase(selected.reason)}
                    />

                    <Info
                      label="Purchase reference"
                      value={selected.requestId}
                    />

                    <Info
                      label="Buyer"
                      value={personName(selected.buyer)}
                    />

                    <Info
                      label="Seller"
                      value={personName(selected.seller)}
                    />
                  </div>

                  <div className="mt-3 rounded-xl bg-gray-50 p-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Buyer's description
                    </p>

                    <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-700">
                      {selected.description}
                    </p>
                  </div>
                </div>

                {/* Evidence */}
                <div>
                  <h3 className="font-bold text-gray-900">
                    Evidence submitted
                  </h3>

                  {selected.evidenceUrls?.length ? (
                    <div className="mt-3 space-y-2">
                      {selected.evidenceUrls.map((url, index) => (
                        <a
                          key={`${url}-${index}`}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3 text-sm text-emerald-700 hover:bg-emerald-50"
                        >
                          <span className="break-all">
                            Evidence {index + 1}
                          </span>

                          <span className="shrink-0 font-semibold">
                            Open ↗
                          </span>
                        </a>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-gray-500">
                      No evidence files were attached.
                    </p>
                  )}
                </div>

                {/* Purchase and payout */}
                <div>
                  <h3 className="font-bold text-gray-900">
                    Purchase and payout
                  </h3>

                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Info
                      label="Produce"
                      value={
                        selected.request?.listing?.cropName ??
                        'Not available'
                      }
                    />

                    <Info
                      label="Quantity"
                      value={
                        selected.request?.quantity !== undefined
                          ? `${selected.request.quantity} ${selected.request?.listing?.unit ?? ''}`
                          : 'Not available'
                      }
                    />

                    <Info
                      label="Purchase amount"
                      value={formatMoney(selected.request?.totalAmount)}
                    />

                    <Info
                      label="Payment date"
                      value={formatDate(selected.request?.paidAt)}
                    />

                    <Info
                      label="Delivery date"
                      value={formatDate(selected.request?.deliveredAt)}
                    />

                    <Info
                      label="Payout status"
                      value={titleCase(
                        selected.request?.payout?.status ?? 'NOT CREATED',
                      )}
                    />

                    <Info
                      label="Payout amount"
                      value={formatMoney(selected.request?.payout?.amount)}
                    />

                    <Info
                      label="Payout release date"
                      value={formatDate(selected.request?.payout?.releaseAt)}
                    />
                  </div>

                  {selected.payoutHold && (
                    <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
                      This dispute currently has a payout hold recorded.
                    </p>
                  )}
                </div>

                {/* Seller response */}
                <div>
                  <h3 className="font-bold text-gray-900">
                    Seller response
                  </h3>

                  {selected.sellerResponse ? (
                    <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50 p-4">
                      <p className="whitespace-pre-wrap text-sm leading-6 text-blue-900">
                        {selected.sellerResponse}
                      </p>

                      <p className="mt-2 text-xs text-blue-700">
                        Submitted {formatDate(selected.sellerRespondedAt)}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2 text-sm text-gray-500">
                      The seller has not submitted a response.
                    </p>
                  )}
                </div>

                {/* Existing resolution */}
                {selected.resolution && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                    <h3 className="font-bold text-emerald-900">
                      Recorded resolution
                    </h3>

                    <p className="mt-2 text-sm text-emerald-800">
                      {titleCase(selected.resolution)}
                    </p>

                    {selected.resolutionNote && (
                      <p className="mt-2 whitespace-pre-wrap text-sm text-emerald-800">
                        {selected.resolutionNote}
                      </p>
                    )}

                    {selected.resolutionAmount !== null &&
                      selected.resolutionAmount !== undefined && (
                        <p className="mt-2 text-sm font-semibold text-emerald-900">
                          Amount: {formatMoney(selected.resolutionAmount)}
                        </p>
                      )}

                    <p className="mt-2 text-xs text-emerald-700">
                      Resolved {formatDate(selected.resolvedAt)}
                    </p>
                  </div>
                )}

                {/* Admin resolution form */}
                {!selected.resolution &&
                  selected.status !== 'CLOSED' && (
                    <div className="border-t border-gray-100 pt-6">
                      <h3 className="text-lg font-bold text-gray-900">
                        Admin decision
                      </h3>

                      <p className="mt-1 text-sm text-gray-500">
                        Review all available information before recording
                        your decision.
                      </p>

                      <div className="mt-4">
                        <label className="mb-2 block text-sm font-semibold text-gray-700">
                          Resolution
                        </label>

                        <select
                          value={resolution}
                          onChange={(event) =>
                            setResolution(
                              event.target.value as DisputeResolution,
                            )
                          }
                          className="w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm outline-none focus:border-emerald-500"
                        >
                          {RESOLUTIONS.map((option) => (
                            <option
                              key={option.value}
                              value={option.value}
                            >
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {resolution === 'PARTIAL_REFUND' && (
                        <div className="mt-4">
                          <label className="mb-2 block text-sm font-semibold text-gray-700">
                            Partial refund amount (₦)
                          </label>

                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={resolutionAmount}
                            onChange={(event) =>
                              setResolutionAmount(event.target.value)
                            }
                            placeholder="Enter refund amount"
                            className="w-full rounded-xl border border-gray-200 px-3 py-3 text-sm outline-none focus:border-emerald-500"
                          />

                          <p className="mt-1 text-xs text-gray-500">
                            Purchase amount:{' '}
                            {formatMoney(selected.request?.totalAmount)}
                          </p>
                        </div>
                      )}

                      <div className="mt-4">
                        <label className="mb-2 block text-sm font-semibold text-gray-700">
                          Decision explanation
                        </label>

                        <textarea
                          rows={5}
                          value={resolutionNote}
                          onChange={(event) =>
                            setResolutionNote(event.target.value)
                          }
                          placeholder="Explain the evidence reviewed, the reason for this decision and any relevant conditions..."
                          className="w-full resize-y rounded-xl border border-gray-200 px-3 py-3 text-sm outline-none focus:border-emerald-500"
                        />
                      </div>

                      {isRefundDecision && (
                        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
                          <p className="text-sm font-bold text-amber-900">
                            Important: refund execution
                          </p>

                          <p className="mt-1 text-sm leading-6 text-amber-800">
                            This action records the admin's refund decision.
                            It does not automatically send money back to the
                            buyer through Paystack. The actual refund must be
                            separately executed and verified before the buyer
                            is told that money has been returned.
                          </p>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => void submitResolution()}
                        disabled={saving}
                        className="mt-5 w-full rounded-xl bg-emerald-700 px-5 py-3 font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {saving
                          ? 'Saving decision...'
                          : 'Submit admin decision'}
                      </button>
                    </div>
                  )}
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}

function Info({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-gray-100 bg-gray-50 p-3">
      <p className="text-xs font-medium text-gray-500">
        {label}
      </p>

      <p className="mt-1 break-words text-sm font-semibold text-gray-900">
        {value}
      </p>
    </div>
  );
}
