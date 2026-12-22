import { router, Href } from 'expo-router';
import { isJournalScreenEnabled, isLogTypeEnabled } from '../features/logs/logging-availability';

export const navigation = {
  goToLogin() {
    router.replace('/login' as Href);
  },
  goToHome() {
    router.replace('/(tabs)/home' as Href);
  },
  goToLogs(type?: 'glucose' | 'blood-pressure' | 'medication' | 'water' | 'meal' | 'insulin') {
    if (!type) {
      router.navigate(isJournalScreenEnabled ? '/logs' : '/(tabs)/operations');
      return;
    }
    const path = isLogTypeEnabled(type) ? `/logs/${type}` as Href : '/(tabs)/operations';
    router.navigate(path);
  }
};
