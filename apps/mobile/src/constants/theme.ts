/**
 * OMINO mobile theme — shared brand tokens.
 * Forest green and fresh botanical neutrals, aligned with the OMINO logo.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#14181F',
    background: '#F5F8F3',
    backgroundElement: '#EAF5E8',
    backgroundSelected: '#D5EACF',
    textSecondary: '#53665A',
  },
  dark: {
    text: '#EDF2F7',
    background: '#101820',
    backgroundElement: '#1A2632',
    backgroundSelected: '#243240',
    textSecondary: '#A6B3C2',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const OminoTheme = {
  primary: '#176B38',
  primaryStrong: '#0D512A',
  primarySoft: '#EAF5E8',
  primaryBorder: '#C9E2C4',
  midnight: '#07391C',
  lavender: '#A5D96B',
  coral: '#FF806E',
  // Backward-compatible aliases for screens not yet migrated.
  green: '#176B38',
  greenDark: '#0D512A',
  greenSoft: '#EAF5E8',
  yellow: '#07391C',
  canvas: '#F5F8F3',
  page: '#F6F8FA',
  cartCanvas: '#F1F6EF',
  surface: '#FFFFFF',
  border: '#DDE7DA',
  ink: '#14181F',
  title: '#1F1F1F',
  muted: '#53665A',
  mutedSoft: '#525C6A',
  zinc: '#71717A',
  dealBlue: '#2563EB',
  rose: '#E11D48',
  roseSoft: '#FFF1F2',
  amber: '#B45309',
  amberSoft: '#FEF3C7',
  red: '#DC2626',
  redSoft: '#FEF2F2',
  star: '#FBBF24',
} as const;

export const OminoBrand = { primary: "#176B38", primaryStrong: "#0D512A", midnight: "#07391C", lavender: "#EAF5E8", coral: "#FF806E", canvas: "#F5F8F3", ink: "#14181F", muted: "#53665A", border: "#DDE7DA" } as const;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
