/**
 * KoraPay CI — Dispute & Wrong-Transfer Claim Submission Edge Function
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  authenticateRequest,
  corsHeaders,
  createServiceClient,
  HttpError,
  jsonResponse,
} from "../_shared/security.ts";

const ALLOWED_REASONS = new Set([
  "WRONG_RECIPIENT",
  "UNRECEIVED_SERVICE",
  "DUPLICATE_DEBIT",
  "UNAUTHORIZED",
  "OTHER",
]);

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const admin = createServiceClient();
    const auth = await authenticateRequest(req, admin, { requireAntiReplay: true });
    const body = await req.json();

    const referenceCode = String(body.reference_code ?? "").trim();
    const reasonCode = String(body.reason_code ?? "").trim();
    const description = String(body.description ?? "").trim();

    if (!referenceCode || !ALLOWED_REASONS.has(reasonCode) || description.length < 10) {
      throw new HttpError(400, "INVALID_DISPUTE_INPUT", "Référence, motif valide et description (>=10 car.) requis");
    }

    const { data: tx } = await admin
      .from("transactions")
      .select("id, initiator_user_id")
      .eq("reference_code", referenceCode)
      .maybeSingle();

    if (!tx || tx.initiator_user_id !== auth.appUserId) {
      throw new HttpError(404, "TRANSACTION_NOT_FOUND", "Transaction introuvable pour ce compte");
    }

    const { data: dispute, error } = await admin
      .from("dispute_records")
      .insert({
        transaction_id: tx.id,
        reporter_user_id: auth.appUserId,
        reason_code: reasonCode,
        description: description.slice(0, 1000),
        status: "OPEN",
      })
      .select("id, status, created_at")
      .single();

    if (error) throw new HttpError(400, "DISPUTE_INSERT_FAILED", error.message);

    await admin.from("audit_logs").insert({
      actor_type: "USER",
      actor_id: auth.appUserId,
      action: "DISPUTE_OPENED",
      resource_type: "dispute_records",
      resource_id: dispute.id,
      device_id: auth.deviceId,
      diff_json: { reference_code: referenceCode, reason_code: reasonCode },
    });

    return jsonResponse({ ok: true, dispute }, 201);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected dispute error" }, 500);
  }
});
