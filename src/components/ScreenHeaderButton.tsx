import { Ionicons } from '@expo/vector-icons';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import { Image, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { useTranslation } from 'react-i18next';
import { ChristmasMascot } from '../features/christmas/ChristmasMascot';
import { useChristmasEnabled } from '../features/christmas/christmas.store';
import { colors } from '../styles';
import { ScaledText as Text } from './ScaledText';

const asinuSticker = require('../../assets/asinu_chat_sticker.png');

type HeaderButtonProps = {
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export function ScreenBackButton({ onPress, accessibilityLabel, disabled, style, iconColor = '#F4FFFC' }: HeaderButtonProps & { iconColor?: string }) {
  const { t } = useTranslation('common');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? t('back')}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.backButton, style, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Ionicons name="arrow-back" size={22} color={iconColor} accessible={false} />
    </Pressable>
  );
}

export function ScreenSaveButton({ onPress, accessibilityLabel, disabled, style }: HeaderButtonProps) {
  const { t } = useTranslation('common');
  const christmas = useChristmasEnabled();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? t('save')}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.saveButton, style, pressed && styles.pressed, disabled && styles.disabled]}
    >
      {disabled ? <LoadingIndicator size="small" color={colors.primary} /> : (
        <>
          {christmas ? <ChristmasMascot height={36} /> : (
            <Image source={asinuSticker} style={styles.saveMascot} resizeMode="contain" />
          )}
          <Text style={styles.saveLabel}>{t('save')}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 999,
    backgroundColor: '#71817E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButton: {
    minWidth: 68,
    height: 44,
    paddingHorizontal: 2,
    gap: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  saveMascot: {
    width: 36,
    height: 36,
  },
  saveLabel: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: { opacity: 0.78 },
  disabled: { opacity: 0.55 },
});
