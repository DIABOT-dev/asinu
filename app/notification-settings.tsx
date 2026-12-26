import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LoadingIndicator } from '../src/components/LoadingIndicator';
import { ScaledText as Text } from '../src/components/ScaledText';
import { Screen } from '../src/components/Screen';
import { ScreenBackButton } from '../src/components/ScreenHeaderButton';
import { StateError } from '../src/components/state/StateError';
import { useAuthStore } from '../src/features/auth/auth.store';
import { useOnboardingGate } from '../src/features/auth/useOnboardingGate';
import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from '../src/features/notifications/notifications.api';
import { useGuardedRouter } from '../src/hooks/useGuardedRouter';
import { useThemeColors } from '../src/hooks/useThemeColors';
import { showToast } from '../src/stores/toast.store';
import { radius, spacing } from '../src/styles';

const reminderGroups = [
  {
    id: 'morning',
    templates: [
      'morning_checkin', 'morning_symptom_worsening', 'morning_symptom_stable',
      'morning_symptom_improving', 'morning_has_condition', 'morning_consecutive_tired',
      'morning_streak_good', 'morning_high_severity', 'morning_default',
    ],
  },
  { id: 'afternoon', templates: ['afternoon_has_condition', 'afternoon_has_symptom', 'afternoon_default'] },
  { id: 'evening', templates: ['evening_has_condition', 'evening_has_symptom', 'evening_improving', 'evening_default'] },
  {
    id: 'followup',
    templates: [
      'checkin_followup_routine', 'checkin_followup_in_progress', 'checkin_followup_in_progress_monitoring',
      'checkin_followup_completed', 'checkin_followup_completed_monitoring',
      'checkin_followup_urgent_in_progress', 'checkin_followup_urgent_completed',
      'checkin_followup_urgent_completed_monitoring',
    ],
  },
  {
    id: 'reengagement',
    templates: [
      'reengage_condition', 'reengage_d2_gentle_symptom', 'reengage_d2_gentle',
      'reengage_d4_concerned_symptom', 'reengage_d4_concerned_severe', 'reengage_d4_concerned',
      'reengage_d7_worried_symptom', 'reengage_d7_worried', 'reengage_d8_urgent',
    ],
  },
  { id: 'family', templates: ['checkin_inactivity_notice', 'reengage_care_circle'] },
  { id: 'personalized', templates: ['engagement'] },
] as const;

type ReminderTemplate = (typeof reminderGroups)[number]['templates'][number];
type PreferencesState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; templates: Record<string, boolean>; groups: string[][] };
type PendingChanges = Record<string, { enabled: boolean } | undefined>;

export default function NotificationSettingsRoute() {
  const allowed = useOnboardingGate();
  const token = useAuthStore((state) => state.token);
  const userId = useAuthStore((state) => state.profile?.id);
  return allowed && token ? <NotificationSettingsScreen key={userId} token={token} /> : null;
}

