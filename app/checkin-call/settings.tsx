import React, { useCallback, useEffect, useRef, useState } from 'react';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import {
  AppState,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useGuardedRouter as useRouter } from '@/hooks/useGuardedRouter';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppAlertModal } from '../../src/components/AppAlertModal';
import { checkinCallApi, type CheckinCallSettings } from '../../src/features/checkin-call/checkin-call.api';
import { apiClient, getApiErrorMessage } from '../../src/lib/apiClient';
import { useTranslation } from 'react-i18next';
import { ScaledText as Text } from '../../src/components/ScaledText';
import { useFontSizeStore } from '../../src/stores/font-size.store';
import { showToast } from '../../src/stores/toast.store';
import { useThemeColors } from '../../src/hooks/useThemeColors';
import VoiceSettingsRoute from './voice-settings';
import { CallConfigurationRow, type CallConfigurationIcon } from '../../src/features/checkin-call/CallConfigurationRow';
import { CallSettingPicker } from '../../src/features/checkin-call/CallSettingPicker';

type DurationField = 'grace_hours' | 'user_timeout_seconds' | 'family_ring_seconds' | 'family_confirm_minutes' | 'max_rounds';
const FIELDS: Array<{
  key: DurationField;
  labelKey: string;
  unitKey: string;
  icon: CallConfigurationIcon;
  min: number;
  max: number;
}> = [
  { key: 'grace_hours', labelKey: 'fieldGrace', unitKey: 'unitHours', icon: 'time-outline', min: 2, max: 12 },
  { key: 'user_timeout_seconds', labelKey: 'fieldUserTimeout', unitKey: 'unitSeconds', icon: 'chatbubble-ellipses-outline', min: 30, max: 180 },
  { key: 'family_ring_seconds', labelKey: 'fieldFamilyRing', unitKey: 'unitSeconds', icon: 'bell-ring-outline', min: 30, max: 120 },
  { key: 'family_confirm_minutes', labelKey: 'fieldFamilyConfirm', unitKey: 'unitMinutes', icon: 'people-outline', min: 5, max: 30 },
  { key: 'max_rounds', labelKey: 'fieldMaxRounds', unitKey: 'unitRounds', icon: 'phone-in-talk-outline', min: 1, max: 3 },
];

