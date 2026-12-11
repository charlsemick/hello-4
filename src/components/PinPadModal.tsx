import { Ionicons } from '@expo/vector-icons';
import * as LocalAuthentication from 'expo-local-authentication';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Colors, Radii, Spacing } from '@/theme/tokens';

interface PinPadModalProps {
  visible: boolean;
  title: string;
  subtitle?: string;
  loading?: boolean;
  errorMessage?: string | null;
  allowBiometric?: boolean;
  onClose: () => void;
  onSubmitPin: (pin: string) => void;
  onBiometricSuccess?: () => void;
}

export function PinPadModal({
  visible,
  title,
  subtitle,
  loading = false,
  errorMessage,
  allowBiometric = false,
  onClose,
  onSubmitPin,
  onBiometricSuccess,
}: PinPadModalProps) {
  const [pin, setPin] = useState('');
  const [biometricAvailable, setBiometricAvailable] = useState(false);

  useEffect(() => {
    if (!visible) {
      setPin('');
      return;
    }
    if (allowBiometric && Platform.OS !== 'web') {
      LocalAuthentication.hasHardwareAsync()
        .then((has) => LocalAuthentication.isEnrolledAsync().then((enr) => has && enr))
        .then((ok) => setBiometricAvailable(ok))
        .catch(() => setBiometricAvailable(false));
    }
  }, [visible, allowBiometric]);

  const handleDigit = (digit: string) => {
    if (loading || pin.length >= 4) return;
    const next = pin + digit;
    setPin(next);
    if (next.length === 4) {
      onSubmitPin(next);
    }
  };

  const handleBackspace = () => {
    if (loading) return;
    setPin((prev) => prev.slice(0, -1));
  };

  const handleBiometric = async () => {
    if (!biometricAvailable || !onBiometricSuccess) return;
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: title,
      cancelLabel: 'Annuler',
    });
    if (res.success) {
      onBiometricSuccess();
    }
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>{title}</Text>
            <Pressable onPress={onClose} hitSlop={12} accessibilityLabel="Fermer">
              <Ionicons name="close" size={24} color={Colors.textSecondary} />
            </Pressable>
          </View>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

          <View style={styles.dotsRow}>
            {[0, 1, 2, 3].map((idx) => (
              <View
                key={idx}
                style={[styles.dot, idx < pin.length && styles.dotFilled]}
              />
            ))}
          </View>

          {loading ? <ActivityIndicator color={Colors.primary} style={styles.loader} /> : null}
          {errorMessage ? <Text style={styles.error}>{errorMessage}</Text> : null}

          <View style={styles.grid}>
            {keys.map((k) => (
              <Pressable
                key={k}
                style={({ pressed }) => [styles.keyBtn, pressed && styles.keyBtnPressed]}
                onPress={() => handleDigit(k)}
              >
                <Text style={styles.keyText}>{k}</Text>
              </Pressable>
            ))}

            <Pressable
              style={styles.keyBtn}
              onPress={handleBiometric}
              disabled={!biometricAvailable}
            >
              {biometricAvailable ? (
                <Ionicons name="finger-print" size={26} color={Colors.primary} />
              ) : (
                <View />
              )}
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.keyBtn, pressed && styles.keyBtnPressed]}
              onPress={() => handleDigit('0')}
            >
              <Text style={styles.keyText}>0</Text>
            </Pressable>

            <Pressable
              style={({ pressed }) => [styles.keyBtn, pressed && styles.keyBtnPressed]}
              onPress={handleBackspace}
            >
              <Ionicons name="backspace-outline" size={24} color={Colors.textPrimary} />
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 31, 28, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.card,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    padding: Spacing.lg,
    paddingBottom: Spacing.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13,
    color: Colors.textSecondary,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 16,
    marginVertical: Spacing.lg,
  },
  dot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: Colors.primary,
    backgroundColor: 'transparent',
  },
  dotFilled: {
    backgroundColor: Colors.primary,
  },
  loader: {
    marginBottom: Spacing.sm,
  },
  error: {
    textAlign: 'center',
    color: Colors.error,
    fontSize: 13,
    marginBottom: Spacing.md,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
  },
  keyBtn: {
    width: '31%',
    height: 56,
    borderRadius: Radii.md,
    backgroundColor: Colors.subtle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyBtnPressed: {
    backgroundColor: Colors.primaryLight,
  },
  keyText: {
    fontSize: 22,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
});
