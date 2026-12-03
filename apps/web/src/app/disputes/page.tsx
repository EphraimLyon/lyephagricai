
'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

import { api } from '@/lib/api';
import {
  Alert,
  AppShell,
  Badge,
  Button,
  EmptyState,
  Field,
  SectionTitle,
  Spinner,
  inputCls,
  fmtDate,
  titleCase,
} from '@/components/ui';

type DisputeReason =
  | 'ITEM_NOT_RECEIVED'
  | 'WRONG_ITEM'
  | 'DAMAGED_ITEM'
  | 'QUANTITY_MISMATCH'
  | 'QUALITY_ISSUE'
  | 'SELLER_MISREPRESENTATION'
  | 'OTHER';

type DisputeResolution =
  | 'REFUND_BUYER'
  | 'RELEASE_SELLER_PAYOUT'
  | 'PARTIAL_REFUND'
  | 'NO_REFUND';

type Person = {
  firstName: string;
  lastName: string;
  email?: string | null;
};

type Dispute = {
  id: string;
  requestId: string;
  buyerId: string;
  sellerId: string;
  reason: DisputeReason;
  description: string;
  evidenceUrls: string[];
  status: string;
  sellerResponse?: string | null;
  sellerRespondedAt?: string | null;
  resolution?: DisputeResolution | null;
  resolutionNote?: string | null;
  resolutionAmount?: string | null;
  payoutHold: boolean;
  resolvedAt?: string | null;
  createdAt: string;
  buyer?: Person;
  seller?: Person;
  request?: {
    totalAmount: string;
    paidAt?: string | null;
    deliveredAt?: string | null;
    listing: {
      cropName: string;
      unit: string;
    };
    payout?: {
      status: string;
      amount: string;
      paidAt?: string | null;
      releaseAt?: string | null;
    } | null;
  };
  recoveryLimited?: boolean;
};

type StoredUser = {
  id?: string;
  roles?: string[];
  role?: string;
};

const reasons: { value: DisputeReason; label: string }[] = [
  { value: 'ITEM_NOT_RECEIVED', label: 'I did not receive my order' },
  { value: 'WRONG_ITEM', label: 'Wrong item delivered' },
  { value: 'DAMAGED_ITEM', label: 'Goods arrived damaged' },
  { value: 'QUANTITY_MISMATCH', label: 'Quantity does not match my order' },
  { value: 'QUALITY_ISSUE', label: 'Poor product quality' },
  { value: 'SELLER_MISREPRESENTATION', label: 'Product was misrepresented' },
  { value: 'OTHER', label: 'Other issue' },
];

const resolutions: { value: DisputeResolution; label: string }[] = [
  { value: 'REFUND_BUYER', label: 'Refund buyer' },
  { value: 'PARTIAL_REFUND', label: 'Partial refund' },
  { value: 'RELEASE_SELLER_PAYOUT', label: 'Release seller payout' },
  { value: 'NO_REFUND', label: 'No refund' },
];

function statusTone(status: string) {
  if (status === 'RESOLVED' || status === 'CLOSED') return 'GROWING';
  if (status === 'UNDER_REVIEW') return 'PLANNED';
  if (status === 'AWAITING_SELLER') return 'HARVESTED';
  return 'FAILED';
}

function PersonName({ person }: { person?: Person }) {
  if (!person) return <>—</>;
  return <>{person.firstName} {person.lastName}</>;
}

function getStoredRoles(): string[] {
  const storedUser = localStorage.getItem('user');

  if (!storedUser) return [];

  try {
    const user = JSON.parse(storedUser) as StoredUser;

    if (Array.isArray(user.roles)) {
      return user.roles
        .map((role) =>
          typeof role === 'string'
            ? role
            : String(role),
        );
    }

    if (user.role) {
      return [user.role];
    }

    return [];
  } catch {
    return [];
  }
}

