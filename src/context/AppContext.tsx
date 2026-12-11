import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { KycTier } from '@/domain/finance';
import { Locale, Translations } from '@/i18n/translations';
import { KoraPayApi } from '@/services/api';
import { getOrCreateDeviceFingerprint } from '@/services/storage';
import { getSupabaseClient, isSupabaseConfigured } from '@/services/supabase';

export interface WalletTransactionItem {
  id: string;
  referenceCode: string;
  txType:
    | 'P2P_TRANSFER'
    | 'MERCHANT_PAYMENT'
    | 'BILL_PAYMENT'
    | 'AIRTIME'
    | 'CASH_IN'
    | 'CASH_OUT'
    | 'COFFRE_TRANSFER';
  direction: 'IN' | 'OUT' | 'INTERNAL';
  counterpartyName: string;
  counterpartyPhone?: string;
  amountXof: number;
  feeXof: number;
  status: 'COMPLETED' | 'PENDING_EXTERNAL' | 'FAILED' | 'REVERSED';
  createdAt: string;
}

export interface DeviceRecord {
  id: string;
  deviceName: string;
  platform: string;
  lastSeenAt: string;
  isCurrent: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export interface AppState {
  isReady: boolean;
  backendMode: 'LIVE_BACKEND' | 'UI_PREVIEW';
  isAuthenticated: boolean;
  isUnlocked: boolean;
  locale: Locale;
  hideBalances: boolean;
  userId: string;
  phoneE164: string;
  fullName: string;
  kycTier: KycTier;
  mainBalanceXof: number;
  coffreBalanceXof: number;
  coffreLockedUntil: string | null;
  transactions: WalletTransactionItem[];
  notifications: NotificationItem[];
  devices: DeviceRecord[];
  deviceFingerprint: string;
}

interface AppContextValue extends AppState {
  t: (typeof Translations)[Locale];
  unreadNotificationsCount: number;
  setLocale: (loc: Locale) => void;
  toggleHideBalances: () => void;
  enterPreviewDashboard: (phoneE164?: string, fullName?: string) => void;
  unlockSession: () => void;
  signOut: () => Promise<void>;
  refreshLiveAccount: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
}

const PREVIEW_SAMPLE_TRANSACTIONS: WalletTransactionItem[] = [
  {
    id: 'preview-tx-1',
    referenceCode: 'KP-APERCU-001',
    txType: 'CASH_IN',
    direction: 'IN',
    counterpartyName: 'Point KoraPay Cocody (Aperçu)',
    amountXof: 50_000,
    feeXof: 0,
    status: 'COMPLETED',
    createdAt: '2026-12-11T09:15:00Z',
  },
  {
    id: 'preview-tx-2',
    referenceCode: 'KP-APERCU-002',
    txType: 'BILL_PAYMENT',
    direction: 'OUT',
    counterpartyName: 'CIE Électricité (Aperçu)',
    amountXof: 18_500,
    feeXof: 0,
    status: 'COMPLETED',
    createdAt: '2026-12-10T16:40:00Z',
  },
  {
    id: 'preview-tx-3',
    referenceCode: 'KP-APERCU-003',
    txType: 'P2P_TRANSFER',
    direction: 'OUT',
    counterpartyName: 'Awa Koné (Aperçu)',
    counterpartyPhone: '+2250701234567',
    amountXof: 10_000,
    feeXof: 100,
    status: 'COMPLETED',
    createdAt: '2026-12-09T11:20:00Z',
  },
];

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const liveConfigured = isSupabaseConfigured();

  const [state, setState] = useState<AppState>({
    isReady: false,
    backendMode: liveConfigured ? 'LIVE_BACKEND' : 'UI_PREVIEW',
    isAuthenticated: false,
    isUnlocked: false,
    locale: 'fr',
    hideBalances: false,
    userId: 'preview-user-0001',
    phoneE164: '+2250700000000',
    fullName: 'Kouadio Yao (Aperçu)',
    kycTier: 'TIER_0_BASIC',
    mainBalanceXof: 0,
    coffreBalanceXof: 0,
    coffreLockedUntil: null,
    transactions: liveConfigured ? [] : PREVIEW_SAMPLE_TRANSACTIONS,
    notifications: liveConfigured
      ? []
      : [
          {
            id: 'preview-notif-1',
            title: 'Bienvenue sur KoraPay CI',
            body: 'Mode aperçu UI actif. Connectez Supabase et un PSP agréé pour vos opérations réelles.',
            readAt: null,
            createdAt: '2026-12-11T09:00:00Z',
          },
        ],
    devices: [
      {
        id: 'dev-local',
        deviceName: 'Appareil actuel',
        platform: 'mobile',
        lastSeenAt: new Date().toISOString(),
        isCurrent: true,
      },
    ],
    deviceFingerprint: '',
  });

