import { FeatureLoadingScreen, useFeatureLoading } from "@/components/state/FeatureLoadingScreen";
import { formatDisplayDate } from '@/lib/display-date';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { AppModal as Modal } from './AppModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { HealthReportData } from '../features/checkin/checkin.api';
import { checkinApi } from '../features/checkin/checkin.api';
import { useScaledFontSize } from '../hooks/useScaledTypography';
import { useThemeColors } from '../hooks/useThemeColors';
import { ApiError } from '../lib/apiClient';
import { shadows, spacing } from '../styles';
import { ScaledText as Text } from './ScaledText';

type JournalSession = HealthReportData['sessions'][number];
type JournalStatus = 'fine' | 'tired' | 'very_tired' | 'specific_concern';

type Props = {
  refreshKey?: number;
  loadReport?: (month: string) => Promise<HealthReportData>;
  subjectName?: string;
  plain?: boolean;
  standalone?: boolean;
  showSummary?: boolean;
  showAttention?: boolean;
  attentionOnly?: boolean;
  initialMonth?: string;
  onMonthChange?: (month: string) => void;
  includeOccurrences?: boolean;
  onConsult?: (checkinId: number, phaseId: string) => void;
};

type JournalLoadState = {
  monthKey: string;
  loader: Props['loadReport'];
  report: HealthReportData | null;
  loading: boolean;
  error: boolean;
  accessDenied: boolean;
};

const STATUS_COLORS: Record<JournalStatus, { background: string; foreground: string; border: string }> = {
  fine: { background: '#CEF0E3', foreground: '#125C45', border: '#9BD6BF' },
  tired: { background: '#FAE9BF', foreground: '#70490D', border: '#E4C485' },
  very_tired: { background: '#F8DCD7', foreground: '#8D302C', border: '#E3ABA1' },
  specific_concern: { background: '#EAE0F6', foreground: '#5A3B81', border: '#CBB6E1' },
};

const STANDALONE_STATUS_COLORS: typeof STATUS_COLORS = {
  fine: { background: '#DFF5EC', foreground: '#286C5C', border: '#A7D7CA' },
  tired: { background: '#FBF4DB', foreground: '#92611F', border: '#E4C485' },
  very_tired: { background: '#FAE8E5', foreground: '#A33E3A', border: '#E3ABA1' },
  specific_concern: { background: '#F0E7F8', foreground: '#603C83', border: '#CBB6E1' },
};

const DARK_STATUS_COLORS: Record<JournalStatus, { background: string; foreground: string; border: string }> = {
  fine: { background: '#194B3D', foreground: '#B4F5D9', border: '#478376' },
  tired: { background: '#503817', foreground: '#FFDB9A', border: '#876639' },
  very_tired: { background: '#532D30', foreground: '#FFC3B8', border: '#8F5457' },
  specific_concern: { background: '#3D3058', foreground: '#E3CEFA', border: '#6E578E' },
};

const WEEKDAY_KEYS = ['dayMon', 'dayTue', 'dayWed', 'dayThu', 'dayFri', 'daySat', 'daySun'];
const CALENDAR_SLOT_COUNT = WEEKDAY_KEYS.length * 6;
const STATUS_ICONS = { fine: 'checkmark', tired: 'remove', very_tired: 'alert', specific_concern: 'ellipsis-horizontal' } as const;

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function shiftMonth(date: Date, amount: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function toMonthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function toDateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function parseCalendarDate(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day);
}

function normalizeStatus(status?: string): JournalStatus {
  if (status === 'tired' || status === 'very_tired' || status === 'specific_concern') {
    return status;
  }
  return 'fine';
}

function uniqueDetailAnswers(session: JournalSession, bodyLabels: string[]): string[] {
  const ignored = new Set([
    'có',
    'không',
    'ổn',
    'ok',
    'rồi',
    'chưa',
    'fine',
    'nothing new',
    'không có gì thêm',
  ]);
  const answers = (session.messages || []).flatMap((message) => {
    if (Array.isArray(message.answer)) {
      return message.answer;
    }
    return typeof message.answer === 'string' ? [message.answer] : [];
  });
  const values = [...answers, ...bodyLabels]
    .map((answer) => answer.trim())
    .filter((answer) => answer.length > 1 && answer.length <= 80 && !ignored.has(answer.toLowerCase()));
  return [...new Map(values.map((answer) => [answer.toLocaleLowerCase(), answer])).values()].slice(0, 6);
}

