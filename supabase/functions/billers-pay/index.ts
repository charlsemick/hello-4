/**
 * KoraPay CI — Bill Payment & Airtime Edge Function (Two-Phase Hold -> PSP -> Finalize)
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getAuthorizedPspAdapter } from "../_shared/psp-adapter.ts";
import {
  assertUuid,
  authenticateRequest,
  corsHeaders,
  createServiceClient,
  HttpError,
  jsonResponse,
  verifyUserPinOrThrow,
} from "../_shared/security.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const admin = createServiceClient();
    const auth = await authenticateRequest(req, admin, { requireAntiReplay: true });
    const idempotencyKey = assertUuid(req.headers.get("idempotency-key"), "Idempotency-Key");

    const body = await req.json();
    const billerCode = String(body.biller_code ?? "").trim();
    const accountRef = String(body.account_ref ?? "").trim();
    const amountXof = Number(body.amount_xof);
    const pin = String(body.pin ?? "");

    if (!billerCode || !accountRef) {
      throw new HttpError(400, "MISSING_BILLER_FIELDS", "Biller code and account reference required");
    }
    if (!Number.isInteger(amountXof) || amountXof <= 0) {
      throw new HttpError(400, "INVALID_AMOUNT", "Amount must be a positive integer in XOF");
    }

    const { data: biller } = await admin
      .from("biller_catalog")
      .select("code, category, min_amount_xof, max_amount_xof, is_active")
      .eq("code", billerCode)
      .single();

    if (!biller || !biller.is_active) {
      throw new HttpError(404, "BILLER_UNAVAILABLE", "Selected biller is not active");
    }
    if (amountXof < biller.min_amount_xof || amountXof > biller.max_amount_xof) {
      throw new HttpError(400, "AMOUNT_OUT_OF_RANGE", "Amount outside biller limits");
    }

    // Fail closed BEFORE holding funds if no authorized PSP is configured
    const psp = getAuthorizedPspAdapter();
    await verifyUserPinOrThrow(admin, auth.appUserId, pin);

    const txType = biller.category === "AIRTIME" ? "AIRTIME" : "BILL_PAYMENT";
    const { data: holdRes, error: holdErr } = await admin.rpc("rpc_hold_external_payment", {
      p_user_id: auth.appUserId,
      p_tx_type: txType,
      p_biller_code: billerCode,
      p_biller_account_ref: accountRef,
      p_amount_xof: amountXof,
      p_idempotency_key: idempotencyKey,
    });
    if (holdErr) throw new HttpError(422, holdErr.message, holdErr.message);

    try {
      const dispatch = await psp.dispatchPayment({
        transactionId: holdRes.transaction_id,
        idempotencyKey,
        billerCode,
        accountRef,
        amountXof,
      });

      if (dispatch.status === "COMPLETED" || dispatch.status === "FAILED") {
        const { data: finalRes } = await admin.rpc("rpc_finalize_external_payment", {
          p_transaction_id: holdRes.transaction_id,
          p_outcome: dispatch.status,
          p_external_ref: dispatch.externalReference,
        });
        return jsonResponse(finalRes, 200);
      }

      return jsonResponse({
        transaction_id: holdRes.transaction_id,
        reference_code: holdRes.reference_code,
        status: "PENDING_EXTERNAL",
        external_reference: dispatch.externalReference,
      }, 202);
    } catch (dispatchErr) {
      // Deterministic dispatch failure releases hold cleanly
      await admin.rpc("rpc_finalize_external_payment", {
        p_transaction_id: holdRes.transaction_id,
        p_outcome: "FAILED",
        p_external_ref: null,
      });
      throw dispatchErr;
    }
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected bill payment error" }, 500);
  }
});
