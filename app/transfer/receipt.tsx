import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { formatXof } from '@/domain/finance';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function ReceiptScreen() {
  const params = useLocalSearchParams<{
    referenceCode?: string;
    counterpartyName?: string;
    amountXof?: string;
    feeXof?: string;
    status?: string;
    createdAt?: string;
    txType?: string;
  }>();

  const [copied, setCopied] = useState(false);

  const amount = Number(params.amountXof ?? 0);
  const fee = Number(params.feeXof ?? 0);
  const status = params.status ?? 'COMPLETED';
  const ref = params.referenceCode ?? 'KP-REF';
  const formattedDate = params.createdAt
    ? new Date(params.createdAt).toLocaleString('fr-CI')
    : new Date().toLocaleString('fr-CI');

  const handleCopyRef = async () => {
    await Clipboard.setStringAsync(ref);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleShare = async () => {
    await Share.share({
      message: `Reçu KoraPay CI\nRéf: ${ref}\nBénéficiaire: ${params.counterpartyName ?? '-'}\nMontant: ${formatXof(amount)}\nFrais: ${formatXof(fee)}\nStatut: ${status}\nDate: ${formattedDate}`,
    });
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title="Reçu de transaction" />

      <View style={styles.container}>
        <View style={styles.card}>
          <View style={styles.badgeCircle}>
            <Ionicons
              name={status === 'COMPLETED' ? 'checkmark-circle' : 'time-outline'}
              size={48}
              color={status === 'COMPLETED' ? Colors.success : Colors.warning}
            />
          </View>
          <Text style={styles.amount}>{formatXof(amount)}</Text>
          <Text style={styles.status}>{status}</Text>

          <View style={styles.divider} />

          <Row label="Référence" value={ref} />
          <Row label="Type" value={params.txType ?? 'TRANSFERT'} />
          <Row label="Contrepartie" value={params.counterpartyName ?? '-'} />
          <Row label="Frais" value={formatXof(fee)} />
          <Row label="Total" value={formatXof(amount + fee)} bold />
          <Row label="Date & heure" value={formattedDate} />

          <View style={styles.actions}>
            <PrimaryButton
              label={copied ? 'Référence copiée !' : 'Copier la référence'}
              variant="secondary"
              onPress={handleCopyRef}
            />
            <PrimaryButton label="Partager le reçu" onPress={handleShare} />
            <PrimaryButton
              label="Signaler un problème"
              variant="danger"
              onPress={() =>
                router.push({ pathname: '/disputes/new', params: { referenceCode: ref } })
              }
            />
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

function Row({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowVal, bold && styles.rowValBold]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    padding: Spacing.base,
    maxWidth: 540,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 10,
  },
  badgeCircle: { alignItems: 'center', marginTop: 4 },
  amount: {
    textAlign: 'center',
    fontSize: 28,
    fontWeight: '800',
    color: Colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  status: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    color: Colors.success,
    letterSpacing: 0.6,
  },
  divider: { height: 1, backgroundColor: Colors.border, marginVertical: Spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  rowLabel: { fontSize: 13, color: Colors.textSecondary },
  rowVal: { fontSize: 14, color: Colors.textPrimary, fontWeight: '500' },
  rowValBold: { fontWeight: '800', color: Colors.primary },
  actions: { gap: Spacing.sm, marginTop: Spacing.md },
});
