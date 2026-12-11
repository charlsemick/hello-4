import { router, useLocalSearchParams } from 'expo-router';
import React, { useState } from 'react';
import { Platform, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function PinSetupScreen() {
  const { phone, fullName } = useLocalSearchParams<{ phone: string; fullName: string }>();
  const { t, locale, backendMode, enterPreviewDashboard, refreshLiveAccount, unlockSession } =
    useApp();

  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSavePin = async () => {
    setError(null);
    if (!/^\d{4}$/.test(pin)) {
      setError('Le code PIN doit contenir exactement 4 chiffres.');
      return;
    }
    if (pin !== confirmPin) {
      setError(t.pinMismatch);
      return;
    }

    if (backendMode === 'UI_PREVIEW') {
      enterPreviewDashboard(phone || '+2250700000000', fullName || 'Kouadio Yao');
      router.replace('/(tabs)/home');
      return;
    }

    setLoading(true);
    const res = await KoraPayApi.provisionAndSetPin({
      phoneE164: phone ?? '',
      fullName: fullName ?? 'Utilisateur KoraPay',
      pin,
      language: locale,
      platform: Platform.OS,
    });
    setLoading(false);

    if (!res.ok) {
      setError(res.errorMessage ?? 'Erreur lors de la création du PIN.');
      return;
    }

    await refreshLiveAccount();
    unlockSession();
    router.replace('/(tabs)/home');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={t.pinSetupTitle} />
      <View style={styles.container}>
        <Text style={styles.sub}>{t.pinSetupSubtitle}</Text>
        <View style={styles.card}>
          <Text style={styles.label}>Nouveau code PIN (4 chiffres)</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={4}
            placeholder="••••"
            value={pin}
            onChangeText={setPin}
          />

          <Text style={styles.label}>{t.pinConfirmTitle}</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={4}
            placeholder="••••"
            value={confirmPin}
            onChangeText={setConfirmPin}
          />

          {error ? <Text style={styles.error}>{error}</Text> : null}

          <PrimaryButton label={t.confirm} onPress={handleSavePin} loading={loading} />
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
  sub: { fontSize: 15, color: Colors.textSecondary },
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
    fontSize: 22,
    letterSpacing: 8,
    textAlign: 'center',
    fontWeight: '700',
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  error: { color: Colors.error, fontSize: 13 },
});
