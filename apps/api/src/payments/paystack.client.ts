import { BadGatewayException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

// Thrown for any failure talking to Paystack.
//   NETWORK = we do not know whether Paystack received the request (timeout, dropped connection, server error)
//   API     = Paystack received it and said no
// Still a 502 to the browser, as before.
export class PaystackError extends BadGatewayException {
  constructor(
    message: string,
    readonly kind: 'NETWORK' | 'API',
    readonly detail?: string,
  ) {
    super(message);
  }
}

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
  amount: number; // kobo
  currency: string;
  gatewayResponse?: string;
}

export interface BankInfo {
  name: string;
  code: string;
}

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

// The only file that talks to Paystack. Tests replace it with a fake.
@Injectable()
export class PaystackClient {
  private readonly logger = new Logger(PaystackClient.name);
  private readonly baseUrl = 'https://api.paystack.co';

  constructor(private config: ConfigService) {}

  private async request<T>(
    path: string,
    init: { method: 'GET' | 'POST'; body?: unknown },
  ): Promise<{ data: T; meta?: { next?: string } }> {
    const secret = this.config.get<string>('PAYSTACK_SECRET_KEY');
    if (!secret) throw new ServiceUnavailableException('Payments are not set up yet.');

    let res: Awaited<ReturnType<typeof fetch>>;
    try {
      res = await fetch(`${this.baseUrl}${path}`, {
        method: init.method,
        headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      this.logger.error(`Could not reach Paystack: ${(err as Error).message}`);
      throw new PaystackError('Could not reach the payment provider. Please try again.', 'NETWORK', (err as Error).message);
    }

    const json = (await res.json().catch(() => null)) as {
      status?: boolean;
      message?: string;
      data?: T;
      meta?: { next?: string };
    } | null;

    if (!res.ok || !json?.status || json.data == null) {
      this.logger.error(`Paystack ${res.status} on ${init.method} ${path}: ${json?.message ?? 'no message'}`);
      // A server error means we cannot tell whether the request was applied.
      const kind = res.status >= 500 ? 'NETWORK' : 'API';
      throw new PaystackError('The payment provider could not process this request.', kind, json?.message);
    }
    return { data: json.data, meta: json.meta };
  }

  private async call<T>(path: string, init: { method: 'GET' | 'POST'; body?: unknown }): Promise<T> {
    return (await this.request<T>(path, init)).data;
  }

  // ------------------------------------------------------------ payments

  async initialize(input: InitializeInput): Promise<InitializeResult> {
    const data = await this.call<{ authorization_url: string; access_code: string; reference: string }>(
      '/transaction/initialize',
      {
        method: 'POST',
        body: {
          email: input.email,
          amount: input.amountKobo,
          currency: 'NGN',
          reference: input.reference,
          callback_url: input.callbackUrl,
          metadata: input.metadata,
        },
      },
    );
    return { authorizationUrl: data.authorization_url, accessCode: data.access_code, reference: data.reference };
  }

  async verify(reference: string): Promise<VerifyResult> {
    const data = await this.call<{
      reference: string;
      status: string;
      amount: number;
      currency: string;
      gateway_response?: string;
    }>(`/transaction/verify/${encodeURIComponent(reference)}`, { method: 'GET' });

    return {
      reference: data.reference,
      status: data.status,
      amount: data.amount,
      currency: data.currency,
      gatewayResponse: data.gateway_response,
    };
  }

  // ------------------------------------------------------------- payouts

  async listBanks(): Promise<BankInfo[]> {
    const banks: BankInfo[] = [];
    let next: string | undefined;

    for (let page = 0; page < 10; page++) {
      const query = new URLSearchParams({ country: 'nigeria', currency: 'NGN', use_cursor: 'true', perPage: '100' });
      if (next) query.set('next', next);

      const { data, meta } = await this.request<{ name: string; code: string; type?: string; active?: boolean }[]>(
        `/bank?${query}`,
        { method: 'GET' },
      );

      for (const bank of data) {
        if (bank.active === false) continue;
        if (bank.type && bank.type !== 'nuban') continue;
        banks.push({ name: bank.name, code: bank.code });
      }

      next = meta?.next;
      if (!next) break;
    }
    return banks;
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<{ accountName: string; accountNumber: string }> {
    const query = new URLSearchParams({ account_number: accountNumber, bank_code: bankCode });
    const data = await this.call<{ account_name: string; account_number: string }>(`/bank/resolve?${query}`, {
      method: 'GET',
    });
    return { accountName: data.account_name, accountNumber: data.account_number };
  }

  async createRecipient(input: { name: string; accountNumber: string; bankCode: string }): Promise<{ recipientCode: string }> {
    const data = await this.call<{ recipient_code: string }>('/transferrecipient', {
      method: 'POST',
      body: {
        type: 'nuban',
        name: input.name,
        account_number: input.accountNumber,
        bank_code: input.bankCode,
        currency: 'NGN',
      },
    });
    return { recipientCode: data.recipient_code };
  }

  async initiateTransfer(input: TransferInput): Promise<TransferResult> {
    const data = await this.call<{ transfer_code: string; status: string; reference: string }>('/transfer', {
      method: 'POST',
      body: {
        source: 'balance',
        amount: input.amountKobo,
        recipient: input.recipientCode,
        reference: input.reference,
        reason: input.reason,
      },
    });
    return { transferCode: data.transfer_code, status: data.status, reference: data.reference };
  }

  async verifyTransfer(reference: string): Promise<TransferVerifyResult> {
    const data = await this.call<{ reference: string; status: string; amount: number; transfer_code?: string }>(
      `/transfer/verify/${encodeURIComponent(reference)}`,
      { method: 'GET' },
    );
    return { reference: data.reference, status: data.status, amount: data.amount, transferCode: data.transfer_code };
  }
}