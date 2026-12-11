import { generateUuidV4, getOrCreateDeviceFingerprint } from './storage';
import { getSupabaseClient, isSupabaseConfigured } from './supabase';

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  errorCode?: string;
  errorMessage?: string;
}

async function invokeEdgeFunction<T>(
  fnName: string,
  body: Record<string, unknown>,
  options: { idempotent?: boolean } = {},
): Promise<ApiResult<T>> {
  const client = getSupabaseClient();
  if (!client || !isSupabaseConfigured()) {
    return {
      ok: false,
      errorCode: 'BACKEND_NOT_CONFIGURED',
      errorMessage:
        'Backend Supabase non configuré. Les transferts réels ne sont jamais simulés localement.',
    };
  }

  const { data: sessionData } = await client.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    return {
      ok: false,
      errorCode: 'UNAUTHENTICATED',
      errorMessage: 'Session expirée. Veuillez vous reconnecter.',
    };
  }

  const deviceId = await getOrCreateDeviceFingerprint();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    'X-Device-Id': deviceId,
    'X-Request-Timestamp': String(Date.now()),
    'X-Nonce': generateUuidV4(),
  };

  if (options.idempotent) {
    headers['Idempotency-Key'] = generateUuidV4();
  }

  const baseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL!.trim();
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!.trim();

  try {
    const res = await fetch(`${baseUrl}/functions/v1/${fnName}`, {
      method: 'POST',
      headers: {
        apikey: anonKey,
        ...headers,
      },
      body: JSON.stringify(body),
    });

    const parsed = await res.json();
    if (!res.ok) {
      return {
        ok: false,
        errorCode: parsed?.error ?? 'REQUEST_FAILED',
        errorMessage: parsed?.message ?? 'Opération refusée par le serveur',
      };
    }
    return { ok: true, data: parsed as T };
  } catch (err) {
    return {
      ok: false,
      errorCode: 'NETWORK_ERROR',
      errorMessage: err instanceof Error ? err.message : 'Erreur réseau',
    };
  }
}

export const KoraPayApi = {
  provisionAndSetPin: (params: {
    phoneE164: string;
    fullName: string;
    pin: string;
    language: 'fr' | 'en';
    platform: string;
  }) =>
    invokeEdgeFunction<{ user_id: string; main_wallet_id: string; coffre_wallet_id: string }>(
      'auth-pin',
      {
        action: 'provision_and_set_pin',
        phone_e164: params.phoneE164,
        full_name: params.fullName,
        pin: params.pin,
        language: params.language,
        platform: params.platform,
      },
    ),

  verifyPin: (pin: string) =>
    invokeEdgeFunction<{ ok: boolean; verified: boolean }>('auth-pin', {
      action: 'verify_pin',
      pin,
    }),

  changePin: (params: { currentPin: string; newPin: string }) =>
    invokeEdgeFunction<{ ok: boolean; changed: boolean }>('auth-pin', {
      action: 'change_pin',
      current_pin: params.currentPin,
      new_pin: params.newPin,
    }),

  registerPushToken: (pushToken: string) =>
    invokeEdgeFunction<{ ok: boolean }>('auth-pin', {
      action: 'register_push_token',
      push_token: pushToken,
    }),

  resolveMerchantQr: (qrToken: string) =>
    invokeEdgeFunction<{
      ok: boolean;
      session: {
        qr_token: string;
        session_type: 'STATIC' | 'DYNAMIC';
        amount_xof: number | null;
        merchants: { business_name: string; merchant_code: string; category: string } | null;
      };
    }>('qr-pay', { action: 'resolve', qr_token: qrToken }),

  executeMerchantQrPay: (params: { qrToken: string; amountXof: number; pin: string }) =>
    invokeEdgeFunction<{
      transaction_id: string;
      reference_code: string;
      receipt_number: string;
      amount_xof: number;
      merchant_name: string;
    }>(
      'qr-pay',
      {
        action: 'pay',
        qr_token: params.qrToken,
        amount_xof: params.amountXof,
        pin: params.pin,
      },
      { idempotent: true },
    ),

  lookupBiller: (params: { billerCode: string; accountRef: string }) =>
    invokeEdgeFunction<{
      ok: boolean;
      lookup: {
        billerCode: string;
        accountRef: string;
        subscriberName: string;
        amountDueXof?: number;
      };
    }>('billers-lookup', {
      biller_code: params.billerCode,
      account_ref: params.accountRef,
    }),

  submitDispute: (params: { referenceCode: string; reasonCode: string; description: string }) =>
    invokeEdgeFunction<{ ok: boolean; dispute: { id: string; status: string } }>('disputes', {
      reference_code: params.referenceCode,
      reason_code: params.reasonCode,
      description: params.description,
    }),

  submitKyc: (params: {
    documentType: 'CNI' | 'PASSPORT' | 'RESIDENCE_CARD';
    documentNumber: string;
    documentFrontPath: string;
    selfiePath: string;
  }) =>
    invokeEdgeFunction<{ ok: boolean; kyc: { id: string; status: string } }>('kyc-submit', {
      document_type: params.documentType,
      document_number: params.documentNumber,
      document_front_path: params.documentFrontPath,
      selfie_path: params.selfiePath,
    }),

  revokeDevice: (params: { deviceId: string; pin: string }) =>
    invokeEdgeFunction<{ ok: boolean; revoked_device_id: string }>('devices-revoke', {
      device_id: params.deviceId,
      pin: params.pin,
    }),

  executeP2pTransfer: (params: {
    recipientPhoneE164: string;
    amountXof: number;
    pin: string;
    note?: string;
  }) =>
    invokeEdgeFunction<{
      transaction_id: string;
      reference_code: string;
      receipt_number: string;
      amount_xof: number;
      fee_xof: number;
      total_xof: number;
      recipient_name: string;
    }>(
      'transfers-p2p',
      {
        recipient_phone_e164: params.recipientPhoneE164,
        amount_xof: params.amountXof,
        pin: params.pin,
        note: params.note,
      },
      { idempotent: true },
    ),

  executeBillerPayment: (params: {
    billerCode: string;
    accountRef: string;
    amountXof: number;
    pin: string;
  }) =>
    invokeEdgeFunction<{
      transaction_id: string;
      reference_code: string;
      status: string;
    }>(
      'billers-pay',
      {
        biller_code: params.billerCode,
        account_ref: params.accountRef,
        amount_xof: params.amountXof,
        pin: params.pin,
      },
      { idempotent: true },
    ),

  executeCoffreTransfer: (params: {
    direction: 'TO_COFFRE' | 'FROM_COFFRE';
    amountXof: number;
    pin: string;
  }) =>
    invokeEdgeFunction<{
      transaction_id: string;
      reference_code: string;
      amount_xof: number;
    }>(
      'vault',
      {
        action: 'transfer',
        direction: params.direction,
        amount_xof: params.amountXof,
        pin: params.pin,
      },
      { idempotent: true },
    ),

  lockCoffre: (params: { lockedUntilIso: string; pin: string }) =>
    invokeEdgeFunction<{ wallet_id: string; locked_until: string }>('vault', {
      action: 'lock',
      locked_until: params.lockedUntilIso,
      pin: params.pin,
    }),

  unlockCoffre: (params: { pin: string }) =>
    invokeEdgeFunction<{ wallet_id: string; unlocked: boolean }>('vault', {
      action: 'unlock',
      pin: params.pin,
    }),
};
