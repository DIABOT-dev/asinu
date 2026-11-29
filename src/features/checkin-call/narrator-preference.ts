import AsyncStorage from '@react-native-async-storage/async-storage';

export const NARRATOR_OPTIONS = [
  { id: 'tuan-anh', name: 'Tuấn Anh' },
  { id: 'anh-khoi', name: 'Anh Khôi' },
  { id: 'ngoc-lan', name: 'Ngọc Lan' },
] as const;

export type NarratorId = (typeof NARRATOR_OPTIONS)[number]['id'];
export const DEFAULT_NARRATOR: NarratorId = 'tuan-anh';

const storageKey = (accountId: string | number) => `@asinu/narrator.${accountId}`;

export async function readNarratorPreference(accountId?: string | number): Promise<NarratorId> {
  if (accountId == null) return DEFAULT_NARRATOR;
  const saved = await AsyncStorage.getItem(storageKey(accountId)).catch(() => null);
  return NARRATOR_OPTIONS.find((voice) => voice.id === saved)?.id ?? DEFAULT_NARRATOR;
}

export function saveNarratorPreference(accountId: string | number, narrator: NarratorId) {
  return AsyncStorage.setItem(storageKey(accountId), narrator);
}