function NotificationSettingsScreen({ token }: { token: string }) {
  const { t } = useTranslation('settings');
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const router = useGuardedRouter();
  const [state, setState] = useState<PreferencesState>({ status: 'loading' });
  const [optimistic, setOptimistic] = useState<PendingChanges>({});
  const [showPending, setShowPending] = useState(false);
  const revision = useRef(0);
  const pendingWrite = useRef<Promise<void> | null>(null);
  const pendingChanges = useRef<PendingChanges>({});

  const isCurrent = useCallback(
    (request: number) => revision.current === request && useAuthStore.getState().token === token,
    [token],
  );

  const load = useCallback(async () => {
    const request = ++revision.current;
    setState({ status: 'loading' });
    try {
      if (pendingWrite.current) await pendingWrite.current.catch(() => undefined);
      if (!isCurrent(request)) return;
      const prefs = await getNotificationPreferences();
      if (!prefs.ok || !prefs.reminder_templates) throw new Error('Reminder templates unavailable');
      if (isCurrent(request)) {
        setState({
          status: 'ready',
          templates: prefs.reminder_templates,
          groups: prefs.reminder_template_groups ?? [],
        });
        setOptimistic(pendingChanges.current);
      }
    } catch {
      if (isCurrent(request)) setState({ status: 'error' });
    }
  }, [isCurrent]);

  useFocusEffect(useCallback(() => {
    void load();
    return () => {
      revision.current++;
    };
  }, [load]));

  const hasPending = Object.keys(optimistic).length > 0;
  useEffect(() => {
    if (!hasPending) {
      setShowPending(false);
      return;
    }
    const timer = setTimeout(() => setShowPending(true), 180);
    return () => clearTimeout(timer);
  }, [hasPending]);

  const change = (template: ReminderTemplate, enabled: boolean) => {
    if (state.status !== 'ready' || useAuthStore.getState().token !== token) return;

    const request = revision.current;
    const affected = state.groups.find((group) => group.includes(template)) ?? [template];
    const update = { enabled };
    pendingChanges.current = {
      ...pendingChanges.current,
      ...Object.fromEntries(affected.map((key) => [key, update])),
    };
    setOptimistic(pendingChanges.current);

    const previousWrite = pendingWrite.current?.catch(() => undefined) ?? Promise.resolve();
    const write = previousWrite.then(async () => {
      const isLatest = () => isCurrent(request) && pendingChanges.current[template] === update;
      try {
        if (useAuthStore.getState().token !== token) return;
        const prefs = await updateNotificationPreferences({ reminder_templates: { [template]: enabled } });
        if (!prefs.ok || !affected.every((key) => prefs.reminder_templates?.[key] === enabled)) {
          throw new Error('Reminder template preference could not be saved');
        }
        if (isCurrent(request) && prefs.reminder_templates) {
          setState({
            status: 'ready',
            templates: prefs.reminder_templates,
            groups: prefs.reminder_template_groups ?? state.groups,
          });
        }
        if (isLatest()) {
          showToast(t(enabled ? 'notificationReminders.enabled' : 'notificationReminders.disabled'), 'success');
        }
      } catch {
        if (isLatest()) showToast(t('scheduleSaveError'), 'error');
      } finally {
        const remaining = { ...pendingChanges.current };
        for (const key of affected) {
          if (remaining[key] === update) delete remaining[key];
        }
        pendingChanges.current = remaining;
        if (isCurrent(request)) setOptimistic(remaining);
      }
    });
    pendingWrite.current = write;
    const finish = () => {
      if (pendingWrite.current === write) pendingWrite.current = null;
    };
    void write.then(finish, finish);
  };

  return (
    <Screen>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <ScreenBackButton onPress={() => router.canGoBack() ? router.back() : router.replace('/account')} />
        <Text accessibilityRole="header" style={[styles.title, { color: colors.primaryText }]}>
          {t('notificationReminders.title')}
        </Text>
      </View>
      {state.status === 'loading' ? (
        <LoadingIndicator style={styles.loading} />
      ) : state.status === 'error' ? (
        <StateError message={t('notificationReminders.loadError')} onRetry={load} />
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.lg }]}>
          {reminderGroups.map(({ id, templates }) => (
            <View key={id} style={styles.group}>
              <Text accessibilityRole="header" style={[styles.groupTitle, { color: colors.primaryText }]}>
                {t(`notificationReminders.groups.${id}`)}
              </Text>
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {templates.map((template, index) => {
                  const label = t(`notificationReminders.templates.${template}`);
                  const pending = optimistic[template];
                  const enabled = pending?.enabled ?? (state.templates[template] === true);
                  return (
                    <View
                      key={template}
                      style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
                    >
                      <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{label}</Text>
                      <View style={styles.switchControls}>
                        <View style={styles.pendingIcon} importantForAccessibility="no-hide-descendants">
                          {pending && showPending ? (
                            <Ionicons
                              name="hourglass-outline"
                              size={16}
                              color={colors.textSecondary}
                              accessible={false}
                              testID={`reminder-saving-${template}`}
                            />
                          ) : null}
                        </View>
                        <Switch
                          testID={`reminder-template-${template}`}
                          accessibilityLabel={label}
                          accessibilityHint={pending
                            ? t(pending.enabled ? 'notificationReminders.savingEnabled' : 'notificationReminders.savingDisabled')
                            : undefined}
                          accessibilityState={{ checked: enabled, busy: Boolean(pending) }}
                          value={enabled}
                          onValueChange={(next) => change(template, next)}
                          trackColor={{ false: colors.border, true: colors.primary }}
                          thumbColor={colors.surface}
                        />
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  title: { flex: 1, fontSize: 24, fontWeight: '700' },
  content: { paddingHorizontal: spacing.lg, gap: spacing.md },
  group: { gap: spacing.sm },
  groupTitle: { fontSize: 17, fontWeight: '700', paddingHorizontal: spacing.xs },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  rowLabel: { flex: 1, fontSize: 16 },
  switchControls: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  pendingIcon: { width: 16, height: 16 },
  loading: { paddingTop: spacing.xl, justifyContent: 'center' },
});
