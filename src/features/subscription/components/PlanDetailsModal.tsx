import { formatDisplayDate } from '@/lib/display-date';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { ScaledText as Text } from '../../../components/ScaledText';
import { useScaledFontSize } from '../../../hooks/useScaledTypography';
import { useThemeColors } from '../../../hooks/useThemeColors';
import { ProfilePreferenceModal } from '../../profile/ProfilePreferenceModal';
import { localizedPlanName } from '../planName';
import type { PlanCode } from '../subscription.types';

export const FREE_PLAN_BENEFITS = [
  'v2FreeFeature1', 'v2FreeFeature2', 'v2FreeFeature3',
  'v2FreeFeature4', 'v2FreeFeature5', 'v2FreeFeature6',
] as const;
export const AN_TAM_PLAN_BENEFITS = [
  'v2AnTamFeature1', 'v2AnTamFeature2', 'v2AnTamFeature3',
  'v2AnTamFeature4', 'v2AnTamFeature5', 'v2AnTamFeature6',
] as const;
const AN_TAM_BENEFIT_ICONS = [
  'phone-outline', 'account-search-outline', 'trending-up',
  'account-multiple-outline', 'pulse', 'hand-heart-outline',
] as const;

type Props = {
  visible: boolean;
  premium: boolean;
  currentPlanCode?: PlanCode;
  expiresAt?: string | null;
  disabled?: boolean;
  onClose: () => void;
  onChoosePlan?: () => void;
};

/** A quick overview: only benefits scroll; the plan, close button and action stay visible. */
export function PlanDetailsModal({
  visible, premium, currentPlanCode, expiresAt, disabled = false, onClose, onChoosePlan,
}: Props) {
  const { t } = useTranslation('subscription');
  const { colors, isDark } = useThemeColors();
  const { fontScale } = useWindowDimensions();
  const fixedTextScale = Math.min(fontScale, 2);
  const benefitIconSize = Math.round(useScaledFontSize(24) * fontScale);
  const accent = isDark ? colors.primaryText : '#008277';
  const actionTextColor = isDark ? '#10332F' : '#F8FDFB';
  const benefits = premium ? AN_TAM_PLAN_BENEFITS : FREE_PLAN_BENEFITS;
  const title = currentPlanCode
    ? localizedPlanName(currentPlanCode, t)
    : t(premium ? 'v2AnTamPlanName' : 'v2FreePlan');
  const expiry = formatDisplayDate(expiresAt);
  const meta = !premium ? t('freeForever')
    : expiry
      ? t('validUntil', { date: expiry })
      : currentPlanCode ? t('currentlyUsing') : `${t('iapMonthly')} · ${t('iapYearly')}`;
  const action = t(premium ? currentPlanCode ? 'viewPlans' : 'iapChooseTitle' : 'upgradeNow');

  return (
    <ProfilePreferenceModal
      visible={visible}
      title={title}
      onClose={onClose}
      tintedHeader
      titleIcon={
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.shield}
        >
          <MaterialCommunityIcons name="shield-outline" size={34} color={accent} />
          <MaterialCommunityIcons name="heart-outline" size={17} color={accent} style={styles.shieldHeart} />
        </View>
      }
      headerContent={
        <View style={styles.metaRow}>
          {premium && expiry ? (
            <MaterialCommunityIcons
              name="calendar-check-outline"
              size={22}
              color={accent}
              accessible={false}
            />
          ) : null}
          <Text style={[styles.meta, { color: colors.textSecondary, fontSize: Math.round(15 * fixedTextScale) }]}>
            {meta}
          </Text>
        </View>
      }
      footer={onChoosePlan && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={action}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => { if (!disabled) onChoosePlan(); }}
          style={({ pressed }) => [
            styles.action,
            { backgroundColor: isDark ? '#83DDD0' : accent, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 },
          ]}
        >
          <MaterialCommunityIcons name="layers-triple-outline" size={24} color={actionTextColor} accessible={false} />
          <Text style={[styles.actionText, { color: actionTextColor, fontSize: Math.round(17 * fixedTextScale) }]}>
            {action}
          </Text>
        </Pressable>
      )}
    >
      <View style={styles.benefits}>
        {benefits.map((key, index) => (
          <View key={key} style={styles.benefit}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={[styles.benefitIcon, { width: benefitIconSize }]}
            >
              <MaterialCommunityIcons
                name={premium ? AN_TAM_BENEFIT_ICONS[index] : 'check-circle-outline'}
                allowFontScaling={false}
                size={benefitIconSize}
                color={accent}
                style={styles.icon}
              />
            </View>
            <Text style={[styles.benefitText, { color: colors.textPrimary, fontSize: Math.round(16 * fontScale) }]}>
              {t(key)}
            </Text>
          </View>
        ))}
      </View>
    </ProfilePreferenceModal>
  );
}

const styles = StyleSheet.create({
  shield: { width: 34, height: 36, alignItems: 'center', justifyContent: 'center' },
  shieldHeart: { position: 'absolute', top: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  meta: { flexShrink: 1 },
  benefits: { gap: 14 },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 28 },
  benefitIcon: { flexShrink: 0, alignItems: 'center' },
  icon: { includeFontPadding: false },
  benefitText: { flex: 1, minWidth: 0, fontWeight: '500' },
  action: {
    minHeight: 56,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  actionText: { flexShrink: 1, fontWeight: '700', textAlign: 'center' },
});
