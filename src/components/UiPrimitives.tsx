import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp, WalletTransactionItem } from '@/context/AppContext';
import { formatXof } from '@/domain/finance';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export function PreviewModeBanner() {
  const { backendMode, t } = useApp();
  if (backendMode === 'LIVE_BACKEND') return null;

  return (
    <View style={styles.banner}>
      <Ionicons name="shield-checkmark-outline" size={16} color={Colors.warning} />
      <Text style={styles.bannerText}>{t.previewBanner}</Text>
    </View>
  );
}

export function ScreenHeader({
  title,
  showBack = true,
  rightSlot,
}: {
  title: string;
  showBack?: boolean;
  rightSlot?: React.ReactNode;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerLeft}>
        {showBack ? (
          <Pressable onPress={() => router.back()} hitSlop={10} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
          </Pressable>
        ) : null}
        <Text style={styles.headerTitle}>{title}</Text>
      </View>
      {rightSlot ? <View>{rightSlot}</View> : null}
    </View>
  );
}

export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  loading = false,
  variant = 'primary',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const bg =
    variant === 'danger'
      ? Colors.error
      : variant === 'secondary'
        ? Colors.primaryLight
        : Colors.primary;
  const fg = variant === 'secondary' ? Colors.primary : Colors.white;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.cta,
        { backgroundColor: bg },
        (disabled || loading) && styles.ctaDisabled,
        pressed && !disabled && { opacity: 0.9 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={fg} />
      ) : (
        <Text style={[styles.ctaText, { color: fg }]}>{label}</Text>
      )}
    </Pressable>
  );
}

export function TransactionRow({
  item,
  onPress,
}: {
  item: WalletTransactionItem;
  onPress?: () => void;
}) {
  const isIn = item.direction === 'IN';
  const sign = isIn ? '+' : item.direction === 'OUT' ? '-' : '';
  const iconName =
    item.txType === 'BILL_PAYMENT'
      ? 'receipt-outline'
      : item.txType === 'AIRTIME'
        ? 'phone-portrait-outline'
        : item.txType === 'COFFRE_TRANSFER'
          ? 'lock-closed-outline'
          : isIn
            ? 'arrow-down-outline'
            : 'arrow-up-outline';

  const formattedDate = new Date(item.createdAt).toLocaleDateString('fr-CI', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.txRow, pressed && { backgroundColor: Colors.subtle }]}
    >
      <View
        style={[
          styles.txIcon,
          { backgroundColor: isIn ? Colors.successBg : Colors.primaryLight },
        ]}
      >
        <Ionicons
          name={iconName}
          size={20}
          color={isIn ? Colors.success : Colors.primary}
        />
      </View>

      <View style={styles.txInfo}>
        <Text style={styles.txTitle} numberOfLines={1}>
          {item.counterpartyName}
        </Text>
        <Text style={styles.txSub}>{formattedDate}</Text>
      </View>

      <View style={styles.txAmountCol}>
        <Text style={[styles.txAmount, isIn && { color: Colors.success }]}>
          {sign}
          {formatXof(item.amountXof)}
        </Text>
        {item.feeXof > 0 ? (
          <Text style={styles.txFee}>Frais {formatXof(item.feeXof)}</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.warningBg,
    borderBottomWidth: 1,
    borderBottomColor: '#FDE68A',
    paddingHorizontal: Spacing.base,
    paddingVertical: 8,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    color: '#92400E',
    fontWeight: '500',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.md,
    backgroundColor: Colors.background,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  cta: {
    height: 52,
    borderRadius: Radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  ctaDisabled: {
    opacity: 0.45,
  },
  ctaText: {
    fontSize: 16,
    fontWeight: '700',
  },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: Spacing.base,
    backgroundColor: Colors.card,
    borderBottomWidth: 1,
    borderBottomColor: Colors.subtle,
    gap: 12,
  },
  txIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txInfo: {
    flex: 1,
  },
  txTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  txSub: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  txAmountCol: {
    alignItems: 'flex-end',
  },
  txAmount: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  txFee: {
    fontSize: 11,
    color: Colors.textMuted,
    marginTop: 2,
  },
});
