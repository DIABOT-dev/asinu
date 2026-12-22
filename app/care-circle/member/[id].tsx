import { formatDisplayDate, formatDisplayDateTime } from '@/lib/display-date';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { DoctorConnectButton } from '../../../src/components/DoctorConnectButton';
import { isDoctorFeaturesEnabled } from '../../../src/lib/appEnv';
import { Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FeatureLoadingScreen, useFeatureLoading } from '@/components/state/FeatureLoadingScreen';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScaledText as Text } from '../../../src/components/ScaledText';
import { careCircleApi, type MemberHealthLog } from '../../../src/features/care-circle';
import { useScaledFontSize, useScaledTypography } from '../../../src/hooks/useScaledTypography';
import { useThemeColors } from '../../../src/hooks/useThemeColors';
import { colors, spacing } from '../../../src/styles';
import { useGuardedRouter as useRouter } from '@/hooks/useGuardedRouter';
import { ScreenBackButton } from '../../../src/components/ScreenHeaderButton';
import { HealthJournalCalendar } from '../../../src/components/HealthJournalCalendar';
import { ApiError, getApiErrorMessage } from '../../../src/lib/apiClient';
import { useAuthStore } from '../../../src/features/auth/auth.store';
import { FamilyActionCard, MemberHealthMetrics } from '../../../src/features/care-circle/components/MemberOverviewCards';
import { isLogTypeEnabled } from '../../../src/features/logs/logging-availability';
import { useMemberOverview } from '../../../src/features/care-circle/useMemberOverview';

// ── Log type config ──────────────────────────────────────────────
const LOG_TYPE_CONFIG: Record<string, { icon: string; color: string; bg: string; labelKey: string }> = {
  glucose:    { icon: 'water',                 color: '#3b82f6', bg: '#eff6ff', labelKey: 'glucose' },
  bp:         { icon: 'heart-pulse',           color: '#ef4444', bg: '#fef2f2', labelKey: 'bloodPressure' },
  water:      { icon: 'cup-water',             color: '#06b6d4', bg: '#ecfeff', labelKey: 'water' },
  medication: { icon: 'pill',                  color: '#f59e0b', bg: '#fffbeb', labelKey: 'medication' },
  meal:       { icon: 'food-apple-outline',    color: '#10b981', bg: '#ecfdf5', labelKey: 'meal' },
  insulin:    { icon: 'needle',                color: '#6366f1', bg: '#eef2ff', labelKey: 'insulin' },
};
const getLogConfig = (type: string) =>
  LOG_TYPE_CONFIG[type] || { icon: 'clipboard-text-outline', color: colors.textSecondary, bg: colors.surfaceMuted, labelKey: type };
const getLogCategory = (type: string) => type === 'blood_pressure' ? 'bp' : type;
const MAIN_LOG_FILTERS = ['bp', 'glucose', 'meal', 'water'] as const;
const EXTRA_LOG_FILTERS = ['medication', 'insulin'] as const;
type LogFilter = (typeof MAIN_LOG_FILTERS)[number] | (typeof EXTRA_LOG_FILTERS)[number] | null;

// ── Checkin status config ────────────────────────────────────────
const STATUS_CONFIG: Record<string, { icon: string; color: string; bg: string; labelKey: string }> = {
  fine:             { icon: 'emoticon-happy-outline',   color: '#16a34a', bg: '#dcfce7', labelKey: 'checkinStatusFine' },
  tired:            { icon: 'emoticon-neutral-outline', color: '#f59e0b', bg: '#fef3c7', labelKey: 'checkinStatusTired' },
  very_tired:       { icon: 'emoticon-sad-outline',     color: '#ef4444', bg: '#fee2e2', labelKey: 'checkinStatusVeryTired' },
  specific_concern: { icon: 'alert-circle-outline',     color: '#8b5cf6', bg: '#f5f3ff', labelKey: 'checkinStatusConcern' },
};
const SEVERITY_CONFIG: Record<string, { color: string; labelKey: string }> = {
  low:    { color: '#16a34a', labelKey: 'checkinSeverityLow' },
  medium: { color: '#f59e0b', labelKey: 'checkinSeverityMedium' },
  high:   { color: '#ef4444', labelKey: 'checkinSeverityHigh' },
};
// ── Helpers ──────────────────────────────────────────────────────
const getDisplayLocale = (language: string) => language === 'en' ? 'en-US' : 'vi-VN';
const formatTime = (iso: string, language: string) => new Date(iso).toLocaleTimeString(getDisplayLocale(language), { hour: '2-digit', minute: '2-digit' });
const formatCheckinDateTime = (iso: string, language: string) => {
  return formatDisplayDateTime(iso, getDisplayLocale(language), { second: '2-digit' });
};

