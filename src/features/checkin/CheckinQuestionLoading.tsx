import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useIsFocused } from 'expo-router';
import { useTranslation } from 'react-i18next';
import Svg, { Circle } from 'react-native-svg';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { ScaledText as Text } from '../../components/ScaledText';
import type { CheckinQuestionStage } from './wait-for-triage';
// The interview keeps its light mint surface in both app themes.
import { lightColors as colors } from '../../styles/theme';

const RUN_CYCLE = require('../../../assets/images/checkin/asinu-run-cycle.webp');
const RUN_STILL = require('../../../assets/images/checkin/asinu-running.webp');
const SIZE = 164;
const RADIUS = 70;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const LONG_WAIT_MS = 12_000;
const ESTIMATE_TICK_MS = 500;

export function CheckinQuestionLoading({
  first = false,
  active = true,
  stage,
}: {
  first?: boolean;
  active?: boolean;
  stage?: CheckinQuestionStage;
}) {
  const { t } = useTranslation('home');
  const focused = useIsFocused();
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [reducedMotion, setReducedMotion] = useState(true);
  const [longWait, setLongWait] = useState(false);
  const [percent, setPercent] = useState(5);
  const elapsedRef = useRef(0);
  const stageStart = useRef({ stage, elapsed: 0 });
  const spin = useSharedValue(0);
  const playing = active && foreground && focused;
  const animateMascot = playing && !reducedMotion;
  const summarizing = stage === 'generating_conclusion';
  const showEstimate = active && !summarizing && (first || Boolean(stage));
  const spinRing = animateMascot && !showEstimate;
  const title = t(summarizing ? 'checkinGeneratingConclusion'
    : stage === 'generating_questions' ? 'checkinQuestionGenerating'
      : stage === 'reviewing_questions' ? 'checkinQuestionReviewingQuestions'
        : first ? 'checkinQuestionPreparingFirst' : 'checkinQuestionReviewingAnswer');

  useEffect(() => {
    if (!active) {
      return;
    }
    let alive = true;
    let changed = false;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => {
        if (alive && !changed) {
          setReducedMotion(value);
        }
      })
      .catch(() => {});
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      changed = true;
      setReducedMotion(value);
    });
    const app = AppState.addEventListener('change', (state) => setForeground(state === 'active'));
    return () => {
      alive = false;
      motion.remove();
      app.remove();
    };
  }, [active]);

  useEffect(() => {
    if (!playing) {
      return;
    }
    const started = Date.now();
    const previous = elapsedRef.current;
    if (stageStart.current.stage !== stage) {
      stageStart.current = { stage, elapsed: previous };
    }
    let timer: ReturnType<typeof setTimeout> | undefined;

    const update = () => {
      const elapsed = previous + Date.now() - started;
      setLongWait(elapsed >= LONG_WAIT_MS);
      if (showEstimate) {
        // The backend reports stages, so the time within each stage is an
        // estimate. A review retry must not move the visible estimate back.
        const reviewing = stage === 'reviewing_questions';
        const stageElapsed = reviewing ? elapsed - stageStart.current.elapsed : elapsed;
        const from = reviewing ? 72 : 5;
        const to = reviewing ? 96 : 70;
        const estimate = Math.round(from + (to - from) * (1 - Math.exp(-stageElapsed / (reviewing ? 16_000 : 35_000))));
        setPercent(current => Math.max(current, estimate));
        timer = setTimeout(update, ESTIMATE_TICK_MS);
      } else if (elapsed < LONG_WAIT_MS) {
        timer = setTimeout(update, LONG_WAIT_MS - elapsed);
      }
    };

    update();
    return () => {
      elapsedRef.current += Date.now() - started;
      clearTimeout(timer);
    };
  }, [playing, showEstimate, stage]);

  useEffect(() => {
    if (spinRing) {
      spin.value = withRepeat(withTiming(360, { duration: 2600, easing: Easing.linear }), -1, false);
    } else {
      spin.value = 0;
    }
    return () => cancelAnimation(spin);
  }, [spin, spinRing]);

  const ringRotation = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value}deg` }] }));

  return (
    <View style={styles.container} testID="checkin-question-loading">
      <View
        style={styles.stage}
        accessibilityRole="progressbar"
        accessible
        accessibilityLabel={title}
        accessibilityState={{ busy: active }}
        accessibilityValue={showEstimate ? {
          min: 0,
          max: 100,
          now: percent,
          text: t('checkinQuestionLoadingPercent', { percent }),
        } : undefined}
      >
        <Animated.View style={ringRotation} testID="checkin-waiting-ring" accessible={false}>
          <Svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} accessible={false}>
            <Circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              stroke={colors.border}
              strokeWidth={4}
              fill="none"
            />
            <Circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              stroke={colors.primaryText}
              strokeWidth={4}
              fill="none"
              strokeLinecap="round"
              strokeDasharray={`${CIRCUMFERENCE * (showEstimate ? percent / 100 : 0.72)} ${CIRCUMFERENCE}`}
              rotation={-90}
              origin={`${SIZE / 2}, ${SIZE / 2}`}
            />
          </Svg>
        </Animated.View>
        <View style={styles.mascot} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Image
            key={animateMascot ? 'running' : 'still'}
            testID="checkin-question-runner"
            source={animateMascot ? RUN_CYCLE : RUN_STILL}
            style={styles.image}
            contentFit="contain"
            autoplay={animateMascot}
            useAppleWebpCodec={false}
            accessible={false}
          />
        </View>
      </View>
      {showEstimate && (
        <View style={[styles.percent, { backgroundColor: colors.primaryLight }]}
          accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={[styles.number, { color: colors.primaryText }]}>{percent}%</Text>
        </View>
      )}
      <Text style={[styles.loadingLabel, { color: colors.textSecondary }]}>{t('common:loadingIndicator')}</Text>
      <Text
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        style={[styles.title, { color: colors.textPrimary }]}
      >
        {title}
      </Text>
      {(showEstimate || longWait) && <Text style={[styles.detail, { color: colors.textSecondary }]}>
        {[showEstimate && t('checkinQuestionLoadingEstimate'), longWait && t('checkinQuestionLoadingLonger')]
          .filter(Boolean).join('\n')}
      </Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
    alignItems: 'center',
    paddingVertical: 24,
    gap: 12,
  },
  stage: {
    width: SIZE,
    height: SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mascot: { position: 'absolute', top: 20, alignSelf: 'center' },
  image: { width: 124, height: 124 },
  percent: { borderRadius: 24, paddingVertical: 4, paddingHorizontal: 14 },
  number: { fontSize: 22, lineHeight: 30, fontWeight: '700', fontVariant: ['tabular-nums'] },
  title: { width: '100%', fontSize: 22, lineHeight: 30, fontWeight: '700', textAlign: 'center' },
  loadingLabel: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  detail: { width: '100%', fontSize: 15, lineHeight: 23, textAlign: 'center' },
});
