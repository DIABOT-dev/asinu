import { useTranslation } from 'react-i18next';
import { Platform, RefreshControl, type RefreshControlProps, StyleSheet, View } from 'react-native';
import { useThemeColors } from '../hooks/useThemeColors';
import { ScaledText as Text } from './ScaledText';

const androidSpinnerBottom = 64;

export function LabeledRefreshControl({ children, style, titleColor, ...props }: RefreshControlProps) {
  const { t } = useTranslation('common');
  const { colors } = useThemeColors();
  const label = t('loadingIndicator');
  const textColor = titleColor ?? colors.textSecondary;

  if (Platform.OS !== 'android') {
    return <RefreshControl {...props} style={style} title={label} titleColor={textColor} />;
  }

  const labelTop = (props.progressViewOffset ?? 0) + androidSpinnerBottom + 4;
  return (
    <View collapsable={false} style={style}>
      {/* ScrollView supplies its native scroll node as the refresh control's child on Android. */}
      <RefreshControl {...props} style={styles.refresh}>{children}</RefreshControl>
      {props.refreshing && (
        <View pointerEvents="none" style={[styles.labelContainer, { top: labelTop }]}>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.label, { color: textColor, backgroundColor: colors.surface }]}
          >
            {label}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  refresh: { flex: 1 },
  labelContainer: { position: 'absolute', start: 0, end: 0, alignItems: 'center' },
  label: {
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 4,
    fontSize: 14,
    fontWeight: '600',
  },
});
