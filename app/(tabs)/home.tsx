import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { QrCodeMatrix } from '@/components/QrCodeMatrix';
import { PreviewModeBanner, TransactionRow } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { BCEAO_TIER_LIMITS, buildPersonalQrUri, formatIvorianPhone, formatXof } from '@/domain/finance';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function HomeScreen() {
  const {
    t,
    locale,
    userId,
    phoneE164,
    fullName,
    kycTier,
    mainBalanceXof,
    coffreBalanceXof,
    hideBalances,
    toggleHideBalances,
    transactions,
    unreadNotificationsCount,
  } = useApp();

  const [qrZoomOpen, setQrZoomOpen] = useState(false);

  const qrUri = useMemo(
    () => buildPersonalQrUri({ userId, phoneE164, displayName: fullName }),
    [userId, phoneE164, fullName],
  );

  const tierInfo = BCEAO_TIER_LIMITS[kycTier];
  const quickActions = [
    {
      label: t.actionSend,
      icon: 'paper-plane-outline' as const,
      bg: Colors.primaryLight,
      fg: Colors.primary,
      onPress: () => router.push('/transfer'),
    },
    {
      label: t.actionBills,
      icon: 'receipt-outline' as const,
      bg: '#EEF2FF',
      fg: '#4338CA',
      onPress: () => router.push({ pathname: '/payments', params: { filter: 'BILLS' } }),
    },
    {
      label: t.actionAirtime,
      icon: 'phone-portrait-outline' as const,
      bg: Colors.accentLight,
      fg: '#B45309',
      onPress: () => router.push({ pathname: '/payments', params: { filter: 'AIRTIME' } }),
    },
    {
      label: t.actionVault,
      icon: 'lock-closed-outline' as const,
      bg: Colors.successBg,
      fg: Colors.success,
      onPress: () => router.push('/vault'),
    },
    {
      label: 'Dépôt/Retrait',
      icon: 'cash-outline' as const,
      bg: '#F3E8FF',
      fg: '#7E22CE',
      onPress: () => router.push('/cash'),
    },
  ];

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Top Header */}
        <View style={styles.topBar}>
          <View>
            <Text style={styles.greeting}>KoraPay CI</Text>
            <Pressable style={styles.tierPill} onPress={() => router.push('/kyc')}>
              <Ionicons name="shield-checkmark" size={13} color={Colors.primary} />
              <Text style={styles.tierText}>
                {locale === 'fr' ? tierInfo.labelFr : tierInfo.labelEn}
              </Text>
            </Pressable>
          </View>
          <View style={styles.headerActions}>
            <Pressable
              onPress={() => router.push('/notifications')}
              style={styles.settingsBtn}
              accessibilityLabel="Notifications"
            >
              <Ionicons name="notifications-outline" size={21} color={Colors.textPrimary} />
              {unreadNotificationsCount > 0 ? (
                <View style={styles.notifBadge}>
                  <Text style={styles.notifBadgeText}>{unreadNotificationsCount}</Text>
                </View>
              ) : null}
            </Pressable>
            <Pressable
              onPress={() => router.push('/settings')}
              style={styles.settingsBtn}
              accessibilityLabel="Paramètres"
            >
              <Ionicons name="settings-outline" size={22} color={Colors.textPrimary} />
            </Pressable>
          </View>
        </View>

        {/* Emerald Balance Card */}
        <View style={styles.balanceCard}>
          <View style={styles.balanceTopRow}>
            <Text style={styles.balanceLabel}>{t.availableBalance}</Text>
            <Pressable onPress={toggleHideBalances} hitSlop={12}>
              <Ionicons
                name={hideBalances ? 'eye-off-outline' : 'eye-outline'}
                size={22}
                color={Colors.white}
              />
            </Pressable>
          </View>

          <Text style={styles.balanceValue}>
            {hideBalances ? '•••••• FCFA' : formatXof(mainBalanceXof)}
          </Text>

          <Pressable style={styles.coffreMiniRow} onPress={() => router.push('/vault')}>
            <Ionicons name="lock-closed" size={14} color="#A7F3D0" />
            <Text style={styles.coffreMiniText}>
              Coffre: {hideBalances ? '••••••' : formatXof(coffreBalanceXof)}
            </Text>
            <Ionicons name="chevron-forward" size={14} color="#A7F3D0" />
          </Pressable>
        </View>

        {/* Personal QR Card */}
        <Pressable style={styles.qrCard} onPress={() => setQrZoomOpen(true)}>
          <QrCodeMatrix value={qrUri} size={132} />
          <View style={styles.qrMeta}>
            <Text style={styles.qrName}>{fullName}</Text>
            <Text style={styles.qrPhone}>{formatIvorianPhone(phoneE164)}</Text>
            <Text style={styles.qrHint}>{t.personalQrHint}</Text>
            <View style={styles.zoomHint}>
              <Ionicons name="expand-outline" size={14} color={Colors.primary} />
              <Text style={styles.zoomText}>Agrandir le QR</Text>
            </View>
          </View>
        </Pressable>

        {/* Quick Actions Grid */}
        <View style={styles.actionsGrid}>
          {quickActions.map((act) => (
            <Pressable key={act.label} style={styles.actionItem} onPress={act.onPress}>
              <View style={[styles.actionCircle, { backgroundColor: act.bg }]}>
                <Ionicons name={act.icon} size={24} color={act.fg} />
              </View>
              <Text style={styles.actionLabel}>{act.label}</Text>
            </Pressable>
          ))}
        </View>

        {/* Recent Activity */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>{t.recentActivity}</Text>
          <Pressable onPress={() => router.push('/(tabs)/history')}>
            <Text style={styles.seeAll}>{t.seeAll}</Text>
          </Pressable>
        </View>

        <View style={styles.txCard}>
          {transactions.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>Aucune transaction pour le moment.</Text>
            </View>
          ) : (
            transactions.slice(0, 5).map((item) => (
              <TransactionRow
                key={item.id}
                item={item}
                onPress={() =>
                  router.push({
                    pathname: '/transfer/receipt',
                    params: {
                      referenceCode: item.referenceCode,
                      counterpartyName: item.counterpartyName,
                      amountXof: String(item.amountXof),
                      feeXof: String(item.feeXof),
                      status: item.status,
                      createdAt: item.createdAt,
                      txType: item.txType,
                    },
                  })
                }
              />
            ))
          )}
        </View>
      </ScrollView>

      {/* Enlarged QR Modal */}
      <Modal
        visible={qrZoomOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setQrZoomOpen(false)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setQrZoomOpen(false)}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{fullName}</Text>
            <Text style={styles.modalSub}>{formatIvorianPhone(phoneE164)}</Text>
            <QrCodeMatrix value={qrUri} size={240} />
            <Text style={styles.modalHint}>{t.personalQrHint}</Text>
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scroll: {
    padding: Spacing.base,
    paddingBottom: Spacing.xl,
    maxWidth: 580,
    width: '100%',
    alignSelf: 'center',
    gap: Spacing.base,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  greeting: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary },
  tierPill: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.full,
    alignSelf: 'flex-start',
  },
  tierText: { fontSize: 12, fontWeight: '600', color: Colors.primary },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  notifBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.error,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  notifBadgeText: { color: Colors.white, fontSize: 10, fontWeight: '800' },
  settingsBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  balanceCard: {
    backgroundColor: Colors.primary,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    gap: 10,
  },
  balanceTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  balanceLabel: { fontSize: 14, color: '#D1FAE5', fontWeight: '600' },
  balanceValue: {
    fontSize: 32,
    fontWeight: '800',
    color: Colors.white,
    fontVariant: ['tabular-nums'],
  },
  coffreMiniRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    backgroundColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.full,
    alignSelf: 'flex-start',
  },
  coffreMiniText: { fontSize: 13, fontWeight: '600', color: Colors.white },
  qrCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.base,
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.base,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  qrMeta: { flex: 1, gap: 4 },
  qrName: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  qrPhone: { fontSize: 13, fontWeight: '600', color: Colors.primary },
  qrHint: { fontSize: 12, color: Colors.textSecondary, lineHeight: 17 },
  zoomHint: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  zoomText: { fontSize: 12, fontWeight: '700', color: Colors.primary },
  actionsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    paddingVertical: Spacing.base,
    paddingHorizontal: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  actionItem: { flex: 1, alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  actionCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: Colors.textPrimary,
    textAlign: 'center',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 4,
  },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  seeAll: { fontSize: 14, fontWeight: '600', color: Colors.primary },
  txCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  emptyBox: { padding: Spacing.lg, alignItems: 'center' },
  emptyText: { color: Colors.textMuted, fontSize: 14 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 31, 28, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
  },
  modalCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: Spacing.sm,
    width: '100%',
    maxWidth: 340,
  },
  modalTitle: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary },
  modalSub: { fontSize: 14, color: Colors.primary, fontWeight: '600', marginBottom: 6 },
  modalHint: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginTop: 6 },
});
