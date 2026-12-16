
import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// NETWORK = we do not know whether Paystack received the request.
// API = Paystack received the request and rejected it.
export class PaystackError extends BadGatewayException {
  constructor(
    message: string,
    readonly kind: 'NETWORK' | 'API',
    readonly detail?: string,
  ) {
    super(message);
  }
}

// ------------------------------------------------------------
// PAYMENT INTERFACES
// ------------------------------------------------------------

export interface InitializeInput {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  metadata?: Record<string, unknown>;
}

export interface InitializeResult {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}

export interface VerifyResult {
  reference: string;
  status: string;
  amount: number;
  currency: string;
  gatewayResponse?: string;
}

// ------------------------------------------------------------
// BANK INTERFACES
// ------------------------------------------------------------

export interface BankInfo {
  name: string;
  code: string;
}

// ------------------------------------------------------------
// TRANSFER INTERFACES
// ------------------------------------------------------------

export interface TransferInput {
  amountKobo: number;
  recipientCode: string;
  reference: string;
  reason: string;
}

export interface TransferResult {
  transferCode: string;
  status: string;
  reference: string;
}

export interface TransferVerifyResult {
  reference: string;
  status: string;
  amount: number;
  transferCode?: string;
}

// ------------------------------------------------------------
// REFUND INTERFACES
// ------------------------------------------------------------

export interface CreateRefundInput {
  transaction: string;
  amountKobo?: number;
  currency?: string;
  customerNote?: string;
  merchantNote?: string;
  reference?: string;
}

export interface RefundResult {
  id: number;
  transaction?: unknown;
  amount: number;
  currency: string;
  status: string;
  refunded_at?: string | null;
  expected_at?: string | null;
  reference?: string;
  merchant_note?: string;
  customer_note?: string;
  deducted_amount?: number;
  fully_deducted?: boolean;
  bank_reference?: string | null;
  reason?: string | null;
}

export interface RefundListResult {
  items: RefundResult[];
}

// ------------------------------------------------------------
// PAYSTACK CLIENT
// ------------------------------------------------------------

// The only file that communicates directly with Paystack.
// Tests can replace this client with a fake.
@Injectable()
export class PaystackClient {
  private readonly logger = new Logger(PaystackClient.name);
  private readonly baseUrl = 'https://api.paystack.co';

  constructor(private config: ConfigService) {}

  // ------------------------------------------------------------
  // SHARED HTTP REQUEST
  // ------------------------------------------------------------

