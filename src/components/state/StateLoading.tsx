import { useMemo } from 'react';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { View,StyleSheet } from 'react-native';
import { ScaledText as Text } from '../ScaledText';
import { colors, spacing } from '../../styles';
import { useThemeColors } from '../../hooks/useThemeColors';

type StateLoadingProps = {
  message?: string;
  overlay?: boolean;
};

export const StateLoading = ({ message, overlay = true }: StateLoadingProps) => {
  const { isDark } = useThemeColors();
  const styles = useMemo(() => StyleSheet.create({
    container: {
      ...(overlay ? StyleSheet.absoluteFill : null),
      padding: spacing.xl,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: overlay
        ? (isDark ? 'rgba(8, 13, 17, 0.68)' : 'rgba(24, 28, 32, 0.52)')
        : 'transparent',
      zIndex: 50,
      elevation: 50,
    },
    indicatorWrap: {
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.sm,
    },
    text: {
      color: overlay ? '#f8fafc' : colors.textSecondary,
      fontSize: 18,
      fontWeight: '700',
    },
  }), [isDark]);

  return (
    <View style={styles.container}>
      <View style={styles.indicatorWrap}>
        <LoadingIndicator color={overlay ? '#d1d5db' : colors.primary} size="large" labelStyle={styles.text} />
        {message && <Text style={styles.text}>{message}</Text>}
      </View>
    </View>
  );
};
