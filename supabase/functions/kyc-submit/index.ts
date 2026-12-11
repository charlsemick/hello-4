/**
 * KoraPay CI — KYC Identity Submission Edge Function
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  authenticateRequest,
  corsHeaders,
  createServiceClient,
  HttpError,
  jsonResponse,
} from "../_shared/security.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const admin = createServiceClient();
    const auth = await authenticateRequest(req, admin, { requireAntiReplay: true });
    const body = await req.json();

    const docType = String(body.document_type ?? "");
    const docNumber = String(body.document_number ?? "").trim();
    const frontPath = String(body.document_front_path ?? "").trim();
    const selfiePath = String(body.selfie_path ?? "").trim();

    if (!["CNI", "PASSPORT", "RESIDENCE_CARD"].includes(docType)) {
      throw new HttpError(400, "INVALID_DOC_TYPE", "Type de pièce non supporté");
    }
    if (docNumber.length < 5 || !frontPath || !selfiePath) {
      throw new HttpError(400, "MISSING_KYC_FIELDS", "Numéro de pièce et chemins documents requis");
    }

    const digestBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(docNumber));
    const docHex = "\\x" + Array.from(new Uint8Array(digestBuf)).map((b) => b.toString(16).padStart(2, "0")).join("");

    const { data: kyc, error } = await admin
      .from("kyc_records")
      .insert({
        user_id: auth.appUserId,
        document_type: docType,
        document_number_enc: docHex,
        document_front_path: frontPath,
        document_back_path: body.document_back_path ?? null,
        selfie_path: selfiePath,
        status: "PENDING",
      })
      .select("id, status, created_at")
      .single();

    if (error) throw new HttpError(400, "KYC_SUBMIT_FAILED", error.message);

    await admin.from("audit_logs").insert({
      actor_type: "USER",
      actor_id: auth.appUserId,
      action: "KYC_SUBMITTED",
      resource_type: "kyc_records",
      resource_id: kyc.id,
      device_id: auth.deviceId,
      diff_json: { document_type: docType },
    });

    return jsonResponse({ ok: true, kyc }, 201);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected KYC error" }, 500);
  }
});
