import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';
import { doctorSpecialtyIcon, doctorSpecialtyLabel, normalizeDoctorSpecialties } from './doctor-specialties';

export function DoctorSpecialtyList({ specialties }: { specialties?: readonly string[] }) {
  const { t } = useTranslation('home');
  const { colors } = useThemeColors();
  const codes = normalizeDoctorSpecialties(specialties);
  if (!codes.length) return null;

  return (
    <View style={styles.list}>
      {codes.map((code) => (
        <View key={code} style={styles.specialty}>
          <MaterialCommunityIcons
            name={doctorSpecialtyIcon(code)}
            size={16}
            color={colors.primaryText}
            accessible={false}
            style={styles.icon}
          />
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            {doctorSpecialtyLabel(t, code)}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 3 },
  specialty: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, maxWidth: '100%' },
  icon: { marginTop: 2 },
  label: { fontSize: 14, lineHeight: 20, flexShrink: 1 },
});
