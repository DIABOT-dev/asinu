import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useIsFocused } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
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
import { ChristmasDecorations } from '../../features/christmas/ChristmasDecorations';
import { ChristmasMascot } from '../../features/christmas/ChristmasMascot';
import { useChristmasEnabled } from '../../features/christmas/christmas.store';
import { LoadingIndicator } from '../LoadingIndicator';
import { Screen } from '../Screen';
import { ScaledText } from '../ScaledText';
import { ScreenBackButton } from '../ScreenHeaderButton';

const mascot = require('../../../assets/images/profile/asinu-profile-mascot-v1.webp');
const trackWidth = 160;
const segmentWidth = 86;
const travel = trackWidth - segmentWidth;
const minimumLoadingMs = 2300;

type LoadingContentProps = {
  message?: string;
  onBack?: () => void;
  onLayout?: ViewProps['onLayout'];
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

type LoadingPresentation = Pick<LoadingContentProps, 'message' | 'onBack' | 'testID'>;
type PresentLoading = (presentation: LoadingPresentation) => () => void;
const LoadingPresentationContext = createContext<{ showBrand: boolean; present: PresentLoading } | null>(null);
// Route names are stable across mounts. The set lasts for the running JS app.
const openedFeatures = new Set<string>();

export function renderFeatureLoadingScope({ children, route, decoration }: {
  children: ReactNode; route: { name: string }; decoration?: ReactNode;
}) {
  return <FeatureLoadingScope feature={route.name} decoration={decoration}>{children}</FeatureLoadingScope>;
}

export function FeatureLoadingScope({ children, feature, decoration }: {
  children: ReactNode; feature: string; decoration?: ReactNode;
}) {
  const focused = useIsFocused();
  const [firstVisit, setFirstVisit] = useState(() => focused && !openedFeatures.has(feature));
  const focusedFeature = useRef<string | null>(null);
  const brandWasVisible = useRef(false);
  const showBrand = focused && firstVisit;
  const [presentations, setPresentations] = useState<LoadingPresentation[]>([]);
  const present = useCallback<PresentLoading>((presentation) => {
    setPresentations(current => [...current, presentation]);
    return () => setPresentations(current => current.filter(entry => entry !== presentation));
  }, []);
  const active = showBrand ? presentations.at(-1) : undefined;
  const context = useMemo(() => ({ showBrand, present }), [showBrand, present]);

  useLayoutEffect(() => {
    if (!focused) {
      focusedFeature.current = null;
      setFirstVisit(false);
    } else if (focusedFeature.current !== feature) {
      focusedFeature.current = feature;
      setFirstVisit(!openedFeatures.has(feature));
      openedFeatures.add(feature);
    }
  }, [feature, focused]);

  useLayoutEffect(() => {
    if (active) {
      brandWasVisible.current = true;
    } else if (brandWasVisible.current) {
      brandWasVisible.current = false;
      setFirstVisit(false);
    }
  }, [active]);

  return (
    <LoadingPresentationContext.Provider value={context}>
      <View style={styles.scene}>
        <View
          style={[styles.scene, active && styles.coveredScene]}
          pointerEvents={active ? 'none' : 'auto'}
          accessibilityElementsHidden={Boolean(active)}
          importantForAccessibility={active ? 'no-hide-descendants' : 'auto'}
        >
          {children}
          {!active && decoration}
        </View>
        {active && (
          <View style={styles.cover} accessibilityViewIsModal>
            <BrandedLoadingScreen {...active} />
          </View>
        )}
      </View>
    </LoadingPresentationContext.Provider>
  );
}

export function useShowsFeatureLoadingBrand() {
  return useContext(LoadingPresentationContext)?.showBrand ?? true;
}

export function useFeatureLoading(pending: boolean) {
  const showBrand = useShowsFeatureLoadingBrand();
  const [minimumTimePending, setMinimumTimePending] = useState(pending && showBrand);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearMinimum = useCallback(() => {
    if (timer.current === null) return;
    clearTimeout(timer.current);
    timer.current = null;
  }, []);

  useEffect(() => {
    if (!showBrand) {
      clearMinimum();
      setMinimumTimePending(false);
      return;
    }
    if (!pending || timer.current !== null) return;
    setMinimumTimePending(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setMinimumTimePending(false);
    }, minimumLoadingMs);
  }, [clearMinimum, pending, showBrand]);
  useEffect(() => clearMinimum, [clearMinimum]);

  return pending || (showBrand && minimumTimePending);
}

export function FeatureLoadingScreen(props: LoadingContentProps) {
  const scope = useContext(LoadingPresentationContext);
  if (!scope) return <BrandedLoadingScreen {...props} />;
  if (!scope.showBrand) {
    return (
      <LoadingIndicator
        label={props.message}
        onLayout={props.onLayout}
        style={[styles.inline, props.style]}
        testID={props.testID ?? 'feature-loading-inline'}
      />
    );
  }
  return <ScopedFeatureLoading {...props} present={scope.present} />;
}

function ScopedFeatureLoading({ message, onBack, testID, style, onLayout, present }: LoadingContentProps & { present: PresentLoading }) {
  const focused = useIsFocused();
  const back = useRef(onBack);
  const canGoBack = Boolean(onBack);
  const goBack = useCallback(() => back.current?.(), []);

  useLayoutEffect(() => { back.current = onBack; }, [onBack]);

  useLayoutEffect(() => {
    if (focused) return present({ message, onBack: canGoBack ? goBack : undefined, testID });
  }, [canGoBack, focused, goBack, message, present, testID]);

  return <View style={[styles.screen, style]} onLayout={onLayout} />;
}

export function BrandedLoadingScreen({
  message,
  onBack,
  onLayout,
  style,
  testID = 'feature-loading-screen',
}: LoadingContentProps) {
  const { t } = useTranslation('common');
  const { colors, isDark } = useThemeColors();
  const christmas = useChristmasEnabled();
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
    <View style={[styles.scene, { backgroundColor: isDark ? colors.background : '#F3F7F6' }, style]}>
      <View
        testID={testID}
        onLayout={onLayout}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={label}
        accessibilityState={{ busy: true }}
        accessibilityLiveRegion="polite"
        style={[styles.screen, christmas && styles.foreground]}
      >
        {christmas ? <ChristmasMascot height={136} /> : (
          <Image source={mascot} resizeMode="contain" style={styles.mascot} accessible={false} />
        )}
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
      {christmas && (
        <View style={[StyleSheet.absoluteFill, styles.background]} pointerEvents="none">
          <Screen christmas><ChristmasDecorations /></Screen>
        </View>
      )}
      {onBack && <LoadingBackButton onPress={onBack} />}
    </View>
  );
}

function LoadingBackButton({ onPress }: { onPress: () => void }) {
  const insets = useSafeAreaInsets();
  return <ScreenBackButton onPress={onPress} style={[styles.back, { top: insets.top + 8, left: insets.left + 16 }]} />;
}

const styles = StyleSheet.create({
  scene: { flex: 1 },
  coveredScene: { opacity: 0 },
  cover: { ...StyleSheet.absoluteFill, zIndex: 1 },
  back: { position: 'absolute', zIndex: 2 },
  background: { zIndex: 0 },
  foreground: { zIndex: 1 },
  inline: { flexGrow: 1, paddingVertical: 16 },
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
