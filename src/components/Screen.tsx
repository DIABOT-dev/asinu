import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useThemeColors } from '../hooks/useThemeColors';
import { useChristmasEnabled } from '../features/christmas/christmas.store';

type ScreenProps = ViewProps & {
  children: ReactNode;
  christmas?: boolean;
};

const christmasScreenColors = ['#DDF4EF', '#EEF9F7', '#F3FBFA'] as const;

/**
 * Screen wrapper — a very soft brand wash keeps screens consistent with home.
 * Cards/panels render trên đó với surface=#ffffff để tạo nhẹ depth.
 */
export const Screen = ({ children, style, christmas }: ScreenProps) => {
  const { colors, isDark } = useThemeColors();
  const enabled = useChristmasEnabled();
  const seasonal = enabled && christmas !== false;
  const seasonalColors = isDark ? ['#142F2D', '#132625', '#151F21'] as const : christmasScreenColors;
  return (
    <LinearGradient
      colors={seasonal ? seasonalColors : [colors.primaryLight, colors.background, colors.background]}
      locations={seasonal ? [0, 0.62, 1] : [0, 0.24, 1]}
      start={{ x: 0, y: 0 }}
      end={{ x: 0, y: 1 }}
      style={[{ flex: 1 }, style]}
    >
      {children}
    </LinearGradient>
  );
};

export function ChristmasBackdrop() {
  const enabled = useChristmasEnabled();
  return enabled ? (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden>
      <Screen christmas>{null}</Screen>
    </View>
  ) : null;
}
