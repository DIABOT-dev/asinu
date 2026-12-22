// Temporarily disable food and water entries and the combined journal screen.
export const isFoodAndWaterLoggingEnabled = process.env.EXPO_PUBLIC_FOOD_AND_WATER_LOGGING_ENABLED === 'true';
export const isJournalScreenEnabled = process.env.EXPO_PUBLIC_JOURNAL_SCREEN_ENABLED === 'true';

export function isLogTypeEnabled(type: string) {
  return isFoodAndWaterLoggingEnabled || (type !== 'water' && type !== 'meal');
}

export function isLogMissionEnabled(key: string) {
  return isFoodAndWaterLoggingEnabled || (key !== 'log_water' && key !== 'log_meal');
}
