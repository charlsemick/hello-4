import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, PrimaryButton } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { normalizeIvorianPhone } from '@/domain/finance';
import { getSupabaseClient } from '@/services/supabase';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function WelcomeScreen() {
  const { t, locale, setLocale, backendMode, enterPreviewDashboard } = useApp();
  const [phoneInput, setPhoneInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleContinue = async () => {
    setError(null);
    const e164 = normalizeIvorianPhone(phoneInput);
    if (!e164) {
      setError(t.invalidPhone);
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      router.push({ pathname: '/(auth)/otp', params: { phone: e164 } });
      return;
    }

    setLoading(true);
    const { error: otpErr } = await client.auth.signInWithOtp({ phone: e164 });
    setLoading(false);

    if (otpErr) {
      setError(otpErr.message);
      return;
    }
    router.push({ pathname: '/(auth)/otp', params: { phone: e164 } });
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.container}>
          <View style={styles.topRow}>
            <View style={styles.brandBadge}>
              <Ionicons name="wallet-outline" size={22} color={Colors.white} />
              <Text style={styles.brandName}>{t.appName}</Text>
            </View>
            <Pressable
              style={styles.langChip}
              onPress={() => setLocale(locale === 'fr' ? 'en' : 'fr')}
            >
              <Text style={styles.langText}>{locale.toUpperCase()}</Text>
            </Pressable>
          </View>

          <View style={styles.hero}>
            <Text style={styles.heroTitle}>{t.tagline}</Text>
            <Text style={styles.heroSub}>
              Transferts 1% (plafonnés à 5 000 F) • Factures CIE, SODECI, Canal+ & Crédit à 0 F • Coffre épargne sécurisé.
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>{t.phoneLabel}</Text>
            <View style={styles.phoneRow}>
              <View style={styles.prefixBox}>
                <Text style={styles.prefixText}>🇨🇮 +225</Text>
              </View>
              <TextInput
                style={styles.input}
                placeholder={t.phonePlaceholder}
                placeholderTextColor={Colors.textMuted}
                keyboardType="phone-pad"
                value={phoneInput}
                onChangeText={setPhoneInput}
                maxLength={14}
              />
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <PrimaryButton
              label={t.continue}
              onPress={handleContinue}
              loading={loading}
            />

            {backendMode === 'UI_PREVIEW' ? (
              <View style={styles.previewBox}>
                <PrimaryButton
                  label="Explorer l’interface (Aperçu UI)"
                  variant="secondary"
                  onPress={() => {
                    enterPreviewDashboard();
                    router.replace('/(tabs)/home');
                  }}
                />
              </View>
            ) : null}
          </View>

          <Text style={styles.complianceNote}>
            Conforme aux plafonds électroniques BCEAO (XOF). Vos données sont protégées par chiffrement TLS et code secret personnel.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    flexGrow: 1,
    padding: Spacing.lg,
    justifyContent: 'space-between',
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radii.full,
  },
  brandName: { color: Colors.white, fontWeight: '700', fontSize: 16 },
  langChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radii.full,
    backgroundColor: Colors.card,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  langText: { fontWeight: '700', color: Colors.primary, fontSize: 13 },
  hero: { marginVertical: Spacing.xl },
  heroTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: Colors.textPrimary,
    lineHeight: 34,
  },
  heroSub: {
    marginTop: 10,
    fontSize: 15,
    color: Colors.textSecondary,
    lineHeight: 22,
  },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  label: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  phoneRow: { flexDirection: 'row', gap: 10 },
  prefixBox: {
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 12,
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  prefixText: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  input: {
    flex: 1,
    height: 52,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    fontSize: 17,
    fontWeight: '600',
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  error: { color: Colors.error, fontSize: 13, fontWeight: '500' },
  previewBox: { marginTop: 4 },
  complianceNote: {
    textAlign: 'center',
    fontSize: 12,
    color: Colors.textMuted,
    marginTop: Spacing.lg,
  },
});
