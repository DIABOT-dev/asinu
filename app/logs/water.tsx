import { isFoodAndWaterLoggingEnabled } from '../../src/features/logs/logging-availability';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Redirect, Stack, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useGuardedRouter as useRouter } from '@/hooks/useGuardedRouter';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import Animated, {
  FadeInDown,
  ZoomIn,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScaledText as Text } from '../../src/components/ScaledText';
import { ScaledTextInput as RNTextInput } from '../../src/components/ScaledTextInput';
import { LogEntryHeader } from '../../src/components/LogEntryHeader';
import { Screen } from '../../src/components/Screen';
import { TextInput } from '../../src/components/TextInput';
import { useAuthStore } from '../../src/features/auth/auth.store';
import { logsApi } from '../../src/features/logs/logs.api';
import { useLogsStore } from '../../src/features/logs/logs.store';
import { validateWaterPayload } from '../../src/features/logs/logs.validation';
import { useScaledTypography } from '../../src/hooks/useScaledTypography';
import { showToast } from '../../src/stores/toast.store';
import { categoryColors, colors, iconColors, radius, spacing } from '../../src/styles';
import { useThemeColors } from '../../src/hooks/useThemeColors';

const QUICK_AMOUNTS = [150, 200, 250, 300, 350, 500];

export default function WaterLogScreen() {
  return isFoodAndWaterLoggingEnabled ? <WaterLogScreenContent /> : <Redirect href="/(tabs)/operations" />;
}

