import React, { useCallback, useMemo, useRef, useState } from 'react';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { ScreenBackButton } from '../../src/components/ScreenHeaderButton';
import { ScaledText as Text } from '../../src/components/ScaledText';
import { useThemeColors } from '../../src/hooks/useThemeColors';
import { useGuardedRouter } from '../../src/hooks/useGuardedRouter';
import { appendDistinctPage, SCROLL_PAGE_SIZE, useLoadOnScrollEnd } from '../../src/hooks/useLoadOnScrollEnd';
import { useAuthStore } from '../../src/features/auth/auth.store';
import {
  checkinGiftsApi,
  type CheckinGift,
} from '../../src/features/checkin-rewards/checkin-gifts.api';

const historyChestHeroArt = require('../../assets/images/rewards/history_chest_hero.png');
const fortuneCloverBadgeArt = require('../../assets/images/rewards/fortune_clover_badge.png');
const fortuneHeartBadgeArt = require('../../assets/images/rewards/fortune_heart_badge.png');
const chestArt = require('../../assets/images/rewards/daily_chest.png');

export default function GiftHistoryScreen() {
  const account = useAuthStore((s) => s.profile?.id);
  const token = useAuthStore((s) => s.token);
  return account && token ? (
    <AccountHistory key={String(account)} account={String(account)} token={token} />
  ) : null;
}

function giftPage({ items, nextBefore }: { items: CheckinGift[]; nextBefore: string | null }) {
  const page = items.slice(0, SCROLL_PAGE_SIZE);
  return { items: page, before: items.length > SCROLL_PAGE_SIZE ? page.at(-1)!.day : nextBefore };
}

function fortuneCopy(fortune: CheckinGift['loc']) {
  const text = fortune?.text?.trim() ?? '';
  const paragraphBreak = /\r?\n[^\S\r\n]*\r?\n/.exec(text);
  if (paragraphBreak) {
    return {
      title: text.slice(0, paragraphBreak.index).trim(),
      detail: text.slice(paragraphBreak.index + paragraphBreak[0].length).trim(),
    };
  }
  // Older wish entries stored the greeting and the follow-up as one paragraph.
  const sentences = fortune?.type === 'wish' ? /^(.+?[.!?…]+)\s+(\p{Lu}[\s\S]*)$/u.exec(text) : null;
  return { title: sentences?.[1] ?? text, detail: sentences?.[2] ?? '' };
}

