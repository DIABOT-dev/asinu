import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, AppState, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';
import { DoctorRatingStars } from './DoctorRatingStars';

export type DoctorReview = { score: number; comment: string | null; createdAt: string };

const advanceDelayMs = 4500;
const nextCardPeek = 20;

export function DoctorReviewCarousel({ reviews, inView }: { reviews: DoctorReview[]; inView: boolean }) {
  const { t, i18n } = useTranslation('home');
  const { colors, isDark } = useThemeColors();
  const reducedMotion = useReducedMotion();
  const scroll = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [readingWithVoice, setReadingWithVoice] = useState(false);
  const multiple = reviews.length > 1;
  const peek = multiple ? nextCardPeek : 0;
  const stride = width - peek;
  const autoplay = multiple && !reducedMotion && !readingWithVoice;
  const slides = autoplay ? [...reviews, reviews[0]] : reviews;

  useEffect(() => {
    let listening = true;
    const subscription = AccessibilityInfo.addEventListener('screenReaderChanged', setReadingWithVoice);
    void AccessibilityInfo.isScreenReaderEnabled().then((enabled) => {
      if (listening) {
        setReadingWithVoice(enabled);
      }
    }).catch(() => {});
    return () => {
      listening = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!autoplay || !inView || dragging || stride <= 0) {
      return;
    }

    const timer = setInterval(() => {
      if (AppState.currentState !== 'active') {
        return;
      }
      if (index === reviews.length) {
        scroll.current?.scrollTo({ x: 0, animated: false });
        setIndex(0);
        return;
      }
      scroll.current?.scrollTo({ x: (index + 1) * stride, animated: true });
    }, advanceDelayMs);

    return () => clearInterval(timer);
  }, [autoplay, dragging, inView, index, reviews.length, stride]);

  return (
    <View
      onLayout={({ nativeEvent }) => {
        const nextWidth = nativeEvent.layout.width;
        if (nextWidth !== width) {
          setWidth(nextWidth);
          setIndex(0);
        }
      }}
    >
      {stride > 0 ? (
        <ScrollView
          key={width}
          ref={scroll}
          horizontal
          snapToInterval={stride}
          decelerationRate="fast"
          contentContainerStyle={{ paddingRight: peek }}
          directionalLockEnabled
          nestedScrollEnabled
          scrollEnabled={multiple}
          showsHorizontalScrollIndicator={false}
          bounces={false}
          scrollEventThrottle={32}
          onScrollBeginDrag={() => setDragging(true)}
          onScrollEndDrag={() => setDragging(false)}
          onScroll={({ nativeEvent }) => {
            const page = Math.round(nativeEvent.contentOffset.x / stride);
            setIndex(Math.max(0, Math.min(page, slides.length - 1)));
          }}
          onMomentumScrollEnd={({ nativeEvent }) => {
            if (autoplay && Math.round(nativeEvent.contentOffset.x / stride) === reviews.length) {
              scroll.current?.scrollTo({ x: 0, animated: false });
              setIndex(0);
            }
          }}
        >
          {slides.map((review, page) => {
            const comment = review.comment?.trim();
            const isCurrent = page === Math.min(index, slides.length - 1);
            const position = page % reviews.length + 1;

            return (
              <View
                key={`${review.createdAt}-${page}`}
                accessibilityElementsHidden={!isCurrent}
                importantForAccessibility={isCurrent ? 'auto' : 'no-hide-descendants'}
                style={{ width: stride, paddingRight: multiple ? 10 : 0 }}
              >
                <View style={[styles.card, { backgroundColor: isDark ? colors.primaryLight : '#e6f4f0' }]}>
                  <View style={styles.cardTop}>
                    <View style={styles.rating}>
                      <DoctorRatingStars rating={review.score} size={18} />
                      <Text
                        accessibilityLabel={t('doctorReviewScore', { score: review.score })}
                        style={[styles.score, { color: colors.textPrimary }]}
                      >
                        {review.score}/5
                      </Text>
                    </View>
                    {multiple ? (
                      <Text
                        accessibilityLabel={t('doctorReviewPosition', { position, count: reviews.length })}
                        style={[styles.pagination, { color: colors.primaryText }]}
                      >
                        {position} / {reviews.length}
                      </Text>
                    ) : null}
                  </View>
                  {comment ? (
                    <Text style={[styles.comment, { color: colors.textPrimary }]}>{comment}</Text>
                  ) : null}
                  <View style={styles.cardFooter}>
                    <View style={styles.reviewer}>
                      <Ionicons name="person-outline" size={18} color={colors.textSecondary} accessible={false} />
                      <Text style={[styles.meta, { color: colors.textSecondary }]}>
                        {t('doctorConsultationAnonymizedReview')}
                      </Text>
                    </View>
                    <Text style={[styles.meta, { color: colors.textSecondary }]}>
                      {new Date(review.createdAt).toLocaleDateString(
                        i18n.language.startsWith('en') ? 'en-US' : 'vi-VN',
                      )}
                    </Text>
                  </View>
                </View>
              </View>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, minHeight: 150, borderRadius: 18, padding: 16, gap: 12, justifyContent: 'space-between' },
  cardTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  score: { fontSize: 15, fontWeight: '700' },
  comment: { fontSize: 16, lineHeight: 24 },
  cardFooter: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 4 },
  reviewer: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  meta: { fontSize: 13, lineHeight: 19, flexShrink: 1 },
  pagination: { fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
