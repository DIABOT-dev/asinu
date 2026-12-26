import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';
import { ProfilePreferenceModal, preferenceStyles as styles } from './ProfilePreferenceModal';

const choices = [
  { christmas: false, labelKey: 'appearanceDefault', icon: 'phone-portrait-outline' },
  { christmas: true, labelKey: 'christmasTheme', icon: 'snow-outline' },
] as const;

export function AppearancePickerModal({ visible, christmas, christmasAvailable, loaded, onSelect, onClose }: {
  visible: boolean;
  christmas: boolean;
  christmasAvailable: boolean;
  loaded: boolean;
  onSelect: (christmas: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('settings');
  const { colors } = useThemeColors();

  return (
    <ProfilePreferenceModal visible={visible} title={t('appearance')} onClose={onClose}>
      <View accessibilityRole="radiogroup" accessibilityLabel={t('appearance')}>
        {choices.map((choice) => {
          const checked = christmas === choice.christmas;
          const unavailable = choice.christmas && !christmasAvailable;
          const disabled = !loaded || unavailable;
          const color = checked ? colors.primaryText : colors.textPrimary;
          return (
            <Pressable
              key={choice.labelKey}
              accessibilityRole="radio"
              accessibilityLabel={t(choice.labelKey)}
              accessibilityHint={unavailable ? t('christmasThemeUnavailable') : undefined}
              accessibilityState={{ checked, disabled }}
              disabled={disabled}
              onPress={() => onSelect(choice.christmas)}
              style={({ pressed }) => [styles.option, (disabled || pressed) && { opacity: 0.65 }]}
            >
              <Ionicons name={choice.icon} size={24} color={color} accessible={false} />
              <View style={styles.copy}>
                <Text style={[styles.label, { color, fontWeight: checked ? '700' : '500' }]}>{t(choice.labelKey)}</Text>
                {unavailable && (
                  <Text style={{ fontSize: 14, color: colors.textSecondary }}>{t('christmasThemeUnavailable')}</Text>
                )}
              </View>
              {checked && <Ionicons name="checkmark" size={24} color={color} accessible={false} />}
            </Pressable>
          );
        })}
      </View>
    </ProfilePreferenceModal>
  );
}
