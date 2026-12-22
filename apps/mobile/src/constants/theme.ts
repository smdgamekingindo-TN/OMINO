/**
 * OMINO mobile theme — mirrors the web app tokens (apps/web/src/app/globals.css).
 * Canvas / Iris / Lavender / Midnight palette, same values as the web apps.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#14181F',
    background: '#F7F6FC',
    backgroundElement: '#EFEDFF',
    backgroundSelected: '#DCD7FF',
    textSecondary: '#706D83',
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
  primary: '#6554D9',
  primaryStrong: '#5141C5',
  primarySoft: '#EFEDFF',
  primaryBorder: '#D7D1FF',
  midnight: '#17152B',
  lavender: '#B7ADFF',
  coral: '#FF806E',
  // Backward-compatible aliases for screens not yet migrated.
  green: '#6554D9',
  greenDark: '#5141C5',
  greenSoft: '#EFEDFF',
  yellow: '#17152B',
  canvas: '#F7F6FC',
  page: '#F6F8FA',
  cartCanvas: '#F5F7FD',
  surface: '#FFFFFF',
  border: '#E8E5F2',
  ink: '#14181F',
  title: '#1F1F1F',
  muted: '#706D83',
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

export const OminoBrand = { primary: "#6554D9", primaryStrong: "#5141C5", midnight: "#17152B", lavender: "#EFEDFF", coral: "#FF806E", canvas: "#F7F6FC", ink: "#14181F", muted: "#706D83", border: "#E8E5F2" } as const;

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
