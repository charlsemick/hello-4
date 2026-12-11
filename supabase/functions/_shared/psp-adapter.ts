/**
 * KoraPay CI — Authorized Payment Service Provider (PSP) Adapter
 *
 * COMPLIANCE RULE:
 * Never simulate real money transfers or external bill settlements as successful.
 * All external disbursements/billers MUST be processed through an authorized,
 * licensed WAEMU PSP/aggregator configured via environment secrets.
 */
import { HttpError } from "./security.ts";

export interface BillerLookupResult {
  billerCode: string;
  accountRef: string;
  subscriberName: string;
  amountDueXof?: number;
}

export interface ExternalPaymentDispatchRequest {
  transactionId: string;
  idempotencyKey: string;
  billerCode: string;
  accountRef: string;
  amountXof: number;
}

export interface ExternalPaymentDispatchResult {
  externalReference: string;
  status: "PENDING_EXTERNAL" | "COMPLETED" | "FAILED";
}

export interface PspAdapter {
  lookupBillerAccount(billerCode: string, accountRef: string): Promise<BillerLookupResult>;
  dispatchPayment(req: ExternalPaymentDispatchRequest): Promise<ExternalPaymentDispatchResult>;
}

class ConfiguredHttpPspAdapter implements PspAdapter {
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  async lookupBillerAccount(billerCode: string, accountRef: string): Promise<BillerLookupResult> {
    const res = await fetch(`${this.baseUrl}/v1/billers/lookup`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ biller_code: billerCode, account_ref: accountRef }),
    });
    if (!res.ok) {
      throw new HttpError(502, "PSP_LOOKUP_FAILED", "Biller lookup rejected by provider");
    }
    return await res.json();
  }

  async dispatchPayment(req: ExternalPaymentDispatchRequest): Promise<ExternalPaymentDispatchResult> {
    const res = await fetch(`${this.baseUrl}/v1/payments/dispatch`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.apiKey}`,
        "Idempotency-Key": req.idempotencyKey,
      },
      body: JSON.stringify({
        transaction_id: req.transactionId,
        biller_code: req.billerCode,
        account_ref: req.accountRef,
        amount_xof: req.amountXof,
        currency: "XOF",
      }),
    });
    if (!res.ok) {
      throw new HttpError(502, "PSP_DISPATCH_FAILED", "Payment provider rejected dispatch");
    }
    return await res.json();
  }
}

export function getAuthorizedPspAdapter(): PspAdapter {
  const baseUrl = Deno.env.get("PSP_BASE_URL")?.trim();
  const apiKey = Deno.env.get("PSP_API_KEY")?.trim();

  if (!baseUrl || !apiKey) {
    // Fail closed: do NOT simulate real-money external transactions
    throw new HttpError(
      503,
      "PSP_NOT_CONFIGURED",
      "Authorized payment provider credentials (PSP_BASE_URL, PSP_API_KEY) are not configured.",
    );
  }

  return new ConfiguredHttpPspAdapter(baseUrl, apiKey);
}
