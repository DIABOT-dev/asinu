import { Asset } from 'expo-asset';
import { Tabs } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useInitialLoadingGate } from '../../src/hooks/useInitialLoadingGate';
import { useScaledFontSize } from '../../src/hooks/useScaledTypography';
import { useThemeColors } from '../../src/hooks/useThemeColors';
import { bottomTabBar } from '../../src/styles';
import { useOnboardingGate } from '../../src/features/auth/useOnboardingGate';
import { renderChristmasScreenLayout } from '../../src/features/christmas/christmas-screen-layout';
import { useChristmasEnabled } from '../../src/features/christmas/christmas.store';
import { ChristmasIcon, type ChristmasIconName } from '../../src/features/christmas/ChristmasIcon';

const homeIcon = require('../../src/assets/tab-icons/home.png');
const healthcheckIcon = require('../../src/assets/tab-icons/healthcheck.png');
const operationsIcon = require('../../src/assets/tab-icons/operations.png');
const missionIcon = require('../../src/assets/tab-icons/mission.png');
const tabIconModules = [homeIcon, healthcheckIcon, operationsIcon, missionIcon];
type TabIconSource = number | { uri: string };

function TabIconSkeleton() {
  const { colors } = useThemeColors();
  const opacity = useSharedValue(0.35);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.7, { duration: 650 }), -1, true);
    return () => {
      opacity.value = 0.35;
    };
  }, [opacity]);

  return <Animated.View style={[styles.iconSkeleton, { backgroundColor: colors.border }, animatedStyle]} />;
}

function TabIcon({ source, focused, ready, christmasIcon }: {
  source: TabIconSource;
  focused: boolean;
  ready: boolean;
  christmasIcon?: ChristmasIconName;
}) {
  const { colors } = useThemeColors();
  const scale = useSharedValue(focused ? 1.05 : 1);

  useEffect(() => {
    scale.value = withTiming(focused ? 1.05 : 1, { duration: 180 });
  }, [focused]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <View style={[
      styles.iconBounds,
      styles.iconFrame,
      {
        backgroundColor: focused ? colors.primaryLight : 'transparent',
        borderColor: focused ? colors.primaryText + '30' : 'transparent',
      },
    ]}>
      {!ready ? <TabIconSkeleton /> : (
        <Animated.View style={animStyle}>
          {christmasIcon
            ? <ChristmasIcon name={christmasIcon} size={30} />
            : <Image source={source} style={styles.icon} resizeMode="contain" />}
        </Animated.View>
      )}
    </View>
  );
}

