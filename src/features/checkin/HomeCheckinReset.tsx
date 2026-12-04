import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';
import { AppAlertModal, useAppAlert } from '../../components/AppAlertModal';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useToastStore } from '../../stores/toast.store';
import { useAuthStore } from '../auth/auth.store';
import { checkinApi } from './checkin.api';
import { invalidateCheckinCard } from './checkin-card-cache';
import { checkinPhaseId, clearLocationDraft, clearPendingAnswers } from './checkin-progress';

export function HomeCheckinReset({ onReset }: { onReset: () => void }) {
  const account = useAuthStore(state => state.profile?.id);
  const token = useAuthStore(state => state.token);
  const { t } = useTranslation('home');
  const { t: tc } = useTranslation('common');
  const { colors } = useThemeColors();
  const { alertState, showAlert, dismissAlert } = useAppAlert();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);

  const isCurrent = () => useAuthStore.getState().profile?.id === account &&
    useAuthStore.getState().token === token;
  const run = async (work: () => Promise<void>) => {
    if (running.current || !account || !token || !isCurrent()) return;
    running.current = true;
    setBusy(true);
    try {
      await work();
    } catch (error) {
      if (isCurrent()) {
        const changed = (error as { code?: string } | null)?.code === 'TRIAGE_CHANGED';
        useToastStore.getState().show(t(changed ? 'checkinResetChanged' : 'checkinResetFailed'), 'error');
      }
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const confirmReset = () => run(async () => {
    const { ok, session } = await checkinApi.getToday();
    if (!ok) throw new Error('CHECKIN_LOAD_FAILED');
    if (!isCurrent() || (session && String(session.user_id) !== String(account))) return;
    showAlert(t('checkinResetTitle'), t('checkinResetConfirm'), [
      { text: tc('cancel'), style: 'cancel' },
      { text: t('checkinResetAction'), style: 'destructive', onPress: () => run(async () => {
        const result = await checkinApi.resetToday(session?.id ?? null, session ? checkinPhaseId(session) : undefined);
        if (!result.ok) throw new Error('CHECKIN_RESET_FAILED');
        const cleared = await Promise.allSettled([
          clearLocationDraft(account),
          ...(session ? [clearPendingAnswers(account, session)] : []),
        ]);
        if (!isCurrent()) return;
        invalidateCheckinCard(account, null);
        onReset();
        const draftFailed = cleared.some(entry => entry.status === 'rejected');
        useToastStore.getState().show(t(draftFailed ? 'checkinResetDraftFailed' : 'checkinResetDone'), draftFailed ? 'warning' : 'success');
      }) },
    ]);
  });

  if (!account || !token) return null;
  return (
    <>
      <Pressable
        testID="home-checkin-reset"
        accessibilityRole="button"
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={confirmReset}
        style={({ pressed }) => [styles.button, (pressed || busy) && styles.dimmed]}
      >
        <Ionicons name="refresh-outline" size={19} color={colors.danger} />
        <Text style={[styles.label, { color: colors.danger }]}>
          {t(busy ? 'checkinResetWorking' : 'checkinResetTitle')}
        </Text>
      </Pressable>
      <AppAlertModal {...alertState} onDismiss={dismissAlert} />
    </>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  label: { flex: 1, fontSize: 15, fontWeight: '600' },
  dimmed: { opacity: 0.65 },
});
