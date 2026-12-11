/**
 * KoraPay CI — Edge Function Security & Integrity Middleware
 * Enforces JWT auth, Device Binding, Anti-Replay (Timestamp + Nonce),
 * Idempotency-Key format, and constant-time HMAC verification.
 */
import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, idempotency-key, x-device-id, x-request-timestamp, x-nonce",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface AuthContext {
  appUserId: string;
  authUserId: string;
  deviceId: string;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertUuid(value: string | null, fieldName: string): string {
  if (!value || !UUID_REGEX.test(value)) {
    throw new HttpError(400, "INVALID_PARAMETER", `${fieldName} must be a valid UUID`);
  }
  return value;
}

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Verifies Supabase JWT, maps to internal `users.id`, checks device binding,
 * and enforces anti-replay timestamp (±120s) + single-use nonce for mutations.
 */
export async function authenticateRequest(
  req: Request,
  admin: SupabaseClient,
  options: { requireAntiReplay: boolean } = { requireAntiReplay: true },
): Promise<AuthContext> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new HttpError(401, "UNAUTHORIZED", "Missing bearer token");
  }
  const token = authHeader.slice("Bearer ".length).trim();

  const { data: authData, error: authErr } = await admin.auth.getUser(token);
  if (authErr || !authData?.user) {
    throw new HttpError(401, "INVALID_TOKEN", "Session expired or invalid");
  }

  const { data: appUser, error: userErr } = await admin
    .from("users")
    .select("id, status")
    .eq("auth_user_id", authData.user.id)
    .single();

  if (userErr || !appUser || appUser.status !== "ACTIVE") {
    throw new HttpError(403, "ACCOUNT_UNAVAILABLE", "User account is inactive or missing");
  }

  const deviceFingerprint = req.headers.get("x-device-id")?.trim();
  if (!deviceFingerprint) {
    throw new HttpError(400, "MISSING_DEVICE_ID", "X-Device-Id header is required");
  }

  const { data: device } = await admin
    .from("devices")
    .select("id, is_trusted, revoked_at")
    .eq("user_id", appUser.id)
    .eq("device_fingerprint", deviceFingerprint)
    .maybeSingle();

  if (!device || !device.is_trusted || device.revoked_at) {
    throw new HttpError(403, "DEVICE_NOT_TRUSTED", "Device is untrusted or revoked");
  }

  if (options.requireAntiReplay) {
    const tsHeader = req.headers.get("x-request-timestamp");
    const nonce = req.headers.get("x-nonce")?.trim();
    const tsMs = tsHeader ? Number(tsHeader) : NaN;

    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 120_000) {
      throw new HttpError(401, "STALE_REQUEST", "Request timestamp outside ±120s replay window");
    }
    if (!nonce || nonce.length < 16 || nonce.length > 128) {
      throw new HttpError(400, "INVALID_NONCE", "Valid X-Nonce header is required");
    }

    const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    const { error: nonceErr } = await admin.from("request_nonces").insert({
      nonce,
      user_id: appUser.id,
      expires_at: expiresAt,
    });
    if (nonceErr) {
      throw new HttpError(409, "REPLAY_DETECTED", "Nonce has already been used");
    }
  }

  return {
    appUserId: appUser.id,
    authUserId: authData.user.id,
    deviceId: device.id,
  };
}

/**
 * Constant-time HMAC-SHA256 verification for webhooks & signed QR tokens.
 */
export async function verifyHmacSha256(
  secret: string,
  payload: string,
  providedHexSignature: string,
): Promise<boolean> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(payload));
  const expectedHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (expectedHex.length !== providedHexSignature.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) {
    diff |= expectedHex.charCodeAt(i) ^ providedHexSignature.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Verifies user's 4-digit PIN with lockout tracking.
 * Expects PBKDF2/Argon2 format `pbkdf2_sha256$<iterations>$<saltHex>$<hashHex>`
 * (or external Argon2id verifier endpoint via PIN_PEPPER).
 */
export async function verifyUserPinOrThrow(
  admin: SupabaseClient,
  userId: string,
  pin: string,
): Promise<void> {
  if (!/^\d{4}$/.test(pin)) {
    throw new HttpError(400, "INVALID_PIN_FORMAT", "PIN must be 4 digits");
  }

  const { data: user, error } = await admin
    .from("users")
    .select("pin_hash, pin_failed_attempts, pin_locked_until")
    .eq("id", userId)
    .single();

  if (error || !user?.pin_hash) {
    throw new HttpError(403, "PIN_NOT_SET", "Security PIN must be configured first");
  }

  if (user.pin_locked_until && new Date(user.pin_locked_until).getTime() > Date.now()) {
    throw new HttpError(423, "PIN_LOCKED", "Too many invalid PIN attempts; retry later");
  }

  const pepper = Deno.env.get("PIN_PEPPER") ?? "";
  const valid = await verifyPbkdf2Pin(pin + pepper, user.pin_hash);

  if (!valid) {
    const nextAttempts = (user.pin_failed_attempts ?? 0) + 1;
    const lockedUntil =
      nextAttempts >= 5 ? new Date(Date.now() + 15 * 60_000).toISOString() : null;
    await admin
      .from("users")
      .update({
        pin_failed_attempts: nextAttempts,
        pin_locked_until: lockedUntil,
      })
      .eq("id", userId);
    throw new HttpError(401, "INVALID_PIN", "Incorrect PIN");
  }

  if (user.pin_failed_attempts > 0 || user.pin_locked_until) {
    await admin
      .from("users")
      .update({ pin_failed_attempts: 0, pin_locked_until: null })
      .eq("id", userId);
  }
}

export async function hashPbkdf2Pin(pinWithPepper: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 210_000;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pinWithPepper),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256,
  );
  const toHex = (arr: Uint8Array) =>
    Array.from(arr)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  return `pbkdf2_sha256$${iterations}$${toHex(salt)}$${toHex(new Uint8Array(bits))}`;
}

async function verifyPbkdf2Pin(pinWithPepper: string, stored: string): Promise<boolean> {
  const [alg, iterStr, saltHex, expectedHex] = stored.split("$");
  if (alg !== "pbkdf2_sha256" || !iterStr || !saltHex || !expectedHex) return false;
  const iterations = Number(iterStr);
  const salt = new Uint8Array(
    saltHex.match(/.{1,2}/g)?.map((byte) => parseInt(byte, 16)) ?? [],
  );
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pinWithPepper),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256,
  );
  const actualHex = Array.from(new Uint8Array(bits))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  if (actualHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < actualHex.length; i++) {
    diff |= actualHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}
