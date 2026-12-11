/**
 * Pure financial domain helpers for Côte d'Ivoire (XOF / FCFA, +225 10-digit plan).
 * Used identically by UI previews and validated server-side in PostgreSQL RPCs.
 */

export type KycTier = 'TIER_0_BASIC' | 'TIER_1_VERIFIED' | 'TIER_2_MERCHANT';

export interface TierLimits {
  tier: KycTier;
  labelFr: string;
  labelEn: string;
  maxBalanceXof: number;
  singleTxMaxXof: number;
  monthlyTopupMaxXof: number;
}

export const BCEAO_TIER_LIMITS: Record<KycTier, TierLimits> = {
  TIER_0_BASIC: {
    tier: 'TIER_0_BASIC',
    labelFr: 'Basique (Non vérifié)',
    labelEn: 'Basic (Unverified)',
    maxBalanceXof: 200_000,
    singleTxMaxXof: 200_000,
    monthlyTopupMaxXof: 200_000,
  },
  TIER_1_VERIFIED: {
    tier: 'TIER_1_VERIFIED',
    labelFr: 'Vérifié (Identité validée)',
    labelEn: 'Verified (ID Confirmed)',
    maxBalanceXof: 4_000_000,
    singleTxMaxXof: 2_000_000,
    monthlyTopupMaxXof: 15_000_000,
  },
  TIER_2_MERCHANT: {
    tier: 'TIER_2_MERCHANT',
    labelFr: 'Marchand Agréé',
    labelEn: 'Verified Merchant',
    maxBalanceXof: 20_000_000,
    singleTxMaxXof: 5_000_000,
    monthlyTopupMaxXof: 50_000_000,
  },
};

/**
 * Normalizes an Ivorian 10-digit mobile number to E.164 (`+225XXXXXXXXXX`).
 * Returns null if invalid.
 */
export function normalizeIvorianPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  let local = digits;
  if (digits.startsWith('225') && digits.length === 13) {
    local = digits.slice(3);
  }
  if (!/^(01|05|07)\d{8}$/.test(local)) {
    return null;
  }
  return `+225${local}`;
}

export function formatIvorianPhone(e164: string): string {
  const digits = e164.replace(/\D/g, '');
  const local = digits.startsWith('225') ? digits.slice(3) : digits;
  if (local.length !== 10) return e164;
  return `+225 ${local.slice(0, 2)} ${local.slice(2, 4)} ${local.slice(4, 6)} ${local.slice(6, 8)} ${local.slice(8, 10)}`;
}

/**
 * Formats integer FCFA amounts in West African French grouping (`150 000 FCFA`).
 */
export function formatXof(amountXof: number, includeCurrency = true): string {
  const safe = Math.trunc(amountXof);
  const formatted = safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return includeCurrency ? `${formatted} FCFA` : formatted;
}

/**
 * Computes standard P2P transfer fee: 1% rounded to nearest XOF, capped at 5,000 FCFA.
 */
export function calculateP2pFeeXof(amountXof: number): {
  amountXof: number;
  feeXof: number;
  totalDebitXof: number;
} {
  if (!Number.isInteger(amountXof) || amountXof <= 0) {
    return { amountXof: 0, feeXof: 0, totalDebitXof: 0 };
  }
  const feeXof = Math.min(5000, Math.max(0, Math.round(amountXof * 0.01)));
  return {
    amountXof,
    feeXof,
    totalDebitXof: amountXof + feeXof,
  };
}

export interface ParsedQrPayload {
  kind: 'p2p' | 'merchant';
  targetId: string;
  phoneE164?: string;
  label?: string;
  amountXof?: number;
  sig?: string;
}

export function buildPersonalQrUri(params: {
  userId: string;
  phoneE164: string;
  displayName: string;
}): string {
  const q = new URLSearchParams({
    t: 'p2p',
    uid: params.userId,
    ph: params.phoneE164,
    name: params.displayName,
  });
  return `korapay://v1/pay?${q.toString()}`;
}

export function parseKoraPayQr(raw: string): ParsedQrPayload | null {
  try {
    if (!raw.startsWith('korapay://v1/pay?')) return null;
    const query = raw.slice('korapay://v1/pay?'.length);
    const params = new URLSearchParams(query);
    const t = params.get('t');
    if (t !== 'p2p' && t !== 'merchant') return null;

    const uid = params.get('uid');
    if (!uid) return null;

    const amountStr = params.get('amt');
    const amountXof = amountStr ? Number(amountStr) : undefined;
    if (amountStr && (!Number.isInteger(amountXof) || (amountXof ?? 0) <= 0)) {
      return null;
    }

    return {
      kind: t,
      targetId: uid,
      phoneE164: params.get('ph') ?? undefined,
      label: params.get('name') ?? undefined,
      amountXof,
      sig: params.get('sig') ?? undefined,
    };
  } catch {
    return null;
  }
}

export interface BillerOption {
  code: string;
  displayName: string;
  category: 'ELECTRICITY' | 'WATER' | 'TV' | 'AIRTIME';
  placeholder: string;
  feeXof: number;
}

export const CI_BILLERS: BillerOption[] = [
  {
    code: 'CIE_CI',
    displayName: 'CIE (Électricité)',
    category: 'ELECTRICITY',
    placeholder: 'N° compteur / identifiant CIE',
    feeXof: 0,
  },
  {
    code: 'SODECI_CI',
    displayName: 'SODECI (Eau)',
    category: 'WATER',
    placeholder: 'N° abonnement SODECI',
    feeXof: 0,
  },
  {
    code: 'CANAL_PLUS_CI',
    displayName: 'Canal+ Côte d’Ivoire',
    category: 'TV',
    placeholder: 'N° carte / décodeur (14 chiffres)',
    feeXof: 0,
  },
  {
    code: 'ORANGE_CI',
    displayName: 'Orange CI',
    category: 'AIRTIME',
    placeholder: '07 XX XX XX XX',
    feeXof: 0,
  },
  {
    code: 'MTN_CI',
    displayName: 'MTN CI',
    category: 'AIRTIME',
    placeholder: '05 XX XX XX XX',
    feeXof: 0,
  },
  {
    code: 'MOOV_CI',
    displayName: 'Moov Africa CI',
    category: 'AIRTIME',
    placeholder: '01 XX XX XX XX',
    feeXof: 0,
  },
];
