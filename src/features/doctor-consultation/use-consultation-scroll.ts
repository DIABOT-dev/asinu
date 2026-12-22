import { useCallback, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

type ScrollEvent = NativeSyntheticEvent<NativeScrollEvent>;

export function useConsultationScroll() {
  const scrollRef = useRef<ScrollView>(null);
  const followLatest = useRef(true);
  const userScrolling = useRef(false);

  const scrollToLatest = useCallback(() => {
    if (followLatest.current && !userScrolling.current) {
      scrollRef.current?.scrollToEnd({ animated: false });
    }
  }, []);

  const updateFollowLatest = ({ nativeEvent }: ScrollEvent) => {
    const { contentSize, contentOffset, layoutMeasurement } = nativeEvent;
    followLatest.current = contentSize.height - contentOffset.y - layoutMeasurement.height < 80;
  };
  const beginScroll = () => {
    userScrolling.current = true;
    followLatest.current = false;
  };
  const endScroll = (event: ScrollEvent) => {
    userScrolling.current = false;
    updateFollowLatest(event);
  };

  return {
    scrollRef,
    followLatest,
    scrollToLatest,
    scrollHandlers: {
      onContentSizeChange: scrollToLatest,
      onScroll: (event: ScrollEvent) => {
        if (!userScrolling.current) {
          updateFollowLatest(event);
        }
      },
      onScrollBeginDrag: beginScroll,
      onScrollEndDrag: endScroll,
      onMomentumScrollBegin: beginScroll,
      onMomentumScrollEnd: endScroll,
      scrollEventThrottle: 32,
    },
  };
}
