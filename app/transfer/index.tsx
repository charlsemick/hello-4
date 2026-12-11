import { Ionicons } from '@expo/vector-icons';
import * as Contacts from 'expo-contacts';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PinPadModal } from '@/components/PinPadModal';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import {
  calculateP2pFeeXof,
  formatIvorianPhone,
  formatXof,
  normalizeIvorianPhone,
} from '@/domain/finance';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

interface ContactSuggestion {
  name: string;
  phoneE164: string;
}

export default function TransferScreen() {
  const params = useLocalSearchParams<{
    prefillPhone?: string;
    prefillName?: string;
    prefillAmount?: string;
  }>();
  const { t, mainBalanceXof, backendMode, refreshLiveAccount } = useApp();

  const [phoneInput, setPhoneInput] = useState(params.prefillPhone ?? '');
  const [recipientName, setRecipientName] = useState(params.prefillName ?? '');
  const [amountInput, setAmountInput] = useState(params.prefillAmount ?? '');
  const [note, setNote] = useState('');
  const [contacts, setContacts] = useState<ContactSuggestion[]>([]);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [complianceNotice, setComplianceNotice] = useState<string | null>(null);

  const normalizedPhone = useMemo(() => normalizeIvorianPhone(phoneInput), [phoneInput]);
  const amountXof = useMemo(() => {
    const clean = Number(amountInput.replace(/\D/g, ''));
    return Number.isInteger(clean) && clean > 0 ? clean : 0;
  }, [amountInput]);
  const quote = useMemo(() => calculateP2pFeeXof(amountXof), [amountXof]);

  const handleLoadContacts = async () => {
    setError(null);
    if (Platform.OS === 'web') {
      setError('La synchronisation du répertoire est disponible sur l’application mobile iOS/Android.');
      return;
    }
    const { status } = await Contacts.requestPermissionsAsync();
    if (status !== 'granted') {
      setError('Permission contacts refusée.');
      return;
    }
    const { data } = await Contacts.getContactsAsync({
      fields: [Contacts.Fields.Name, Contacts.Fields.PhoneNumbers],
      pageSize: 100,
    });
    const list: ContactSuggestion[] = [];
    for (const c of data) {
      const rawPhone = c.phoneNumbers?.[0]?.number;
      if (!rawPhone) continue;
      const e164 = normalizeIvorianPhone(rawPhone);
      if (e164) {
        list.push({ name: c.name ?? e164, phoneE164: e164 });
      }
    }
    setContacts(list.slice(0, 12));
  };

  const handleReview = () => {
    setError(null);
    setComplianceNotice(null);
    if (!normalizedPhone) {
      setError(t.invalidPhone);
      return;
    }
    if (amountXof <= 0) {
      setError('Entrez un montant valide en FCFA.');
      return;
    }
    if (backendMode === 'LIVE_BACKEND' && quote.totalDebitXof > mainBalanceXof) {
      setError(t.insufficientBalance);
      return;
    }
    setPinModalOpen(true);
  };

  const handleConfirmPin = async (pin: string) => {
    setError(null);
    if (backendMode !== 'LIVE_BACKEND') {
      setPinModalOpen(false);
      setComplianceNotice(`${t.backendRequiredTitle}: ${t.backendRequiredBody}`);
      return;
    }

    setLoading(true);
    const res = await KoraPayApi.executeP2pTransfer({
      recipientPhoneE164: normalizedPhone!,
      amountXof: quote.amountXof,
      pin,
      note: note.trim() || undefined,
    });
    setLoading(false);

    if (!res.ok || !res.data) {
      setError(res.errorMessage ?? 'Échec du transfert');
      return;
    }

    setPinModalOpen(false);
    await refreshLiveAccount();
    router.replace({
      pathname: '/transfer/receipt',
      params: {
        referenceCode: res.data.reference_code,
        counterpartyName: res.data.recipient_name,
        amountXof: String(res.data.amount_xof),
        feeXof: String(res.data.fee_xof),
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
        txType: 'P2P_TRANSFER',
      },
    });
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={t.sendMoneyTitle} />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <Text style={styles.label}>{t.recipientLabel}</Text>
            <Pressable onPress={handleLoadContacts} style={styles.syncBtn}>
              <Ionicons name="people-outline" size={16} color={Colors.primary} />
              <Text style={styles.syncText}>{t.syncContacts}</Text>
            </Pressable>
          </View>

          <TextInput
            style={styles.input}
            placeholder="Ex: +225 07 01 23 45 67"
            keyboardType="phone-pad"
            value={phoneInput}
            onChangeText={setPhoneInput}
          />
          {recipientName ? (
            <Text style={styles.recipientTag}>Destinataire : {recipientName}</Text>
          ) : null}

          {contacts.length > 0 ? (
            <View style={styles.contactsList}>
              {contacts.map((c) => (
                <Pressable
                  key={c.phoneE164}
                  style={styles.contactChip}
                  onPress={() => {
                    setPhoneInput(c.phoneE164);
                    setRecipientName(c.name);
                  }}
                >
                  <Text style={styles.contactName}>{c.name}</Text>
                  <Text style={styles.contactPhone}>{formatIvorianPhone(c.phoneE164)}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          <Text style={styles.label}>{t.amountLabel} (FCFA)</Text>
          <TextInput
            style={styles.amountInput}
            placeholder="0"
            keyboardType="number-pad"
            value={amountInput}
            onChangeText={setAmountInput}
          />

          <View style={styles.quickAmounts}>
            {[2000, 5000, 10000, 25000].map((val) => (
              <Pressable
                key={val}
                style={styles.quickChip}
                onPress={() => setAmountInput(String(val))}
              >
                <Text style={styles.quickChipText}>{formatXof(val, false)} F</Text>
              </Pressable>
            ))}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Note (optionnel)"
            value={note}
            onChangeText={setNote}
            maxLength={140}
          />

          <View style={styles.summaryBox}>
            <View style={styles.sumRow}>
              <Text style={styles.sumLabel}>{t.recipientGetsLabel}</Text>
              <Text style={styles.sumValue}>{formatXof(quote.amountXof)}</Text>
            </View>
            <View style={styles.sumRow}>
              <Text style={styles.sumLabel}>{t.feeLabel}</Text>
              <Text style={styles.sumValue}>{formatXof(quote.feeXof)}</Text>
            </View>
            <View style={[styles.sumRow, styles.sumTotalRow]}>
              <Text style={styles.sumTotalLabel}>{t.totalLabel}</Text>
              <Text style={styles.sumTotalValue}>{formatXof(quote.totalDebitXof)}</Text>
            </View>
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {complianceNotice ? (
            <View style={styles.noticeBox}>
              <Ionicons name="information-circle-outline" size={20} color={Colors.warning} />
              <Text style={styles.noticeText}>{complianceNotice}</Text>
            </View>
          ) : null}

          <PrimaryButton label={t.reviewTransfer} onPress={handleReview} />
        </View>
      </ScrollView>

      <PinPadModal
        visible={pinModalOpen}
        title="Confirmer le transfert"
        subtitle={`Envoi de ${formatXof(quote.amountXof)} (Total ${formatXof(quote.totalDebitXof)})`}
        loading={loading}
        errorMessage={error}
        onClose={() => setPinModalOpen(false)}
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
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  syncBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  syncText: { fontSize: 13, fontWeight: '600', color: Colors.primary },
  input: {
    height: 48,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    fontSize: 15,
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  recipientTag: { fontSize: 13, color: Colors.primary, fontWeight: '600' },
  contactsList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  contactChip: {
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Radii.md,
  },
  contactName: { fontSize: 12, fontWeight: '700', color: Colors.primary },
  contactPhone: { fontSize: 11, color: Colors.textSecondary },
  amountInput: {
    height: 60,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    fontSize: 26,
    fontWeight: '800',
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  quickAmounts: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  quickChip: {
    backgroundColor: Colors.subtle,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radii.full,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  quickChipText: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  summaryBox: {
    backgroundColor: Colors.background,
    borderRadius: Radii.md,
    padding: Spacing.md,
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between' },
  sumLabel: { fontSize: 13, color: Colors.textSecondary },
  sumValue: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  sumTotalRow: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 8,
    marginTop: 2,
  },
  sumTotalLabel: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
  sumTotalValue: { fontSize: 16, fontWeight: '800', color: Colors.primary },
  error: { color: Colors.error, fontSize: 13, fontWeight: '600' },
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
