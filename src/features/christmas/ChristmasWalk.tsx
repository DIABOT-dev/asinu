import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useThemeColors } from '../../hooks/useThemeColors';
import { ChristmasGiftArtwork, christmasPoses } from './ChristmasArtwork';
import { ChristmasMascot } from './ChristmasMascot';

export const christmasWalkHeight = 96;
const poseSize = 74;
const giftSize = 28;
const stepTime = 310;
const entrance = 3_400;
const greetingEnd = 6_400;
const turn = 10_400;
const pauseEnd = 11_500;
const returnEnd = 14_500;
const carry = 15_200;
const arrive = 19_100;
const placed = 20_400;
const duration = 26_000;
const moments = [0, entrance, greetingEnd, turn, pauseEnd, returnEnd, carry, arrive, placed, duration];
const waveFrames = [0, 1, 2, 1];

function isTakingSteps(time: number) {
  'worklet';
  return time >= 0 && (
    time < entrance ||
    (time >= greetingEnd && time < turn) ||
    (time >= pauseEnd && time < returnEnd) ||
    (time >= carry && time < arrive) ||
    time >= placed
  );
}

function StepTrace({ ageIndex, clock, stops, color }: {
  ageIndex: number;
  clock: SharedValue<number>;
  stops: number[];
  color: string;
}) {
  const stamp = useDerivedValue(() => (Math.floor(clock.value / stepTime) - ageIndex) * stepTime);
  const footprint = useAnimatedStyle(() => {
    const time = stamp.value;
    const foot = Math.round(time / stepTime) % 2 === 0 ? 1 : -1;
    const age = (clock.value - time) / (stepTime * 4);
    return {
      opacity: isTakingSteps(time) ? 0.42 * (1 - age) : 0,
      bottom: 5 + foot * 2,
      transform: [
        { translateX: interpolate(time, moments, stops, Extrapolation.CLAMP) + foot * 4 },
        { rotate: foot > 0 ? '-24deg' : '22deg' },
      ],
    };
  });
  const flurry = useAnimatedStyle(() => {
    const time = stamp.value;
    const age = (clock.value - time) / (stepTime * 4);
    const drift = Math.round(time / stepTime) % 2 === 0 ? 1 : -1;
    return {
      opacity: isTakingSteps(time) ? Math.sin(age * Math.PI) * 0.78 : 0,
      transform: [
        { translateX: interpolate(time, moments, stops, Extrapolation.CLAMP) + drift * age * 16 },
        { translateY: -age * 19 },
      ],
    };
  });

  return (
    <>
      <Animated.View style={[styles.footprint, { backgroundColor: color }, footprint]} />
      <Animated.View style={[styles.flurry, flurry]}>
        <Ionicons name="snow-outline" size={9} color={color} />
      </Animated.View>
    </>
  );
}

