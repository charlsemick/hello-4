/**
 * KoraPay CI — Biller Account Lookup Edge Function (CIE / SODECI / Canal+)
 */
import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { getAuthorizedPspAdapter } from "../_shared/psp-adapter.ts";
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
    await authenticateRequest(req, admin, { requireAntiReplay: false });
    const body = await req.json();
    const billerCode = String(body.biller_code ?? "").trim();
    const accountRef = String(body.account_ref ?? "").trim();

    if (!billerCode || !accountRef) {
      throw new HttpError(400, "MISSING_PARAMETERS", "biller_code et account_ref requis");
    }

    const psp = getAuthorizedPspAdapter();
    const lookup = await psp.lookupBillerAccount(billerCode, accountRef);
    return jsonResponse({ ok: true, lookup }, 200);
  } catch (err) {
    if (err instanceof HttpError) {
      return jsonResponse({ error: err.code, message: err.message }, err.status);
    }
    return jsonResponse({ error: "INTERNAL_ERROR", message: "Unexpected lookup error" }, 500);
  }
});
