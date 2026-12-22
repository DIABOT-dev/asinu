import type { CheckinVoicePreferences } from './checkin-call.api';

export const VOICE_DEFAULTS: CheckinVoicePreferences = {
  use_name: true,
  use_health: true,
  address: 'auto',
  weather_enabled: true,
  region: null,
  location: null,
};
export const ADDRESS_OPTIONS = [
  'auto',
  'bac',
  'co',
  'chu',
  'anh',
  'chi',
  'ban',
] as const;
export const REGION_OPTIONS = [
  'hanoi',
  'hcm',
  'danang',
  'haiphong',
  'cantho',
  'hue',
] as const;

export function coarsePoint(latitude: number, longitude: number) {
  return {
    latitude: Math.round(latitude * 10) / 10,
    longitude: Math.round(longitude * 10) / 10,
  };
}
