import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useThemeColors } from '../../hooks/useThemeColors';
import { ScaledText } from '../ScaledText';

const mascot = require('../../../assets/images/profile/asinu-profile-mascot-v1.webp');
const trackWidth = 160;
const segmentWidth = 86;
const travel = trackWidth - segmentWidth;
const minimumLoadingMs = 2300;

export function useFeatureLoading(pending: boolean) {
  const [minimumTimePending, setMinimumTimePending] = useState(pending);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!pending || timer.current !== null) return;
    setMinimumTimePending(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setMinimumTimePending(false);
    }, minimumLoadingMs);
  }, [pending]);

  useEffect(() => () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  return pending || minimumTimePending;
}

export function FeatureLoadingScreen({
  message,
  onLayout,
  style,
  testID = 'feature-loading-screen',
}: {
  message?: string;
  onLayout?: ViewProps['onLayout'];
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { t } = useTranslation('common');
  const { colors, isDark } = useThemeColors();
  const label = message ?? t('loadingData');
  const reducedMotion = useReducedMotion();
  const offset = useSharedValue(travel / 2);

  useEffect(() => {
    offset.value = travel / 2;
    if (!reducedMotion) {
      offset.value = 0;
      offset.value = withRepeat(
        withTiming(travel, { duration: 1100, easing: Easing.inOut(Easing.sin) }),
        -1,
        true
      );
    }
    return () => cancelAnimation(offset);
  }, [offset, reducedMotion]);

  const motion = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value }],
  }));
  const accent = isDark ? colors.primaryText : '#327771';

  return (
    <View
      testID={testID}
      onLayout={onLayout}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      accessibilityLiveRegion="polite"
      style={[styles.screen, { backgroundColor: isDark ? colors.background : '#F3F7F6' }, style]}
    >
      <Image source={mascot} resizeMode="contain" style={styles.mascot} accessible={false} />
      <ScaledText accessible={false} style={[styles.wordmark, { color: accent }]}>ASINU</ScaledText>
      <View
        accessible={false}
        style={[styles.track, { backgroundColor: isDark ? colors.primaryLight : '#DBE8E5' }]}
      >
        <Animated.View style={[styles.segment, { backgroundColor: accent }, motion]} />
      </View>
      <ScaledText accessible={false} style={[styles.label, { color: isDark ? colors.textSecondary : '#61726E' }]}>
        {label}
      </ScaledText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flexGrow: 1,
    flexShrink: 1,
    alignSelf: 'stretch',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 20,
  },
  mascot: { width: 136, height: 136 },
  wordmark: { fontSize: 27, fontWeight: '700', letterSpacing: 2.6, marginTop: 4 },
  track: { width: trackWidth, height: 5, borderRadius: 3, overflow: 'hidden', marginTop: 17 },
  segment: { width: segmentWidth, height: '100%', borderRadius: 3, alignSelf: 'flex-start' },
  label: { fontSize: 15, marginTop: 17, textAlign: 'center' },
});
