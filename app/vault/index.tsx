import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PinPadModal } from '@/components/PinPadModal';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { formatXof } from '@/domain/finance';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function VaultScreen() {
  const { t, coffreBalanceXof, coffreLockedUntil, backendMode, refreshLiveAccount } = useApp();
  const [amountInput, setAmountInput] = useState('');
  const [direction, setDirection] = useState<'TO_COFFRE' | 'FROM_COFFRE'>('TO_COFFRE');
  const [pinOpen, setPinOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState<'TRANSFER' | 'LOCK' | 'UNLOCK'>('TRANSFER');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const amountXof = Number(amountInput.replace(/\D/g, '')) || 0;
  const isLocked = Boolean(coffreLockedUntil && new Date(coffreLockedUntil).getTime() > Date.now());

  const startTransfer = (dir: 'TO_COFFRE' | 'FROM_COFFRE') => {
    setError(null);
    setNotice(null);
    if (amountXof <= 0) {
      setError('Entrez un montant valide en FCFA.');
      return;
    }
    setDirection(dir);
    setPendingAction('TRANSFER');
    setPinOpen(true);
  };

  const handlePinConfirm = async (pin: string) => {
    if (backendMode !== 'LIVE_BACKEND') {
      setPinOpen(false);
      setNotice(`${t.backendRequiredTitle}: ${t.backendRequiredBody}`);
      return;
    }

    setLoading(true);
    let ok = false;
    let errMsg: string | undefined;

    if (pendingAction === 'TRANSFER') {
      const res = await KoraPayApi.executeCoffreTransfer({ direction, amountXof, pin });
      ok = res.ok;
      errMsg = res.errorMessage;
    } else if (pendingAction === 'LOCK') {
      const thirtyDays = new Date(Date.now() + 30 * 86_400_000).toISOString();
      const res = await KoraPayApi.lockCoffre({ lockedUntilIso: thirtyDays, pin });
      ok = res.ok;
      errMsg = res.errorMessage;
    } else {
      const res = await KoraPayApi.unlockCoffre({ pin });
      ok = res.ok;
      errMsg = res.errorMessage;
    }

    setLoading(false);
    if (!ok) {
      setError(errMsg ?? 'Opération refusée');
      return;
    }
    setPinOpen(false);
    setAmountInput('');
    await refreshLiveAccount();
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={t.vaultTitle} />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.heroCard}>
          <View style={styles.row}>
            <Ionicons name="lock-closed" size={20} color="#A7F3D0" />
            <Text style={styles.heroLabel}>{t.vaultSubtitle}</Text>
          </View>
          <Text style={styles.heroBalance}>{formatXof(coffreBalanceXof)}</Text>
          <Text style={styles.lockStatus}>
            {isLocked
              ? `${t.vaultLockedUntil} ${new Date(coffreLockedUntil!).toLocaleDateString('fr-CI')}`
              : 'Coffre débloqué — retraits immédiats à 0 FCFA'}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Montant (FCFA)</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: 25000"
            keyboardType="number-pad"
            value={amountInput}
            onChangeText={setAmountInput}
          />

          <View style={styles.btnRow}>
            <View style={{ flex: 1 }}>
              <PrimaryButton label={t.vaultDeposit} onPress={() => startTransfer('TO_COFFRE')} />
            </View>
            <View style={{ flex: 1 }}>
              <PrimaryButton
                label={t.vaultWithdraw}
                variant="secondary"
                disabled={isLocked}
                onPress={() => startTransfer('FROM_COFFRE')}
              />
            </View>
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {notice ? (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{notice}</Text>
            </View>
          ) : null}
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Verrouillage d’épargne</Text>
          <Text style={styles.note}>
            Bloquer votre coffre empêche les retraits jusqu’à l’échéance. Un déblocage anticipé active un délai avant le prochain blocage (mois suivant).
          </Text>
          {isLocked ? (
            <PrimaryButton
              label={t.vaultUnlock}
              variant="danger"
              onPress={() => {
                setPendingAction('UNLOCK');
                setPinOpen(true);
              }}
            />
          ) : (
            <PrimaryButton
              label={`${t.vaultLock} (30 jours)`}
              variant="secondary"
              onPress={() => {
                setPendingAction('LOCK');
                setPinOpen(true);
              }}
            />
          )}
        </View>
      </ScrollView>

      <PinPadModal
        visible={pinOpen}
        title="Autoriser l’opération Coffre"
        loading={loading}
        errorMessage={error}
        onClose={() => setPinOpen(false)}
        onSubmitPin={handlePinConfirm}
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
  heroCard: {
    backgroundColor: Colors.primaryDark,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heroLabel: { color: '#D1FAE5', fontSize: 13, fontWeight: '600' },
  heroBalance: {
    color: Colors.white,
    fontSize: 30,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  lockStatus: { color: '#A7F3D0', fontSize: 12 },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  label: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  input: {
    height: 50,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    fontSize: 18,
    fontWeight: '700',
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  btnRow: { flexDirection: 'row', gap: 10 },
  note: { fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },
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
