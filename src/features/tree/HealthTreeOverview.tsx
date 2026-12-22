import React from 'react';
import { useTranslation } from 'react-i18next';
import { Image, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RippleRefreshScrollView } from '../../components/RippleRefresh';
import { ScaledText as Text } from '../../components/ScaledText';
import { HealthJournalCalendar } from '../../components/HealthJournalCalendar';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useGuardedRouter as useRouter } from '../../hooks/useGuardedRouter';
import { isExpertConsultationEnabled } from '../../lib/appEnv';
import { getBottomTabBarHeight, spacing } from '../../styles';
import { useHealthTreeOverview } from './useHealthTreeOverview';
import { useAuthStore } from '../auth/auth.store';

export function HealthTreeOverview() {
  const userId = useAuthStore((state) => state.profile?.id);
  return <HealthTreeOverviewContent key={userId ?? 'signed-out'} />;
}

function HealthTreeOverviewContent() {
  const { t } = useTranslation('tree');
  const router = useRouter();
  const { refreshing, refreshKey, refresh } = useHealthTreeOverview({ includeHealthScore: false });
  const { colors, isDark } = useThemeColors();
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, isDark && { backgroundColor: colors.background }]}>
      <RippleRefreshScrollView
        refreshing={refreshing}
        onRefresh={refresh}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { flexGrow: 1 },
          {
            paddingTop: insets.top + spacing.xs,
            paddingBottom: getBottomTabBarHeight(insets.bottom) + spacing.lg,
          },
        ]}
      >
        <View style={styles.pageHeader} testID="health-journal-header">
          <View style={styles.headerCopy}>
            <Text allowFontScaling accessibilityRole="header" style={[styles.pageTitle, isDark && { color: colors.textPrimary }]}>
              {t('journalTitle')}
            </Text>
          </View>
          <Image source={require('../../../assets/images/missions/icons-v2/checkin-v2.png')}
            style={styles.headerArtwork} resizeMode="contain" accessible={false} />
        </View>
        <View style={styles.section}>
          <HealthJournalCalendar
            standalone
            refreshKey={refreshKey}
            showSummary={false}
            showAttention={false}
            includeOccurrences
            onConsult={isExpertConsultationEnabled ? (checkinId, checkinPhase) => {
              if (!isExpertConsultationEnabled) return;
              router.push({
                pathname: '/doctor-consultation',
                params: { checkinId: String(checkinId), checkinPhase },
              });
            } : undefined}
          />
        </View>
      </RippleRefreshScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F4F9F7' },
  content: { flexGrow: 1, alignItems: 'center', paddingHorizontal: spacing.lg, gap: 8 },
  section: { flexGrow: 1, width: '100%', maxWidth: 680 },
  pageHeader: { width: '100%', maxWidth: 680, flexDirection: 'row', alignItems: 'center', gap: 12 },
  headerCopy: { flex: 1, minWidth: 0 },
  pageTitle: { color: '#203433', fontSize: 30, fontWeight: '700' },
  headerArtwork: { width: 84, height: 84, flexShrink: 0 },
});