const getLogValue = (log: MemberHealthLog): string => {
  const m = log.detail || log.metadata || {};
  switch (log.log_type) {
    case 'glucose': return m.value ? `${m.value} ${m.unit || 'mg/dL'}` : '';
    case 'bp':      return m.systolic && m.diastolic ? `${m.systolic}/${m.diastolic} ${m.unit || 'mmHg'}` : '';
    case 'water':   return m.amount_ml ? `${m.amount_ml} ml` : '';
    case 'meal':    return typeof m.meal_text === 'string' ? m.meal_text : '';
    case 'insulin': return m.dose_units ? `${m.dose_units} units` : '';
    default: return '';
  }
};

type Tab = 'overview' | 'checkins' | 'calendar' | 'logs';

type CheckinSession = {
  id: number;
  session_date: string;
  initial_status: 'fine' | 'tired' | 'very_tired' | 'specific_concern' | null;
  current_status: string | null;
  flow_state: 'monitoring' | 'follow_up' | 'high_alert' | 'resolved' | null;
  triage_summary: string | null;
  triage_severity: 'low' | 'medium' | 'high' | 'emergency' | null;
  family_alerted: boolean;
  emergency_triggered: boolean;
  resolved_at: string | null;
  created_at: string;
};

export default function MemberHealthScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const accountId = useAuthStore((state) => state.profile?.id);
  return <MemberLogsScreen key={`${accountId}:${id}`} id={id} name={name} accountId={accountId} />;
}

