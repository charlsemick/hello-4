import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PinPadModal } from '@/components/PinPadModal';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { formatXof } from '@/domain/finance';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function MerchantQrPayScreen() {
  const params = useLocalSearchParams<{
    qrToken?: string;
    merchantName?: string;
    fixedAmount?: string;
  }>();
  const { t, backendMode, refreshLiveAccount } = useApp();

  const fixed = params.fixedAmount ? Number(params.fixedAmount) : 0;
  const [amountInput, setAmountInput] = useState(fixed > 0 ? String(fixed) : '');
  const [pinOpen, setPinOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const amountXof = Number(amountInput.replace(/\D/g, '')) || 0;

  const handleReview = () => {
    setError(null);
    setNotice(null);
    if (amountXof <= 0) {
      setError('Entrez un montant valide en FCFA.');
      return;
    }
    setPinOpen(true);
  };

  const handleConfirmPin = async (pin: string) => {
    setError(null);
    if (backendMode !== 'LIVE_BACKEND') {
      setPinOpen(false);
      setNotice(`${t.backendRequiredTitle}: ${t.backendRequiredBody}`);
      return;
    }
    setLoading(true);
    const res = await KoraPayApi.executeMerchantQrPay({
      qrToken: params.qrToken ?? '',
      amountXof,
      pin,
    });
    setLoading(false);

    if (!res.ok || !res.data) {
      setError(res.errorMessage ?? 'Paiement marchand refusé');
      return;
    }

    setPinOpen(false);
    await refreshLiveAccount();
    router.replace({
      pathname: '/transfer/receipt',
      params: {
        referenceCode: res.data.reference_code,
        counterpartyName: res.data.merchant_name,
        amountXof: String(res.data.amount_xof),
        feeXof: '0',
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
        txType: 'MERCHANT_PAYMENT',
      },
    });
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title="Paiement Marchand QR" />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <View style={styles.merchantHeader}>
            <View style={styles.iconBadge}>
              <Ionicons name="storefront-outline" size={24} color={Colors.primary} />
            </View>
            <View>
              <Text style={styles.merchantName}>{params.merchantName || 'Marchand KoraPay'}</Text>
              <Text style={styles.zeroFee}>0 FCFA de frais client</Text>
            </View>
          </View>

          <Text style={styles.label}>Montant à payer (FCFA)</Text>
          <TextInput
            style={styles.amountInput}
            placeholder="0"
            keyboardType="number-pad"
            editable={fixed === 0}
            value={amountInput}
            onChangeText={setAmountInput}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {notice ? (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{notice}</Text>
            </View>
          ) : null}

          <PrimaryButton
            label={`Payer ${amountXof > 0 ? formatXof(amountXof) : ''}`}
            onPress={handleReview}
          />
        </View>
      </ScrollView>

      <PinPadModal
        visible={pinOpen}
        title="Confirmer le paiement marchand"
        subtitle={`${params.merchantName || 'Marchand'} • ${formatXof(amountXof)} (0 F frais)`}
        loading={loading}
        errorMessage={error}
        onClose={() => setPinOpen(false)}
        onSubmitPin={handleConfirmPin}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    padding: Spacing.base,
    maxWidth: 580,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  merchantHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  merchantName: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
  zeroFee: { fontSize: 13, fontWeight: '600', color: Colors.success },
  label: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  amountInput: {
    height: 58,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    fontSize: 24,
    fontWeight: '800',
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  error: { color: Colors.error, fontSize: 13 },
  noticeBox: {
    backgroundColor: Colors.warningBg,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  noticeText: { fontSize: 13, color: '#92400E', lineHeight: 19 },
});