  private async request<T>(
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown },
  ): Promise<{ data: T; meta?: { next?: string } }> {
    const secret = this.config.get<string>('PAYSTACK_SECRET_KEY');

    if (!secret) {
      throw new ServiceUnavailableException(
        'Payments are not set up yet.',
      );
    }

    let res: Awaited<ReturnType<typeof fetch>>;

    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: init.method,
        headers: {
          Authorization: `Bearer ${secret}`,
          'Content-Type': 'application/json',
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      this.logger.error(
        `Could not reach Paystack: ${(err as Error).message}`,
      );

      throw new PaystackError(
        'Could not reach the payment provider. Please try again.',
        'NETWORK',
        (err as Error).message,
      );
    }

    const json = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: T;
      meta?: { next?: string };
    } | null;

    if (!res.ok || !json?.status || json.data == null) {
      this.logger.error(
        `Paystack ${res.status} on ${init.method} ${path}: ${
          json?.message ?? 'no message'
        }`,
      );

      // A server error means we cannot be certain whether
      // Paystack received and processed the request.
      const kind = res.status >= 500 ? 'NETWORK' : 'API';

      throw new PaystackError(
        'The payment provider could not process this request.',
        kind,
        json?.message,
      );
    }

    return {
      data: json.data,
      meta: json.meta,
    };
  }

  private async call<T>(
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown },
  ): Promise<T> {
    return (await this.request<T>(path, init)).data;
  }

  // ------------------------------------------------------------
  // PAYMENTS
  // ------------------------------------------------------------

  async initialize(
    input: InitializeInput,
  ): Promise<InitializeResult> {
    const data = await this.call<{
      authorization_url: string;
      access_code: string;
      reference: string;
    }>('/transaction/initialize', {
      method: 'POST',
      body: {
        email: input.email,
        amount: input.amountKobo,
        currency: 'NGN',
        reference: input.reference,
        callback_url: input.callbackUrl,
        metadata: input.metadata,
      },
    });

    return {
      authorizationUrl: data.authorization_url,
      accessCode: data.access_code,
      reference: data.reference,
    };
  }

  async verify(reference: string): Promise<VerifyResult> {
    const data = await this.call<{
      reference: string;
      status: string;
      amount: number;
      currency: string;
      gateway_response?: string;
    }>(
      `/transaction/verify/${encodeURIComponent(reference)}`,
      { method: 'GET' },
    );

    return {
      reference: data.reference,
      status: data.status,
      amount: data.amount,
      currency: data.currency,
      gatewayResponse: data.gateway_response,
    };
  }

  // ------------------------------------------------------------
  // REFUNDS
  // ------------------------------------------------------------

  /**
   * Initiates a full or partial refund.
   *
   * Paystack accepts the original transaction reference or ID.
   * The amount is specified in the currency's smallest unit.
   *
   * A successful API response does not necessarily mean
   * the customer's refund has been fully processed.
   */
  async createRefund(
    input: CreateRefundInput,
  ): Promise<RefundResult> {
    const body: Record<string, unknown> = {
      transaction: input.transaction,
      currency: input.currency ?? 'NGN',
    };

    if (input.amountKobo !== undefined) {
      body.amount = input.amountKobo;
    }

    if (input.customerNote) {
      body.customer_note = input.customerNote;
    }

    if (input.merchantNote) {
      body.merchant_note = input.merchantNote;
    }

    if (input.reference) {
      body.reference = input.reference;
    }

    return this.call<RefundResult>('/refund', {
      method: 'POST',
      body,
    });
  }

  /**
   * Retrieves refunds filtered by refund reference.
   *
   * Paystack returns an array of refund records.
   * We return the exact matching reference to our caller.
   */
  async listRefunds(
    reference: string,
  ): Promise<RefundListResult> {
    const query = new URLSearchParams({
      reference,
      perPage: '10',
      page: '1',
    });

    const items = await this.call<RefundResult[]>(
      `/refund?${query.toString()}`,
      { method: 'GET' },
    );

    return { items };
  }

  /**
   * Retrieves a specific refund using its Paystack refund ID.
   */
  async fetchRefund(
    refundId: number | string,
  ): Promise<RefundResult> {
    if (
      !String(refundId).trim() ||
      !Number.isInteger(Number(refundId)) ||
      Number(refundId) <= 0
    ) {
      throw new BadGatewayException(
        'A valid Paystack refund ID is required.',
      );
    }

    return this.call<RefundResult>(
      `/refund/${encodeURIComponent(String(refundId))}`,
      { method: 'GET' },
    );
  }

  // ------------------------------------------------------------
  // PAYOUTS
  // ------------------------------------------------------------

  async listBanks(): Promise<BankInfo[]> {
    const banks: BankInfo[] = [];
    let next: string | undefined;

    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({
        country: 'nigeria',
        currency: 'NGN',
        use_cursor: 'true',
        perPage: '100',
      });

      if (next) {
        query.set('next', next);
      }

      const { data, meta } = await this.request<
        {
          name: string;
          code: string;
          type?: string;
          active?: boolean;
        }[]
      >(`/bank?${query}`, { method: 'GET' });

      for (const bank of data) {
        if (bank.active === false) continue;
        if (bank.type && bank.type !== 'nuban') continue;

        banks.push({
          name: bank.name,
          code: bank.code,
        });
      }

      next = meta?.next;

      if (!next) break;
    }

    return banks;
  }

  async resolveAccount(
    accountNumber: string,
    bankCode: string,
  ): Promise<{
    accountName: string;
    accountNumber: string;
  }> {
    const query = new URLSearchParams({
      account_number: accountNumber,
      bank_code: bankCode,
    });

    const data = await this.call<{
      account_name: string;
      account_number: string;
    }>(`/bank/resolve?${query}`, {
      method: 'GET',
    });

    return {
      accountName: data.account_name,
      accountNumber: data.account_number,
    };
  }

  async createRecipient(input: {
    name: string;
    accountNumber: string;
    bankCode: string;
  }): Promise<{ recipientCode: string }> {
    const data = await this.call<{
      recipient_code: string;
    }>('/transferrecipient', {
      method: 'POST',
      body: {
        type: 'nuban',
        name: input.name,
        account_number: input.accountNumber,
        bank_code: input.bankCode,
        currency: 'NGN',
      },
    });

    return {
      recipientCode: data.recipient_code,
    };
  }

  async initiateTransfer(
    input: TransferInput,
  ): Promise<TransferResult> {
    const data = await this.call<{
      transfer_code: string;
      status: string;
      reference: string;
    }>('/transfer', {
      method: 'POST',
      body: {
        source: 'balance',
        amount: input.amountKobo,
        recipient: input.recipientCode,
        reference: input.reference,
        reason: input.reason,
      },
    });

    return {
      transferCode: data.transfer_code,
      status: data.status,
      reference: data.reference,
    };
  }

  async verifyTransfer(
    reference: string,
  ): Promise<TransferVerifyResult> {
    const data = await this.call<{
      reference: string;
      status: string;
      amount: number;
      transfer_code?: string;
    }>(
      `/transfer/verify/${encodeURIComponent(reference)}`,
      { method: 'GET' },
    );

    return {
      reference: data.reference,
      status: data.status,
      amount: data.amount,
      transferCode: data.transfer_code,
    };
  }
}
