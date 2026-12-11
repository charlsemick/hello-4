import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { BCEAO_TIER_LIMITS, formatXof } from '@/domain/finance';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function KycScreen() {
  const { kycTier, t, backendMode, userId } = useApp();
  const [docType, setDocType] = useState<'CNI' | 'PASSPORT' | 'RESIDENCE_CARD'>('CNI');
  const [docNumber, setDocNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const currentTier = BCEAO_TIER_LIMITS[kycTier];
  const verifiedTier = BCEAO_TIER_LIMITS.TIER_1_VERIFIED;

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={t.kycStatus} />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <Text style={styles.title}>Niveau actuel : {currentTier.labelFr}</Text>
          <Text style={styles.sub}>
            Solde max : {formatXof(currentTier.maxBalanceXof)} • Rechargement mensuel :{' '}
            {formatXof(currentTier.monthlyTopupMaxXof)}
          </Text>
          <Text style={styles.upgradeHint}>
            Après vérification CNI / Passeport (Tier 1 BCEAO) : Solde max{' '}
            {formatXof(verifiedTier.maxBalanceXof)}, Rechargement mensuel{' '}
            {formatXof(verifiedTier.monthlyTopupMaxXof)}.
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.title}>Soumettre une pièce d’identité</Text>
          <View style={styles.docRow}>
            {(
              [
                { k: 'CNI', label: 'CNI' },
                { k: 'PASSPORT', label: 'Passeport' },
                { k: 'RESIDENCE_CARD', label: 'Carte de séjour' },
              ] as const
            ).map((d) => (
              <Pressable
                key={d.k}
                style={[styles.docChip, docType === d.k && styles.docChipActive]}
                onPress={() => setDocType(d.k)}
              >
                <Text style={[styles.docText, docType === d.k && styles.docTextActive]}>
                  {d.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <TextInput
            style={styles.input}
            placeholder="Numéro de la pièce (chiffré au stockage)"
            value={docNumber}
            onChangeText={setDocNumber}
          />

          {notice ? <Text style={styles.notice}>{notice}</Text> : null}

          <PrimaryButton
            label="Envoyer pour vérification"
            loading={loading}
            onPress={async () => {
              setNotice(null);
              if (docNumber.trim().length < 5) {
                setNotice('Veuillez saisir un numéro de pièce valide.');
                return;
              }
              if (backendMode !== 'LIVE_BACKEND') {
                setNotice(t.backendRequiredBody);
                return;
              }
              setLoading(true);
              const res = await KoraPayApi.submitKyc({
                documentType: docType,
                documentNumber: docNumber.trim(),
                documentFrontPath: `${userId}/${docType}_front.jpg`,
                selfiePath: `${userId}/selfie.jpg`,
              });
              setLoading(false);
              if (!res.ok) {
                setNotice(res.errorMessage ?? 'Erreur lors de la soumission KYC.');
                return;
              }
              setNotice(`Dossier KYC enregistré (Statut : ${res.data?.kyc.status}).`);
            }}
          />
        </View>
      </ScrollView>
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
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.sm,
  },
  title: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  sub: { fontSize: 14, color: Colors.textSecondary },
  upgradeHint: { fontSize: 13, color: Colors.primary, fontWeight: '600', marginTop: 4 },
  docRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginVertical: 4 },
  docChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radii.md,
    backgroundColor: Colors.subtle,
  },
  docChipActive: { backgroundColor: Colors.primary },
  docText: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  docTextActive: { color: Colors.white },
  input: {
    height: 48,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.textPrimary,
  },
  notice: { fontSize: 13, color: Colors.warning, lineHeight: 19 },
});
