import { Stack, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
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
  type NotificationPreferences,
} from '../src/features/notifications/notifications.api';
import { TaskReminderPermission } from '../src/features/profile/TaskReminderPermission';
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
] as const;

type ReminderTemplate = (typeof reminderGroups)[number]['templates'][number];
type PreferencesState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; templates: Record<string, boolean> };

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
  const [saving, setSaving] = useState<ReminderTemplate | null>(null);
  const revision = useRef(0);
  const pendingWrite = useRef<Promise<NotificationPreferences> | null>(null);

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
      if (isCurrent(request)) setState({ status: 'ready', templates: prefs.reminder_templates });
    } catch {
      if (isCurrent(request)) setState({ status: 'error' });
    }
  }, [isCurrent]);

  useFocusEffect(useCallback(() => {
    setSaving(null);
    void load();
    return () => {
      revision.current++;
    };
  }, [load]));

  const change = async (template: ReminderTemplate, enabled: boolean) => {
    if (state.status !== 'ready' || pendingWrite.current || useAuthStore.getState().token !== token) return;
    const request = ++revision.current;
    setSaving(template);
    const write = updateNotificationPreferences({ reminder_templates: { [template]: enabled } });
    pendingWrite.current = write;
    try {
      const prefs = await write;
      if (!prefs.ok || !prefs.reminder_templates || prefs.reminder_templates[template] !== enabled) {
        throw new Error('Reminder template preference could not be saved');
      }
      if (isCurrent(request)) setState({ status: 'ready', templates: prefs.reminder_templates });
    } catch {
      if (isCurrent(request)) showToast(t('scheduleSaveError'), 'error');
    } finally {
      pendingWrite.current = null;
      if (isCurrent(request)) setSaving(null);
    }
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
          <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <TaskReminderPermission />
          </View>
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            {t('notificationReminders.deliveryHint')}
          </Text>
          {reminderGroups.map(({ id, templates }) => (
            <View key={id} style={styles.group}>
              <Text accessibilityRole="header" style={[styles.groupTitle, { color: colors.primaryText }]}>
                {t(`notificationReminders.groups.${id}`)}
              </Text>
              <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                {templates.map((template, index) => {
                  const label = t(`notificationReminders.templates.${template}`);
                  const enabled = state.templates[template] !== false;
                  return (
                    <View
                      key={template}
                      style={[styles.row, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}
                    >
                      <Text style={[styles.rowLabel, { color: colors.textPrimary }]}>{label}</Text>
                      <Switch
                        testID={`reminder-template-${template}`}
                        accessibilityLabel={label}
                        accessibilityState={{ checked: enabled, busy: saving === template, disabled: saving !== null }}
                        value={enabled}
                        disabled={saving !== null}
                        onValueChange={(next) => void change(template, next)}
                        trackColor={{ false: colors.border, true: colors.primary }}
                        thumbColor={colors.surface}
                      />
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
  hint: { fontSize: 14, paddingHorizontal: spacing.xs },
  group: { gap: spacing.sm },
  groupTitle: { fontSize: 17, fontWeight: '700', paddingHorizontal: spacing.xs },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg },
  row: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  rowLabel: { flex: 1, fontSize: 16 },
  loading: { paddingTop: spacing.xl, justifyContent: 'center' },
});