function WalkScene({ width, giftX, onFinish }: { width: number; giftX?: number; onFinish: () => void }) {
  const { t } = useTranslation('home');
  const { colors, isDark } = useThemeColors();
  const clock = useSharedValue(0);
  const greetingX = width * 0.26;
  const returnX = width * 0.39;
  const giftCenter = Math.min(width - giftSize / 2, Math.max(giftSize / 2, giftX ?? width * 0.76));
  const approach = giftCenter >= returnX ? 1 : -1;
  const stopAtGift = giftCenter - approach * 15;
  const exitSide = giftX === undefined ? 1 : -approach;
  const stops = [
    -poseSize, greetingX, greetingX, width * 0.70, width * 0.70, returnX, returnX,
    stopAtGift, stopAtGift, exitSide > 0 ? width + poseSize : -poseSize,
  ];

  useEffect(() => {
    clock.value = withTiming(duration, { duration, easing: Easing.linear }, (finished) => {
      if (finished) {
        scheduleOnRN(onFinish);
      }
    });
    return () => cancelAnimation(clock);
  }, [clock, onFinish]);

  const frame = useDerivedValue(() => isTakingSteps(clock.value) ? Math.floor(clock.value / 115) % 4 : 3);
  const movement = useAnimatedStyle(() => {
    const time = clock.value;
    const walkingBack = time >= pauseEnd && time < returnEnd;
    const direction = time >= placed ? exitSide : time >= carry ? approach : walkingBack ? -1 : 1;
    const bob = isTakingSteps(time) ? -Math.abs(Math.sin(time / stepTime * Math.PI)) * 2.5 : 0;
    return {
      transform: [
        { translateX: interpolate(time, moments, stops) - poseSize / 2 },
        { translateY: bob },
        { scaleX: direction },
      ],
    };
  });
  const spriteFrame = useDerivedValue(() => {
    const time = clock.value;
    if (time >= entrance && time < greetingEnd) {
      return waveFrames[Math.floor((time - entrance) / 270) % waveFrames.length];
    }
    if (giftX !== undefined && time >= carry && time < placed) {
      return time >= arrive ? 4 : 3;
    }
    return -1;
  });
  const walkPose = useAnimatedStyle(() => ({ opacity: spriteFrame.value < 0 ? 1 : 0 }));
  const actionPose = useAnimatedStyle(() => {
    const index = Math.max(0, spriteFrame.value);
    return {
      opacity: spriteFrame.value >= 0 ? 1 : 0,
      transform: [
        { translateX: -(index % 3) * poseSize },
        { translateY: -Math.floor(index / 3) * poseSize },
      ],
    };
  });
  const greeting = useAnimatedStyle(() => ({
    opacity: interpolate(clock.value, [entrance, entrance + 210, greetingEnd - 360, greetingEnd], [0, 1, 1, 0], Extrapolation.CLAMP),
  }));
  const gift = useAnimatedStyle(() => ({
    opacity: interpolate(clock.value, [placed - 1, placed, duration - 650, duration], [0, 1, 1, 0], Extrapolation.CLAMP),
  }));
  const sparkle = useAnimatedStyle(() => {
    const age = Math.max(0, clock.value - placed);
    const pulse = (Math.cos(age / 160) + 1) / 2;
    return { opacity: 0.33 + pulse * 0.67, transform: [{ scale: 0.72 + pulse * 0.36 }] };
  });

  return (
    <>
      {[0, 1, 2, 3].map((index) => (
        <StepTrace key={index} ageIndex={index} clock={clock} stops={stops} color={isDark ? '#C9EEE6' : '#5AA69B'} />
      ))}
      <Animated.View style={[styles.actor, movement]}>
        <Animated.View style={[styles.walkPose, walkPose]}>
          <ChristmasMascot height={63} frame={frame} />
        </Animated.View>
        <View style={styles.poseViewport}>
          <Animated.Image source={christmasPoses} resizeMode="stretch" style={[styles.poseAtlas, actionPose]} />
        </View>
      </Animated.View>
      <Animated.View style={[styles.greeting, { left: Math.max(4, greetingX - 47), maxWidth: width * 0.72, backgroundColor: colors.surface, borderColor: colors.border }, greeting]}>
        <Text numberOfLines={1} style={[styles.greetingText, { color: colors.primaryText }]}>{t('christmasGreeting')}</Text>
      </Animated.View>
      {giftX !== undefined && (
        <Animated.View style={[styles.gift, { left: giftCenter - giftSize / 2 }, gift]}>
          <ChristmasGiftArtwork size={giftSize} />
          <Animated.View style={[styles.sparkle, sparkle]}>
            <Ionicons name="sparkles" size={15} color={isDark ? '#FFE8A3' : '#B37921'} />
          </Animated.View>
        </Animated.View>
      )}
    </>
  );
}

export function ChristmasWalk({ giftX, giftTileTop, bottomInset = 0, onFinish }: {
  giftX?: number;
  giftTileTop?: number;
  bottomInset?: number;
  onFinish: () => void;
}) {
  const [width, setWidth] = useState(0);
  return (
    <View
      testID={giftX === undefined ? 'christmas-home-walker' : 'christmas-rewards-walker'}
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      style={[styles.track, giftTileTop === undefined ? { bottom: bottomInset } : { top: giftTileTop - christmasWalkHeight + 4 }]}
    >
      {width > 0 && <WalkScene width={width} giftX={giftX} onFinish={onFinish} />}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { position: 'absolute', left: 0, right: 0, height: christmasWalkHeight, overflow: 'hidden', zIndex: 2 },
  actor: { position: 'absolute', left: 0, bottom: 0, width: poseSize, height: poseSize },
  walkPose: { position: 'absolute', bottom: 6, alignSelf: 'center' },
  poseViewport: { width: poseSize, height: poseSize, overflow: 'hidden' },
  poseAtlas: { width: poseSize * 3, height: poseSize * 2 },
  greeting: { position: 'absolute', top: 1, borderRadius: 12, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 9, paddingVertical: 3 },
  greetingText: { fontSize: 12, fontWeight: '700' },
  footprint: { position: 'absolute', left: 0, width: 4, height: 7, borderRadius: 3 },
  flurry: { position: 'absolute', left: 0, bottom: 4 },
  gift: { position: 'absolute', bottom: 3 },
  sparkle: { position: 'absolute', right: -4, top: -9 },
});
