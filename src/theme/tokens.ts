/**
 * KoraPay CI — Original Design System Tokens
 * Emerald / Ivory / Terracotta Gold aesthetic (zero Wave proprietary assets).
 */
export const Colors = {
  primary: '#0B6E5C',
  primaryDark: '#074D40',
  primaryLight: '#E6F3F0',
  accent: '#F59E0B',
  accentLight: '#FEF3C7',
  background: '#F7F9F8',
  card: '#FFFFFF',
  subtle: '#EEF3F1',
  border: '#DCE5E2',
  textPrimary: '#0F1F1C',
  textSecondary: '#526662',
  textMuted: '#7F918D',
  success: '#10B981',
  successBg: '#ECFDF5',
  error: '#DC2626',
  errorBg: '#FEF2F2',
  warning: '#D97706',
  warningBg: '#FFFBEB',
  white: '#FFFFFF',
} as const;

export const Spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  base: 16,
  lg: 24,
  xl: 32,
} as const;

export const Radii = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  full: 999,
} as const;
