import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppModal as Modal } from '../../../components/AppModal';
import { useScaledTypography } from '../../../hooks/useScaledTypography';
import { ScaledText as Text } from '../../../components/ScaledText';
import { colors, spacing } from '../../../styles';
import { useCarePulseStore } from '../store/carePulse.store';
import { PulseWidget } from './PulseWidget';

type Props = {
  visible: boolean;
  onClose: () => void;
};

export const PulsePopup = ({ visible, onClose }: Props) => {
  const { t } = useTranslation('home');
  const recordPopupDismiss = useCarePulseStore((state) => state.recordPopupDismiss);
  const scaledTypography = useScaledTypography();
  const styles = useMemo(() => StyleSheet.create({
    backdrop: {
      flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.4)',
      justifyContent: 'center', padding: spacing.xl
    },
    card: {
      backgroundColor: colors.surface, borderRadius: 20,
      padding: spacing.xl, gap: spacing.lg
    },
    closeButton: { alignSelf: 'flex-end' },
    closeText: { color: colors.textSecondary, fontWeight: '600' },
    title: { fontWeight: '700', color: colors.textPrimary }
  }), []);

  const handleDismiss = () => {
    recordPopupDismiss();
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleDismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Pressable onPress={handleDismiss} style={styles.closeButton}>
            <Text style={[styles.closeText, { fontSize: scaledTypography.size.md }]}>{t('common:close')}</Text>
          </Pressable>
          <Text style={[styles.title, { fontSize: scaledTypography.size.lg }]}>{t('pulseQuestion')}</Text>
          <PulseWidget triggerSource="POPUP" onComplete={onClose} />
        </View>
      </View>
    </Modal>
  );
};