export default function CheckinCallSettingsScreen() {
  const router = useRouter();
  const { section } = useLocalSearchParams<{ section?: string }>();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useThemeColors();
  const accent = isDark ? colors.primaryText : '#008775';
  const titleColor = isDark ? colors.textPrimary : '#0b403a';
  const { width } = useWindowDimensions();
  const fontScale = useFontSizeStore(state => state.scale);
  const stackedFields = width < 360 || fontScale === 'large' || fontScale === 'xlarge';
  const { t } = useTranslation('checkinCall');
  const { t: tc } = useTranslation('common');
  const [value, setValue] = useState<CheckinCallSettings | null>(null);
  const [savedValue, setSavedValue] = useState<CheckinCallSettings | null>(null);
  const [contacts, setContacts] = useState<Array<{ id: number; name: string | null }> | null>(null);
  const [reload, setReload] = useState(0);
  const [access, setAccess] = useState<'loading' | 'granted' | 'denied' | 'error'>('loading');
  const [saving, setSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [noContactsWarning, setNoContactsWarning] = useState(false);
  const [activeField, setActiveField] = useState<string | null>(null);
  const initialized = useRef(false);
  const saveInFlight = useRef(false);
  const mounted = useRef(true);
  const focused = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    focused.current = true;
    setNoContactsWarning(false);
    setLoadFailed(false);
    if (!saveInFlight.current) setSaving(false);
    setAccess('loading');
    apiClient<{ isAnTam: boolean; callCenterEnabled?: boolean }>('/api/subscriptions/status')
      .then(async (status) => {
        if (!active) return;
        const allowed = status.callCenterEnabled ?? status.isAnTam;
        if (!allowed) {
          setAccess('denied');
          return;
        }
        const result = await checkinCallApi.settings();
        if (!active) return;
        const loaded = {
          ...result.settings,
          checkin_time: result.settings.checkin_time.slice(0, 5),
        };
        // Refresh eligibility on return without discarding an unsaved configuration.
        if (!initialized.current) {
          setValue(loaded);
          setSavedValue(loaded);
          initialized.current = true;
        }
        setContacts(result.contacts || null);
        setAccess('granted');
      })
      .catch((e) => {
        if (!active) return;
        setAccess('error');
        setLoadFailed(true);
        showToast(getApiErrorMessage(e, tc), 'error', 5000);
      });
    return () => {
      active = false;
      focused.current = false;
      if (mounted.current) setActiveField(null);
    };
  }, [tc, reload]));

  useEffect(() => {
    const subscription = AppState.addEventListener('change', nextState => {
      if (nextState === 'active' && !saveInFlight.current) {
        setReload(current => current + 1);
      }
    });
    return () => subscription.remove();
  }, []);

  const dirty = value !== null && JSON.stringify(value) !== JSON.stringify(savedValue);
  const save = async () => {
    if (!value || !dirty || saveInFlight.current || access !== 'granted' || noContactsWarning || !focused.current) {
      return;
    }
    saveInFlight.current = true;
    setSaving(true);
    try {
      const result = await checkinCallApi.saveSettings(value);
      if (!mounted.current || !focused.current) return;
      if (!result.ok) throw new Error(t('homeControl.updateFailed'));
      const saved = { ...result.settings, checkin_time: result.settings.checkin_time.slice(0, 5) };
      setValue(saved);
      setSavedValue(saved);
      showToast(t('savedSettings'), 'success');
      router.back();
    } catch (e) {
      if (mounted.current && focused.current) showToast(getApiErrorMessage(e, tc), 'error', 5000);
    } finally {
      saveInFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  };

  const toggleDraft = (enabled: boolean) => {
    if (saveInFlight.current || access !== 'granted' || noContactsWarning || !focused.current) return;
    if (enabled && !value?.enabled && contacts?.length === 0) {
      setNoContactsWarning(true);
      return;
    }
    setValue(current => current ? { ...current, enabled } : current);
  };

  const selectedField = FIELDS.find(field => field.key === activeField);
  const confirmSelection = (next: string | number) => {
    if (!value || saveInFlight.current || access !== 'granted' || noContactsWarning || !focused.current) return;
    if (activeField === 'time' && typeof next === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(next)) {
      setValue(current => current ? { ...current, checkin_time: next } : current);
    } else if (selectedField && typeof next === 'number' && Number.isInteger(next)
      && next >= selectedField.min && next <= selectedField.max) {
      setValue(current => current ? { ...current, [selectedField.key]: next } : current);
    } else return;
    setActiveField(null);
  };

  const busy = saving || access !== 'granted' || noContactsWarning;
  const saveDisabled = busy || !dirty;
  const showCallSettings = value && access !== 'denied';

  return (
    <View style={[styles.root, { backgroundColor: isDark ? colors.background : '#f2f8f7' }]}>
      <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={tc('back')}
          style={styles.backButton}
          onPress={() => router.canGoBack() ? router.back() : router.replace('/operations')}
        >
          <Ionicons name="chevron-back" size={25} color={titleColor} accessible={false} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.topBarTitle, { color: titleColor }]}>
          {t('settingsTitle')}
        </Text>
        <View style={styles.backButton} />
      </View>

      <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
        <View style={[styles.card, { backgroundColor: colors.surface }]}>
          {showCallSettings && (
            <View style={styles.toggleRow}>
              <Ionicons name="headset-outline" size={26} color={accent} accessible={false} />
              <Text style={[styles.toggleLabel, { color: isDark ? colors.textPrimary : '#16272d' }]}>
                {t('enable')}
              </Text>
              <Switch
                accessibilityRole="switch"
                accessibilityLabel={t('enable')}
                accessibilityState={{ checked: value.enabled, disabled: busy }}
                value={value.enabled}
                disabled={busy}
                onValueChange={toggleDraft}
                trackColor={{ false: isDark ? colors.border : '#bdcecb', true: '#008775' }}
              />
            </View>
          )}

          <VoiceSettingsRoute embedded stackedFields={stackedFields} openNarrator={section === 'voice'} />

          {showCallSettings && (
            <View style={styles.schedule}>
              <CallConfigurationRow
                icon="calendar-outline"
                label={t('checkinTime')}
                value={value.checkin_time}
                hint={t('editSettingHint')}
                stacked={stackedFields}
                disabled={busy}
                onPress={() => setActiveField('time')}
              />
              {FIELDS.map(field => (
                <CallConfigurationRow
                  key={field.key}
                  icon={field.icon}
                  label={t(field.labelKey)}
                  value={`${value[field.key]} ${t(field.unitKey)}`}
                  hint={t('editSettingHint')}
                  stacked={stackedFields}
                  disabled={busy}
                  onPress={() => setActiveField(field.key)}
                />
              ))}
            </View>
          )}

          {access === 'denied' && (
            <View style={styles.accessSection}>
              <Text accessibilityRole="header" style={[styles.cardTitle, { color: titleColor }]}>{t('accessRequiredTitle')}</Text>
              <Text style={[styles.accessCopy, { color: colors.textSecondary }]}>{t('accessRequiredBody')}</Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t('viewPlans')} style={styles.setupAction} onPress={() => router.push('/subscription')}>
                <Text style={[styles.actionText, { color: accent }]}>{t('viewPlans')}</Text>
              </Pressable>
            </View>
          )}
          {loadFailed && (
            <View style={styles.accessSection}>
              <Text style={[styles.accessCopy, { color: colors.textSecondary }]}>{t('settingsLoadFailed')}</Text>
              <Pressable accessibilityRole="button" style={styles.setupAction} onPress={() => setReload(current => current + 1)}>
                <Text style={[styles.actionText, { color: accent }]}>{tc('retry')}</Text>
              </Pressable>
            </View>
          )}
          {!value && access === 'loading' && (
            <View style={styles.accessSection}>
              <LoadingIndicator color={accent} label={t('loadingSettings')} labelStyle={{ color: colors.textSecondary }} />
            </View>
          )}
        </View>
      </ScrollView>
      {showCallSettings && (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('saveSettings')}
            accessibilityState={{ disabled: saveDisabled, busy: saving }}
            style={[styles.saveBtn, saveDisabled && !saving && styles.saveBtnDisabled]}
            onPress={save}
            disabled={saveDisabled}
          >
            {saving ? (
              <LoadingIndicator color="#ffffff" labelStyle={{ color: '#ffffff' }} size="small" />
            ) : (
              <Text style={styles.saveBtnText}>{t('saveSettings')}</Text>
            )}
          </Pressable>
        </View>
      )}
      {value && activeField && (activeField === 'time' || selectedField) && <CallSettingPicker key={activeField}
        title={t(activeField === 'time' ? 'checkinTime' : selectedField!.labelKey)}
        value={activeField === 'time' ? value.checkin_time.slice(0, 5) : Number(value[selectedField!.key])}
        unit={selectedField ? t(selectedField.unitKey) : undefined}
        values={selectedField ? Array.from({ length: selectedField.max - selectedField.min + 1 },
          (_, index) => selectedField.min + index) : undefined}
        onConfirm={confirmSelection} onClose={() => setActiveField(null)} />}
      <AppAlertModal
        queued
        visible={noContactsWarning}
        title={t('noContactsWarning.title')}
        message={t('noContactsWarning.body')}
        icon={{ name: 'account-alert-outline', color: '#b45309' }}
        stackButtons
        scrollable
        buttons={[
          { text: t('homeControl.turnOn'), onPress: () => {
            if (mounted.current && focused.current && !saveInFlight.current) {
              setValue(current => current ? { ...current, enabled: true } : current);
            }
          } },
          { text: t('manageCareCircle'), style: 'cancel', onPress: () => {
            if (mounted.current && focused.current) router.push('/care-circle');
          } },
          { text: tc('cancel'), style: 'cancel' },
        ]}
        onDismiss={() => setNoContactsWarning(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  topBar: {
    paddingHorizontal: 6,
    paddingBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topBarTitle: { flex: 1, textAlign: 'center', fontSize: 23, fontWeight: '700' },
  scroll: { flex: 1 },
  container: { paddingHorizontal: 8, paddingTop: 4, paddingBottom: 12 },
  card: { borderRadius: 22, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 14 },
  toggleRow: { minHeight: 65, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  toggleLabel: { flex: 1, fontSize: 17, fontWeight: '700' },
  schedule: { marginTop: 17 },
  accessSection: { marginTop: 12, paddingVertical: 8 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  accessCopy: { fontSize: 14 },
  setupAction: { minHeight: 44, justifyContent: 'center' },
  actionText: { fontSize: 14, fontWeight: '600' },
  footer: { paddingHorizontal: 16, paddingTop: 8 },
  saveBtn: {
    backgroundColor: '#007e70',
    borderRadius: 13,
    minHeight: 50,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { color: '#ffffff', textAlign: 'center', fontSize: 20, fontWeight: '700' },
  saveBtnDisabled: { backgroundColor: '#5e817c' },
});
