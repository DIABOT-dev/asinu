import { useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { Easing, ReduceMotion, useAnimatedStyle, withTiming } from 'react-native-reanimated';

const dropdownMotion = {
  duration: 340,
  easing: Easing.inOut(Easing.cubic),
  reduceMotion: ReduceMotion.System,
};

export function useDropdownHeight(expanded: boolean) {
  const [contentHeight, setContentHeight] = useState(0);
  const heightStyle = useAnimatedStyle(() => ({
    height: withTiming(expanded ? contentHeight : 0, dropdownMotion),
  }));
  const onLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    setContentHeight(nativeEvent.layout.height);
  };
  return { heightStyle, onLayout };
}
