/**
 * KoraPay CI — Coffre (Savings Vault) Edge Function
 * Zero-fee MAIN <-> COFFRE transfers, timed lock, and early unlock cooldown.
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
    const action = String(body.action ?? "");
    const pin = String(body.pin ?? "");

    await verifyUserPinOrThrow(admin, auth.appUserId, pin);

    if (action === "transfer") {
      const idempotencyKey = assertUuid(req.headers.get("idempotency-key"), "Idempotency-Key");
      const direction = String(body.direction ?? "");
      const amountXof = Number(body.amount_xof);

      const { data, error } = await admin.rpc("rpc_execute_coffre_transfer", {
        p_user_id: auth.appUserId,
        p_direction: direction,
        p_amount_xof: amountXof,
        p_idempotency_key: idempotencyKey,
      });
      if (error) throw new HttpError(422, error.message, error.message);
      return jsonResponse(data, 200);
    }

    if (action === "lock") {
      const lockedUntil = String(body.locked_until ?? "");
      const { data, error } = await admin.rpc("rpc_lock_coffre", {
        p_user_id: auth.appUserId,
        p_locked_until: lockedUntil,
      });
      if (error) throw new HttpError(422, error.message, error.message);
      return jsonResponse(data, 200);
    }

    if (action === "unlock") {
      const { data, error } = await admin.rpc("rpc_unlock_coffre", {
        p_user_id: auth.appUserId,
      });
      if (error) throw new HttpError(422, error.message, error.message);
      return jsonResponse(data, 200);
    }

    throw new HttpError(400, "UNKNOWN_ACTION", "Unsupported vault action");
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected vault error" }, 500);
  }
});
