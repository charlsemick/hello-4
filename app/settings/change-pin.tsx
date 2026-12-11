import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { KoraPayApi } from '@/services/api';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function ChangePinScreen() {
  const { backendMode, t } = useApp();
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleSubmit = async () => {
    setError(null);
    setNotice(null);
    if (!/^\d{4}$/.test(currentPin) || !/^\d{4}$/.test(newPin)) {
      setError('Les codes PIN doivent contenir 4 chiffres.');
      return;
    }
    if (newPin !== confirmPin) {
      setError(t.pinMismatch);
      return;
    }
    if (backendMode !== 'LIVE_BACKEND') {
      setNotice(t.backendRequiredBody);
      return;
    }

    setLoading(true);
    const res = await KoraPayApi.changePin({ currentPin, newPin });
    setLoading(false);

    if (!res.ok) {
      setError(res.errorMessage ?? 'Impossible de modifier le code PIN');
      return;
    }
    router.back();
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title="Changer le code PIN" />

      <View style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.label}>Code PIN actuel</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={4}
            placeholder="••••"
            value={currentPin}
            onChangeText={setCurrentPin}
          />

          <Text style={styles.label}>Nouveau code PIN (4 chiffres)</Text>
          <TextInput
            style={styles.input}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={4}
            placeholder="••••"
            value={newPin}
            onChangeText={setNewPin}
          />

          <Text style={styles.label}>Confirmer le nouveau PIN</Text>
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
          {notice ? <Text style={styles.notice}>{notice}</Text> : null}

          <PrimaryButton label={t.confirm} onPress={handleSubmit} loading={loading} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    padding: Spacing.base,
    maxWidth: 520,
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
  label: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  input: {
    height: 50,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 14,
    fontSize: 20,
    letterSpacing: 6,
    textAlign: 'center',
    fontWeight: '700',
    color: Colors.textPrimary,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  error: { color: Colors.error, fontSize: 13 },
  notice: { color: Colors.warning, fontSize: 13, lineHeight: 19 },
});