export function HealthJournalCalendar({ refreshKey = 0, loadReport, subjectName, plain = false, standalone = false, showSummary = true, showAttention = true, attentionOnly = false, initialMonth, onMonthChange, includeOccurrences = false, onConsult }: Props) {
  const { t, i18n } = useTranslation('tree');
  const { t: th } = useTranslation('home');
  const { t: tc } = useTranslation('careCircle');
  const { colors, isDark } = useThemeColors();
  const statusPalette = isDark ? DARK_STATUS_COLORS : standalone ? STANDALONE_STATUS_COLORS : STATUS_COLORS;
  const calendarAccent = standalone && !isDark ? '#307969' : colors.primaryText;
  const { fontScale } = useWindowDimensions();
  const legendFontSize = useScaledFontSize(standalone ? 15 : 13);
  const largeLegend = legendFontSize * fontScale > 16;
  const insets = useSafeAreaInsets();
  const styles = useMemo(
    () => createStyles(colors, isDark, standalone, calendarAccent),
    [colors, isDark, standalone, calendarAccent],
  );
  const [month, setMonth] = useState(() => initialMonth ? parseCalendarDate(`${initialMonth}-01`) : startOfMonth(new Date()));
  const [loadState, setLoadState] = useState<JournalLoadState | null>(null);
  const [initialLoadFinished, setInitialLoadFinished] = useState(false);
  const [selectedEntry, setSelectedSession] = useState<JournalSession | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const monthKey = toMonthKey(month);
  const sameSource = loadState?.monthKey === monthKey && loadState.loader === loadReport;
  const report = sameSource ? loadState.report : null;
  const loading = !sameSource || loadState.loading;
  const loadingMonth = loading && !report;
  const error = sameSource && loadState.error;
  const accessDenied = sameSource && loadState.accessDenied;
  const currentMonth = startOfMonth(new Date());
  useEffect(() => { onMonthChange?.(monthKey); }, [monthKey, onMonthChange]);
  const canMoveNext = month.getTime() < currentMonth.getTime();

  useEffect(() => { setSelectedSession(null); }, [monthKey, loadReport]);

  useEffect(() => {
    let active = true;
    setLoadState((previous) => ({
      monthKey,
      loader: loadReport,
      report: previous?.monthKey === monthKey && previous.loader === loadReport ? previous.report : null,
      loading: true,
      error: false,
      accessDenied: false,
    }));
    const load = async () => {
      try {
        const result = await (loadReport
          ? loadReport(monthKey)
          : checkinApi.getReport('month', monthKey, includeOccurrences));
        if (active) {
          setLoadState({ monthKey, loader: loadReport, report: result, loading: false, error: false, accessDenied: false });
        }
      } catch (failure) {
        if (active) {
          const denied = failure instanceof ApiError && [401, 403, 404].includes(failure.statusCode);
          setLoadState((previous) => ({
            monthKey,
            loader: loadReport,
            report: !denied && previous?.monthKey === monthKey && previous.loader === loadReport ? previous.report : null,
            loading: false,
            error: true,
            accessDenied: denied,
          }));
          if (denied) setSelectedSession(null);
        }
      } finally {
        if (active) setInitialLoadFinished(true);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [monthKey, refreshKey, retryKey, loadReport, includeOccurrences]);

  const sessionsByDate = useMemo(() => {
    const byDate = new Map<string, JournalSession[]>();
    for (const session of report?.sessions ?? []) {
      const date = session.date.slice(0, 10);
      const entries = byDate.get(date) ?? [];
      entries.push(session);
      byDate.set(date, entries);
    }
    return byDate;
  }, [report?.sessions]);
  const selectedDaySessions = selectedEntry ? sessionsByDate.get(selectedEntry.date.slice(0, 10)) : undefined;
  const selectedSession = selectedDaySessions?.find((session) =>
    session.id === selectedEntry?.id &&
    session.occurrenceId === selectedEntry?.occurrenceId &&
    session.phaseId === selectedEntry?.phaseId
  );
  const canConsult = !loadReport && onConsult && selectedSession?.id && selectedSession.phaseId;
  const attentionSessions = useMemo(
    () => (report?.sessions || []).filter((session) => normalizeStatus(session.status) !== 'fine'),
    [report?.sessions],
  );
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const leadingBlanks = (month.getDay() + 6) % 7;
  const weekLength = WEEKDAY_KEYS.length;
  const slotCount = standalone ? Math.ceil((leadingBlanks + daysInMonth) / weekLength) * weekLength : CALENDAR_SLOT_COUNT;
  const calendarSlots = Array.from({ length: slotCount }, (_, index) => {
    const day = index - leadingBlanks + 1;
    return day >= 1 && day <= daysInMonth ? day : null;
  });
  const today = new Date();
  const todayKey = toDateKey(today.getFullYear(), today.getMonth(), today.getDate());
  const locale = i18n.language.startsWith('vi') ? 'vi-VN' : 'en-US';

  const statusLabel = (status: JournalStatus): string => {
    const keys: Record<JournalStatus, string> = {
      fine: 'journalStatusFine',
      tired: 'journalStatusTired',
      very_tired: 'journalStatusVeryTired',
      specific_concern: 'journalStatusConcern',
    };
    return t(keys[status]);
  };

  const formatTime = (value?: string | null): string => {
    if (!value) {
      return '';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  };

  const selectedStatus = selectedSession ? normalizeStatus(selectedSession.status) : 'fine';
  const selectedColors = statusPalette[selectedStatus];
  const selectedBodyLabels = selectedSession
    ? [
        ...(selectedSession.bodyLocations || []).map((location) => {
          const keyMap: Record<string, string> = {
            head: 'checkinLocationHead',
            chest: 'checkinLocationChest',
            abdomen: 'checkinLocationAbdomen',
            limbs: 'checkinLocationLimbs',
            skin: 'checkinLocationSkin',
            whole_body: 'checkinLocationWholeBody',
            mental: 'checkinLocationMental',
          };
          return keyMap[location] ? th(keyMap[location]) : location;
        }),
        ...(selectedSession.bodyLocationOther ? [selectedSession.bodyLocationOther] : []),
      ]
    : [];
  const selectedDetails = selectedSession
    ? uniqueDetailAnswers(selectedSession, selectedBodyLabels)
    : [];
  const repeatedStatusCount = selectedSession
    ? (report?.sessions || []).filter(
        (session) => normalizeStatus(session.status) === selectedStatus,
      ).length
    : 0;

  const summary = report?.statusDistribution;
  const fineDays = summary?.fine || 0;
  const attentionDays =
    (summary?.tired || 0) + (summary?.very_tired || 0) + (summary?.specific_concern || 0);
  const latestSession = report?.sessions?.[0];
  const hasMonthCheckins = Boolean(report?.checkinDays);
  const monthSummary = showSummary && (!error || report) ? (
    <View style={styles.summaryCard} testID="journal-month-summary">
      <View style={styles.summaryIcon} accessible={false}>
        <Ionicons name="clipboard-outline" size={standalone ? 32 : 20} color={calendarAccent} accessible={false} />
        {standalone && <Ionicons name="heart" size={12} color={calendarAccent} style={styles.summaryHeart} accessible={false} />}
      </View>
      {loadingMonth ? (
        <View style={styles.loadingLines} accessible={false}>
          <View style={styles.loadingLine} />
          <View style={[styles.loadingLine, { width: '65%' }]} />
        </View>
      ) : (
        <View style={styles.summaryCopy}>
          <Text allowFontScaling style={styles.summaryTitle}>
            {!hasMonthCheckins ? t('journalNoCheckin') : subjectName
              ? tc(attentionDays > 0 ? 'memberSummaryAttention' : 'memberSummaryFine', { name: subjectName, fine: fineDays, attention: attentionDays })
              : attentionDays > 0 ? t('journalSummaryAttention', { fine: fineDays, attention: attentionDays })
                : t('journalSummaryFine', { fine: fineDays })}
          </Text>
          {latestSession && <Text allowFontScaling style={styles.summaryMeta}>
            {t('journalLatestStatus', {
              status: statusLabel(normalizeStatus(latestSession.status)),
            })}
          </Text>}
        </View>
      )}
    </View>
  ) : null;

  const showInitialLoading = useFeatureLoading(standalone && !initialLoadFinished);
  if (showInitialLoading) {
    return <FeatureLoadingScreen message={t('journalLoading')} testID="journal-month-loading" />;
  }

  return (
    <View style={styles.section}>
      {!attentionOnly && <View style={[styles.card, plain && styles.plain]}>
        {standalone && monthSummary}
        <View style={[styles.monthHeader, standalone && monthSummary && styles.monthHeaderAfterSummary]}>
          <View style={styles.monthHeading}>
            <View style={styles.monthIcon}>
              <Ionicons name={standalone ? 'calendar-clear-outline' : 'pulse-outline'} size={standalone ? 25 : 23}
                color={standalone ? calendarAccent : colors.textSecondary} accessible={false} />
            </View>
            <Text allowFontScaling accessibilityRole="header" style={styles.monthTitle}>
              {t('journalMonthLabel', {
                month: i18n.language.startsWith('vi') ? month.getMonth() + 1 : month.toLocaleDateString(locale, { month: 'short' }),
                year: month.getFullYear(),
              })}
            </Text>
          </View>
          <View style={styles.monthNavigation}>
            <Pressable onPress={() => setMonth((value) => shiftMonth(value, -1))}
              style={({ pressed }) => [styles.monthButton, pressed && styles.pressed]}
              accessibilityRole="button" accessibilityLabel={t('journalPreviousMonth')}>
              <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
            </Pressable>
            <Pressable onPress={() => canMoveNext && setMonth((value) => shiftMonth(value, 1))}
              disabled={!canMoveNext}
              style={({ pressed }) => [styles.monthButton, !canMoveNext && styles.monthButtonDisabled,
                pressed && canMoveNext && styles.pressed]}
              accessibilityRole="button" accessibilityLabel={t('journalNextMonth')}
              accessibilityState={{ disabled: !canMoveNext }}>
              <Ionicons name="chevron-forward" size={22} color={colors.textPrimary} />
            </Pressable>
          </View>
        </View>

        {error && !report ? (
          <View style={styles.errorState}>
            <Ionicons name="cloud-offline-outline" size={24} color={colors.textSecondary} />
            <Text allowFontScaling style={styles.errorText}>{accessDenied ? tc('healthAccessRequired') : t('journalLoadError')}</Text>
            <Pressable onPress={() => setRetryKey((value) => value + 1)} style={styles.retryButton} accessibilityRole="button">
              <Text allowFontScaling style={styles.retryText}>{t('journalRetry')}</Text>
            </Pressable>
          </View>
        ) : (
          <>
            {/* Weekdays */}
            <View style={styles.weekRow}>
              {WEEKDAY_KEYS.map((key) => (
                <Text key={key} allowFontScaling maxFontSizeMultiplier={1.1}
                  accessibilityLabel={t(key)} style={styles.weekday}>
                  {i18n.language.startsWith('vi') ? t(key) : t(key).slice(0, 1)}
                </Text>
              ))}
            </View>

            <View>
              <View
                testID="journal-calendar-grid"
                style={styles.calendarGrid}
                accessibilityState={{ busy: loading }}
                accessibilityElementsHidden={loadingMonth}
                importantForAccessibility={loadingMonth ? 'no-hide-descendants' : 'auto'}
              >
                {calendarSlots.map((day, index) => {
                  if (day === null) {
                    return (
                      <View key={`blank-${index}`} style={styles.daySlot}>
                        <View style={styles.dayCellBlank} />
                      </View>
                    );
                  }
                  const dateKey = toDateKey(month.getFullYear(), month.getMonth(), day);
                  const session = sessionsByDate.get(dateKey)?.[0];
                  const status = session ? normalizeStatus(session.status) : null;
                  const statusColors = status ? statusPalette[status] : null;
                  const isToday = dateKey === todayKey;
                  const isFuture = dateKey > todayKey && !session;
                  const isSelected = selectedSession?.date.slice(0, 10) === dateKey;
                  const dayLabel = loadingMonth ? undefined : status
                    ? t('journalDayAccessibility', { day, status: statusLabel(status) })
                    : t(isFuture ? 'journalFutureDayAccessibility' : 'journalMissingDayAccessibility', { day });

                  return (
                    <View key={dateKey} style={styles.daySlot}>
                      <Pressable
                        onPress={() => session && setSelectedSession(session)}
                        disabled={!session}
                        testID={`journal-day-${dateKey}`}
                        accessibilityState={{ selected: isSelected, disabled: !session }}
                        accessibilityRole={session ? 'button' : undefined}
                        accessibilityLabel={isToday && dayLabel ? `${t('todayLabel')}. ${dayLabel}` : dayLabel}
                        style={({ pressed }) => [
                          styles.dayCell,
                          !statusColors && !isToday && !isFuture && styles.dayCellEmpty,
                          statusColors && {
                            backgroundColor: statusColors.background,
                          },
                          isToday && (statusColors ? styles.dayCellTodayChecked : styles.dayCellToday),
                          isSelected && styles.dayCellSelected,
                          pressed && session && styles.pressed,
                        ]}
                      >
                        <Text allowFontScaling maxFontSizeMultiplier={1.2}
                          style={[
                            styles.dayText,
                            statusColors && { color: statusColors.foreground },
                            !statusColors && styles.dayTextEmpty,
                            standalone && isFuture && styles.dayTextFuture,
                            isToday && !statusColors && styles.dayTextToday,
                          ]}
                        >
                          {day}
                        </Text>
                        <View style={[styles.dayMarker, !standalone && statusColors && { backgroundColor: statusColors.foreground }]} accessible={false}>
                          {status && statusColors ? <Ionicons name={STATUS_ICONS[status]} size={standalone ? 21 : 12}
                            color={standalone ? statusColors.foreground : statusColors.background} accessible={false} /> : !isFuture && !loadingMonth ? (
                            <View style={styles.missingDot} />
                          ) : null}
                        </View>
                      </Pressable>
                    </View>
                  );
                })}
              </View>
              {loadingMonth && (
                <View style={[StyleSheet.absoluteFill, styles.calendarLoading]} pointerEvents="none">
                  <View testID="journal-month-loading" style={styles.calendarLoadingIndicator}
                    accessible accessibilityRole="progressbar" accessibilityLabel={t('journalLoading')}>
                    <Text style={styles.calendarLoadingText}>{t('journalLoading')}</Text>
                  </View>
                </View>
              )}
            </View>

            {/* Legend */}
            <View style={styles.legendRow} testID="journal-legend">
              {(['fine', 'tired', 'very_tired', 'specific_concern'] as JournalStatus[]).map((status) => {
                const itemColors = statusPalette[status];
                return (
                  <View key={status} style={[styles.legendItem, largeLegend && styles.legendItemWide]}>
                    <View style={[styles.legendSwatch, !standalone && { backgroundColor: itemColors.foreground }]} accessible={false}>
                      <Ionicons name={STATUS_ICONS[status]} size={standalone ? 22 : 14}
                        color={standalone ? itemColors.foreground : itemColors.background} accessible={false} />
                    </View>
                    <Text allowFontScaling style={styles.legendText}>
                      {statusLabel(status)}
                    </Text>
                  </View>
                );
              })}
              <View style={[styles.legendItem, largeLegend && styles.legendItemWide]}>
                <View style={[styles.legendSwatch, styles.legendMissing]} accessible={false}>
                  <View style={[styles.missingDot, standalone && styles.legendMissingDot]} />
                </View>
                <Text allowFontScaling
                  style={styles.legendText}
                >
                  {t('journalStatusMissing')}
                </Text>
              </View>
              <View style={[styles.legendItem, largeLegend && styles.legendItemWide]}>
                <View style={[styles.legendSwatch, styles.legendToday]} accessible={false} />
                <Text allowFontScaling style={styles.legendText}>{t('todayLabel')}</Text>
              </View>
            </View>
          </>
        )}
        {!standalone && monthSummary}
      </View>}

      {error && report && <View style={styles.errorState}>
        <Text allowFontScaling style={styles.errorText}>{t('journalRefreshError')}</Text>
        <Pressable onPress={() => setRetryKey((value) => value + 1)} style={styles.retryButton} accessibilityRole="button"><Text allowFontScaling style={styles.retryText}>{t('journalRetry')}</Text></Pressable>
      </View>}

      {showAttention && report && !accessDenied && (
        <View style={styles.attentionSection}>
          {!attentionOnly && <Text allowFontScaling style={styles.attentionTitle}>{t('journalAttentionDays')}</Text>}
          {attentionSessions.length > 0 ? (
            attentionSessions.map((session) => {
              const status = normalizeStatus(session.status);
              const statusColors = statusPalette[status];
              return (
                <Pressable
                  key={`${session.id || session.date}`}
                  onPress={() => setSelectedSession(session)}
                  disabled={attentionOnly}
                  style={({ pressed }) => [
                    styles.attentionCard,
                    { borderColor: statusColors.border },
                    plain && styles.plain,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole={attentionOnly ? undefined : 'button'}
                  accessibilityLabel={t('journalDayAccessibility', {
                    day: formatDisplayDate(session.date.slice(0, 10)),
                    status: statusLabel(status),
                  })}
                >
                  <View style={styles.attentionCopy}>
                    <Text allowFontScaling style={[styles.attentionDate, { color: statusColors.foreground }]}>
                      {t('journalDateShort', { date: formatDisplayDate(session.date.slice(0, 10)) })}
                    </Text>
                    {session.summary ? (
                      <Text allowFontScaling style={styles.attentionSummary} numberOfLines={attentionOnly ? undefined : 1}>{session.summary}</Text>
                    ) : null}
                  </View>
                  <View style={[styles.attentionStatusRow, { backgroundColor: statusColors.background }]}>
                    <Text allowFontScaling style={[styles.attentionStatus, { color: statusColors.foreground }]}>
                      {statusLabel(status)}
                    </Text>
                    {!plain && <Ionicons name="chevron-forward" size={18} color={statusColors.foreground} />}
                  </View>
                </Pressable>
              );
            })
          ) : (
            <View style={[styles.noAttentionCard, plain && styles.plain]}>
              <Ionicons name="checkmark-circle" size={22} color={colors.primaryDark} />
              <Text allowFontScaling style={styles.noAttentionText}>
                {report?.checkinDays ? t('journalNoAttention') : t('journalNoEntries')}
              </Text>
            </View>
          )}
        </View>
      )}
      {attentionOnly && loading && !report && <View style={styles.attentionSection} accessibilityRole="progressbar" accessibilityLabel={t('journalLoading')}>
        {[0, 1, 2].map((index) => <View key={index} testID="journal-attention-loading" style={[styles.attentionCard, styles.loadingDay]} accessible={false} />)}
      </View>}
      {attentionOnly && error && !report && <View style={styles.errorState}>
        <Text allowFontScaling style={styles.errorText}>{accessDenied ? tc('healthAccessRequired') : t('journalLoadError')}</Text>
        <Pressable onPress={() => setRetryKey((value) => value + 1)} style={styles.retryButton} accessibilityRole="button"><Text allowFontScaling style={styles.retryText}>{t('journalRetry')}</Text></Pressable>
      </View>}

      {/* Details Sheet Modal */}
      <Modal
        visible={Boolean(selectedSession)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setSelectedSession(null)}
      >
        <View style={styles.modalRoot}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setSelectedSession(null)}
            accessibilityRole="button"
            accessibilityLabel={t('journalCloseDetails')}
          />
          {selectedSession ? (
            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
              <View style={styles.sheetHandle} />
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.sheetContent}
              >
                <View style={styles.sheetHeaderRow}>
                  <Text allowFontScaling style={styles.sheetTitle}>
                    {t('journalDayTitle', {
                      date: formatDisplayDate(selectedSession.date.slice(0, 10)),
                    })}
                  </Text>
                  <Pressable
                    onPress={() => setSelectedSession(null)}
                    style={styles.closeButton}
                    accessibilityRole="button"
                    accessibilityLabel={t('journalCloseDetails')}
                    hitSlop={8}
                  >
                    <Ionicons name="close" size={21} color={colors.textSecondary} />
                  </Pressable>
                </View>

                {selectedDaySessions && selectedDaySessions.length > 1 && (
                  <View style={styles.detailBlock} accessibilityRole="radiogroup">
                    <Text allowFontScaling style={styles.detailLabel}>{t('journalOccurrences')}</Text>
                    {selectedDaySessions.map((session, index) => {
                      const status = normalizeStatus(session.status);
                      const selected = session === selectedSession;
                      const label = [
                        formatTime(session.triageCompletedAt || session.createdAt) || t('journalOccurrenceNumber', { number: index + 1 }),
                        statusLabel(status),
                      ].join(' · ');
                      return (
                        <Pressable
                          key={session.occurrenceId ? `archive:${session.occurrenceId}` : `checkin:${session.id ?? index}`}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: selected }}
                          onPress={() => setSelectedSession(session)}
                          style={({ pressed }) => [
                            styles.occurrenceOption,
                            selected && styles.occurrenceSelected,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text allowFontScaling style={styles.occurrenceLabel}>{label}</Text>
                          {selected && <Ionicons name="checkmark" size={18} color={colors.primaryText} accessible={false} />}
                        </Pressable>
                      );
                    })}
                  </View>
                )}
                <View style={styles.statusLine}>
                  <View style={[
                    styles.statusPill,
                    {
                      backgroundColor: selectedColors.background,
                      borderColor: selectedColors.border,
                    },
                  ]}>
                    <Ionicons name={STATUS_ICONS[selectedStatus]} size={16} color={selectedColors.foreground} accessible={false} />
                    <Text allowFontScaling style={[styles.statusPillText, { color: selectedColors.foreground }]}>
                      {statusLabel(selectedStatus)}
                    </Text>
                  </View>
                  {formatTime(selectedSession.triageCompletedAt || selectedSession.createdAt) ? (
                    <Text allowFontScaling style={styles.reportedTime}>
                      {t('journalReportedAt', { time: formatTime(selectedSession.triageCompletedAt || selectedSession.createdAt) })}
                    </Text>
                  ) : null}
                </View>

                {selectedDetails.length > 0 ? (
                  <View style={styles.detailBlock}>
                    <Text allowFontScaling style={styles.detailLabel}>{t('journalReportedDetails')}</Text>
                    <View style={styles.chipRow}>
                      {selectedDetails.map((detail) => (
                        <View key={detail} style={styles.detailChip}>
                          <Text allowFontScaling style={styles.detailChipText}>{detail}</Text>
                        </View>
                      ))}
                    </View>
                  </View>
                ) : null}

                {selectedSession.summary ? (
                  <Text allowFontScaling style={styles.summaryQuote}>“{selectedSession.summary}”</Text>
                ) : (
                  <Text allowFontScaling style={styles.summaryQuote}>{t('journalNoDetailSummary')}</Text>
                )}

                {selectedSession.resolved && selectedStatus !== 'fine' ? (
                  <View style={styles.resolvedRow}>
                    <Ionicons name="checkmark-circle" size={24} color={colors.primaryDark} />
                    <Text allowFontScaling style={styles.resolvedText}>{t('journalResolved')}</Text>
                  </View>
                ) : null}

                <View style={styles.reminderCard}>
                  <View style={styles.reminderTitleRow}>
                    <Ionicons name="heart-outline" size={17} color={colors.primaryDark} />
                    <Text allowFontScaling style={styles.reminderTitle}>{t('journalAsinuReminder')}</Text>
                  </View>
                  <Text allowFontScaling style={styles.reminderText}>
                    {subjectName
                      ? tc('memberJournalReminder', { name: subjectName })
                      : selectedStatus === 'fine'
                      ? t('journalFineReminder')
                      : repeatedStatusCount > 1
                        ? t('journalRepeatedReminder', {
                            count: repeatedStatusCount,
                            status: statusLabel(selectedStatus).toLocaleLowerCase(),
                          })
                        : t('journalAttentionReminder')}
                  </Text>
                </View>
              </ScrollView>
              {canConsult ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    if (!selectedSession.id || !selectedSession.phaseId) return;
                    setSelectedSession(null);
                    onConsult(selectedSession.id, selectedSession.phaseId);
                  }}
                  style={({ pressed }) => [styles.consultButton, pressed && styles.pressed]}
                >
                  <Text allowFontScaling style={styles.consultLabel}>{th('doctorConsultationHeaderTitle')}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

function createStyles(
  palette: ReturnType<typeof useThemeColors>['colors'],
  isDark: boolean,
  standalone: boolean,
  calendarAccent: string,
) {
  const calendarSurface = palette.surface;
  const emptyDaySurface = isDark ? '#222D31' : '#EEF5F2';
  const calendarText = standalone && !isDark ? '#203433' : palette.textPrimary;
  const calendarMuted = standalone && !isDark ? '#506562' : palette.textSecondary;
  const todaySurface = standalone && !isDark ? STANDALONE_STATUS_COLORS.fine.background : palette.primaryLight;
  return StyleSheet.create({
    section: { gap: 20 },
    plain: { backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0, paddingHorizontal: 0 },
    card: {
      backgroundColor: standalone ? 'transparent' : calendarSurface,
      borderRadius: 24, borderWidth: standalone ? 0 : 1, borderColor: palette.border,
      padding: standalone ? 0 : 12,
    },
    monthHeader: {
      flexDirection: 'row', alignItems: 'center',
      paddingVertical: standalone ? 0 : 8, paddingLeft: standalone ? 5 : 10,
      paddingRight: standalone ? 0 : 4, marginBottom: standalone ? 14 : 12,
    },
    monthHeaderAfterSummary: { marginTop: 20 },
    monthHeading: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: standalone ? 10 : 8 },
    monthIcon: { width: 32, height: 34, alignItems: 'center', justifyContent: 'center' },
    monthTitle: { color: calendarText, fontSize: standalone ? 20 : 18, fontWeight: '700', flex: 1 },
    monthNavigation: { flexDirection: 'row', alignItems: 'center' },
    monthButton: { width: 44, height: 44, borderRadius: 14, alignItems: 'center',
      justifyContent: 'center', backgroundColor: 'transparent' },
    monthButtonDisabled: { opacity: 0.45 },
    loadingDay: { backgroundColor: isDark ? '#213B36' : '#E8F0EB', borderColor: 'transparent' },
    loadingLines: { flex: 1, gap: 10 },
    loadingLine: { height: 14, width: '90%', borderRadius: 7,
      backgroundColor: isDark ? '#213B36' : '#E8F0EB' },
    summaryCard: { flexDirection: 'row', alignItems: 'center', gap: standalone ? 14 : 10, borderRadius: standalone ? 18 : 14,
      backgroundColor: standalone && !isDark ? '#E8F5F0' : palette.primaryLight,
      paddingHorizontal: standalone ? 16 : 12, paddingVertical: 12, minHeight: standalone ? 72 : undefined,
      marginTop: standalone ? 0 : 16 },
    summaryIcon: { width: 34, height: 34, borderRadius: 11, backgroundColor: standalone ? 'transparent' : calendarSurface,
      alignItems: 'center', justifyContent: 'center' },
    summaryHeart: { position: 'absolute', top: 14 },
    summaryCopy: { flex: 1, minWidth: 0, gap: standalone ? 2 : 3 },
    summaryTitle: { color: calendarText, fontSize: standalone ? 16 : 14, fontWeight: '700' },
    summaryMeta: { color: calendarMuted, fontSize: standalone ? 14 : 13 },
    weekRow: { flexDirection: 'row', alignItems: 'center', marginBottom: standalone ? 12 : 8,
      paddingVertical: 6, borderRadius: 10, backgroundColor: standalone ? 'transparent' : isDark ? '#203937' : '#E4F2ED' },
    weekday: { width: '14.2857%', textAlign: 'center', fontSize: standalone ? 15 : 12,
      fontWeight: '700', color: calendarAccent },
    calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: standalone ? 7 : 6 },
    calendarLoading: { alignItems: 'center', justifyContent: 'center' },
    calendarLoadingIndicator: { maxWidth: '90%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12,
      backgroundColor: calendarSurface, borderColor: palette.border, borderWidth: 1 },
    calendarLoadingText: { color: palette.textPrimary, fontSize: 14, fontWeight: '600', textAlign: 'center' },
    daySlot: { width: '14.2857%', paddingHorizontal: standalone ? 3 : 2 },
    dayCellBlank: { width: '100%', minHeight: standalone ? 53 : 52 },
    dayCell: { width: '100%', minHeight: standalone ? 53 : 52, borderRadius: 12,
      borderWidth: standalone ? 1.5 : 2, borderColor: 'transparent', paddingVertical: standalone ? 2 : 3,
      alignItems: 'center', justifyContent: 'center', gap: standalone ? 0 : 2 },
    dayCellEmpty: { backgroundColor: standalone ? 'transparent' : emptyDaySurface },
    dayCellToday: { backgroundColor: todaySurface, borderColor: calendarAccent },
    dayCellTodayChecked: { borderColor: calendarAccent },
    dayCellSelected: { borderColor: calendarText },
    dayText: { fontSize: standalone ? 18 : 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
    dayTextEmpty: { color: standalone ? calendarText : calendarMuted },
    dayTextFuture: { color: calendarMuted },
    dayTextToday: { color: calendarAccent, fontWeight: '700' },
    dayMarker: { width: standalone ? 21 : 18, height: standalone ? 19 : 16, borderRadius: 6,
      alignItems: 'center', justifyContent: 'center' },
    missingDot: { width: standalone ? 6 : 5, height: standalone ? 6 : 5, borderRadius: 3,
      backgroundColor: standalone && !isDark ? '#738683' : palette.textSecondary },
    legendRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 12,
      justifyContent: standalone ? 'space-between' : 'flex-start',
      marginTop: standalone ? 28 : 16, paddingHorizontal: standalone ? 10 : 4 },
    legendItem: { width: '46%', flexDirection: 'row', alignItems: 'center', gap: standalone ? 12 : 8, minWidth: 0 },
    legendItemWide: { width: '100%' },
    legendSwatch: { width: standalone ? 20 : 22, height: standalone ? 20 : 22, borderRadius: 7, flexShrink: 0,
      alignItems: 'center', justifyContent: 'center' },
    legendMissing: { backgroundColor: standalone ? 'transparent' : emptyDaySurface },
    legendMissingDot: { width: 7, height: 7, borderRadius: 4 },
    legendToday: { borderWidth: standalone ? 1.5 : 2, borderColor: calendarAccent,
      backgroundColor: standalone ? 'transparent' : todaySurface },
    legendText: { flex: 1, fontSize: standalone ? 15 : 13, fontWeight: '600', color: calendarText },
    errorState: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
    errorText: { color: palette.textSecondary, fontSize: 14, textAlign: 'center' },
    retryButton: { minHeight: 44, justifyContent: 'center', backgroundColor: palette.primaryLight,
      borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10 },
    retryText: { color: palette.primaryText, fontSize: 14, fontWeight: '600' },
    attentionSection: { gap: 12 },
    attentionTitle: { color: palette.textPrimary, fontSize: 16, fontWeight: '600', paddingHorizontal: 4 },
    attentionCard: { backgroundColor: calendarSurface,
      alignItems: 'center', borderRadius: 20, borderWidth: 1, flexDirection: 'row',
      flexWrap: 'wrap', gap: 12, minHeight: 76, paddingHorizontal: 16, paddingVertical: 16 },
    attentionCopy: { flex: 1, minWidth: 120 },
    attentionDate: { fontSize: 15, fontWeight: '600' },
    attentionSummary: { color: palette.textSecondary, fontSize: 13, marginTop: 4 },
    attentionStatusRow: { alignItems: 'center', flexDirection: 'row', gap: 4,
      paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, maxWidth: '100%' },
    attentionStatus: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
    noAttentionCard: { alignItems: 'center', flexDirection: 'row', gap: 10, padding: 16 },
    noAttentionText: { color: palette.textSecondary, flex: 1, fontSize: 14 },
    pressed: { opacity: 0.7 },
    modalRoot: { flex: 1, justifyContent: 'flex-end' },
    modalBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: palette.overlay },
    sheet: { backgroundColor: palette.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
      maxHeight: '86%', paddingHorizontal: 20, ...shadows.lg },
    sheetHandle: { alignSelf: 'center', backgroundColor: palette.border, borderRadius: 3,
      height: 5, marginBottom: 16, marginTop: 10, width: 40 },
    sheetContent: { gap: 20, paddingBottom: 24 },
    sheetHeaderRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
    sheetTitle: { color: palette.textPrimary, flex: 1, fontSize: 22, fontWeight: '700' },
    closeButton: { alignItems: 'center', borderRadius: 16, height: 44, justifyContent: 'center', width: 44 },
    statusLine: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 12, borderWidth: 1,
      paddingHorizontal: 12, paddingVertical: 7, maxWidth: '100%' },
    statusPillText: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
    reportedTime: { color: palette.textSecondary, fontSize: 14 },
    detailBlock: { gap: 10 },
    detailLabel: { color: palette.textSecondary, fontSize: 14, fontWeight: '600' },
    occurrenceOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center',
      borderColor: palette.border, borderWidth: 1, borderRadius: 12, gap: 8, paddingHorizontal: 12, paddingVertical: 8 },
    occurrenceSelected: { backgroundColor: palette.primaryLight, borderColor: palette.primaryText },
    occurrenceLabel: { flex: 1, color: palette.textPrimary, fontSize: 15, fontWeight: '600' },
    consultButton: { minHeight: 48, justifyContent: 'center', marginTop: 8, paddingHorizontal: 16, paddingVertical: 10,
      borderRadius: 14, backgroundColor: palette.primaryText },
    consultLabel: { color: isDark ? palette.background : palette.surface, fontSize: 16, fontWeight: '700', textAlign: 'center' },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    detailChip: { backgroundColor: palette.surfaceMuted, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, maxWidth: '100%' },
    detailChipText: { color: palette.textPrimary, fontSize: 14 },
    summaryQuote: { color: palette.textPrimary, fontSize: 16 },
    resolvedRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
    resolvedText: { color: palette.primaryText, fontSize: 14, fontWeight: '600', flex: 1 },
    reminderCard: { backgroundColor: palette.primaryLight, borderRadius: 20, gap: 10, padding: 16 },
    reminderTitleRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
    reminderTitle: { color: palette.primaryText, fontSize: 14, fontWeight: '600', flex: 1 },
    reminderText: { color: palette.textPrimary, fontSize: 14 },
  });
}
