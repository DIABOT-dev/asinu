import React from 'react';
import { Image } from 'react-native';

const artwork = {
  healthHistory: require('../../../assets/images/christmas/icons/health-calendar.webp'),
  medication: require('../../../assets/images/christmas/icons/medication.webp'),
  glucose: require('../../../assets/images/christmas/icons/glucose.webp'),
  bloodPressure: require('../../../assets/images/christmas/icons/blood-pressure.webp'),
  expert: require('../../../assets/images/christmas/icons/consultation.webp'),
  consultationHistory: require('../../../assets/images/christmas/icons/consultation-history.webp'),
  specialistDirectory: require('../../../assets/images/christmas/icons/specialist-directory.webp'),
  carePlan: require('../../../assets/images/christmas/icons/care-plan.webp'),
  family: require('../../../assets/images/christmas/icons/family.webp'),
  calls: require('../../../assets/images/christmas/icons/call-settings.webp'),
  missions: require('../../../assets/images/christmas/icons/missions.webp'),
  coins: require('../../../assets/images/christmas/icons/health-coin.webp'),
  coinShop: require('../../../assets/images/christmas/icons/coin-shop.webp'),
  home: require('../../../assets/images/christmas/icons/home.webp'),
  connections: require('../../../assets/images/christmas/icons/connections.webp'),
  utilities: require('../../../assets/images/christmas/icons/utilities.webp'),
};

export type ChristmasIconName = keyof typeof artwork;

export function ChristmasIcon({ name, size }: { name: ChristmasIconName; size: number }) {
  return (
    <Image
      source={artwork[name]}
      accessible={false}
      resizeMode="contain"
      style={{ width: size, height: size }}
    />
  );
}
