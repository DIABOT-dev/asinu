import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';
import type { FontSizeScale } from '../../stores/font-size.store';
import { ProfilePreferenceModal } from './ProfilePreferenceModal';

const choices = [
  { value: 'small', labelKey: 'fontSmall' },
  { value: 'normal', labelKey: 'fontNormal' },
  { value: 'large', labelKey: 'fontLarge' },
  { value: 'xlarge', labelKey: 'fontXLarge' },
] as const;
const lastStep = choices.length - 1;
const trackAreaHeight = 48;
const trackHeight = 5;
const thumbSize = 26;
const tickSize = 8;

type Props = {
  visible: boolean;
  value: FontSizeScale;
  onSelect: (value: FontSizeScale) => void;
  onClose: () => void;
};

export function FontSizePickerModal({
  visible,
  value,
  onSelect,
  onClose,
}: Props) {
  const { t } = useTranslation('settings');
  const { colors } = useThemeColors();
  const [width, setWidth] = useState(0);
  const [dragProgress, setDragProgress] = useState<number | null>(null);
  const dragging = useRef(false);
  const savedIndex = choices.findIndex((choice) => choice.value === value);
  const selected = savedIndex < 0 ? 1 : savedIndex;
  const progress = dragProgress ?? selected / lastStep;
  const activeStep = Math.round(progress * lastStep);
  const inset = width / (choices.length * 2);
  const trackWidth = width - 2 * inset;
  const progressAt = (x: number) => Math.min(1, Math.max(0, (x - inset) / trackWidth));
  const endDrag = () => {
    dragging.current = false;
    setDragProgress(null);
  };
  const select = (index: number) => {
    const next = choices[Math.max(0, Math.min(lastStep, index))].value;
    if (visible && next !== value) {
      onSelect(next);
    }
  };

  return (
    <ProfilePreferenceModal
      visible={visible}
      title={t('fontSize')}
      onClose={() => {
        endDrag();
        onClose();
      }}
    >
      <View
        testID="profile-font-size-slider"
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={t('fontSize')}
        accessibilityValue={{ min: 1, max: choices.length, now: selected + 1, text: t(choices[selected].labelKey) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === 'increment' || nativeEvent.actionName === 'decrement') {
            select(selected + (nativeEvent.actionName === 'increment' ? 1 : -1));
          }
        }}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        onStartShouldSetResponder={() => visible && trackWidth > 0}
        onResponderGrant={({ nativeEvent }) => {
          dragging.current = true;
          setDragProgress(progressAt(nativeEvent.locationX));
        }}
        onResponderMove={({ nativeEvent }) => {
          if (dragging.current) {
            setDragProgress(progressAt(nativeEvent.locationX));
          }
        }}
        onResponderRelease={({ nativeEvent }) => {
          if (dragging.current) {
            select(Math.round(progressAt(nativeEvent.locationX) * lastStep));
            endDrag();
          }
        }}
        onResponderTerminate={endDrag}
      >
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.trackArea}>
            {width > 0 && (
              <>
                <View style={[styles.track, { left: inset, right: inset, backgroundColor: colors.border }]}>
                  <View style={[styles.fill, { width: trackWidth * progress, backgroundColor: colors.primary }]} />
                </View>
                {choices.map((choice, index) => (
                  <View
                    key={choice.value}
                    style={[styles.tick, {
                      left: inset + trackWidth * index / lastStep - tickSize / 2,
                      backgroundColor: index <= activeStep ? colors.primary : colors.textSecondary,
                    }]}
                  />
                ))}
                <View style={[styles.thumb, {
                  left: inset + trackWidth * progress - thumbSize / 2,
                  borderColor: colors.primary,
                  backgroundColor: colors.surface,
                }]} />
              </>
            )}
          </View>
          <View style={styles.labels}>
            {choices.map((choice, index) => (
              <Text key={choice.value} style={[styles.label, {
                color: index === activeStep ? colors.primaryText : colors.textSecondary,
                fontWeight: index === activeStep ? '700' : '500',
              }]}>{t(choice.labelKey)}</Text>
            ))}
          </View>
        </View>
      </View>
    </ProfilePreferenceModal>
  );
}

const styles = StyleSheet.create({
  trackArea: { height: trackAreaHeight },
  track: { position: 'absolute', top: (trackAreaHeight - trackHeight) / 2, height: trackHeight, borderRadius: 3, overflow: 'hidden' },
  fill: { height: '100%' },
  tick: { position: 'absolute', top: (trackAreaHeight - tickSize) / 2, width: tickSize, height: tickSize, borderRadius: tickSize / 2 },
  thumb: { position: 'absolute', top: (trackAreaHeight - thumbSize) / 2, width: thumbSize, height: thumbSize, borderRadius: thumbSize / 2, borderWidth: 3 },
  labels: { flexDirection: 'row' },
  label: { flex: 1, fontSize: 12, textAlign: 'center', paddingHorizontal: 2 },
});