export default function TabsLayout() {
  const canShowTabs = useOnboardingGate();
  const christmas = useChristmasEnabled();
  const { t } = useTranslation('common');
  const { colors } = useThemeColors();
  const { bottom } = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const labelSize = Math.min(17, Math.round(useScaledFontSize(12) * fontScale));
  const sideInset = Math.max(bottomTabBar.horizontalInset, (width - bottomTabBar.maxWidth) / 2);
  const [tabIconSources, setTabIconSources] = useState<Array<TabIconSource | null>>(
    () => tabIconModules.map(() => null),
  );

  useEffect(() => {
    let active = true;
    tabIconModules.forEach((module, index) => {
      Asset.loadAsync(module)
        .then(async ([asset]) => {
          const uri = asset.localUri ?? asset.uri;
          // Warm the native image cache before replacing the skeleton.
          if (uri) await Image.prefetch(uri).catch(() => false);
          return uri ? { uri } : module;
        })
        .catch(() => {
          // Render the bundled image even if the preload step is unavailable.
          return module;
        })
        .then((source) => {
          if (!active) return;
          setTabIconSources((previous) => {
            if (previous[index]) return previous;
            const next = [...previous];
            next[index] = source;
            return next;
          });
        });
    });
    return () => {
      active = false;
    };
  }, []);

  const screenOptions = useMemo(
    () => ({
      headerShown: false,
      lazy: true,
      tabBarActiveTintColor: colors.primaryText,
      tabBarInactiveTintColor: colors.textSecondary,
      tabBarHideOnKeyboard: false,
      tabBarShowLabel: true,
      tabBarLabelPosition: 'below-icon' as const,
      tabBarAllowFontScaling: false,
      tabBarLabelStyle: [styles.tabLabel, { fontSize: labelSize }],
      tabBarItemStyle: { flex: 1, minHeight: bottomTabBar.contentHeight },
      tabBarIconStyle: styles.iconBounds,
      tabBarStyle: {
        ...styles.tabBar,
        backgroundColor: colors.surface,
        borderColor: colors.border,
        left: sideInset,
        right: sideInset,
        bottom: Math.max(bottom, bottomTabBar.minimumBottomPadding),
        height: bottomTabBar.contentHeight + bottomTabBar.verticalPadding * 2 + 2,
        paddingHorizontal: 4,
        paddingBottom: bottomTabBar.verticalPadding,
        paddingTop: bottomTabBar.verticalPadding,
      },
    }),
    [bottom, colors, labelSize, sideInset]
  );

  // Keep the whole visible tab bar in loading state until all three icons are ready.
  // The short minimum gate also makes cached bundled assets render the skeleton
  // consistently instead of skipping it in a single frame.
  const allVisibleTabIconsLoaded = tabIconSources.slice(0, 3).every(Boolean);
  const showTabBarLoading = useInitialLoadingGate(allVisibleTabIconsLoaded, 800, allVisibleTabIconsLoaded);
  const visibleTabIconsReady = !showTabBarLoading;
  const homeIconSource = tabIconSources[0] ?? homeIcon;
  const connectIconSource = tabIconSources[1] ?? healthcheckIcon;
  const operationsIconSource = tabIconSources[2] ?? operationsIcon;
  const missionIconSource = tabIconSources[3] ?? missionIcon;
  const renderHomeIcon = useCallback(({ focused }: { focused: boolean }) => <TabIcon source={homeIconSource} focused={focused} ready={visibleTabIconsReady} christmasIcon={christmas ? 'home' : undefined} />, [homeIconSource, visibleTabIconsReady, christmas]);
  const renderMissionIcon = useCallback(({ focused }: { focused: boolean }) => <TabIcon source={missionIconSource} focused={focused} ready={Boolean(tabIconSources[3])} christmasIcon={christmas ? 'missions' : undefined} />, [missionIconSource, tabIconSources[3], christmas]);
  const renderOperationsIcon = useCallback(({ focused }: { focused: boolean }) => <TabIcon source={operationsIconSource} focused={focused} ready={visibleTabIconsReady} christmasIcon={christmas ? 'utilities' : undefined} />, [operationsIconSource, visibleTabIconsReady, christmas]);
  const renderCareCircleIcon = useCallback(({ focused }: { focused: boolean }) => <TabIcon source={connectIconSource} focused={focused} ready={visibleTabIconsReady} christmasIcon={christmas ? 'connections' : undefined} />, [connectIconSource, visibleTabIconsReady, christmas]);

  if (!canShowTabs) return null;

  return (
    <Tabs screenOptions={screenOptions} screenLayout={renderChristmasScreenLayout}>
      <Tabs.Screen
        name="home/index"
        options={{
          title: t('tabHome'),
          tabBarAccessibilityLabel: t('tabHome'),
          tabBarIcon: renderHomeIcon
        }}
      />
      {/* Tab "Kết nối" — thay vị trí Nhiệm vụ. Care Circle screen re-export
          từ /app/care-circle/index qua wrapper (tabs)/care-circle/index.tsx. */}
      <Tabs.Screen
        name="care-circle/index"
        options={{
          title: t('tabConnect'),
          tabBarAccessibilityLabel: t('tabConnect'),
          tabBarIcon: renderCareCircleIcon
        }}
      />
      <Tabs.Screen
        name="tree/index"
        options={{
          title: t('tabOverview'),
          href: null,
        }}
      />
      <Tabs.Screen
        name="profile/index"
        options={{
          title: t('tabProfile'),
          href: null,
        }}
      />
      <Tabs.Screen
        name="operations/index"
        options={{
          title: t('tabActions'),
          tabBarAccessibilityLabel: t('tabActions'),
          tabBarIcon: renderOperationsIcon,
        }}
      />
      {/* Missions screen vẫn giữ route cho profile và deep link.
          KHÔNG hiển thị trong tab bar (href: null). */}
      <Tabs.Screen
        name="missions/index"
        options={{
          title: t('tabMissions'),
          href: null,
          tabBarIcon: renderMissionIcon,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBar: {
    position: 'absolute',
    borderWidth: 1,
    borderTopWidth: 1,
    borderRadius: 999,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -4 },
  },
  iconBounds: {
    width: 60,
    height: 38,
  },
  tabLabel: {
    fontFamily: 'Inter_600SemiBold',
    fontWeight: 'normal',
    lineHeight: 22,
    includeFontPadding: false,
  },
  iconFrame: {
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    width: bottomTabBar.iconSize,
    height: bottomTabBar.iconSize,
  },
  iconSkeleton: {
    width: bottomTabBar.iconSize,
    height: bottomTabBar.iconSize,
    borderRadius: 8,
  },
});
