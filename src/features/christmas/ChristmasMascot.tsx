import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

const sprites = require('../../../assets/images/christmas/asinu-walk.webp');
const spriteCount = 4;
const spriteWidth = 272;
const spriteHeight = 363;

export function ChristmasMascot({ height, walk }: { height: number; walk?: SharedValue<number> }) {
  const scale = height / 290;
  const frameWidth = spriteWidth * scale;
  const frameStyle = useAnimatedStyle(() => {
    const frame = walk ? Math.floor(walk.value * 120) % spriteCount : spriteCount - 1;
    return { transform: [{ translateX: -frame * frameWidth }] };
  });

  return (
    <View pointerEvents="none" accessible={false} style={{ width: frameWidth, height, overflow: 'hidden' }}>
      <Animated.Image
        source={sprites}
        resizeMode="stretch"
        accessible={false}
        style={[{ width: frameWidth * spriteCount, height: spriteHeight * scale, top: -38 * scale }, frameStyle]}
      />
    </View>
  );
}

export function WalkingChristmasMascot({ width, bottom }: { width: number; bottom: number }) {
  const progress = useSharedValue(0);
  const height = 82;
  const leftEdge = -height;

  useEffect(() => {
    progress.value = 0;
    progress.value = withRepeat(withTiming(1, { duration: 22_000, easing: Easing.linear }), -1);
    return () => cancelAnimation(progress);
  }, [progress]);

  const movement = useAnimatedStyle(() => {
    // Walk through the screen in about 12 seconds and pause off-screen between passes.
    const travel = Math.min(1, progress.value / 0.55);
    return {
      opacity: progress.value > 0.55 ? 0 : 1,
      transform: [{ translateX: leftEdge + (width - leftEdge) * travel }],
    };
  });

  return (
    <Animated.View testID="christmas-home-walker" style={[styles.walker, { bottom }, movement]}>
      <ChristmasMascot height={height} walk={progress} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({ walker: { position: 'absolute', left: 0 } });
