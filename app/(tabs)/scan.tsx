import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { QrCodeMatrix } from '@/components/QrCodeMatrix';
import { PreviewModeBanner, PrimaryButton, ScreenHeader } from '@/components/UiPrimitives';
import { useApp } from '@/context/AppContext';
import { buildPersonalQrUri, formatIvorianPhone, parseKoraPayQr } from '@/domain/finance';
import { Colors, Radii, Spacing } from '@/theme/tokens';

export default function ScanScreen() {
  const { userId, phoneE164, fullName, t } = useApp();
  const [mode, setMode] = useState<'SCAN' | 'MY_QR'>('SCAN');
  const [permission, requestPermission] = useCameraPermissions();
  const [manualQr, setManualQr] = useState('');
  const [scanError, setScanError] = useState<string | null>(null);

  const personalQr = useMemo(
    () => buildPersonalQrUri({ userId, phoneE164, displayName: fullName }),
    [userId, phoneE164, fullName],
  );

  const handleDecoded = (raw: string) => {
    setScanError(null);
    const parsed = parseKoraPayQr(raw.trim());
    if (!parsed) {
      setScanError('Code QR KoraPay non reconnu ou expiré.');
      return;
    }
    if (parsed.kind === 'merchant') {
      router.push({
        pathname: '/payments/merchant',
        params: {
          qrToken: parsed.targetId,
          merchantName: parsed.label ?? 'Marchand KoraPay',
          fixedAmount: parsed.amountXof ? String(parsed.amountXof) : '',
        },
      });
      return;
    }
    router.push({
      pathname: '/transfer',
      params: {
        prefillPhone: parsed.phoneE164 ?? '',
        prefillName: parsed.label ?? '',
        prefillAmount: parsed.amountXof ? String(parsed.amountXof) : '',
      },
    });
  };

  return (
    <SafeAreaView style={styles.safe}>
      <PreviewModeBanner />
      <ScreenHeader title={t.tabScan} showBack={false} />

      <View style={styles.container}>
        <View style={styles.segmented}>
          <Pressable
            style={[styles.segBtn, mode === 'SCAN' && styles.segBtnActive]}
            onPress={() => setMode('SCAN')}
          >
            <Text style={[styles.segText, mode === 'SCAN' && styles.segTextActive]}>
              Scanner un QR
            </Text>
          </Pressable>
          <Pressable
            style={[styles.segBtn, mode === 'MY_QR' && styles.segBtnActive]}
            onPress={() => setMode('MY_QR')}
          >
            <Text style={[styles.segText, mode === 'MY_QR' && styles.segTextActive]}>
              Mon Code QR
            </Text>
          </Pressable>
        </View>

        {mode === 'MY_QR' ? (
          <View style={styles.myQrCard}>
            <Text style={styles.name}>{fullName}</Text>
            <Text style={styles.phone}>{formatIvorianPhone(phoneE164)}</Text>
            <QrCodeMatrix value={personalQr} size={220} />
            <Text style={styles.hint}>{t.personalQrHint}</Text>
          </View>
        ) : (
          <View style={styles.scannerBox}>
            {Platform.OS !== 'web' && permission?.granted ? (
              <CameraView
                style={styles.camera}
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={(event) => handleDecoded(event.data)}
              />
            ) : (
              <View style={styles.permissionCard}>
                <Ionicons name="camera-outline" size={40} color={Colors.primary} />
                <Text style={styles.permText}>
                  {Platform.OS === 'web'
                    ? 'Le lecteur caméra natif est disponible sur iOS/Android. Sur le web, collez un lien QR KoraPay pour tester le parseur :'
                    : 'Autorisez l’accès à la caméra pour scanner les codes QR.'}
                </Text>
                {Platform.OS !== 'web' ? (
                  <PrimaryButton label="Activer la caméra" onPress={requestPermission} />
                ) : (
                  <View style={{ width: '100%', gap: 10 }}>
                    <TextInput
                      style={styles.input}
                      placeholder="korapay://v1/pay?t=p2p&uid=123&ph=%2B2250701234567&name=Awa"
                      value={manualQr}
                      onChangeText={setManualQr}
                      autoCapitalize="none"
                    />
                    <PrimaryButton
                      label="Valider le QR"
                      onPress={() => handleDecoded(manualQr)}
                    />
                  </View>
                )}
              </View>
            )}
            {scanError ? <Text style={styles.error}>{scanError}</Text> : null}
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  container: {
    flex: 1,
    padding: Spacing.base,
    maxWidth: 580,
    width: '100%',
    alignSelf: 'center',
    gap: Spacing.base,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Colors.subtle,
    padding: 4,
    borderRadius: Radii.md,
  },
  segBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: Radii.sm,
  },
  segBtnActive: { backgroundColor: Colors.card },
  segText: { fontWeight: '600', color: Colors.textSecondary },
  segTextActive: { color: Colors.primary, fontWeight: '700' },
  myQrCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: Spacing.sm,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  name: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary },
  phone: { fontSize: 14, fontWeight: '600', color: Colors.primary, marginBottom: 6 },
  hint: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', marginTop: 8 },
  scannerBox: { flex: 1, gap: Spacing.md },
  camera: { flex: 1, borderRadius: Radii.xl, overflow: 'hidden', minHeight: 340 },
  permissionCard: {
    backgroundColor: Colors.card,
    borderRadius: Radii.xl,
    padding: Spacing.lg,
    alignItems: 'center',
    gap: Spacing.md,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  permText: { textAlign: 'center', color: Colors.textSecondary, fontSize: 14, lineHeight: 20 },
  input: {
    height: 48,
    backgroundColor: Colors.subtle,
    borderRadius: Radii.md,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    fontSize: 13,
    color: Colors.textPrimary,
  },
  error: { color: Colors.error, textAlign: 'center', fontWeight: '600' },
});
