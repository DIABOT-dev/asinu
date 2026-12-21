import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useThemeColors } from '../../hooks/useThemeColors';

export function DoctorRatingStars({ rating, size = 15 }: { rating: number; size?: number }) {
  const { colors } = useThemeColors();

  return (
    <View
      style={styles.row}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {[0, 1, 2, 3, 4].map((position) => {
        const fill = Math.max(0, Math.min(1, rating - position));

        return (
          <View key={position} style={{ width: size, height: size }}>
            <Ionicons name="star" size={size} color={colors.textSecondary} style={styles.unfilled} />
            {fill > 0 ? (
              <View style={[styles.fill, { width: size * fill }]}>
                <Ionicons name="star" size={size} color={colors.premium} style={{ width: size }} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 2, alignItems: 'center' },
  unfilled: { opacity: 0.26 },
  fill: { position: 'absolute', top: 0, left: 0, overflow: 'hidden' },
});
