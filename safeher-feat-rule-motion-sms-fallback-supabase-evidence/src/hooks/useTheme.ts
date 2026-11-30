import { useColorScheme } from 'react-native';

import { palettes, type Palette } from '@/theme/tokens';

/** Resolves the active palette. Defaults to light when the OS reports nothing. */
export function useTheme(): Palette {
  const scheme = useColorScheme();
  return palettes[scheme === 'dark' ? 'dark' : 'light'];
}
