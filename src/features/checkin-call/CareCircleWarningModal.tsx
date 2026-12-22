import React, { type ReactNode } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { AppAlertModal } from '../../components/AppAlertModal';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';

const requirements = [
  { key: 'connect', icon: 'account-plus-outline' },
  { key: 'alertAccess', icon: 'shield-check-outline' },
  { key: 'notifications', icon: 'bell-outline' },
] as const;

export function CareCircleWarningModal({
  visible,
  onDismiss,
  onEnable,
  onManageCareCircle,
  children,
}: {
  visible: boolean;
  onDismiss: () => void;
  onEnable: () => void | Promise<void>;
  onManageCareCircle: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation('checkinCall');
  const { t: tc } = useTranslation('common');
  const { colors, isDark } = useThemeColors();

  return (
    <AppAlertModal
      visible={visible}
      queued
      layout="checklist"
      title={t('noContactsWarning.title')}
      message={t('noContactsWarning.body')}
      icon={{ name: 'account-alert-outline', color: isDark ? colors.warning : '#a25629' }}
      primaryButtonColors={{
        background: isDark ? colors.primaryText : '#317b7b',
        foreground: isDark ? colors.background : '#ffffff',
      }}
      buttons={[
        { text: t('homeControl.turnOn'), variant: 'primary', icon: 'phone-outline', onPress: onEnable },
        { text: t('manageCareCircle'), variant: 'outline', icon: 'account-multiple-outline', onPress: onManageCareCircle },
        { text: tc('cancel'), variant: 'text', style: 'cancel' },
      ]}
      onDismiss={onDismiss}
    >
      <View testID="care-circle-warning-requirements" style={styles.checklist}>
        {requirements.map(({ key, icon }) => (
          <View key={key} style={styles.row}>
            <MaterialCommunityIcons name={icon} size={26} color={colors.primaryText} accessible={false} />
            <Text style={[styles.item, { color: colors.textPrimary }]}>{t(`noContactsWarning.${key}`)}</Text>
          </View>
        ))}
      </View>
      {children}
    </AppAlertModal>
  );
}

const styles = StyleSheet.create({
  checklist: { gap: 12, paddingHorizontal: 2, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  item: { flex: 1, minWidth: 0, fontSize: 15 },
});
