/**
 * KoraPay CI — Authorized PSP Webhook Handler
 * Verifies constant-time HMAC-SHA256 signature and finalizes PENDING_EXTERNAL holds.
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  createServiceClient,
  HttpError,
  jsonResponse,
  verifyHmacSha256,
} from "../_shared/security.ts";

serve(async (req) => {
  if (req.method !== "POST") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const webhookSecret = Deno.env.get("PSP_WEBHOOK_SECRET");
    if (!webhookSecret) {
      throw new HttpError(503, "WEBHOOK_NOT_CONFIGURED", "PSP_WEBHOOK_SECRET missing");
    }

    const rawBody = await req.text();
    const signature = req.headers.get("x-psp-signature")?.trim() ?? "";
    const validSig = await verifyHmacSha256(webhookSecret, rawBody, signature);
    if (!validSig) {
      throw new HttpError(401, "INVALID_SIGNATURE", "Webhook HMAC verification failed");
    }

    const event = JSON.parse(rawBody);
    const transactionId = String(event.transaction_id ?? "");
    const outcome = event.status === "COMPLETED" ? "COMPLETED" : "FAILED";
    const externalRef = String(event.external_reference ?? "");

    const admin = createServiceClient();
    const { data, error } = await admin.rpc("rpc_finalize_external_payment", {
      p_transaction_id: transactionId,
      p_outcome: outcome,
      p_external_ref: externalRef || null,
    });
    if (error) throw new HttpError(422, error.message, error.message);

    await admin.from("audit_logs").insert({
      actor_type: "PSP_WEBHOOK",
      action: `PSP_FINALIZED_${outcome}`,
      resource_type: "transactions",
      resource_id: transactionId,
      diff_json: { external_reference: externalRef },
    });

    return jsonResponse({ received: true, ...data }, 200);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Webhook error" }, 500);
  }
});
