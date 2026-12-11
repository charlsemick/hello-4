/**
 * KoraPay CI — PIN Setup, Verification & Device Provisioning Edge Function
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import {
  corsHeaders,
  createServiceClient,
  hashPbkdf2Pin,
  HttpError,
  jsonResponse,
  verifyUserPinOrThrow,
} from "../_shared/security.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "METHOD_NOT_ALLOWED" }, 405);

  try {
    const admin = createServiceClient();
    const authHeader = req.headers.get("authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      throw new HttpError(401, "UNAUTHORIZED", "Missing bearer token");
    }
    const token = authHeader.slice("Bearer ".length).trim();
    const { data: authData, error: authErr } = await admin.auth.getUser(token);
    if (authErr || !authData?.user) {
      throw new HttpError(401, "INVALID_TOKEN", "Invalid session");
    }

    const body = await req.json();
    const action = String(body.action ?? "");
    const deviceFingerprint = req.headers.get("x-device-id")?.trim();
    if (!deviceFingerprint) {
      throw new HttpError(400, "MISSING_DEVICE_ID", "X-Device-Id is required");
    }

    if (action === "provision_and_set_pin") {
      const phoneE164 = String(body.phone_e164 ?? "");
      const fullName = String(body.full_name ?? "Utilisateur KoraPay");
      const pin = String(body.pin ?? "");
      const language = body.language === "en" ? "en" : "fr";

      if (!/^\+225\d{10}$/.test(phoneE164)) {
        throw new HttpError(400, "INVALID_PHONE", "Numéro +225 à 10 chiffres requis");
      }
      if (!/^\d{4}$/.test(pin)) {
        throw new HttpError(400, "INVALID_PIN_FORMAT", "Le code PIN doit contenir 4 chiffres");
      }

      const { data: provisioned, error: provErr } = await admin.rpc(
        "rpc_provision_user_wallets",
        {
          p_auth_user_id: authData.user.id,
          p_phone_e164: phoneE164,
          p_full_name: fullName,
          p_language: language,
        },
      );
      if (provErr) throw new HttpError(400, "PROVISION_FAILED", provErr.message);

      const pepper = Deno.env.get("PIN_PEPPER") ?? "";
      const pinHash = await hashPbkdf2Pin(pin + pepper);

      await admin
        .from("users")
        .update({ pin_hash: pinHash, pin_failed_attempts: 0, pin_locked_until: null })
        .eq("id", provisioned.user_id);

      await admin.from("devices").upsert(
        {
          user_id: provisioned.user_id,
          device_fingerprint: deviceFingerprint,
          device_name: String(body.device_name ?? "Appareil mobile"),
          platform: body.platform ?? "web",
          is_trusted: true,
          revoked_at: null,
          last_seen_at: new Date().toISOString(),
        },
        { onConflict: "user_id,device_fingerprint" },
      );

      await admin.from("audit_logs").insert({
        actor_type: "USER",
        actor_id: provisioned.user_id,
        action: "PIN_SET_AND_DEVICE_BOUND",
        resource_type: "users",
        resource_id: provisioned.user_id,
        diff_json: { device_fingerprint: deviceFingerprint },
      });

      return jsonResponse({ ok: true, ...provisioned });
    }

    if (action === "verify_pin") {
      const { data: appUser } = await admin
        .from("users")
        .select("id")
        .eq("auth_user_id", authData.user.id)
        .single();
      if (!appUser) throw new HttpError(404, "USER_NOT_FOUND", "User not found");

      await verifyUserPinOrThrow(admin, appUser.id, String(body.pin ?? ""));
      return jsonResponse({ ok: true, verified: true });
    }

    if (action === "change_pin") {
      const { data: appUser } = await admin
        .from("users")
        .select("id")
        .eq("auth_user_id", authData.user.id)
        .single();
      if (!appUser) throw new HttpError(404, "USER_NOT_FOUND", "User not found");

      const currentPin = String(body.current_pin ?? "");
      const newPin = String(body.new_pin ?? "");
      if (!/^\d{4}$/.test(newPin)) {
        throw new HttpError(400, "INVALID_PIN_FORMAT", "Le nouveau code PIN doit contenir 4 chiffres");
      }

      await verifyUserPinOrThrow(admin, appUser.id, currentPin);
      const pepper = Deno.env.get("PIN_PEPPER") ?? "";
      const nextHash = await hashPbkdf2Pin(newPin + pepper);

      await admin
        .from("users")
        .update({ pin_hash: nextHash, pin_failed_attempts: 0, pin_locked_until: null })
        .eq("id", appUser.id);

      await admin.from("audit_logs").insert({
        actor_type: "USER",
        actor_id: appUser.id,
        action: "PIN_CHANGED",
        resource_type: "users",
        resource_id: appUser.id,
      });

      return jsonResponse({ ok: true, changed: true });
    }

    if (action === "register_push_token") {
      const { data: appUser } = await admin
        .from("users")
        .select("id")
        .eq("auth_user_id", authData.user.id)
        .single();
      if (!appUser) throw new HttpError(404, "USER_NOT_FOUND", "User not found");

      const pushToken = String(body.push_token ?? "").trim();
      if (!pushToken) throw new HttpError(400, "INVALID_PUSH_TOKEN", "push_token requis");

      await admin
        .from("devices")
        .update({ push_token: pushToken, last_seen_at: new Date().toISOString() })
        .eq("user_id", appUser.id)
        .eq("device_fingerprint", deviceFingerprint);

      return jsonResponse({ ok: true });
    }

    throw new HttpError(400, "UNKNOWN_ACTION", "Unsupported action");
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected error" }, 500);
  }
});
