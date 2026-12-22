import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';

export type CallConfigurationIcon =
  | React.ComponentProps<typeof Ionicons>['name']
  | 'bell-ring-outline'
  | 'phone-in-talk-outline';

type Props = {
  icon: CallConfigurationIcon;
  label: string;
  value?: string;
  stacked?: boolean;
  disabled?: boolean;
  expanded?: boolean;
  hint?: string;
  testID?: string;
  onPress: () => void;
};

export function CallConfigurationRow({
  icon, label, value, stacked, disabled, expanded, hint, testID, onPress,
}: Props) {
  const { colors, isDark } = useThemeColors();
  const iconColor = isDark ? colors.primaryText : '#008775';
  return (
    <Pressable
      testID={testID}
      style={[styles.row, disabled && styles.disabled]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityValue={value ? { text: value } : undefined}
      accessibilityHint={hint}
      accessibilityState={{ disabled, expanded }}
      disabled={disabled}
      onPress={onPress}
    >
      {icon === 'bell-ring-outline' || icon === 'phone-in-talk-outline' ? (
        <MaterialCommunityIcons name={icon} size={26} color={iconColor} accessible={false} />
      ) : (
        <Ionicons name={icon} size={26} color={iconColor} accessible={false} />
      )}
      <View style={[styles.details, stacked && value && styles.stacked]}>
        <Text style={[styles.label, { color: isDark ? colors.textPrimary : '#16272d' }]}>{label}</Text>
        {value && (
          <Text style={[styles.value, stacked && styles.stackedValue, { color: isDark ? colors.textSecondary : '#42494d' }]}>
            {value}
          </Text>
        )}
      </View>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-forward'} size={17} color={colors.textPrimary} accessible={false} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 49, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 7 },
  details: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { flex: 1, fontSize: 17, fontWeight: '700' },
  value: { maxWidth: '54%', flexShrink: 1, textAlign: 'right', fontSize: 15 },
  stacked: { flexDirection: 'column', alignItems: 'flex-start', gap: 0 },
  stackedValue: { maxWidth: '100%', textAlign: 'left' },
  disabled: { opacity: 0.55 },
});