  const refreshLiveAccount = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client) return;

    const { data: sessionData } = await client.auth.getSession();
    const session = sessionData.session;
    if (!session) {
      setState((prev) => ({ ...prev, isReady: true, isAuthenticated: false, isUnlocked: false }));
      return;
    }

    const { data: userRow } = await client
      .from('users')
      .select('id, phone_e164')
      .eq('auth_user_id', session.user.id)
      .maybeSingle();

    if (!userRow) {
      setState((prev) => ({ ...prev, isReady: true, isAuthenticated: true, isUnlocked: false }));
      return;
    }

    const [
      { data: profile },
      { data: wallets },
      { data: txRows },
      { data: deviceRows },
      { data: notifRows },
    ] = await Promise.all([
        client
          .from('user_profiles')
          .select('full_name, preferred_language, kyc_tier')
          .eq('user_id', userRow.id)
          .single(),
        client
          .from('wallets')
          .select('id, wallet_type, locked_until, wallet_balances(available_xof)')
          .eq('user_id', userRow.id),
        client
          .from('transactions')
          .select(
            'id, reference_code, tx_type, status, amount_xof, fee_xof, source_wallet_id, destination_wallet_id, created_at, transaction_recipients(recipient_name, recipient_phone)',
          )
          .order('created_at', { ascending: false })
          .limit(30),
        client
          .from('devices')
          .select('id, device_name, platform, last_seen_at, device_fingerprint')
          .eq('user_id', userRow.id)
          .is('revoked_at', null),
        client
          .from('notifications')
          .select('id, title, body, read_at, created_at')
          .eq('user_id', userRow.id)
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

    const mainW = wallets?.find((w) => w.wallet_type === 'MAIN');
    const coffreW = wallets?.find((w) => w.wallet_type === 'COFFRE');
    const getBal = (w: typeof mainW): number => {
      const b = w?.wallet_balances as unknown;
      if (Array.isArray(b)) return Number(b[0]?.available_xof ?? 0);
      if (b && typeof b === 'object' && 'available_xof' in b) {
        return Number((b as { available_xof?: number }).available_xof ?? 0);
      }
      return 0;
    };

    const userWalletIds = new Set((wallets ?? []).map((w) => w.id));
    const mappedTxs: WalletTransactionItem[] = (txRows ?? []).map((tx) => {
      const isOut = tx.source_wallet_id ? userWalletIds.has(tx.source_wallet_id) : false;
      const isIn = tx.destination_wallet_id
        ? userWalletIds.has(tx.destination_wallet_id)
        : false;
      const rec = Array.isArray(tx.transaction_recipients)
        ? tx.transaction_recipients[0]
        : tx.transaction_recipients;
      return {
        id: tx.id,
        referenceCode: tx.reference_code,
        txType: tx.tx_type,
        direction: isOut && isIn ? 'INTERNAL' : isIn ? 'IN' : 'OUT',
        counterpartyName: rec?.recipient_name ?? tx.tx_type,
        counterpartyPhone: rec?.recipient_phone ?? undefined,
        amountXof: Number(tx.amount_xof),
        feeXof: Number(tx.fee_xof),
        status: tx.status,
        createdAt: tx.created_at,
      };
    });

    setState((prev) => ({
      ...prev,
      isReady: true,
      isAuthenticated: true,
      userId: userRow.id,
      phoneE164: userRow.phone_e164,
      fullName: profile?.full_name ?? prev.fullName,
      locale: (profile?.preferred_language as Locale) ?? prev.locale,
      kycTier: (profile?.kyc_tier as KycTier) ?? 'TIER_0_BASIC',
      mainBalanceXof: getBal(mainW),
      coffreBalanceXof: getBal(coffreW),
      coffreLockedUntil: coffreW?.locked_until ?? null,
      transactions: mappedTxs,
      notifications: (notifRows ?? []).map((n) => ({
        id: n.id,
        title: n.title,
        body: n.body,
        readAt: n.read_at,
        createdAt: n.created_at,
      })),
      devices: (deviceRows ?? []).map((d) => ({
        id: d.id,
        deviceName: d.device_name ?? 'Appareil',
        platform: d.platform ?? 'mobile',
        lastSeenAt: d.last_seen_at,
        isCurrent: d.device_fingerprint === prev.deviceFingerprint,
      })),
    }));
  }, []);

  useEffect(() => {
    (async () => {
      const fp = await getOrCreateDeviceFingerprint();
      setState((prev) => ({ ...prev, deviceFingerprint: fp }));
      if (liveConfigured) {
        await refreshLiveAccount();
      } else {
        setState((prev) => ({ ...prev, isReady: true }));
      }
    })();
  }, [liveConfigured, refreshLiveAccount]);

  const setLocale = useCallback((locale: Locale) => {
    setState((prev) => ({ ...prev, locale }));
  }, []);

  const toggleHideBalances = useCallback(() => {
    setState((prev) => ({ ...prev, hideBalances: !prev.hideBalances }));
  }, []);

  const enterPreviewDashboard = useCallback((phoneE164?: string, fullName?: string) => {
    setState((prev) => ({
      ...prev,
      isAuthenticated: true,
      isUnlocked: true,
      phoneE164: phoneE164 ?? prev.phoneE164,
      fullName: fullName ?? prev.fullName,
    }));
  }, []);

  const unlockSession = useCallback(() => {
    setState((prev) => ({ ...prev, isUnlocked: true }));
  }, []);

  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    if (client) {
      await client.auth.signOut();
    }
    setState((prev) => ({
      ...prev,
      isAuthenticated: false,
      isUnlocked: false,
    }));
  }, []);

  const markNotificationRead = useCallback(async (id: string) => {
    const nowIso = new Date().toISOString();
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, readAt: nowIso } : n)),
    }));
    const client = getSupabaseClient();
    if (client) {
      await client.from('notifications').update({ read_at: nowIso }).eq('id', id);
    }
  }, []);

  const unreadNotificationsCount = useMemo(
    () => state.notifications.filter((n) => !n.readAt).length,
    [state.notifications],
  );

  const value = useMemo<AppContextValue>(
    () => ({
      ...state,
      t: Translations[state.locale],
      unreadNotificationsCount,
      setLocale,
      toggleHideBalances,
      enterPreviewDashboard,
      unlockSession,
      signOut,
      refreshLiveAccount,
      markNotificationRead,
    }),
    [
      state,
      unreadNotificationsCount,
      setLocale,
      toggleHideBalances,
      enterPreviewDashboard,
      unlockSession,
      signOut,
      refreshLiveAccount,
      markNotificationRead,
    ],
  );

  // Touch KoraPayApi to ensure clean module resolution
  void KoraPayApi;

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
