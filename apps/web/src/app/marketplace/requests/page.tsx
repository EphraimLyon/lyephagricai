
'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { money } from '@/lib/format';
import {
  Alert,
  AppShell,
  Badge,
  Button,
  EmptyState,
  SectionTitle,
  Spinner,
  fmtDate,
  titleCase,
} from '@/components/ui';

type Person = {
  firstName: string;
  lastName: string;
  email?: string | null;
  phone?: string | null;
};

type Base = {
  id: string;
  quantity: string;
  unitPrice: string;
  totalAmount: string;
  message?: string | null;
  status: string;
  paidAt?: string | null;
  deliveredAt?: string | null;
  createdAt: string;
};

type Incoming = Base & {
  listing: {
    id: string;
    cropName: string;
    unit: string;
    availableQuantity: string;
    farmId?: string | null;
  };
  buyer: Person;
};

type Mine = Base & {
  listing: {
    id: string;
    cropName: string;
    unit: string;
    state: string;
    seller: Person;
  };
};

type Dispute = {
  id: string;
  requestId: string;
  buyerId: string;
  sellerId: string;
  reason: string;
  description: string;
  evidenceUrls: string[];
  status: string;
  sellerResponse?: string | null;
  sellerRespondedAt?: string | null;
  resolution?: string | null;
  resolutionNote?: string | null;
  resolutionAmount?: string | number | null;
  payoutHold: boolean;
  resolvedAt?: string | null;
  createdAt: string;
  request?: {
    totalAmount?: string;
    payout?: {
      status: string;
      paidAt?: string | null;
    } | null;
    listing?: {
      cropName?: string;
      unit?: string;
    };
  };
  buyer?: Person;
  seller?: Person;
};

const tone: Record<string, string | undefined> = {
  PENDING: 'PLANNED',
  ACCEPTED: 'GROWING',
  DECLINED: 'FAILED',
  OPEN: 'PLANNED',
  UNDER_REVIEW: 'GROWING',
  AWAITING_SELLER: 'HARVESTED',
  RESOLVED: 'GROWING',
  CLOSED: 'FAILED',
};

const disputeReasons = [
  { value: 'ITEM_NOT_RECEIVED', label: 'I did not receive my order' },
  { value: 'WRONG_ITEM', label: 'I received the wrong item' },
  { value: 'DAMAGED_ITEM', label: 'The item was damaged' },
  { value: 'QUANTITY_MISMATCH', label: 'The quantity was incorrect' },
  { value: 'QUALITY_ISSUE', label: 'The product quality was poor' },
  { value: 'SELLER_MISREPRESENTATION', label: 'The product was not as described' },
  { value: 'OTHER', label: 'Other issue' },
];

function Contact({ p }: { p: Person }) {
  if (!p.email && !p.phone) return null;

  return (
    <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
      Contact {p.firstName} {p.lastName}
      {p.email ? ` · ${p.email}` : ''}
      {p.phone ? ` · ${p.phone}` : ''}
    </div>
  );
}

function DisputeStatus({ status }: { status: string }) {
  return (
    <Badge tone={tone[status]}>
      {titleCase(status)}
    </Badge>
  );
}

