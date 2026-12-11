/**
 * KoraPay CI — Revoke Connected Device Edge Function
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

    const targetDeviceId = assertUuid(String(body.device_id ?? ""), "device_id");
    await verifyUserPinOrThrow(admin, auth.appUserId, String(body.pin ?? ""));

    const { error } = await admin
      .from("devices")
      .update({ is_trusted: false, revoked_at: new Date().toISOString() })
      .eq("id", targetDeviceId)
      .eq("user_id", auth.appUserId);

    if (error) throw new HttpError(400, "REVOKE_FAILED", error.message);

    await admin.from("audit_logs").insert({
      actor_type: "USER",
      actor_id: auth.appUserId,
      action: "DEVICE_REVOKED",
      resource_type: "devices",
      resource_id: targetDeviceId,
      device_id: auth.deviceId,
    });

    return jsonResponse({ ok: true, revoked_device_id: targetDeviceId }, 200);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected revoke error" }, 500);
  }
});
