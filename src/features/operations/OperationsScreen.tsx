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

export default function OperationsScreen() {
  const { t } = useTranslation('common');
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const christmas = useChristmasEnabled();
  const { assistant_permissions } = useLocalSearchParams<{ assistant_permissions?: string }>();
  if (assistant_permissions === '1') return <Redirect href="/account?assistant_permissions=1" />;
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
        contentContainerStyle={[
          styles.content,
          {
            paddingBottom: getBottomTabBarHeight(insets.bottom) + spacing.md,
          },
        ]}
      >
        <V21HomeCard
          renderShortcuts={(access) => <HomeFeatureGrid {...access} />}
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
