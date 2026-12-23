import { darkColors, lightColors } from '../../styles/theme';

export function consultationStatusAppearance(status: string | null | undefined, isDark: boolean) {
  const colors = isDark ? darkColors : lightColors;
  if (status === 'completed' || status === 'replaced') {
    return {
      icon: status === 'replaced' ? 'swap-horizontal' as const : 'checkmark-circle' as const,
      color: isDark ? '#86EFAC' : '#14532D',
      surface: { backgroundColor: colors.emeraldLight, borderColor: isDark ? '#3D8C64' : '#7EC69D' },
    };
  }
  if (status === 'expired') {
    return {
      icon: 'time-outline' as const,
      color: isDark ? '#FCD56F' : '#854D0E',
      surface: { backgroundColor: colors.premiumLight, borderColor: isDark ? '#997028' : '#D7A35A' },
    };
  }
}
