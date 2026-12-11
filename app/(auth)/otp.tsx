import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { formatIvorianPhone } from '@/domain/finance';
import { getSupabaseClient } from '@/services/supabase';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function OtpScreen() {
  const { phone } = useLocalSearchParams<{ phone: string }>();
  const { t, backendMode } = useApp();
  const [otp, setOtp] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleVerify = async () => {
    setError(null);
    if (!/^\d{6}$/.test(otp)) {
      setError('Entrez un code OTP à 6 chiffres.');
      return;
    }
    if (fullName.trim().length < 2) {
      setError('Veuillez indiquer votre nom complet.');
      return;
    }

    const client = getSupabaseClient();
    if (!client) {
      setError(t.backendRequiredBody);
      return;
    }

    setLoading(true);
    const { error: verifyErr } = await client.auth.verifyOtp({
      phone: phone ?? '',
      token: otp,
      type: 'sms',
    });
    setLoading(false);

    if (verifyErr) {
      setError(verifyErr.message);
      return;
    }

    router.replace({
      pathname: '/(auth)/pin-setup',
      params: { phone: phone ?? '', fullName: fullName.trim() },
    });
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={t.otpTitle} />
      <View style={styles.container}>
        <Text style={styles.sub}>
          {t.otpSubtitle} <Text style={styles.bold}>{formatIvorianPhone(phone ?? '')}</Text>
        </Text>

        <View style={styles.card}>
          <Text style={styles.label}>Code SMS (6 chiffres)</Text>
          <TextInput
            style={styles.input}
            placeholder="••••••"
            keyboardType="number-pad"
            maxLength={6}
            value={otp}
            onChangeText={setOtp}
          />

          <Text style={styles.label}>Nom complet (pour vos reçus)</Text>
          <TextInput
            style={styles.input}
            placeholder="Ex: Kouadio Yao"
            value={fullName}
            onChangeText={setFullName}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <PrimaryButton
            label={t.confirm}
            onPress={handleVerify}
            loading={loading}
          />

          {backendMode === 'UI_PREVIEW' ? (
            <PrimaryButton
              label="Continuer vers la configuration PIN (Aperçu UI)"
              variant="secondary"
              onPress={() =>
                router.push({
                  pathname: '/(auth)/pin-setup',
                  params: { phone: phone ?? '+2250700000000', fullName: fullName || 'Kouadio Yao' },
                })
              }
            />
          ) : null}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    padding: Spacing.lg,
    maxWidth: 520,
    width: '100%',
    alignSelf: 'center',
    gap: Spacing.md,
  },
  sub: { fontSize: 15, color: Colors.textSecondary, lineHeight: 22 },
  bold: { fontWeight: '700', color: Colors.textPrimary },
  card: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: Spacing.md,
  },
  label: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  input: {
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
  error: { color: Colors.error, fontSize: 13 },
});