function MemberLogsScreen({ id, name, accountId }: { id: string; name?: string; accountId?: string }) {
  const router = useRouter();
  const { t, i18n } = useTranslation('careCircle');
  const { t: tl } = useTranslation('logs');
  const { t: tp } = useTranslation('profile');
  const { t: tc } = useTranslation('common');
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  const scaledTypography = useScaledTypography();
  const { colors } = useThemeColors();
  const styles = useMemo(() => createStyles(scaledTypography, colors), [scaledTypography, colors]);

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [logFilter, setLogFilter] = useState<LogFilter>(null);
  const [patientName, setPatientName] = useState(name || '');
  const [focused, setFocused] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const overview = useMemberOverview(id, focused, true, refreshKey);
  const displayName = overview.data?.name || patientName || t('thisPerson');
  const locale = getDisplayLocale(i18n.language);
  const height = Number(overview.data?.heightCm);
  const latestGlucose = Number(overview.data?.glucose);
  const glucoseCaption = latestGlucose > 0 && Number.isFinite(latestGlucose)
    ? [latestGlucose.toLocaleString(locale), overview.data?.glucoseUnit].filter(Boolean).join(' ')
    : undefined;
  const actionLabelSize = useScaledFontSize(15);
  const singleColumn = width < 360 || actionLabelSize * fontScale > 20;
  const loadCalendar = useCallback((month: string) => careCircleApi.getMemberHealthCalendar(id, month), [id]);

  useEffect(() => { setPatientName(name || ''); }, [id, name]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setRefreshKey((value) => value + 1);
    return () => {
      setFocused(false);
      setLogs([]);
      setCheckins([]);
    };
  }, [id, accountId]));

  // Logs state
  const [logs, setLogs] = useState<MemberHealthLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState('');

  // Checkins state
  const [checkins, setCheckins] = useState<CheckinSession[]>([]);
  const [checkinsLoading, setCheckinsLoading] = useState(true);
  const [checkinsError, setCheckinsError] = useState('');

  useEffect(() => {
    if (!id || !focused || (activeTab !== 'logs' && activeTab !== 'checkins')) return;
    let active = true;
    const errorMessage = (error: unknown) => error instanceof ApiError && error.statusCode === 403
      ? t('healthAccessRequired') : getApiErrorMessage(error, t, 'cannotLoadLogs');
    // Load logs
    if (activeTab === 'logs') {
      setLogs([]);
      setLogsError('');
      setLogsLoading(true);
      careCircleApi.getPatientLogs(id)
      .then(res => {
        if (!active) return;
        if (res.ok) {
          setLogs((res.logs || []).filter(log => isLogTypeEnabled(log.log_type)));
          if (res.patientName) setPatientName(res.patientName);
        } else {
          setLogsError(t('noPermissionViewLogs'));
        }
      })
      .catch(error => { if (active) setLogsError(errorMessage(error)); })
      .finally(() => { if (active) setLogsLoading(false); });
    }

    // Load checkins
    if (activeTab === 'checkins') {
      setCheckins([]);
      setCheckinsError('');
      setCheckinsLoading(true);
      careCircleApi.getPatientCheckins(id)
      .then(res => {
        if (!active) return;
        if (res.ok) {
          setCheckins(res.sessions || []);
          if (res.patientName) setPatientName(res.patientName);
        } else {
          setCheckinsError(t('noPermissionViewLogs'));
        }
      })
      .catch(error => { if (active) setCheckinsError(errorMessage(error)); })
      .finally(() => { if (active) setCheckinsLoading(false); });
    }
    return () => { active = false; };
  }, [id, accountId, focused, activeTab, refreshKey, t]);

  // Group logs by date
  const groupedLogs = useMemo(() => {
    const map: Record<string, typeof logs> = {};
    for (const log of logs) {
      if (logFilter && getLogCategory(log.log_type) !== logFilter) continue;
      const date = formatDisplayDate(log.occurred_at);
      if (!map[date]) map[date] = [];
      map[date].push(log);
    }
    return Object.entries(map).sort((a, b) =>
      new Date(b[1][0].occurred_at).getTime() - new Date(a[1][0].occurred_at).getTime()
    );
  }, [logFilter, logs]);

  const logFilters: LogFilter[] = [null, ...MAIN_LOG_FILTERS.filter(isLogTypeEnabled), ...EXTRA_LOG_FILTERS.filter(
    type => logFilter === type || logs.some(log => log.log_type === type)
  )];
  const isLoading = (activeTab === 'logs' && logsLoading) ||
    (activeTab === 'checkins' && checkinsLoading);
  const showLoading = useFeatureLoading(isLoading);

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: false,
        }}
      />

      {/* In-app header with the shared circular back control. */}
      <View style={[styles.topHeader, { paddingTop: insets.top + spacing.xs }]}>
        <ScreenBackButton onPress={() => router.back()} />
        <Text accessibilityRole="header" style={styles.topHeaderTitle}>{t('familyHealthTitle')}</Text>
        <View style={styles.topHeaderSide} />
      </View>

      {/* Tab bar */}
      <View style={styles.tabBar}>
        <Pressable
          style={[styles.tab, activeTab === 'overview' && styles.tabActive]}
          onPress={() => setActiveTab('overview')}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'overview' }}
        >
          <MaterialCommunityIcons
            name="view-dashboard-outline"
            size={16}
            color={activeTab === 'overview' ? colors.primary : colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'overview' && styles.tabTextActive]}>
            {t('tabOverview')}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, activeTab === 'checkins' && styles.tabActive]}
          onPress={() => setActiveTab('checkins')}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'checkins' }}
        >
          <MaterialCommunityIcons
            name="emoticon-outline"
            size={16}
            color={activeTab === 'checkins' ? colors.primary : colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'checkins' && styles.tabTextActive]}>
            {t('tabCheckins')}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, activeTab === 'calendar' && styles.tabActive]}
          onPress={() => setActiveTab('calendar')}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'calendar' }}
        >
          <Ionicons name="calendar-outline" size={18} color={activeTab === 'calendar' ? colors.primary : colors.textSecondary} />
          <Text style={[styles.tabText, activeTab === 'calendar' && styles.tabTextActive]}>{t('tabHealthCalendar')}</Text>
        </Pressable>
        <Pressable
          style={[styles.tab, activeTab === 'logs' && styles.tabActive]}
          onPress={() => { setLogFilter(null); setActiveTab('logs'); }}
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === 'logs' }}
        >
          <MaterialCommunityIcons
            name="clipboard-list-outline"
            size={16}
            color={activeTab === 'logs' ? colors.primary : colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'logs' && styles.tabTextActive]}>
            {t('tabLogs')}
          </Text>
        </Pressable>
      </View>

      {activeTab === 'logs' && focused && !logsError && (
        <View accessibilityRole="tablist" style={styles.logFilters}>
          {logFilters.map(filter => {
            const selected = logFilter === filter;
            const label = filter ? tl(getLogConfig(filter).labelKey) : tc('filterAll');
            return (
              <Pressable
                key={filter ?? 'all'}
                accessibilityRole="tab"
                accessibilityLabel={label}
                accessibilityState={{ selected }}
                onPress={() => setLogFilter(filter)}
                style={[styles.logFilter, selected && styles.logFilterSelected]}
              >
                <Text style={[styles.logFilterText, selected && styles.logFilterTextSelected]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}

      <ScrollView
        key={activeTab === 'logs' ? logFilter ?? 'allLogs' : 'memberContent'}
        style={styles.container}
        contentContainerStyle={[styles.content, showLoading && { flexGrow: 1 }]}
      >
        {activeTab === 'overview' && focused && (
          <>
            <Text accessibilityRole="header" style={styles.familySectionTitle}>{t('familyHealthOverview')}</Text>
            <MemberHealthMetrics data={overview.data} status={overview.status} onRetry={() => setRefreshKey(value => value + 1)} />
            {overview.status !== 'denied' && (
              <>
                <Text accessibilityRole="header" style={styles.familySectionTitle}>{t('familyHealthTopics')}</Text>
                <View style={[styles.topicRow, singleColumn && styles.topicStack]}>
                  <FamilyActionCard title={tl('bloodPressure')} icon="heart-pulse" tone="bloodPressure" tile
                    onPress={() => { setLogFilter('bp'); setActiveTab('logs'); }} />
                  <FamilyActionCard title={tl('medication')} icon="pill" tone="medication" tile
                    description={!overview.canManageMedication ? t('familyMedicationUnavailable') : undefined}
                    onPress={overview.canManageMedication ? () => router.push({ pathname: '/medication', params: { patientId: id } }) : undefined} />
                </View>
                <View style={[styles.topicRow, singleColumn && styles.topicStack]}>
                  <FamilyActionCard title={tl('glucose')} icon="water-outline" tone="glucose" tile
                    description={glucoseCaption}
                    onPress={() => { setLogFilter('glucose'); setActiveTab('logs'); }} />
                  <FamilyActionCard title={t('tabCheckins')} icon="clipboard-pulse-outline" tone="primary" tile
                    onPress={() => setActiveTab('checkins')} />
                </View>
                <View style={[styles.topicRow, singleColumn && styles.topicStack]}>
                  {isLogTypeEnabled('meal') && (
                    <FamilyActionCard title={tl('meal')} icon="food-apple-outline" tone="meal" tile
                      onPress={() => { setLogFilter('meal'); setActiveTab('logs'); }} />
                  )}
                  <FamilyActionCard title={tp('height')} icon="ruler" tone="weight" tile
                    description={height > 0 && Number.isFinite(height) ? tp('heightValue', { value: height.toLocaleString(locale) }) : tl('noData')} />
                </View>
              </>
            )}
          </>
        )}
        {activeTab === 'calendar' && focused && (
          <HealthJournalCalendar
            key={`${accountId}:${id}:${refreshKey}`}
            loadReport={loadCalendar}
            subjectName={displayName}
          />
        )}
        {showLoading && <FeatureLoadingScreen />}

        {/* ── LOGS TAB ── */}
        {activeTab === 'logs' && !showLoading && (
          <>
            {logsError !== '' && (
              <View style={styles.center}>
                <MaterialCommunityIcons name="lock-outline" size={48} color={colors.textSecondary} />
                <Text style={styles.emptyText}>{logsError}</Text>
              </View>
            )}
            {logsError === '' && groupedLogs.length === 0 && (
              <View style={styles.center}>
                <MaterialCommunityIcons name="clipboard-text-outline" size={48} color={colors.textSecondary} />
                <Text style={styles.emptyText}>{t('noLogsYet')}</Text>
              </View>
            )}
            {groupedLogs.map(([date, dateLogs]) => (
              <View key={date} style={styles.dateGroup}>
                <Text style={styles.dateLabel}>{date}</Text>
                {dateLogs.map(log => {
                  const logType = getLogCategory(log.log_type);
                  const cfg = getLogConfig(logType);
                  const value = getLogValue({ ...log, log_type: logType });
                  return (
                    <View key={log.id} style={styles.logCard}>
                      <MaterialCommunityIcons name={cfg.icon as any} size={20} color={cfg.color} />
                      <View style={styles.logInfo}>
                        <Text style={styles.logType}>{tl(cfg.labelKey)}</Text>
                        {value !== '' && <Text style={styles.logValue}>{value}</Text>}
                        {log.note && <Text style={styles.logNote}>{log.note}</Text>}
                      </View>
                      <Text style={styles.logTime}>{formatTime(log.occurred_at, i18n.language)}</Text>
                    </View>
                  );
                })}
              </View>
            ))}
          </>
        )}

        {/* ── CHECKINS TAB ── */}
        {activeTab === 'checkins' && !showLoading && (
          <>
            {checkinsError !== '' && (
              <View style={styles.center}>
                <MaterialCommunityIcons name="lock-outline" size={48} color={colors.textSecondary} />
                <Text style={styles.emptyText}>{checkinsError}</Text>
              </View>
            )}
            {checkinsError === '' && checkins.length === 0 && (
              <View style={styles.center}>
                <MaterialCommunityIcons name="emoticon-neutral-outline" size={48} color={colors.textSecondary} />
                <Text style={styles.emptyText}>{t('noCheckinsYet')}</Text>
              </View>
            )}
            {checkins.map((session) => {
              const statusCfg = session.initial_status
                ? (STATUS_CONFIG[session.initial_status] || STATUS_CONFIG.fine)
                : null;
              const severityCfg = session.triage_severity
                ? SEVERITY_CONFIG[session.triage_severity]
                : null;
              const isResolved = session.flow_state === 'resolved' || !!session.resolved_at;

              return (
                <View key={session.id} style={styles.checkinCard}>
                  {/* Header row */}
                  <View style={styles.checkinHeader}>
                    {statusCfg && (
                      <MaterialCommunityIcons name={statusCfg.icon as any} size={22} color={statusCfg.color} />
                    )}
                    <View style={styles.checkinHeaderInfo}>
                      <Text style={styles.checkinDate}>{formatCheckinDateTime(session.created_at, i18n.language)}</Text>
                      {statusCfg && (
                        <Text style={[styles.checkinStatus, { color: statusCfg.color }]}>
                          {t(statusCfg.labelKey)}
                        </Text>
                      )}
                    </View>
                    {isResolved && (
                      <View style={styles.resolvedBadge}>
                        <Text style={styles.resolvedText}>{t('checkinResolved')}</Text>
                      </View>
                    )}
                  </View>

                  {/* Severity */}
                  {severityCfg && (
                    <View style={styles.checkinRow}>
                      <View style={[styles.severityDot, { backgroundColor: severityCfg.color }]} />
                      <Text style={[styles.checkinMeta, { color: severityCfg.color, fontWeight: '600' }]}>
                        {t(severityCfg.labelKey)}
                      </Text>
                    </View>
                  )}

                  {/* Triage summary */}
                  {session.triage_summary && (
                    <View style={styles.triageSummaryBox}>
                      <Text style={styles.triageSummaryLabel}>{t('checkinTriageSummary')}</Text>
                      <Text style={styles.triageSummaryText}>{session.triage_summary}</Text>
                    </View>
                  )}

                  {/* Alerts */}
                  {(session.family_alerted || session.emergency_triggered) && (
                    <View style={styles.alertRow}>
                      <MaterialCommunityIcons
                        name={session.emergency_triggered ? 'alert-octagon' : 'bell-ring-outline'}
                        size={14}
                        color={session.emergency_triggered ? colors.danger : colors.warning}
                      />
                      <Text style={[styles.checkinMeta, { color: session.emergency_triggered ? colors.danger : colors.warning }]}>
                        {session.emergency_triggered ? t('checkinEmergency') : t('checkinFamilyAlerted')}
                      </Text>
                    </View>
                  )}

                  {/* Connect doctor CTA — animated pulse + glow giống AsinuChatSticker.
                      Compact size cho session card. Context header đã hiển thị tên
                      patient → button không cần personalize. */}
                  {isDoctorFeaturesEnabled && (session.emergency_triggered
                    || session.triage_severity === 'high'
                    || session.triage_severity === 'medium') && (() => {
                    const isUrgent = session.emergency_triggered || session.triage_severity === 'high';
                    const ctaText = session.emergency_triggered
                      ? t('contactSpecialistNow')
                      : t('connectSpecialist');
                    return (
                      <View style={{ marginTop: spacing.sm }}>
                        <DoctorConnectButton
                          variant={isUrgent ? 'urgent' : 'default'}
                          text={ctaText}
                          compact
                          onPress={() => router.push('/doctor-consultation')}
                        />
                      </View>
                    );
                  })()}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </>
  );
}

function createStyles(typography: ReturnType<typeof useScaledTypography>, colors: ReturnType<typeof useThemeColors>['colors']) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    topHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
      backgroundColor: 'transparent',
    },
    topHeaderTitle: {
      flex: 1,
      color: colors.textPrimary,
      fontSize: typography.size.lg,
      fontWeight: '700',
      textAlign: 'center',
    },
    topHeaderSide: { width: 44 },
    content: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    familySectionTitle: { fontSize: 19, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.xs },
    topicRow: { flexDirection: 'row', gap: spacing.sm },
    topicStack: { flexDirection: 'column' },
    center: { alignItems: 'center', justifyContent: 'center', paddingTop: 80, gap: spacing.md },
    emptyText: { fontSize: typography.size.sm, color: colors.textSecondary, textAlign: 'center' },

    // ── Overview ──
    overviewWrap: {
      gap: spacing.md,
    },
    metricGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    metricCard: {
      width: '48%',
      backgroundColor: colors.surface,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      gap: 5,
    },
    metricLabel: {
      fontSize: typography.size.xs,
      color: colors.textSecondary,
    },
    metricValue: {
      fontSize: typography.size.md,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    dashboardCard: {
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      gap: spacing.sm,
    },
    sectionInlineHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    cardTitle: {
      fontSize: typography.size.sm,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    summaryStats: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surfaceMuted,
      borderRadius: 12,
      padding: spacing.md,
    },
    summaryStat: {
      flex: 1,
      alignItems: 'center',
      gap: 2,
    },
    summaryValue: {
      fontSize: typography.size.md,
      fontWeight: '900',
      color: colors.textPrimary,
    },
    summaryLabel: {
      fontSize: typography.size.xs,
      color: colors.textSecondary,
    },
    summaryDivider: {
      width: 1,
      height: 34,
      backgroundColor: colors.border,
    },
    severityBars: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingTop: spacing.xs,
    },
    severityItem: {
      flex: 1,
      alignItems: 'center',
      gap: spacing.xs,
    },
    verticalBarTrack: {
      width: '100%',
      height: 110,
      justifyContent: 'flex-end',
      backgroundColor: colors.surfaceMuted,
      borderRadius: 14,
      overflow: 'hidden',
    },
    verticalBarFill: {
      width: '100%',
      borderRadius: 14,
    },
    severityCount: {
      fontSize: typography.size.lg,
      fontWeight: '900',
    },
    severityIconWrap: {
      width: 28,
      height: 28,
      borderRadius: 14,
      alignItems: 'center',
      justifyContent: 'center',
    },
    severityLabel: {
      fontSize: typography.size.xs,
      color: colors.textSecondary,
      fontWeight: '600',
      textAlign: 'center',
    },
    reportStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    reportStatusIcon: {
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: 'center',
      justifyContent: 'center',
    },
    reportStatusLabel: {
      width: 78,
      fontSize: typography.size.sm,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    reportStatusTrack: {
      flex: 1,
      height: 12,
      borderRadius: 8,
      backgroundColor: colors.surfaceMuted,
      overflow: 'hidden',
    },
    reportStatusFill: {
      height: '100%',
      borderRadius: 8,
    },
    reportStatusBadge: {
      minWidth: 40,
      paddingHorizontal: spacing.sm,
      paddingVertical: 5,
      borderRadius: 999,
      alignItems: 'center',
    },
    reportStatusCount: {
      fontSize: typography.size.sm,
      fontWeight: '900',
    },
    symptomRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    symptomRank: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.surfaceMuted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    symptomRankText: {
      fontSize: typography.size.sm,
      fontWeight: '900',
      color: colors.textPrimary,
    },
    symptomName: {
      flex: 1,
      fontSize: typography.size.sm,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    symptomCountBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: colors.surfaceMuted,
    },
    symptomCount: {
      fontSize: typography.size.xs,
      fontWeight: '800',
      color: colors.textSecondary,
    },
    scoreRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.lg,
    },
    scoreFacts: {
      flex: 1,
      gap: 3,
    },
    factValue: {
      fontSize: typography.size.md,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    factLabel: {
      fontSize: typography.size.xs,
      color: colors.textSecondary,
      marginBottom: spacing.xs,
    },
    overviewBody: {
      fontSize: typography.size.sm,
      color: colors.textSecondary,
      lineHeight: 20,
    },
    alertItem: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      padding: spacing.sm,
      gap: 2,
    },
    alertItemDanger: {
      backgroundColor: '#fef2f2',
    },
    alertTitle: {
      fontSize: typography.size.sm,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    historyItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.xs,
    },
    historyInfo: {
      flex: 1,
      gap: 2,
    },
    historyDate: {
      fontSize: typography.size.xs,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    historySummary: {
      fontSize: typography.size.xs,
      color: colors.textSecondary,
      lineHeight: 17,
    },
    historySeverityBadge: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 5,
      borderRadius: 999,
    },
    historySeverityText: {
      fontSize: typography.size.xxs,
      fontWeight: '800',
    },

    // ── Tab bar ──
    tabBar: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    tab: {
      width: '50%',
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingVertical: spacing.md,
      borderBottomWidth: 2,
      borderBottomColor: 'transparent',
    },
    tabActive: {
      borderBottomColor: colors.primary,
    },
    tabText: {
      flexShrink: 1,
      fontSize: typography.size.sm,
      fontWeight: '600',
      color: colors.textSecondary,
    },
    tabTextActive: {
      color: colors.primary,
    },

    // ── Logs ──
    logFilters: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.xs,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      backgroundColor: colors.background,
    },
    logFilter: {
      minHeight: 44,
      maxWidth: '100%',
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    logFilterSelected: {
      borderColor: colors.primary,
      backgroundColor: colors.primaryLight,
    },
    logFilterText: {
      fontSize: typography.size.xs,
      fontWeight: '600',
      color: colors.textSecondary,
      textAlign: 'center',
    },
    logFilterTextSelected: {
      fontWeight: '700',
      color: colors.primaryText,
    },
    dateGroup: { gap: spacing.sm },
    dateLabel: {
      fontSize: typography.size.xs,
      fontWeight: '700',
      color: colors.textSecondary,
      marginBottom: 2,
    },
    logCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: 14,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      gap: spacing.md,
    },
    logInfo: { flex: 1, gap: 2 },
    logType: { fontSize: typography.size.sm, fontWeight: '600', color: colors.textPrimary },
    logValue: { fontSize: typography.size.md, fontWeight: '700', color: colors.primary },
    logNote: { fontSize: typography.size.xs, color: colors.textSecondary },
    logTime: { fontSize: typography.size.xs, color: colors.textSecondary },

    // ── Checkins ──
    checkinCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      gap: spacing.sm,
    },
    checkinHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
    },
    checkinHeaderInfo: { flex: 1 },
    checkinDate: {
      fontSize: typography.size.sm,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    checkinStatus: {
      fontSize: typography.size.xs,
      fontWeight: '600',
      marginTop: 2,
    },
    resolvedBadge: {
      backgroundColor: '#dcfce7',
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderRadius: 8,
    },
    resolvedText: {
      fontSize: typography.size.xxs,
      fontWeight: '600',
      color: '#16a34a',
    },
    checkinRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    severityDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    checkinMeta: {
      fontSize: typography.size.xs,
      color: colors.textSecondary,
    },
    triageSummaryBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 10,
      padding: spacing.sm,
      gap: 3,
    },
    triageSummaryLabel: {
      fontSize: typography.size.xxs,
      fontWeight: '700',
      color: colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
    },
    triageSummaryText: {
      fontSize: typography.size.xs,
      color: colors.textPrimary,
      lineHeight: 18,
    },
    alertRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
  });
}
