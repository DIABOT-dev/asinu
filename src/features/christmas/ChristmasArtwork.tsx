import React from 'react';
import { Image, StyleSheet, View } from 'react-native';

export const christmasPoses = require('../../../assets/images/christmas/asinu-poses.webp');

export function ChristmasGiftArtwork({ size }: { size: number }) {
  // The standalone gift sits in the center of the last cell of the 3-by-2 atlas.
  const cellSize = size * 2.1;
  return (
    <View accessible={false} style={{ width: size, height: size, overflow: 'hidden' }}>
      <Image
        source={christmasPoses}
        resizeMode="stretch"
        accessible={false}
        style={[
          styles.atlas,
          {
            width: cellSize * 3,
            height: cellSize * 2,
            left: size / 2 - cellSize * 2.498,
            top: size / 2 - cellSize * 1.578,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({ atlas: { position: 'absolute' } });