export default function DisputesPage() {
  const router = useRouter();

  const [roles, setRoles] = useState<string[] | null>(null);
  const [items, setItems] = useState<Dispute[]>([]);
  const [loading, setLoading] = useState(true);
  const [checkingAccess, setCheckingAccess] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [requestId, setRequestId] = useState('');
  const [reason, setReason] = useState<DisputeReason>('ITEM_NOT_RECEIVED');
  const [description, setDescription] = useState('');
  const [evidence, setEvidence] = useState('');
  const [creating, setCreating] = useState(false);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sellerResponses, setSellerResponses] = useState<Record<string, string>>({});
  const [respondingId, setRespondingId] = useState<string | null>(null);

  const [resolutionValues, setResolutionValues] = useState<
    Record<string, { resolution: DisputeResolution; note: string; amount: string }>
  >({});
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const isAdmin = !!roles?.includes('ADMIN');
  const isSeller = !!roles?.includes('FARMER');
  const isBuyer = !!roles?.includes('BUYER') || !!roles?.includes('PROCESSOR');

  const load = useCallback(async (currentRoles: string[]) => {
    setLoading(true);
    setError('');

    try {
      let result: Dispute[] = [];

      if (currentRoles.includes('ADMIN')) {
        result = await api<Dispute[]>('/disputes/admin');
      } else if (currentRoles.includes('FARMER')) {
        result = await api<Dispute[]>('/disputes/seller');
      } else if (
        currentRoles.includes('BUYER') ||
        currentRoles.includes('PROCESSOR')
      ) {
        result = await api<Dispute[]>('/disputes/mine');
      }

      setItems(Array.isArray(result) ? result : []);
    } catch (err) {
      setError((err as Error).message || 'Unable to load disputes.');
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Authenticate the user and retrieve their roles.
  useEffect(() => {
    let active = true;

    async function initialize() {
      const token =
        localStorage.getItem('token') ||
        localStorage.getItem('accessToken');

      if (!token) {
        router.replace('/login');
        return;
      }

      try {
        // Read roles from the stored user object first.
        let currentRoles = getStoredRoles();

        // If roles are unavailable, ask the backend for the authenticated
        // user's profile. The backend remains the source of truth.
        if (currentRoles.length === 0) {
          const profile = await api<{
            roles?: string[];
            role?: string;
          }>('/auth/me');

          if (Array.isArray(profile.roles)) {
            currentRoles = profile.roles;
          } else if (profile.role) {
            currentRoles = [profile.role];
          }
        }

        if (!active) return;

        if (currentRoles.length === 0) {
          setError(
            'Your account roles could not be identified. Please log out and log in again.',
          );
          setRoles([]);
          setLoading(false);
          return;
        }

        setRoles(currentRoles);
        await load(currentRoles);
      } catch (err) {
        if (!active) return;

        setError(
          (err as Error).message ||
            'Unable to verify your account. Please log in again.',
        );
        setLoading(false);
      } finally {
        if (active) {
          setCheckingAccess(false);
        }
      }
    }

    initialize();

    return () => {
      active = false;
    };
  }, [router, load]);

  async function openDispute(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');

    if (!requestId.trim()) {
      setError('Enter the purchase request ID.');
      return;
    }

    if (description.trim().length < 20) {
      setError('Your description must contain at least 20 characters.');
      return;
    }

    const evidenceUrls = evidence
      .split('\n')
      .map((url) => url.trim())
      .filter(Boolean);

    if (evidenceUrls.length > 10) {
      setError('You can submit a maximum of 10 evidence links.');
      return;
    }

    if (evidenceUrls.some((url) => {
      try {
        return new URL(url).protocol !== 'https:';
      } catch {
        return true;
      }
    })) {
      setError('Every evidence link must be a valid HTTPS URL.');
      return;
    }

    setCreating(true);

    try {
      await api(
        `/disputes/requests/${encodeURIComponent(requestId.trim())}`,
        {
          method: 'POST',
          body: JSON.stringify({
            reason,
            description: description.trim(),
            evidenceUrls,
          }),
        },
      );

      setNotice('Your dispute has been submitted successfully.');
      setRequestId('');
      setDescription('');
      setEvidence('');

      await load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function submitSellerResponse(disputeId: string) {
    const response = sellerResponses[disputeId]?.trim();

    if (!response || response.length < 10) {
      setError('Your response must contain at least 10 characters.');
      return;
    }

    setError('');
    setNotice('');
    setRespondingId(disputeId);

    try {
      await api(`/disputes/${disputeId}/seller-response`, {
        method: 'PATCH',
        body: JSON.stringify({ response }),
      });

      setNotice('Your response has been submitted.');
      setSellerResponses((old) => ({ ...old, [disputeId]: '' }));
      await load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setRespondingId(null);
    }
  }

  function resolutionState(disputeId: string) {
    return resolutionValues[disputeId] ?? {
      resolution: 'RELEASE_SELLER_PAYOUT' as DisputeResolution,
      note: '',
      amount: '',
    };
  }

  function updateResolution(
    disputeId: string,
    patch: Partial<{
      resolution: DisputeResolution;
      note: string;
      amount: string;
    }>,
  ) {
    setResolutionValues((old) => ({
      ...old,
      [disputeId]: {
        ...resolutionState(disputeId),
        ...patch,
      },
    }));
  }

  async function resolveDispute(disputeId: string) {
    const value = resolutionState(disputeId);

    if (value.note.trim().length < 10) {
      setError('Please enter an explanation of at least 10 characters.');
      return;
    }

    if (
      value.resolution === 'PARTIAL_REFUND' &&
      (!Number.isFinite(Number(value.amount)) || Number(value.amount) <= 0)
    ) {
      setError('Enter a valid partial refund amount.');
      return;
    }

    setError('');
    setNotice('');
    setResolvingId(disputeId);

    try {
      await api(`/disputes/${disputeId}/resolve`, {
        method: 'PATCH',
        body: JSON.stringify({
          resolution: value.resolution,
          resolutionNote: value.note.trim(),
          ...(value.resolution === 'PARTIAL_REFUND'
            ? { resolutionAmount: Number(value.amount) }
            : {}),
        }),
      });

      setNotice(
        'The dispute decision has been recorded. Any refund must still be processed and verified separately.',
      );

      await load(roles ?? []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setResolvingId(null);
    }
  }

  if (checkingAccess || roles === null) {
    return (
      <AppShell>
        <Spinner />
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Dispute centre</h1>
          <p className="mt-1 text-gray-500">
            {isAdmin
              ? 'Review complaints and record fair dispute decisions.'
              : isSeller
                ? 'Review complaints raised against your sales and respond.'
                : 'Raise a complaint and track how it is being handled.'}
          </p>
        </div>

        <Link
          href="/marketplace/requests"
          className="rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50"
        >
          Back to orders
        </Link>
      </div>

      {error && <div className="mt-6"><Alert>{error}</Alert></div>}

      {notice && (
        <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      {isBuyer && (
        <section className="mt-8 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm">
          <h2 className="text-xl font-bold text-gray-900">Open a dispute</h2>
          <p className="mt-1 text-sm text-gray-500">
            Provide the purchase request ID and explain the issue. You can still
            submit a complaint after the seller has received payment, but recovery
            of funds may be limited.
          </p>

          <form onSubmit={openDispute} className="mt-5 space-y-4">
            <Field label="Purchase request ID">
              <input
                className={inputCls}
                value={requestId}
                onChange={(e) => setRequestId(e.target.value)}
                placeholder="Paste the purchase request ID"
                required
              />
            </Field>

            <Field label="Reason for dispute">
              <select
                className={inputCls}
                value={reason}
                onChange={(e) => setReason(e.target.value as DisputeReason)}
              >
                {reasons.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Explain what happened">
              <textarea
                className={inputCls}
                rows={5}
                minLength={20}
                maxLength={5000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe the problem clearly. Include relevant dates and details."
                required
              />
              <span className="mt-1 block text-xs text-gray-400">
                Minimum 20 characters.
              </span>
            </Field>

            <Field label="Evidence links (optional, one HTTPS URL per line)">
              <textarea
                className={inputCls}
                rows={3}
                value={evidence}
                onChange={(e) => setEvidence(e.target.value)}
                placeholder={'https://example.com/photo-1.jpg\nhttps://example.com/receipt.pdf'}
              />
              <span className="mt-1 block text-xs text-gray-400">
                Maximum 10 links. Upload files to an approved storage service
                and paste their secure links here.
              </span>
            </Field>

            <Button type="submit" disabled={creating}>
              {creating ? 'Submitting...' : 'Submit dispute'}
            </Button>
          </form>
        </section>
      )}

      <SectionTitle
        title={
          isAdmin
            ? 'All disputes'
            : isSeller
              ? 'Disputes involving your sales'
              : 'Your disputes'
        }
      />

      {loading ? (
        <Spinner />
      ) : items.length === 0 ? (
        <EmptyState
          emoji="⚖️"
          title="No disputes found"
          text={
            isAdmin
              ? 'There are no disputes to review at the moment.'
              : isSeller
                ? 'No buyer has raised a dispute against your sales.'
                : 'Your submitted disputes will appear here.'
          }
        />
      ) : (
        <div className="space-y-4">
          {items.map((dispute) => {
            const expanded = expandedId === dispute.id;
            const resolution = resolutionState(dispute.id);

            const canRespond =
              isSeller &&
              (dispute.status === 'OPEN' ||
                dispute.status === 'AWAITING_SELLER');

            const canResolve =
              isAdmin &&
              dispute.status !== 'RESOLVED' &&
              dispute.status !== 'CLOSED';

            return (
              <article
                key={dispute.id}
                className="rounded-2xl border border-gray-100 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-bold text-gray-900">
                        {dispute.request?.listing.cropName ?? 'Purchase dispute'}
                      </h3>
                      <Badge tone={statusTone(dispute.status)}>
                        {titleCase(dispute.status)}
                      </Badge>
                    </div>

                    <p className="mt-1 text-sm text-gray-500">
                      {titleCase(dispute.reason)} · Submitted {fmtDate(dispute.createdAt)}
                    </p>

                    {dispute.request && (
                      <p className="mt-1 text-sm text-gray-600">
                        Order value: <strong>₦{Number(dispute.request.totalAmount).toLocaleString()}</strong>
                      </p>
                    )}

                    {isAdmin && (
                      <p className="mt-1 text-sm text-gray-500">
                        Buyer: <PersonName person={dispute.buyer} /> · Seller:{' '}
                        <PersonName person={dispute.seller} />
                      </p>
                    )}
                  </div>

                  <Button
                    variant="secondary"
                    onClick={() => setExpandedId(expanded ? null : dispute.id)}
                  >
                    {expanded ? 'Hide details' : 'View details'}
                  </Button>
                </div>

                {dispute.payoutHold && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    Payout hold recorded for this dispute.
                  </div>
                )}

                {dispute.recoveryLimited && (
                  <div className="mt-4 rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900">
                    The seller has already been paid. Recovery of the funds may be limited.
                  </div>
                )}

                {expanded && (
                  <div className="mt-5 space-y-5 border-t border-gray-100 pt-5">
                    <div>
                      <h4 className="text-sm font-semibold text-gray-900">
                        Buyer's description
                      </h4>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-600">
                        {dispute.description}
                      </p>
                    </div>

                    {dispute.evidenceUrls.length > 0 && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-900">
                          Submitted evidence
                        </h4>
                        <ul className="mt-2 space-y-2">
                          {dispute.evidenceUrls.map((url) => (
                            <li key={url}>
                              <a
                                href={url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="break-all text-sm font-medium text-emerald-700 hover:underline"
                              >
                                {url}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {dispute.sellerResponse && (
                      <div className="rounded-xl bg-gray-50 p-4">
                        <h4 className="text-sm font-semibold text-gray-900">
                          Seller's response
                        </h4>
                        <p className="mt-2 whitespace-pre-wrap text-sm text-gray-600">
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
                      <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4">
                        <h4 className="text-sm font-semibold text-emerald-900">
                          Administrative decision: {titleCase(dispute.resolution)}
                        </h4>
                        {dispute.resolutionNote && (
                          <p className="mt-2 whitespace-pre-wrap text-sm text-emerald-800">
                            {dispute.resolutionNote}
                          </p>
                        )}
                        {dispute.resolutionAmount && (
                          <p className="mt-2 text-sm font-semibold text-emerald-900">
                            Recorded amount: ₦{Number(dispute.resolutionAmount).toLocaleString()}
                          </p>
                        )}
                        <p className="mt-2 text-xs text-emerald-800">
                          Decision recorded {fmtDate(dispute.resolvedAt)}
                        </p>
                      </div>
                    )}

                    {dispute.request?.payout && (
                      <div className="rounded-xl bg-gray-50 p-4 text-sm">
                        <p className="font-semibold text-gray-900">Payout information</p>
                        <p className="mt-1 text-gray-600">
                          Status: {titleCase(dispute.request.payout.status)}
                        </p>
                        <p className="text-gray-600">
                          Amount: ₦{Number(dispute.request.payout.amount).toLocaleString()}
                        </p>
                        {dispute.request.payout.paidAt && (
                          <p className="text-gray-600">
                            Paid: {fmtDate(dispute.request.payout.paidAt)}
                          </p>
                        )}
                      </div>
                    )}

                    {canRespond && (
                      <div className="space-y-3 rounded-xl border border-gray-200 p-4">
                        <h4 className="font-semibold text-gray-900">
                          Submit your response
                        </h4>
                        <textarea
                          className={inputCls}
                          rows={4}
                          minLength={10}
                          maxLength={5000}
                          value={sellerResponses[dispute.id] ?? ''}
                          onChange={(e) =>
                            setSellerResponses((old) => ({
                              ...old,
                              [dispute.id]: e.target.value,
                            }))
                          }
                          placeholder="Explain your side of the situation and provide relevant information."
                        />
                        <Button
                          disabled={respondingId === dispute.id}
                          onClick={() => submitSellerResponse(dispute.id)}
                        >
                          {respondingId === dispute.id
                            ? 'Submitting...'
                            : 'Submit response'}
                        </Button>
                      </div>
                    )}

                    {canResolve && (
                      <div className="space-y-4 rounded-xl border border-emerald-200 p-4">
                        <h4 className="font-semibold text-gray-900">
                          Administrator resolution
                        </h4>

                        <Field label="Decision">
                          <select
                            className={inputCls}
                            value={resolution.resolution}
                            onChange={(e) =>
                              updateResolution(dispute.id, {
                                resolution: e.target.value as DisputeResolution,
                              })
                            }
                          >
                            {resolutions.map((item) => (
                              <option key={item.value} value={item.value}>
                                {item.label}
                              </option>
                            ))}
                          </select>
                        </Field>

                        {resolution.resolution === 'PARTIAL_REFUND' && (
                          <Field label="Partial refund amount (NGN)">
                            <input
                              className={inputCls}
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={resolution.amount}
                              onChange={(e) =>
                                updateResolution(dispute.id, {
                                  amount: e.target.value,
                                })
                              }
                              placeholder="Enter amount"
                            />
                          </Field>
                        )}

                        <Field label="Reason for the decision">
                          <textarea
                            className={inputCls}
                            rows={4}
                            minLength={10}
                            maxLength={5000}
                            value={resolution.note}
                            onChange={(e) =>
                              updateResolution(dispute.id, {
                                note: e.target.value,
                              })
                            }
                            placeholder="Explain the investigation findings and why this decision was reached."
                          />
                        </Field>

                        <p className="text-xs leading-5 text-gray-500">
                          Recording a refund decision does not execute a Paystack
                          refund. The actual refund must be processed and verified
                          separately.
                        </p>

                        <Button
                          disabled={resolvingId === dispute.id}
                          onClick={() => resolveDispute(dispute.id)}
                        >
                          {resolvingId === dispute.id
                            ? 'Saving decision...'
                            : 'Record decision'}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
