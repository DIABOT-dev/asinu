import { useTranslation } from 'react-i18next';
import {
  ActivityIndicator, StyleSheet, View,
  type ActivityIndicatorProps, type StyleProp, type TextStyle,
} from 'react-native';
import { useThemeColors } from '../hooks/useThemeColors';
import { ScaledText } from './ScaledText';

type Props = ActivityIndicatorProps & {
  stacked?: boolean;
  label?: string;
  labelStyle?: StyleProp<TextStyle>;
};

export function LoadingIndicator({
  size = 'small',
  animating = true,
  hidesWhenStopped = true,
  color,
  stacked = size === 'large',
  label: customLabel,
  labelStyle,
  style,
  accessibilityRole = 'progressbar',
  accessibilityLabel,
  accessibilityState,
  accessible = true,
  ...viewProps
}: Props) {
  const { t } = useTranslation('common');
  const { colors } = useThemeColors();
  const label = customLabel || t('loadingIndicator');

  if (!animating && hidesWhenStopped) { return null; }

  return (
    <View
      {...viewProps}
      accessible={accessible}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ ...accessibilityState, busy: animating }}
      style={[styles.row, stacked && styles.stacked, style]}
    >
      <ActivityIndicator
        size={size}
        color={color ?? colors.primary}
        animating={animating}
        hidesWhenStopped={hidesWhenStopped}
        accessible={false}
        importantForAccessibility="no"
      />
      {animating && (
        <ScaledText
          accessible={false}
          style={[styles.label, { color: colors.textSecondary }, labelStyle]}
        >
          {label}
        </ScaledText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    flexWrap: 'wrap',
    columnGap: 6,
    rowGap: 3,
  },
  stacked: { flexDirection: 'column', flexWrap: 'nowrap' },
  label: { flexShrink: 1, fontSize: 12, fontWeight: '600', textAlign: 'center' },
});
