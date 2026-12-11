import { Ionicons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { QrCodeMatrix } from '@/components/QrCodeMatrix';
import { PreviewModeBanner, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { buildPersonalQrUri, formatIvorianPhone } from '@/domain/finance';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function CashInOutScreen() {
  const { userId, phoneE164, fullName } = useApp();

  const qrUri = useMemo(
    () => buildPersonalQrUri({ userId, phoneE164, displayName: fullName }),
    [userId, phoneE164, fullName],
  );

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title="Dépôt & Retrait (Agents)" />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.qrCard}>
          <Text style={styles.badge}>0 FCFA DE FRAIS EN POINT AGRÉÉ</Text>
          <QrCodeMatrix value={qrUri} size={200} />
          <Text style={styles.name}>{fullName}</Text>
          <Text style={styles.phone}>{formatIvorianPhone(phoneE164)}</Text>
          <Text style={styles.hint}>
            Présentez ce code QR à un agent KoraPay CI pour déposer ou retirer des espèces instantanément sans saisir votre numéro.
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.stepHeader}>
            <Ionicons name="arrow-down-circle-outline" size={22} color={Colors.success} />
            <Text style={styles.sectionTitle}>Faire un Dépôt (Cash-In)</Text>
          </View>
          <Text style={styles.stepText}>
            1. Rendez-vous dans un point KoraPay CI avec votre téléphone.{'\n'}
            2. Faites scanner votre code QR par l’agent et remettez les espèces.{'\n'}
            3. Votre solde est crédité instantanément (0 FCFA de frais).
          </Text>
        </View>

        <View style={styles.card}>
          <View style={styles.stepHeader}>
            <Ionicons name="arrow-up-circle-outline" size={22} color={Colors.primary} />
            <Text style={styles.sectionTitle}>Faire un Retrait (Cash-Out)</Text>
          </View>
          <Text style={styles.stepText}>
            1. Faites scanner votre code QR par l’agent et indiquez le montant.{'\n'}
            2. Validez la demande de retrait directement dans votre application avec votre code PIN.{'\n'}
            3. Pour un retrait par code SMS (sans application), présentez le code à 8 chiffres et une pièce d’identité valide.
          </Text>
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
  qrCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 8,
  },
  badge: {
    backgroundColor: Colors.successBg,
    color: Colors.success,
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radii.full,
    marginBottom: 4,
  },
  name: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary, marginTop: 4 },
  phone: { fontSize: 14, fontWeight: '600', color: Colors.primary },
  hint: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', lineHeight: 19 },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 8,
  },
  stepHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  stepText: { fontSize: 13, color: Colors.textSecondary, lineHeight: 21 },
});
