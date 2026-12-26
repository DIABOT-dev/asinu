import React, { useState, type ReactNode } from 'react';
import { Image, StyleSheet, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { ScaledText as Text } from './ScaledText';
import { useGuardedRouter } from '../hooks/useGuardedRouter';
import { useThemeColors } from '../hooks/useThemeColors';
import { useFontSizeStore } from '../stores/font-size.store';
import { HealthCoinIcon } from '../features/v21/HealthCoinIcon';
import { isJournalScreenEnabled } from '../features/logs/logging-availability';
import { QuickActionTile } from './QuickActionTile';
import { isDoctorCareEnabled, isExpertConsultationEnabled } from '../lib/appEnv';
import { ChristmasGiftArtwork } from '../features/christmas/ChristmasArtwork';
import { ChristmasIcon } from '../features/christmas/ChristmasIcon';

const actions = [
  {
    id: 'healthHistory',
    route: '/(tabs)/tree',
    image: require('../../assets/images/notifications/checkin-v1.png'),
  },
  {
    id: 'medication',
    route: '/medication',
    image: require('../../assets/images/notifications/medication-v1.png'),
  },
  {
    id: 'glucose',
    route: '/logs/glucose',
    image: require('../../assets/images/missions/icons-v2/glucose-v2.png'),
  },
  {
    id: 'bloodPressure',
    route: '/logs/blood-pressure',
    image: require('../../assets/images/missions/icons-v2/blood-pressure-v2.png'),
  },
  {
    id: 'journal',
    route: '/logs',
    image: require('../../assets/images/notifications/checkin-v1.png'),
  },
  {
    id: 'expert',
    route: '/doctor-consultation',
    image: require('../../assets/images/care-circle/expert-consultation-illustration.png'),
    expertOnly: true,
  },
  {
    id: 'consultationHistory',
    route: '/doctor-consultation-history',
    icon: 'chatbubbles-outline',
    expertOnly: true,
  },
  {
    id: 'specialistDirectory',
    route: '/doctor-specialists',
    image: require('../../assets/images/care-circle/specialist-directory-illustration.png'),
    expertOnly: true,
  },
  {
    id: 'carePlan',
    route: '/doctor-care',
    icon: 'clipboard-outline',
    expertOnly: true,
  },
  { id: 'calls', route: '/checkin-call/settings', icon: 'options-outline' },
  {
    id: 'family',
    route: '/care-circle',
    image: require('../../assets/images/notifications/family-v1.png'),
  },
  {
    id: 'missions',
    route: '/(tabs)/missions',
    image: require('../assets/tab-icons/mission.png'),
  },
  { id: 'coins', route: '/coins', coinsOnly: true },
  {
    id: 'coinShop',
    route: '/coins/redeem',
    icon: 'storefront-outline',
    coinsOnly: true,
  },
  {
    id: 'giftHistory',
    route: '/checkin-rewards/history',
    image: require('../../assets/images/rewards/gift-open-box.png'),
  },
] as const;

const featureGroups = [
  { id: 'health', actions: ['healthHistory', 'medication', 'glucose', 'bloodPressure', 'journal'] },
  {
    id: 'consultation',
    actions: ['expert', 'consultationHistory', 'specialistDirectory', 'carePlan'],
  },
  {
    id: 'connections',
    actions: ['family', 'calls'],
  },
  { id: 'rewards', actions: ['missions', 'coins', 'coinShop', 'giftHistory'] },
] as const;

/** All groups remain visible while scrolling. */
export function HomeFeatureGrid({
  medicationEnabled,
  coinsEnabled,
  christmas = false,
  onRewardsLayout,
  renderRewardsWalk,
}: {
  medicationEnabled: boolean;
  coinsEnabled: boolean;
  christmas?: boolean;
  onRewardsLayout?: (event: LayoutChangeEvent) => void;
  renderRewardsWalk?: (giftX: number, giftTileTop: number) => ReactNode;
}) {
  const { t } = useTranslation('home');
  const router = useGuardedRouter();
  const { colors } = useThemeColors();
  const { width, fontScale } = useWindowDimensions();
  const multiplier = useFontSizeStore((state) => state.multiplier);
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const [giftTileTop, setGiftTileTop] = useState(0);
  const availableWidth = Math.min(measuredWidth || width - 32, width - 32);
  const textScale = multiplier * fontScale;
  const columns =
    textScale >= 1.6 ? 2 : availableWidth < 336 || textScale >= 1.2 ? 3 : 4;
  const tileWidth = (availableWidth - 12 * (columns - 1)) / columns;
  const visible = actions.filter(
    (action) =>
      (action.id !== 'journal' || isJournalScreenEnabled) &&
      (action.id !== 'medication' || medicationEnabled) &&
      (action.id !== 'carePlan' || isDoctorCareEnabled) &&
      (!('coinsOnly' in action) || coinsEnabled) &&
      (!('expertOnly' in action) ||
        !action.expertOnly ||
        isExpertConsultationEnabled)
  );

  return (
    <View
      testID="home-feature-grid"
      style={styles.section}
      onLayout={(event) => setMeasuredWidth(event.nativeEvent.layout.width)}
    >
      {featureGroups.map((group) => {
        const items = group.actions.flatMap((id) =>
          visible.filter((action) => action.id === id)
        );
        if (!items.length) {
          return null;
        }
        const giftIndex = items.findIndex((action) => action.id === 'giftHistory');
        const giftX = (giftIndex % columns) * (tileWidth + 12) + tileWidth / 2;
        return (
          <View
            key={group.id}
            testID={`operations-group-${group.id}`}
            style={styles.group}
            onLayout={group.id === 'rewards' ? onRewardsLayout : undefined}
          >
            <Text
              allowFontScaling
              accessibilityRole="header"
              style={[styles.heading, { color: colors.textPrimary }]}
            >
              {t(
                `quickActions.group${group.id[0].toUpperCase()}${group.id.slice(
                  1
                )}`
              )}
            </Text>
            <View style={styles.grid}>
              {items.map((action) => {
                const icon = 'image' in action ? (
                  <Image source={action.image} accessible={false} resizeMode="contain" resizeMethod="resize" style={styles.image} />
                ) : action.id === 'coins' ? (
                  <HealthCoinIcon size={44} />
                ) : (
                  <Ionicons name={'icon' in action ? action.icon : 'call-outline'} size={36} color={colors.primaryText} accessible={false} />
                );
                const seasonalIcon = action.id === 'giftHistory' ? <ChristmasGiftArtwork size={54} /> : (
                  <ChristmasIcon size={54} name={action.id === 'journal' ? 'healthHistory' : action.id} />
                );
                return (
                  <QuickActionTile
                    key={action.id}
                    testID={`home-feature-${action.id}`}
                    label={t(`quickActions.${action.id}`)}
                    framed={action.id !== 'expert' && action.id !== 'specialistDirectory'}
                    onPress={() => router.push(action.route)}
                    onLayout={action.id === 'giftHistory' ? ({ nativeEvent }) => setGiftTileTop(nativeEvent.layout.y) : undefined}
                    style={{ width: tileWidth }}
                    icon={christmas ? seasonalIcon : icon}
                  />
                );
              })}
              {giftIndex >= 0 && renderRewardsWalk?.(giftX, giftTileTop)}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingBottom: 12, gap: 26 },
  group: { gap: 16 },
  heading: { fontSize: 19, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 20 },
  image: { width: 60, height: 60 },
});
