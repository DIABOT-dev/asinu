import React, { type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { ScaledText as Text } from './ScaledText';
import { useThemeColors } from '../hooks/useThemeColors';

export function QuickActionTile({ label, icon, onPress, onLayout, style, testID, accessibilityLabel,
  expanded, badgeCount, disabled = false, busy = false, hint, framed = true }: {
  label: string;
  icon: ReactNode;
  onPress: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
  expanded?: boolean;
  badgeCount?: number;
  disabled?: boolean;
  busy?: boolean;
  hint?: string;
  framed?: boolean;
}) {
  const { colors, isDark } = useThemeColors();
  return <Pressable testID={testID} accessibilityRole="button"
    accessibilityLabel={accessibilityLabel || label} accessibilityHint={hint}
    accessibilityState={{ expanded, disabled, busy }} disabled={disabled}
    onPress={onPress} onLayout={onLayout} style={({ pressed }) => [styles.tile, style, { opacity: disabled && !busy ? 0.55 : pressed ? 0.75 : 1 }]}>
    {({ pressed }) => <>
      <View style={[styles.iconSlot, framed && styles.iconFrame, framed && {
        backgroundColor: pressed || expanded ? colors.primaryLight : colors.surface,
        borderColor: expanded ? colors.primaryText : isDark ? colors.border : '#E7F0EC',
        shadowOpacity: isDark ? 0 : 0.05,
      }]}>
        {icon}
        {badgeCount !== undefined && <View pointerEvents="none" accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.badge, { backgroundColor: colors.primaryText, borderColor: colors.surface }]}>
          <Text style={[styles.badgeText, { color: colors.surface }]}>{badgeCount}</Text>
        </View>}
      </View>
      <Text allowFontScaling style={[styles.label, { color: colors.textPrimary }]}>{label}</Text>
      {hint && <Text allowFontScaling style={[styles.hint, { color: colors.textSecondary }]}>{hint}</Text>}
    </>}
  </Pressable>;
}

const styles = StyleSheet.create({
  tile: { alignItems: 'center', minHeight: 112, gap: 10 },
  iconSlot: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center' },
  iconFrame: { borderRadius: 21, borderWidth: 1,
    shadowColor: '#234B42', shadowOffset: { width: 0, height: 4 }, shadowRadius: 10, elevation: 2 },
  label: { fontSize: 14, fontWeight: '600', textAlign: 'center', width: '100%' },
  hint: { fontSize: 12, textAlign: 'center', width: '100%' },
  badge: { position: 'absolute', top: -6, right: -6, minWidth: 24, minHeight: 24,
    paddingHorizontal: 5, borderRadius: 16, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontWeight: '700' },
});