function WaterLogScreenContent() {
  const { t } = useTranslation('logs');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scaledTypography = useScaledTypography();
  const { isDark } = useThemeColors();
  const styles = useMemo(() => createStyles(scaledTypography), [scaledTypography, isDark]);

  const [volume, setVolume] = useState('');
  const [notes, setNotes] = useState('');
  const [volumeError, setVolumeError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  // Tổng nước đã uống TRONG NGÀY HÔM NAY (sum của water logs hôm nay).
  // Tách riêng khỏi `volume` (lượng vừa uống lần này) để tránh cộng dồn
  // qua ngày — bug cũ: pre-fill input bằng latest log của ngày trước.
  const [todayTotalMl, setTodayTotalMl] = useState(0);

  const createWater = useLogsStore((state) => state.createWater);
  const profileId = useAuthStore((state) => state.profile?.id);
  const token = useAuthStore((state) => state.token);

  const shakeX = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.value }],
  }));

  const numVal = parseFloat(volume) || 0;

  useFocusEffect(useCallback(() => {
    let active = true;
    const current = () => active && useAuthStore.getState().profile?.id === profileId
      && useAuthStore.getState().token === token;
    setVolume('');
    setNotes('');
    setVolumeError('');
    setTodayTotalMl(0);
    setIsLoading(true);
    (async () => {
      try {
        if (!profileId) return;
        // Lấy TẤT CẢ water logs HÔM NAY (VN timezone) → SUM volume_ml.
        // KHÔNG pre-fill input — input để trống cho user nhập "lượng vừa
        // uống lần này", tránh cộng dồn từ ngày cũ.
        const todayLogs = await logsApi.fetchTodayByType('water');
        const total = (todayLogs || []).reduce((sum, log: any) => {
          const v = Number(log?.volume_ml || 0);
          return sum + (isFinite(v) ? v : 0);
        }, 0);
        if (current()) setTodayTotalMl(total);
      } catch { /* ignore */ } finally {
        if (current()) setIsLoading(false);
      }
    })();
    return () => { active = false; };
  }, [profileId, token]));

  const handleBack = useCallback(() => router.back(), [router]);

  function triggerShake() {
    shakeX.value = withSequence(
      withTiming(-10, { duration: 50 }), withTiming(10, { duration: 50 }),
      withTiming(-8, { duration: 50 }), withTiming(8, { duration: 50 }),
      withTiming(-4, { duration: 50 }), withTiming(0, { duration: 50 }),
    );
  }

  const handleSubmit = async () => {
    const result = validateWaterPayload(volume);
    if (!result.ok) {
      setVolumeError(result.errors.volume || t('enterValidWater'));
      triggerShake();
      return;
    }
    setVolumeError('');
    setIsSaving(true);
    try {
      await createWater(result.value);
      showToast(t('savedTitle'), 'success');
      router.back();
    } catch {
      showToast(t('saveFailed'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const screenOptions = useMemo(() => ({ headerShown: false }), []);

  return (
    <>
      <Stack.Screen options={screenOptions} />
      <Screen>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={{ flex: 1 }}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 60 : 0}
        >
          {isLoading ? (
            <View style={styles.loadingContainer}>
              <LoadingIndicator size="large" color={categoryColors.water} />
            </View>
          ) : (
            <ScrollView
              contentContainerStyle={[styles.container, { paddingTop: insets.top + spacing.sm }]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Back button */}
              <Animated.View entering={FadeInDown.delay(0).duration(400).springify()}>
                <LogEntryHeader
                  title={t('water')}
                  onBack={handleBack}
                  onSave={handleSubmit}
                  saving={isSaving}
                />
              </Animated.View>

              {/* Volume input card */}
              <Animated.View entering={FadeInDown.delay(140).duration(450).springify()}>
                <View style={[styles.numberCard, volumeError ? styles.numberCardError : null]}>
                  <Text style={styles.numberLabel}>{t('volumeMl')}</Text>
                  {todayTotalMl > 0 && (
                    <Text style={styles.todayTotal}>{t('waterTodayTotal', { ml: todayTotalMl })}</Text>
                  )}
                  <Animated.View style={[styles.bigInputRow, shakeStyle]}>
                    <RNTextInput
                      value={volume}
                      onChangeText={(v) => { setVolume(v); setVolumeError(''); }}
                      keyboardType="numeric"
                      placeholder="---"
                      placeholderTextColor={colors.border}
                      style={[styles.bigInput, { fontSize: 30 * 2, color: categoryColors.water }]}
                      maxLength={4}
                      textAlign="center"
                      selectTextOnFocus
                    />
                    <Text style={styles.bigUnit}>ml</Text>
                  </Animated.View>
                  {volumeError ? (
                    <Text style={styles.errorText}>{volumeError}</Text>
                  ) : numVal > 0 ? (
                    <Animated.View entering={ZoomIn.duration(300)} style={styles.waterBadge}>
                      <Ionicons name="checkmark-circle" size={16} color={categoryColors.water} />
                      <Text style={[styles.statusText, { color: categoryColors.water }]}>
                        {numVal >= 2000 ? t('waterStatusExcellent') : numVal >= 1000 ? t('waterStatusGood') : t('waterStatusKeepDrinking')}
                      </Text>
                    </Animated.View>
                  ) : null}
                </View>
              </Animated.View>

              {/* Quick-add buttons */}
              <Animated.View entering={FadeInDown.delay(200).duration(400).springify()}>
                <View style={styles.sectionCard}>
                  <Text style={styles.sectionLabel}>{t('quickAdd')}</Text>
                  <View style={styles.quickGrid}>
                    {QUICK_AMOUNTS.map((amt) => (
                      <Pressable
                        key={amt}
                        onPress={() => {
                          const prev = parseFloat(volume) || 0;
                          setVolume(String(prev + amt));
                          setVolumeError('');
                        }}
                        style={({ pressed }) => [styles.quickBtn, pressed && styles.quickBtnPressed]}
                      >
                        <Ionicons name="add" size={14} color={categoryColors.water} />
                        <Text style={styles.quickBtnText}>{amt}ml</Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              </Animated.View>

              {/* Notes */}
              <Animated.View entering={FadeInDown.delay(280).duration(400).springify()}>
                <View style={styles.sectionCard}>
                  <TextInput
                    style={styles.plainInput}
                    label={t('notes')}
                    value={notes}
                    onChangeText={setNotes}
                    multiline
                    placeholder={t('notesPlaceholder')}
                  />
                </View>
              </Animated.View>

              <View style={{ height: insets.bottom + spacing.xl }} />
            </ScrollView>
          )}
        </KeyboardAvoidingView>
      </Screen>
    </>
  );
}

function createStyles(typography: ReturnType<typeof useScaledTypography>) {
  return StyleSheet.create({
    container: {
      paddingHorizontal: spacing.lg,
      gap: spacing.md,
    },
    todayTotal: {
      color: colors.textSecondary,
      fontSize: typography.size.sm,
      textAlign: 'center',
    },
    loadingContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
    },
    heroCard: {
      borderRadius: radius.xl,
      padding: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      shadowColor: '#000',
      shadowOpacity: 0.06,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 6 },
      elevation: 8,
    },
    heroText: { flex: 1 },
    heroTitle: {
      fontSize: typography.size.lg,
      fontWeight: '800',
      color: colors.textPrimary,
    },
    heroSub: {
      fontSize: typography.size.sm,
      color: colors.textSecondary,
      marginTop: 2,
    },
    heroBadge: {
      backgroundColor: colors.border,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: radius.full,
    },
    heroBadgeText: {
      fontSize: typography.size.xs,
      fontWeight: '700',
      color: colors.textSecondary,
    },
    numberCard: {
      backgroundColor: 'transparent',
      paddingVertical: spacing.lg,
      alignItems: 'center',
      gap: spacing.sm,
      borderColor: colors.border,
    },
    numberCardError: {
      borderColor: colors.danger + '80',
    },
    numberLabel: {
      fontSize: typography.size.sm,
      color: colors.textSecondary,
      fontWeight: '600',
      alignSelf: 'flex-start',
    },
    bigInputRow: {
      alignItems: 'center',
      gap: spacing.xs,
    },
    bigInput: {
      fontWeight: '800',
      minWidth: 160,
      textAlign: 'center',
      padding: 0,
    },
    bigUnit: {
      fontSize: typography.size.md,
      color: colors.textSecondary,
      fontWeight: '600',
    },
    errorText: {
      fontSize: typography.size.sm,
      color: colors.danger,
      fontWeight: '600',
    },
    waterBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radius.full,
      marginTop: spacing.xs,
    },
    statusText: {
      fontSize: typography.size.sm,
      fontWeight: '700',
    },
    sectionCard: {
      backgroundColor: 'transparent',
      paddingVertical: spacing.sm,
      gap: spacing.md,
    },
    plainInput: {
      backgroundColor: 'transparent',
      borderRadius: 0,
      borderWidth: 0,
      paddingHorizontal: 0,
      minHeight: 48,
    },
    sectionLabel: {
      fontSize: typography.size.sm,
      fontWeight: '700',
      color: colors.textPrimary,
    },
    quickGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    quickBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radius.full,
      borderWidth: 1.5,
      borderColor: categoryColors.water + '60',
      backgroundColor: categoryColors.waterBg,
    },
    quickBtnPressed: {
      opacity: 0.75,
      transform: [{ scale: 0.96 }],
    },
    quickBtnText: {
      fontSize: typography.size.xs,
      fontWeight: '700',
      color: categoryColors.water,
    },
  });
}
