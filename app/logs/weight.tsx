import { Redirect } from 'expo-router';
import { isJournalScreenEnabled } from '../../src/features/logs/logging-availability';

// Keep installed deep links usable after retiring weight journals.
export default function RetiredWeightLog() {
  return <Redirect href={isJournalScreenEnabled ? '/logs' : '/(tabs)/operations'} />;
}
