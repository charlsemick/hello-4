import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PinPadModal } from '@/components/PinPadModal';
import { PreviewModeBanner, PrimaryButton } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { formatIvorianPhone } from '@/domain/finance';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function UnlockScreen() {
  const { t, fullName, phoneE164, backendMode, unlockSession, signOut } = useApp();
  const [padOpen, setPadOpen] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePinSubmit = async (pin: string) => {
    setError(null);
    if (backendMode === 'UI_PREVIEW') {
      unlockSession();
      router.replace('/(tabs)/home');
      return;
    }

    setLoading(true);
    const res = await KoraPayApi.verifyPin(pin);
    setLoading(false);

    if (!res.ok) {
      setError(res.errorMessage ?? 'Code PIN incorrect');
      return;
    }
    unlockSession();
    router.replace('/(tabs)/home');
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <View style={styles.container}>
        <View style={styles.avatar}>
          <Ionicons name="lock-closed" size={32} color={Colors.primary} />
        </View>
        <Text style={styles.title}>
          {t.unlockTitle}, {fullName}
        </Text>
        <Text style={styles.phone}>{formatIvorianPhone(phoneE164)}</Text>

        <View style={styles.actions}>
          <PrimaryButton label="Entrer mon code PIN" onPress={() => setPadOpen(true)} />
          <PrimaryButton label={t.logout} variant="secondary" onPress={signOut} />
        </View>
      </View>

      <PinPadModal
        visible={padOpen}
        title={t.unlockTitle}
        subtitle={t.unlockSubtitle}
        loading={loading}
        errorMessage={error}
        allowBiometric
        onClose={() => setPadOpen(false)}
        onSubmitPin={handlePinSubmit}
        onBiometricSuccess={() => {
          unlockSession();
          router.replace('/(tabs)/home');
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.sm,
  },
  title: { fontSize: 22, fontWeight: '700', color: Colors.textPrimary },
  phone: { fontSize: 15, color: Colors.textSecondary, marginBottom: Spacing.lg },
  actions: { width: '100%', maxWidth: 340, gap: Spacing.md },
});