function AccountHistory({ account, token }: { account: string; token: string }) {
  const { t, i18n } = useTranslation('home');
  const { colors, isDark = false } = useThemeColors();
  const insets = useSafeAreaInsets();
  const router = useGuardedRouter();
  const generation = useRef(0);
  const nextBefore = useRef<string | null>(null);
  const requestPending = useRef(false);
  const [page, setPage] = useState<{ token: string; items: CheckinGift[] } | null>(null);
  const items = page?.token === token ? page.items : [];
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<'initial' | 'next' | null>(null);
  const [reload, setReload] = useState(0);

  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(i18n.language, {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'long',
  }), [i18n.language]);
  const accent = isDark ? colors.primaryText : '#007c70';
  const sameSession = useCallback(() => {
    const auth = useAuthStore.getState();
    return String(auth.profile?.id) === account && auth.token === token;
  }, [account, token]);

  useFocusEffect(
    useCallback(() => {
      const version = ++generation.current;
      const current = () => version === generation.current && sameSession();
      requestPending.current = true;
      nextBefore.current = null;
      setBusy(true);
      setError(null);
      checkinGiftsApi
        .history(undefined, SCROLL_PAGE_SIZE)
        .then((result) => {
          if (current()) {
            const first = giftPage(result);
            setPage({ token, items: first.items });
            nextBefore.current = first.before;
          }
        })
        .catch(() => {
          if (current()) setError('initial');
        })
        .finally(() => {
          if (current()) {
            requestPending.current = false;
            setBusy(false);
          }
        });
      return () => {
        generation.current++;
        nextBefore.current = null;
        requestPending.current = false;
      };
    }, [sameSession, token, reload, i18n.language])
  );

  const loadMore = async () => {
    const before = nextBefore.current;
    if (!before || requestPending.current || page?.token !== token || !sameSession()) return;
    const requestGeneration = generation.current;
    const current = () =>
      requestGeneration === generation.current && sameSession();
    requestPending.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = giftPage(await checkinGiftsApi.history(before, SCROLL_PAGE_SIZE));
      if (!current()) return;
      setPage((previous) => ({
        token,
        items: appendDistinctPage(previous?.items ?? [], result.items),
      }));
      nextBefore.current = result.before === before ? null : result.before;
    } catch {
      if (current()) setError('next');
    } finally {
      if (current()) {
        requestPending.current = false;
        setBusy(false);
      }
    }
  };
  const pagingScroll = useLoadOnScrollEnd(() => {
    if (!error) {
      void loadMore();
    }
  }, `${reload}:${i18n.language}`, page?.token === token && nextBefore.current !== null);

  return (
    <LinearGradient
      colors={isDark ? [colors.primaryLight, colors.background] : ['#e9f6f2', '#edf7f5']}
      style={[styles.screen, {
        paddingTop: insets.top + 2,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }]}
    >
      <View style={styles.headerContainer}>
        <View style={styles.headerSide}>
          <ScreenBackButton
            iconColor={accent}
            style={styles.backButton}
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace('/home')
            }
          />
        </View>
        <Text
          accessibilityRole="header"
          style={[styles.headerTitle, { color: colors.textPrimary }]}
        >
          {t('checkinGift.collection')}
        </Text>
        <Image
          source={historyChestHeroArt}
          style={styles.headerHeroArt}
          contentFit="contain"
          accessible={false}
        />
      </View>

      <FlatList
        style={styles.list}
        data={items}
        keyExtractor={(item) => item.id}
        {...pagingScroll.scrollProps}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.listContent, pagingScroll.minimumContentSize]}
        renderItem={({ item, index }) => {
          const dateObj = new Date(item.day + 'T12:00:00+07:00');
          const formattedDate = Number.isNaN(dateObj.getTime()) ? item.day : dateFormatter.format(dateObj);
          const date = i18n.language.startsWith('vi') ? formattedDate.replace(/^ngày\s+/i, '') : formattedDate;
          const displayDate =
            date.charAt(0).toLocaleUpperCase(i18n.language) + date.slice(1);
          const { title, detail } = fortuneCopy(item.loc);
          const badgeImage =
            index % 2 === 0 ? fortuneCloverBadgeArt : fortuneHeartBadgeArt;

          return (
            <View
              style={[
                styles.fortuneCard,
                { backgroundColor: isDark ? colors.surface : '#f8fcfb' },
              ]}
            >
              <View style={styles.cardHeading}>
                <View style={styles.cardCopy}>
                  <View style={styles.dateRow}>
                    <Ionicons name="calendar-outline" size={18} color={accent} accessible={false} />
                    <Text style={[styles.dateText, { color: accent }]}>
                      {t('checkinGift.historyDay', { date: displayDate })}
                    </Text>
                  </View>
                  {!!title && (
                    <Text style={[styles.fortuneTitle, { color: colors.textPrimary }]}>
                      {title}
                    </Text>
                  )}
                </View>
                <Image
                  source={badgeImage}
                  style={styles.cardBadgeArt}
                  contentFit="contain"
                  accessible={false}
                />
              </View>
              {!!detail && (
                <Text style={[styles.fortuneDetail, { color: colors.textPrimary }]}>
                  {detail}
                </Text>
              )}

              {/* Draw ticket details if present */}
              {!!item.ticket && (
                <View
                  style={[
                    styles.ticketBox,
                    {
                      backgroundColor: isDark
                        ? 'rgba(20, 184, 166, 0.12)'
                        : '#f0fdfa',
                    },
                  ]}
                >
                  <View style={styles.ticketInfo}>
                    <Ionicons name="ticket-outline" size={16} color={accent} accessible={false} />
                    <Text
                      style={[
                        styles.ticketNumberText,
                        { color: colors.textPrimary },
                      ]}
                    >
                      {t('checkinGift.ticketNumber', {
                        number: item.ticket.number,
                      })}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                      router.push({
                        pathname: '/checkin-rewards/rules',
                        params: { period: item.ticket!.periodId },
                      })
                    }
                    style={styles.ticketRulesButton}
                  >
                    <Text
                      style={[
                        styles.ticketRulesText,
                        { color: accent },
                      ]}
                    >
                      {t('checkinGift.rules')}
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          !busy && !error ? (
            <View style={styles.emptyContainer}>
              <Image
                source={chestArt}
                style={styles.emptyChestIcon}
                contentFit="contain"
                accessible={false}
              />
              <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                {t('checkinGift.emptyCollection')}
              </Text>
            </View>
          ) : null
        }
        ListFooterComponent={
          <View style={styles.footerArea}>
            {busy && <LoadingIndicator color={colors.primary} />}
            {error && (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  error === 'next'
                    ? void loadMore()
                    : setReload((x) => x + 1)
                }
                style={styles.footerButton}
              >
                <Text
                  style={[styles.footerButtonText, { color: colors.primaryText }]}
                >
                  {t('checkinGift.retry')}
                </Text>
              </Pressable>
            )}
          </View>
        }
      />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  headerContainer: {
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'center',
    width: '100%',
    maxWidth: 640,
  },
  headerSide: { width: 66, flexShrink: 0 },
  backButton: { backgroundColor: 'transparent' },
  headerHeroArt: {
    width: 66,
    height: 54,
    flexShrink: 0,
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 23,
    fontWeight: '700',
    textAlign: 'center',
  },
  list: { flex: 1 },
  listContent: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 28,
    gap: 16,
  },
  fortuneCard: {
    borderRadius: 16,
    padding: 18,
    gap: 10,
  },
  cardHeading: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 10,
  },
  cardCopy: { flex: 1, minWidth: 0, gap: 10 },
  cardBadgeArt: {
    width: 56,
    height: 56,
    flexShrink: 0,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dateText: {
    flexShrink: 1,
    fontSize: 15,
    fontWeight: '600',
  },
  fortuneTitle: {
    fontSize: 19,
    lineHeight: 29,
    fontWeight: '700',
  },
  fortuneDetail: {
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '400',
  },
  ticketBox: {
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ticketInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  ticketNumberText: {
    fontSize: 14,
    fontWeight: '700',
  },
  ticketRulesButton: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  ticketRulesText: {
    fontSize: 14,
    fontWeight: '700',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
    gap: 16,
  },
  emptyChestIcon: {
    width: 84,
    height: 84,
  },
  emptyText: {
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
  },
  footerArea: {
    paddingVertical: 16,
    gap: 12,
  },
  footerButton: {
    minHeight: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerButtonText: {
    fontSize: 17,
    fontWeight: '700',
  },
});
