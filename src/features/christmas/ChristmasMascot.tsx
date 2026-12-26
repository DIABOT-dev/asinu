import React from 'react';
import { View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';

const sprites = require('../../../assets/images/christmas/asinu-walk.webp');
const spriteCount = 4;
const spriteWidth = 272;
const spriteHeight = 363;

export function ChristmasMascot({ height, frame }: { height: number; frame?: SharedValue<number> }) {
  const scale = height / 290;
  const frameWidth = spriteWidth * scale;
  const frameStyle = useAnimatedStyle(() => {
    return { transform: [{ translateX: -(frame?.value ?? spriteCount - 1) * frameWidth }] };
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
