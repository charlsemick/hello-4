import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { BCEAO_TIER_LIMITS, formatIvorianPhone, formatXof } from '@/domain/finance';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function SettingsScreen() {
  const { t, fullName, phoneE164, kycTier, locale, setLocale, devices, signOut } = useApp();
  const tier = BCEAO_TIER_LIMITS[kycTier];

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={t.settingsTitle} />

      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.card}>
          <Text style={styles.name}>{fullName}</Text>
          <Text style={styles.phone}>{formatIvorianPhone(phoneE164)}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>{t.limitsTitle}</Text>
          <Text style={styles.meta}>Statut : {tier.labelFr}</Text>
          <Text style={styles.meta}>Solde maximum : {formatXof(tier.maxBalanceXof)}</Text>
          <Text style={styles.meta}>
            Rechargement mensuel : {formatXof(tier.monthlyTopupMaxXof)}
          </Text>
          <Pressable onPress={() => router.push('/kyc')}>
            <Text style={styles.link}>Augmenter mes plafonds (KYC) →</Text>
          </Pressable>
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>{t.devicesTitle}</Text>
          {devices.map((d) => (
            <View key={d.id} style={styles.deviceRow}>
              <Ionicons name="phone-portrait-outline" size={18} color={Colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.devName}>
                  {d.deviceName} {d.isCurrent ? '(Cet appareil)' : ''}
                </Text>
                <Text style={styles.devSub}>{d.platform}</Text>
              </View>
            </View>
          ))}
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>{t.languageTitle}</Text>
          <View style={styles.langRow}>
            <Pressable
              style={[styles.langBtn, locale === 'fr' && styles.langBtnActive]}
              onPress={() => setLocale('fr')}
            >
              <Text style={[styles.langText, locale === 'fr' && styles.langTextActive]}>
                Français
              </Text>
            </Pressable>
            <Pressable
              style={[styles.langBtn, locale === 'en' && styles.langBtnActive]}
              onPress={() => setLocale('en')}
            >
              <Text style={[styles.langText, locale === 'en' && styles.langTextActive]}>
                English
              </Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.section}>{t.supportTitle}</Text>
          <Text style={styles.meta}>
            En cas d’erreur de transfert, signalez immédiatement la transaction depuis votre reçu pour vérification.
          </Text>
          <PrimaryButton
            label="Ouvrir une réclamation"
            variant="secondary"
            onPress={() => router.push('/disputes/new')}
          />
        </View>

        <PrimaryButton
          label={t.logout}
          variant="danger"
          onPress={async () => {
            await signOut();
            router.replace('/(auth)/welcome');
          }}
        />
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
    paddingBottom: Spacing.xl,
  },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 6,
  },
  name: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary },
  phone: { fontSize: 14, color: Colors.primary, fontWeight: '600' },
  section: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
  meta: { fontSize: 13, color: Colors.textSecondary, lineHeight: 19 },
  link: { fontSize: 13, fontWeight: '700', color: Colors.primary, marginTop: 6 },
  deviceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  devName: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  devSub: { fontSize: 12, color: Colors.textMuted },
  langRow: { flexDirection: 'row', gap: 10 },
  langBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: Radii.md,
    backgroundColor: Colors.subtle,
    alignItems: 'center',
  },
  langBtnActive: { backgroundColor: Colors.primary },
  langText: { fontWeight: '600', color: Colors.textPrimary },
  langTextActive: { color: Colors.white },
});
