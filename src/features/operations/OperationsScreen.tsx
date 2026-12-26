import React, { useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Screen } from '../../components/Screen';
import { ScaledText as Text } from '../../components/ScaledText';
import { HomeFeatureGrid } from '../../components/HomeFeatureGrid';
import { useThemeColors } from '../../hooks/useThemeColors';
import { getBottomTabBarHeight, spacing } from '../../styles';
import { ProfileHealthcareBackground } from '../profile/ProfileHealthcareBackground';
import { V21HomeCard } from '../v21/V21HomeCard';
import { useChristmasEnabled } from '../christmas/christmas.store';
import { ChristmasWalk, christmasWalkHeight } from '../christmas/ChristmasWalk';
import { useChristmasWalk } from '../christmas/useChristmasWalk';

export default function OperationsScreen() {
  const { assistant_permissions } = useLocalSearchParams<{ assistant_permissions?: string }>();
  if (assistant_permissions === '1') {
    return <Redirect href="/account?assistant_permissions=1" />;
  }
  return <OperationsContent />;
}

function OperationsContent() {
  const { t } = useTranslation('common');
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const christmas = useChristmasEnabled();
  const tabBarHeight = getBottomTabBarHeight(insets.bottom);
  const viewport = useRef({ offset: 0, height: 0, rewardsTop: Infinity });
  const [rewardsInView, setRewardsInView] = useState(false);
  const { walking, finish } = useChristmasWalk('rewards', christmas, rewardsInView);
  const updateRewardsVisibility = () => {
    const { offset, height, rewardsTop } = viewport.current;
    const headingSpace = 38;
    setRewardsInView(
      rewardsTop + headingSpace >= offset &&
      rewardsTop + headingSpace + christmasWalkHeight <= offset + height - tabBarHeight,
    );
  };

  return (
    <Screen christmas={christmas}>
      {!christmas && <ProfileHealthcareBackground />}
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>
          {t('tabActions')}
        </Text>
      </View>
      <ScrollView
        showsVerticalScrollIndicator={false}
        onLayout={({ nativeEvent }) => {
          viewport.current.height = nativeEvent.layout.height;
          updateRewardsVisibility();
        }}
        onScroll={({ nativeEvent }) => {
          viewport.current.offset = nativeEvent.contentOffset.y;
          updateRewardsVisibility();
        }}
        scrollEventThrottle={64}
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: tabBarHeight + spacing.md,
          },
        ]}
      >
        <V21HomeCard
          renderShortcuts={(access) => (
            <HomeFeatureGrid
              {...access}
              christmas={christmas}
              onRewardsLayout={({ nativeEvent }) => {
                viewport.current.rewardsTop = nativeEvent.layout.y + spacing.sm;
                updateRewardsVisibility();
              }}
              renderRewardsWalk={walking ? (giftX, giftTileTop) => (
                <ChristmasWalk giftX={giftX} giftTileTop={giftTileTop} onFinish={finish} />
              ) : undefined}
            />
          )}
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  content: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  title: { fontSize: 26, fontWeight: '700' },
});
