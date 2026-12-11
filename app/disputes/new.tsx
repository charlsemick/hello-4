import { useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

const REASONS = [
  { code: 'WRONG_RECIPIENT', label: 'Erreur de numéro destinataire' },
  { code: 'UNRECEIVED_SERVICE', label: 'Facture / service non crédité' },
  { code: 'DUPLICATE_DEBIT', label: 'Double débit constaté' },
  { code: 'UNAUTHORIZED', label: 'Opération non autorisée' },
] as const;

export default function NewDisputeScreen() {
  const { referenceCode } = useLocalSearchParams<{ referenceCode?: string }>();
  const { backendMode, t } = useApp();
  const [txRef, setTxRef] = useState(referenceCode ?? '');
  const [reason, setReason] = useState<string>(REASONS[0].code);
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title="Signaler un problème" />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <Text style={styles.label}>Référence de transaction</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: KP-20261211-..."
            value={txRef}
            onChangeText={setTxRef}
          />

          <Text style={styles.label}>Motif</Text>
          <View style={styles.reasonList}>
            {REASONS.map((r) => (
              <Pressable
                key={r.code}
                style={[styles.reasonChip, reason === r.code && styles.reasonActive]}
                onPress={() => setReason(r.code)}
              >
                <Text style={[styles.reasonText, reason === r.code && styles.reasonTextActive]}>
                  {r.label}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Détails</Text>
          <TextInput
            style={[styles.input, styles.textArea]}
            multiline
            placeholder="Décrivez précisément l’incident..."
            value={description}
            onChangeText={setDescription}
          />

          {notice ? <Text style={styles.notice}>{notice}</Text> : null}

          <PrimaryButton
            label="Soumettre la réclamation"
            loading={loading}
            onPress={async () => {
              setNotice(null);
              if (!txRef.trim() || description.trim().length < 10) {
                setNotice('Indiquez la référence et décrivez le problème (min. 10 caractères).');
                return;
              }
              if (backendMode !== 'LIVE_BACKEND') {
                setNotice(t.backendRequiredBody);
                return;
              }
              setLoading(true);
              const res = await KoraPayApi.submitDispute({
                referenceCode: txRef.trim(),
                reasonCode: reason,
                description: description.trim(),
              });
              setLoading(false);
              if (!res.ok) {
                setNotice(res.errorMessage ?? 'Impossible d’enregistrer la réclamation.');
                return;
              }
              setNotice(`Réclamation créée (${res.data?.dispute.id}) — Statut: ${res.data?.dispute.status}`);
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
  },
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
    height: 48,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    color: Colors.textPrimary,
  },
  textArea: { height: 100, paddingTop: 12, textAlignVertical: 'top' },
  reasonList: { gap: 8 },
  reasonChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: Radii.md,
    backgroundColor: Colors.subtle,
  },
  reasonActive: { backgroundColor: Colors.primary },
  reasonText: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  reasonTextActive: { color: Colors.white },
  notice: { fontSize: 13, color: Colors.warning, lineHeight: 19 },
});