function DisputeInformation({ dispute }: { dispute: Dispute }) {
  return (
    <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-gray-900">Dispute details</p>
        <DisputeStatus status={dispute.status} />
      </div>

      <p className="mt-2 text-sm text-gray-700">
        <strong>Reason:</strong>{' '}
        {titleCase(dispute.reason)}
      </p>

      <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">
        {dispute.description}
      </p>

      {dispute.evidenceUrls.length > 0 && (
        <div className="mt-3">
          <p className="text-sm font-semibold text-gray-700">Evidence</p>
          <ul className="mt-1 space-y-1">
            {dispute.evidenceUrls.map((url, index) => (
              <li key={`${url}-${index}`}>
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all text-sm text-emerald-700 underline"
                >
                  View evidence {index + 1}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {dispute.sellerResponse && (
        <div className="mt-3 rounded-lg bg-white p-3">
          <p className="text-sm font-semibold text-gray-800">
            Seller response
          </p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-gray-600">
            {dispute.sellerResponse}
          </p>
          {dispute.sellerRespondedAt && (
            <p className="mt-2 text-xs text-gray-400">
              Responded {fmtDate(dispute.sellerRespondedAt)}
            </p>
          )}
        </div>
      )}

      {dispute.resolution && (
        <div className="mt-3 rounded-lg border border-emerald-200 bg-white p-3">
          <p className="text-sm font-semibold text-emerald-800">
            Administrative decision: {titleCase(dispute.resolution)}
          </p>
          {dispute.resolutionNote && (
            <p className="mt-1 whitespace-pre-wrap text-sm text-gray-600">
              {dispute.resolutionNote}
            </p>
          )}
          {dispute.resolutionAmount != null && (
            <p className="mt-2 text-sm font-semibold text-gray-800">
              Recorded amount: {money(dispute.resolutionAmount)}
            </p>
          )}
        </div>
      )}

      {dispute.payoutHold && (
        <p className="mt-3 text-xs font-medium text-amber-800">
          The seller payout is currently marked as held.
        </p>
      )}

      {dispute.request?.payout?.status === 'PAID' && (
        <p className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">
          The seller has already been paid. The complaint can still be
          investigated, but recovery of the funds may be limited.
        </p>
      )}

      <p className="mt-3 text-xs text-gray-400">
        Opened {fmtDate(dispute.createdAt)}
        {dispute.resolvedAt
          ? ` · Resolved ${fmtDate(dispute.resolvedAt)}`
          : ''}
      </p>
    </div>
  );
}

export default function RequestsPage() {
  const router = useRouter();

  const [roles, setRoles] = useState<string[] | null>(null);
  const [incoming, setIncoming] = useState<Incoming[]>([]);
  const [mine, setMine] = useState<Mine[]>([]);
  const [buyerDisputes, setBuyerDisputes] = useState<Dispute[]>([]);
  const [sellerDisputes, setSellerDisputes] = useState<Dispute[]>([]);

  const [recordIncome, setRecordIncome] = useState<Record<string, boolean>>({});
  const [payingId, setPayingId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const [openingDisputeId, setOpeningDisputeId] = useState<string | null>(null);
  const [submittingDisputeId, setSubmittingDisputeId] = useState<string | null>(null);
  const [sellerResponseId, setSellerResponseId] = useState<string | null>(null);
  const [submittingResponseId, setSubmittingResponseId] = useState<string | null>(null);

  const [disputeForms, setDisputeForms] = useState<
    Record<string, {
      reason: string;
      description: string;
      evidence: string;
    }>
  >({});

  const [sellerResponses, setSellerResponses] = useState<Record<string, string>>({});

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (userRoles: string[]) => {
    const seller = userRoles.includes('FARMER');
    const buyer = userRoles.includes('BUYER') || userRoles.includes('PROCESSOR');

    const results = await Promise.allSettled([
      seller
        ? api<Incoming[]>('/marketplace/incoming-requests')
        : Promise.resolve([] as Incoming[]),

      buyer
        ? api<Mine[]>('/marketplace/my-requests')
        : Promise.resolve([] as Mine[]),

      buyer
        ? api<Dispute[]>('/disputes/mine')
        : Promise.resolve([] as Dispute[]),

      seller
        ? api<Dispute[]>('/disputes/seller')
        : Promise.resolve([] as Dispute[]),
    ]);

    const [inc, my, buyerCases, sellerCases] = results;

    if (inc.status === 'fulfilled') setIncoming(inc.value);
    if (my.status === 'fulfilled') setMine(my.value);
    if (buyerCases.status === 'fulfilled') setBuyerDisputes(buyerCases.value);
    if (sellerCases.status === 'fulfilled') setSellerDisputes(sellerCases.value);

    const failed = results.find((result) => result.status === 'rejected');

    if (failed?.status === 'rejected') {
      setError((failed.reason as Error).message);
    } else {
      setError('');
    }
  }, []);

  useEffect(() => {
    if (!localStorage.getItem('token')) {
      router.push('/login');
      return;
    }

    let userRoles: string[] = [];

    try {
      const user = JSON.parse(localStorage.getItem('user') ?? 'null');
      if (Array.isArray(user?.roles)) userRoles = user.roles;
    } catch {
      userRoles = [];
    }

    setRoles(userRoles);
    load(userRoles);
  }, [load, router]);

  async function act(path: string, body?: object) {
    setNotice('');
    setError('');
    setActingId(path);

    try {
      const res = await api<{ incomeRecorded?: boolean }>(
        `/marketplace/requests/${path}`,
        {
          method: 'PATCH',
          ...(body ? { body: JSON.stringify(body) } : {}),
        },
      );

      if (res?.incomeRecorded) {
        setNotice(
          'Request accepted. The sale was recorded as income in Finance.',
        );
      }

      await load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setActingId(null);
    }
  }

  function accept(request: Incoming) {
    const record =
      !!request.listing.farmId &&
      recordIncome[request.id] !== false;

    act(`${request.id}/accept`, { recordIncome: record });
  }

  async function pay(id: string) {
    setError('');
    setNotice('');
    setPayingId(id);

    try {
      const res = await api<{ authorizationUrl: string }>(
        `/payments/requests/${id}/start`,
        { method: 'POST' },
      );

      window.location.href = res.authorizationUrl;
    } catch (err) {
      setError((err as Error).message);
      setPayingId(null);
    }
  }

  async function confirmDelivery(id: string) {
    if (
      !confirm(
        'Only confirm if you have received your order. This starts the seller payout process.',
      )
    ) {
      return;
    }

    setError('');
    setNotice('');
    setConfirmingId(id);

    try {
      await api(`/payouts/confirm-delivery/${id}`, {
        method: 'POST',
      });

      setNotice(
        'Delivery confirmation received. Your order is now marked as delivered.',
      );

      await load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setConfirmingId(null);
    }
  }

  function updateDisputeForm(
    requestId: string,
    field: 'reason' | 'description' | 'evidence',
    value: string,
  ) {
    setDisputeForms((current) => ({
      ...current,
      [requestId]: {
        reason: current[requestId]?.reason ?? 'OTHER',
        description: current[requestId]?.description ?? '',
        evidence: current[requestId]?.evidence ?? '',
        [field]: value,
      },
    }));
  }

  async function submitDispute(requestId: string) {
    const form = disputeForms[requestId];

    if (!form?.reason || form.description.trim().length < 20) {
      setError('Select a reason and enter at least 20 characters describing the problem.');
      return;
    }

    const evidenceUrls = form.evidence
      .split(/\r?\n|,/)
      .map((url) => url.trim())
      .filter(Boolean);

    for (const url of evidenceUrls) {
      try {
        const parsed = new URL(url);
        if (parsed.protocol !== 'https:') {
          throw new Error();
        }
      } catch {
        setError('Evidence links must be valid HTTPS URLs.');
        return;
      }
    }

    setError('');
    setNotice('');
    setSubmittingDisputeId(requestId);

    try {
      await api(`/disputes/requests/${requestId}`, {
        method: 'POST',
        body: JSON.stringify({
          reason: form.reason,
          description: form.description.trim(),
          evidenceUrls,
        }),
      });

      setNotice('Your dispute has been submitted successfully.');
      setOpeningDisputeId(null);

      setDisputeForms((current) => {
        const next = { ...current };
        delete next[requestId];
        return next;
      });

      await load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmittingDisputeId(null);
    }
  }

  async function submitSellerResponse(disputeId: string) {
    const response = sellerResponses[disputeId]?.trim() ?? '';

    if (response.length < 10) {
      setError('Your response must contain at least 10 characters.');
      return;
    }

    setError('');
    setNotice('');
    setSubmittingResponseId(disputeId);

    try {
      await api(`/disputes/${disputeId}/seller-response`, {
        method: 'PATCH',
        body: JSON.stringify({ response }),
      });

      setNotice('Your response has been submitted.');
      setSellerResponseId(null);

      setSellerResponses((current) => ({
        ...current,
        [disputeId]: '',
      }));

      await load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmittingResponseId(null);
    }
  }

  if (!roles) {
    return (
      <AppShell>
        <Spinner />
      </AppShell>
    );
  }

  const isSeller = roles.includes('FARMER');
  const isBuyer =
    roles.includes('BUYER') || roles.includes('PROCESSOR');

  const buyerDisputeByRequest = new Map(
    buyerDisputes.map((dispute) => [dispute.requestId, dispute]),
  );

  const sellerDisputeByRequest = new Map(
    sellerDisputes.map((dispute) => [dispute.requestId, dispute]),
  );

  return (
    <AppShell>
      <h1 className="text-3xl font-bold text-gray-900">Orders</h1>

      <p className="mt-1 text-gray-500">
        Purchase requests you have sent or received, including order disputes.
      </p>

      {error && (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      )}

      {notice && (
        <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {!isSeller && !isBuyer && (
        <div className="mt-6">
          <EmptyState
            emoji="📦"
            title="No orders for your account type yet"
            text="Orders are available to farmers, buyers and food processors."
          />
        </div>
      )}

      {/* -------------------------------------------------- */}
      {/* FARMER: INCOMING PURCHASE REQUESTS                 */}
      {/* -------------------------------------------------- */}

      {isSeller && (
        <>
          <SectionTitle title="Requests for your produce" />

          {incoming.length === 0 ? (
            <EmptyState
              emoji="📭"
              title="No requests yet"
              text="When a buyer asks to buy your produce, it shows up here."
            />
          ) : (
            <div className="space-y-3">
              {incoming.map((r) => {
                const dispute = sellerDisputeByRequest.get(r.id);

                return (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-lg font-bold text-gray-900">
                            {r.listing.cropName}
                          </p>

                          <Badge tone={tone[r.status]}>
                            {titleCase(r.status)}
                          </Badge>

                          {r.status === 'ACCEPTED' &&
                            (r.paidAt ? (
                              <Badge tone="GROWING">Paid</Badge>
                            ) : (
                              <Badge tone="PLANNED">
                                Awaiting payment
                              </Badge>
                            ))}

                          {r.deliveredAt && (
                            <Badge tone="HARVESTED">Delivered</Badge>
                          )}

                          {dispute && (
                            <DisputeStatus status={dispute.status} />
                          )}
                        </div>

                        <p className="mt-1 text-sm text-gray-500">
                          {r.buyer.firstName} {r.buyer.lastName} wants{' '}
                          {Number(r.quantity)} {r.listing.unit} at{' '}
                          {money(r.unitPrice)} ={' '}
                          <strong className="text-gray-900">
                            {money(r.totalAmount)}
                          </strong>
                        </p>

                        <p className="text-xs text-gray-400">
                          {fmtDate(r.createdAt)}
                        </p>

                        {r.message && (
                          <p className="mt-2 text-sm text-gray-600">
                            “{r.message}”
                          </p>
                        )}

                        {r.paidAt && !r.deliveredAt && (
                          <p className="mt-2 text-sm text-gray-600">
                            Payment received. Deliver the order and ask the
                            buyer to confirm delivery.
                          </p>
                        )}

                        {r.deliveredAt && (
                          <p className="mt-2 text-sm">
                            <Link
                              href="/payouts"
                              className="font-semibold text-emerald-700 hover:underline"
                            >
                              See your payout →
                            </Link>
                          </p>
                        )}
                      </div>

                      {r.status === 'PENDING' && (
                        <div className="flex gap-2">
                          <Button
                            disabled={actingId === `${r.id}/accept`}
                            onClick={() => accept(r)}
                          >
                            Accept
                          </Button>

                          <Button
                            variant="danger"
                            disabled={actingId === `${r.id}/decline`}
                            onClick={() => act(`${r.id}/decline`)}
                          >
                            Decline
                          </Button>
                        </div>
                      )}
                    </div>

                    {r.status === 'PENDING' && r.listing.farmId && (
                      <label className="mt-3 flex items-center gap-2 text-sm text-gray-600">
                        <input
                          type="checkbox"
                          checked={recordIncome[r.id] !== false}
                          onChange={(e) =>
                            setRecordIncome((current) => ({
                              ...current,
                              [r.id]: e.target.checked,
                            }))
                          }
                          className="h-4 w-4 rounded border-gray-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        Record this sale as income in Finance when I accept
                      </label>
                    )}

                    <Contact p={r.buyer} />

                    {dispute && (
                      <>
                        <DisputeInformation dispute={dispute} />

                        {(
                          dispute.status === 'OPEN' ||
                          dispute.status === 'AWAITING_SELLER'
                        ) && (
                          <div className="mt-4">
                            {sellerResponseId === dispute.id ? (
                              <div className="space-y-3 rounded-xl border border-gray-200 p-4">
                                <label className="block text-sm font-semibold text-gray-800">
                                  Your response to this dispute
                                </label>

                                <textarea
                                  rows={4}
                                  value={sellerResponses[dispute.id] ?? ''}
                                  onChange={(e) =>
                                    setSellerResponses((current) => ({
                                      ...current,
                                      [dispute.id]: e.target.value,
                                    }))
                                  }
                                  placeholder="Explain your side of the situation. Include relevant details about the order and delivery..."
                                  className="w-full rounded-xl border border-gray-200 px-3 py-3 text-sm text-gray-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                                />

                                <div className="flex flex-wrap gap-2">
                                  <Button
                                    disabled={
                                      submittingResponseId === dispute.id
                                    }
                                    onClick={() =>
                                      submitSellerResponse(dispute.id)
                                    }
                                  >
                                    {submittingResponseId === dispute.id
                                      ? 'Submitting...'
                                      : 'Submit response'}
                                  </Button>

                                  <Button
                                    variant="secondary"
                                    onClick={() =>
                                      setSellerResponseId(null)
                                    }
                                  >
                                    Cancel
                                  </Button>
                                </div>
                              </div>
                            ) : (
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  setSellerResponseId(dispute.id)
                                }
                              >
                                Respond to dispute
                              </Button>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* -------------------------------------------------- */}
      {/* BUYER: PURCHASE REQUESTS                           */}
      {/* -------------------------------------------------- */}

      {isBuyer && (
        <>
          <SectionTitle title="Your requests" />

          {mine.length === 0 ? (
            <EmptyState
              emoji="🛒"
              title="No requests yet"
              text="Browse the marketplace and send a request to a farmer."
            />
          ) : (
            <div className="space-y-3">
              {mine.map((r) => {
                const dispute = buyerDisputeByRequest.get(r.id);

                return (
                  <div
                    key={r.id}
                    className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/marketplace/${r.listing.id}`}
                            className="text-lg font-bold text-gray-900 hover:text-emerald-700"
                          >
                            {r.listing.cropName}
                          </Link>

                          <Badge tone={tone[r.status]}>
                            {titleCase(r.status)}
                          </Badge>

                          {r.paidAt && (
                            <Badge tone="GROWING">Paid</Badge>
                          )}

                          {r.deliveredAt && (
                            <Badge tone="HARVESTED">Delivered</Badge>
                          )}

                          {dispute && (
                            <DisputeStatus status={dispute.status} />
                          )}
                        </div>

                        <p className="mt-1 text-sm text-gray-500">
                          {Number(r.quantity)} {r.listing.unit} at{' '}
                          {money(r.unitPrice)} ={' '}
                          <strong className="text-gray-900">
                            {money(r.totalAmount)}
                          </strong>{' '}
                          · from {r.listing.seller.firstName} in{' '}
                          {r.listing.state}
                        </p>

                        <p className="text-xs text-gray-400">
                          {fmtDate(r.createdAt)}
                        </p>

                        {r.paidAt && !r.deliveredAt && (
                          <p className="mt-2 text-sm text-gray-600">
                            When your order arrives, confirm delivery. If
                            there is a problem, you can open a dispute.
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {r.status === 'PENDING' && (
                          <Button
                            variant="secondary"
                            disabled={actingId === `${r.id}/cancel`}
                            onClick={() => act(`${r.id}/cancel`)}
                          >
                            Cancel request
                          </Button>
                        )}

                        {r.status === 'ACCEPTED' && !r.paidAt && (
                          <Button
                            disabled={payingId === r.id}
                            onClick={() => pay(r.id)}
                          >
                            {payingId === r.id
                              ? 'Opening checkout...'
                              : `Pay ${money(r.totalAmount)}`}
                          </Button>
                        )}

                        {r.paidAt && !r.deliveredAt && (
                          <Button
                            disabled={confirmingId === r.id}
                            onClick={() => confirmDelivery(r.id)}
                          >
                            {confirmingId === r.id
                              ? 'Confirming...'
                              : 'I received my order'}
                          </Button>
                        )}

                        {r.paidAt && !dispute && (
                          <Button
                            variant="danger"
                            onClick={() => {
                              setError('');
                              setOpeningDisputeId(
                                openingDisputeId === r.id ? null : r.id,
                              );
                            }}
                          >
                            {openingDisputeId === r.id
                              ? 'Close dispute form'
                              : 'Report a problem'}
                          </Button>
                        )}
                      </div>
                    </div>

                    <Contact p={r.listing.seller} />

                    {/* BUYER: OPEN DISPUTE FORM */}

                    {openingDisputeId === r.id && !dispute && (
                      <div className="mt-5 rounded-xl border border-red-100 bg-red-50/50 p-4">
                        <h3 className="font-semibold text-gray-900">
                          Report a problem with this order
                        </h3>

                        <p className="mt-1 text-sm text-gray-600">
                          Explain what went wrong. Provide accurate details
                          so the seller and LyephAgric AI administrators can
                          investigate your complaint.
                        </p>

                        <div className="mt-4 space-y-4">
                          <div>
                            <label
                              htmlFor={`reason-${r.id}`}
                              className="mb-1.5 block text-sm font-medium text-gray-700"
                            >
                              Reason for dispute
                            </label>

                            <select
                              id={`reason-${r.id}`}
                              value={
                                disputeForms[r.id]?.reason ?? 'OTHER'
                              }
                              onChange={(e) =>
                                updateDisputeForm(
                                  r.id,
                                  'reason',
                                  e.target.value,
                                )
                              }
                              className="w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                            >
                              {disputeReasons.map((reason) => (
                                <option
                                  key={reason.value}
                                  value={reason.value}
                                >
                                  {reason.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div>
                            <label
                              htmlFor={`description-${r.id}`}
                              className="mb-1.5 block text-sm font-medium text-gray-700"
                            >
                              Describe the problem
                            </label>

                            <textarea
                              id={`description-${r.id}`}
                              rows={5}
                              value={
                                disputeForms[r.id]?.description ?? ''
                              }
                              onChange={(e) =>
                                updateDisputeForm(
                                  r.id,
                                  'description',
                                  e.target.value,
                                )
                              }
                              placeholder="Describe what happened. Include details such as what you ordered, what you received, when it happened and what you expected..."
                              className="w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm text-gray-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                            />

                            <p className="mt-1 text-xs text-gray-400">
                              Minimum 20 characters.
                            </p>
                          </div>

                          <div>
                            <label
                              htmlFor={`evidence-${r.id}`}
                              className="mb-1.5 block text-sm font-medium text-gray-700"
                            >
                              Evidence links (optional)
                            </label>

                            <textarea
                              id={`evidence-${r.id}`}
                              rows={3}
                              value={
                                disputeForms[r.id]?.evidence ?? ''
                              }
                              onChange={(e) =>
                                updateDisputeForm(
                                  r.id,
                                  'evidence',
                                  e.target.value,
                                )
                              }
                              placeholder={
                                'Paste HTTPS links to photos, videos or documents. Put each link on a new line.'
                              }
                              className="w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm text-gray-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                            />

                            <p className="mt-1 text-xs text-gray-400">
                              Maximum 10 links. Direct file uploads will be
                              implemented separately.
                            </p>
                          </div>

                          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                            Submitting a complaint does not guarantee a
                            refund. If the seller has already received the
                            payout, recovery of the money may be limited.
                          </div>

                          <div className="flex flex-wrap gap-2">
                            <Button
                              disabled={
                                submittingDisputeId === r.id
                              }
                              onClick={() => submitDispute(r.id)}
                            >
                              {submittingDisputeId === r.id
                                ? 'Submitting dispute...'
                                : 'Submit dispute'}
                            </Button>

                            <Button
                              variant="secondary"
                              onClick={() =>
                                setOpeningDisputeId(null)
                              }
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* BUYER: EXISTING DISPUTE */}

                    {dispute && (
                      <DisputeInformation dispute={dispute} />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </AppShell>
  );
}
