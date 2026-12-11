/**
 * KoraPay CI — Merchant QR Resolve & Payment Edge Function
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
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
    const body = await req.json();
    const action = String(body.action ?? "pay");

    if (action === "resolve") {
      const qrToken = String(body.qr_token ?? "").trim();
      const { data: session } = await admin
        .from("qr_payment_sessions")
        .select("qr_token, session_type, amount_xof, status, expires_at, merchants(business_name, merchant_code, category)")
        .eq("qr_token", qrToken)
        .maybeSingle();

      if (!session || session.status !== "ACTIVE") {
        throw new HttpError(404, "QR_NOT_FOUND", "Session QR invalide ou expirée");
      }
      return jsonResponse({ ok: true, session }, 200);
    }

    const idempotencyKey = assertUuid(req.headers.get("idempotency-key"), "Idempotency-Key");
    const qrToken = String(body.qr_token ?? "").trim();
    const amountXof = Number(body.amount_xof);
    const pin = String(body.pin ?? "");

    if (!qrToken) {
      throw new HttpError(400, "MISSING_QR_TOKEN", "qr_token requis");
    }
    if (!Number.isInteger(amountXof) || amountXof <= 0) {
      throw new HttpError(400, "INVALID_AMOUNT", "Montant FCFA invalide");
    }

    await verifyUserPinOrThrow(admin, auth.appUserId, pin);

    const { data, error } = await admin.rpc("rpc_execute_merchant_payment", {
      p_payer_user_id: auth.appUserId,
      p_qr_token: qrToken,
      p_amount_xof: amountXof,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw new HttpError(422, error.message, error.message);

    await admin.from("audit_logs").insert({
      actor_type: "USER",
      actor_id: auth.appUserId,
      action: "MERCHANT_QR_PAYMENT",
      resource_type: "transactions",
      resource_id: data.transaction_id,
      device_id: auth.deviceId,
      diff_json: { amount_xof: data.amount_xof },
    });

    return jsonResponse(data, 200);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected merchant QR error" }, 500);
  }
});
