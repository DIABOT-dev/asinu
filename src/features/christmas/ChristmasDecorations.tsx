import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../../hooks/useThemeColors';
import { getBottomTabBarHeight } from '../../styles';
import { useChristmasEnabled } from './christmas.store';
import { WalkingChristmasMascot } from './ChristmasMascot';

const branch = require('../../../assets/images/christmas/spruce-corner.webp');
const snowDots = [0.04, 0.13, 0.21, 0.32, 0.41, 0.49, 0.57, 0.66, 0.74, 0.83, 0.91, 0.97];
const edgeDots = [0.025, 0.075, 0.92, 0.96];
const modalDots = [0.02, 0.06, 0.1, 0.15, 0.84, 0.89, 0.94, 0.97];
type Snowflake = { left: `${number}%`; phase: number; size: number };
const snowflakes: Snowflake[] = [
  { left: '11%', phase: 0.14, size: 21 },
  { left: '85%', phase: 0.27, size: 16 },
  { left: '4%', phase: 0.53, size: 17 },
  { left: '90%', phase: 0.66, size: 20 },
  { left: '19%', phase: 0.82, size: 16 },
];
const edgeFlakes: Snowflake[] = [
  { left: '4%', phase: 0.18, size: 14 },
  { left: '92%', phase: 0.42, size: 13 },
  { left: '5%', phase: 0.67, size: 12 },
];
const modalFlakes: Snowflake[] = [
  { left: '4%', phase: 0.16, size: 17 },
  { left: '92%', phase: 0.33, size: 16 },
  { left: '7%', phase: 0.51, size: 14 },
  { left: '86%', phase: 0.67, size: 15 },
  { left: '3%', phase: 0.83, size: 16 },
];

function SnowParticle({ color, height, left, phase, size, progress, flake = false, modal }: {
  color: string;
  height: number;
  left: `${number}%`;
  phase: number;
  size: number;
  progress: SharedValue<number>;
  flake?: boolean;
  modal: boolean;
}) {
  const opacity = modal ? 0.92 : flake ? 0.5 : 0.66;
  const position = useAnimatedStyle(() => {
    const drift = (progress.value + phase) % 1;
    return {
      opacity: interpolate(drift, [0, 0.12, 0.85, 1], [0, opacity, opacity * 0.8, 0]),
      transform: [
        { translateY: drift * (height + size * 2) - size },
        { translateX: Math.sin((drift + phase) * Math.PI * 2) * 10 },
      ],
    };
  });
  return (
    <Animated.View style={[styles.particle, { left, width: size, height: size },
      !flake && { backgroundColor: color }, modal && !flake && styles.modalDot, position]}>
      {flake && <Ionicons name="snow-outline" size={size} color={color} style={modal && styles.modalFlake} />}
    </Animated.View>
  );
}

function FallingSnow({ height, dotColor, flakeColor, flakes, dots, modal }: {
  height: number;
  dotColor: string;
  flakeColor: string;
  flakes: Snowflake[];
  dots: number[];
  modal: boolean;
}) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = withRepeat(withTiming(1, { duration: 16_000, easing: Easing.linear }), -1);
    return () => cancelAnimation(progress);
  }, [progress]);
  return (
    <>
      {flakes.map((flake) => (
        <SnowParticle key={flake.left} {...flake} height={height} color={flakeColor} progress={progress} modal={modal} flake />
      ))}
      {dots.map((left, index) => (
        <SnowParticle
          key={left}
          left={`${left * 100}%`}
          phase={((index * 7) % 13) / 13}
          size={(modal ? 3 : 2) + (index % 3)}
          height={height}
          color={index % 3 === 0 ? flakeColor : dotColor}
          progress={progress}
          modal={modal}
        />
      ))}
    </>
  );
}

export function ChristmasDecorations({ home = false, edgeOnly = false }: { home?: boolean; edgeOnly?: boolean }) {
  const enabled = useChristmasEnabled();
  const focused = useIsFocused();
  return enabled && focused ? <ChristmasScene home={home} edgeOnly={edgeOnly} /> : null;
}

export function ChristmasScene({ home = false, edgeOnly = false, modal = false }: {
  home?: boolean;
  edgeOnly?: boolean;
  modal?: boolean;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const { isDark } = useThemeColors();
  const reduceMotion = useReducedMotion();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const snowColor = modal ? '#E4FFF9' : isDark ? '#D0F2EB' : '#65AAA3';
  const flakes = modal ? modalFlakes : edgeOnly ? edgeFlakes : snowflakes;
  const dots = modal ? modalDots : edgeOnly ? edgeDots : snowDots;

  return (
    <View
      testID="christmas-decorations"
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.scene}
      onLayout={({ nativeEvent: { layout: { height, width } } }) => setSize({ height, width })}
    >
      <Image
        source={branch}
        resizeMode="contain"
        accessible={false}
        style={[styles.branch, (edgeOnly || modal) && styles.smallBranch, { top: Math.max(1, top - 23) }]}
      />
      {reduceMotion && flakes.map(({ left, phase, size }) => (
        <View key={left} style={[styles.flake, { left, top: `${phase * 100}%` }, modal && { opacity: 0.8 }]}>
          <Ionicons name="snow-outline" size={size} color={snowColor} style={modal && styles.modalFlake} />
        </View>
      ))}
      {!reduceMotion && size.height > 0 && (
        <FallingSnow height={size.height} dotColor={isDark ? '#D7EBE8' : '#F9FFFE'} flakeColor={snowColor} flakes={flakes} dots={dots} modal={modal} />
      )}
      {home && !reduceMotion && size.width > 0 && (
        <WalkingChristmasMascot width={size.width} bottom={getBottomTabBarHeight(bottom) + 2} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  scene: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
  branch: { position: 'absolute', right: -6, width: 101, height: 62 },
  smallBranch: { width: 80, height: 48 },
  flake: { position: 'absolute', opacity: 0.34 },
  modalFlake: { textShadowColor: '#236B65', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2 },
  modalDot: { borderWidth: StyleSheet.hairlineWidth, borderColor: '#8FB8B2' },
  particle: { position: 'absolute', top: 0, borderRadius: 8 },
});
