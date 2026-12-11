import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PinPadModal } from '@/components/PinPadModal';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { BillerOption, CI_BILLERS, formatXof } from '@/domain/finance';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function PaymentsScreen() {
  const { filter } = useLocalSearchParams<{ filter?: string }>();
  const { t, backendMode, refreshLiveAccount } = useApp();

  const [tab, setTab] = useState<'BILLS' | 'AIRTIME'>(
    filter === 'AIRTIME' ? 'AIRTIME' : 'BILLS',
  );
  const [selected, setSelected] = useState<BillerOption>(
    CI_BILLERS.find((b) => (tab === 'AIRTIME' ? b.category === 'AIRTIME' : b.category !== 'AIRTIME')) ??
      CI_BILLERS[0],
  );
  const [accountRef, setAccountRef] = useState('');
  const [subscriberInfo, setSubscriberInfo] = useState<string | null>(null);
  const [amountInput, setAmountInput] = useState('');
  const [pinOpen, setPinOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const visibleBillers = useMemo(
    () =>
      CI_BILLERS.filter((b) =>
        tab === 'AIRTIME' ? b.category === 'AIRTIME' : b.category !== 'AIRTIME',
      ),
    [tab],
  );

  const amountXof = Number(amountInput.replace(/\D/g, '')) || 0;

  const handleLookup = async () => {
    setError(null);
    setNotice(null);
    setSubscriberInfo(null);
    if (!accountRef.trim()) {
      setError('Veuillez saisir la référence compteur/abonné.');
      return;
    }
    if (backendMode !== 'LIVE_BACKEND') {
      setNotice(`${t.backendRequiredTitle}: ${t.backendRequiredBody}`);
      return;
    }
    setLoading(true);
    const res = await KoraPayApi.lookupBiller({
      billerCode: selected.code,
      accountRef: accountRef.trim(),
    });
    setLoading(false);
    if (!res.ok || !res.data) {
      setError(res.errorMessage ?? 'Compte introuvable chez le facturier.');
      return;
    }
    const { subscriberName, amountDueXof } = res.data.lookup;
    setSubscriberInfo(
      `Titulaire : ${subscriberName}${amountDueXof ? ` • Solde dû : ${formatXof(amountDueXof)}` : ''}`,
    );
    if (amountDueXof && amountDueXof > 0) {
      setAmountInput(String(amountDueXof));
    }
  };

  const handlePayRequest = () => {
    setError(null);
    setNotice(null);
    if (!accountRef.trim()) {
      setError('Veuillez saisir la référence compteur/abonné ou le numéro.');
      return;
    }
    if (amountXof < 100) {
      setError('Montant minimum : 100 FCFA.');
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
    const res = await KoraPayApi.executeBillerPayment({
      billerCode: selected.code,
      accountRef: accountRef.trim(),
      amountXof,
      pin,
    });
    setLoading(false);

    if (!res.ok || !res.data) {
      setError(res.errorMessage ?? 'Paiement refusé');
      return;
    }
    setPinOpen(false);
    await refreshLiveAccount();
    setNotice(`Paiement enregistré (${res.data.reference_code}) — Statut: ${res.data.status}`);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={tab === 'AIRTIME' ? t.airtimeTitle : t.billersTitle} />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.segmented}>
          <Pressable
            style={[styles.segBtn, tab === 'BILLS' && styles.segActive]}
            onPress={() => {
              setTab('BILLS');
              const first = CI_BILLERS.find((b) => b.category !== 'AIRTIME');
              if (first) setSelected(first);
            }}
          >
            <Text style={[styles.segText, tab === 'BILLS' && styles.segTextActive]}>
              Factures (CIE, SODECI, Canal+)
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segBtn, tab === 'AIRTIME' && styles.segActive]}
            onPress={() => {
              setTab('AIRTIME');
              const first = CI_BILLERS.find((b) => b.category === 'AIRTIME');
              if (first) setSelected(first);
            }}
          >
            <Text style={[styles.segText, tab === 'AIRTIME' && styles.segTextActive]}>
              Crédit Mobile
            </Text>
          </Pressable>
        </View>

        <View style={styles.billerGrid}>
          {visibleBillers.map((b) => {
            const active = selected.code === b.code;
            return (
              <Pressable
                key={b.code}
                style={[styles.billerChip, active && styles.billerChipActive]}
                onPress={() => setSelected(b)}
              >
                <Text style={[styles.billerText, active && styles.billerTextActive]}>
                  {b.displayName}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>{selected.displayName}</Text>
          <TextInput
            style={styles.input}
            placeholder={selected.placeholder}
            value={accountRef}
            onChangeText={setAccountRef}
          />

          {selected.category !== 'AIRTIME' ? (
            <PrimaryButton
              label={t.lookupSubscriber}
              variant="secondary"
              loading={loading}
              onPress={handleLookup}
            />
          ) : null}
          {subscriberInfo ? (
            <Text style={styles.subscriberOk}>{subscriberInfo}</Text>
          ) : null}

          <Text style={styles.label}>Montant (FCFA) — 0 F de frais</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: 5000"
            keyboardType="number-pad"
            value={amountInput}
            onChangeText={setAmountInput}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {notice ? (
            <View style={styles.noticeBox}>
              <Ionicons name="information-circle-outline" size={18} color={Colors.warning} />
              <Text style={styles.noticeText}>{notice}</Text>
            </View>
          ) : null}

          <PrimaryButton
            label={`Payer ${amountXof > 0 ? formatXof(amountXof) : ''}`}
            onPress={handlePayRequest}
          />
        </View>
      </ScrollView>

      <PinPadModal
        visible={pinOpen}
        title={`Payer ${selected.displayName}`}
        subtitle={`Montant: ${formatXof(amountXof)} • Frais: 0 FCFA`}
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
    gap: Spacing.base,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Colors.subtle,
    padding: 4,
    borderRadius: Radii.md,
  },
  segBtn: { flex: 1, paddingVertical: 10, alignItems: 'center', borderRadius: Radii.sm },
  segActive: { backgroundColor: Colors.card },
  segText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  segTextActive: { color: Colors.primary, fontWeight: '700' },
  billerGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  billerChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: Radii.md,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  billerChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  billerText: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  billerTextActive: { color: Colors.white },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  label: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
  input: {
    height: 50,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    fontSize: 15,
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  error: { color: Colors.error, fontSize: 13 },
  subscriberOk: { color: Colors.primary, fontSize: 13, fontWeight: '700' },
  noticeBox: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: Colors.warningBg,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  noticeText: { flex: 1, fontSize: 13, color: '#92400E', lineHeight: 19 },
});
