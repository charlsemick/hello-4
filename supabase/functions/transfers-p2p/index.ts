/**
 * KoraPay CI — P2P Transfer Edge Function
 * Verifies JWT, Device Binding, Anti-Replay Nonce, PIN, and executes
 * atomic double-entry transfer via `rpc_execute_p2p_transfer`.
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
    const idempotencyKey = assertUuid(req.headers.get("idempotency-key"), "Idempotency-Key");

    const body = await req.json();
    const recipientPhone = String(body.recipient_phone_e164 ?? "").trim();
    const amountXof = Number(body.amount_xof);
    const pin = String(body.pin ?? "");
    const note = typeof body.note === "string" ? body.note.slice(0, 140) : null;

    if (!/^\+225\d{10}$/.test(recipientPhone)) {
      throw new HttpError(400, "INVALID_RECIPIENT_PHONE", "Numéro destinataire +225 invalide");
    }
    if (!Number.isInteger(amountXof) || amountXof <= 0) {
      throw new HttpError(400, "INVALID_AMOUNT", "Le montant doit être un entier positif en FCFA");
    }

    await verifyUserPinOrThrow(admin, auth.appUserId, pin);

    const { data, error } = await admin.rpc("rpc_execute_p2p_transfer", {
      p_initiator_user_id: auth.appUserId,
      p_recipient_phone_e164: recipientPhone,
      p_amount_xof: amountXof,
      p_idempotency_key: idempotencyKey,
      p_note: note,
    });

    if (error) {
      throw new HttpError(422, error.message, `Transfer rejected: ${error.message}`);
    }

    await admin.from("audit_logs").insert({
      actor_type: "USER",
      actor_id: auth.appUserId,
      action: "P2P_TRANSFER_EXECUTED",
      resource_type: "transactions",
      resource_id: data.transaction_id,
      device_id: auth.deviceId,
      diff_json: { amount_xof: amountXof, fee_xof: data.fee_xof },
    });

    return jsonResponse(data, 200);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected transfer error" }, 500);
  }
});
