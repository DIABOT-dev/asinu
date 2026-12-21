import type { MaterialCommunityIcons } from '@expo/vector-icons';
import type { TFunction } from 'i18next';
import type { ComponentProps } from 'react';

const specialtyIcons = new Map<string, ComponentProps<typeof MaterialCommunityIcons>['name']>([
  ['general', 'stethoscope'],
  ['internal_medicine', 'clipboard-pulse-outline'],
  ['cardiology', 'heart-pulse'],
  ['endocrinology', 'diabetes'],
  ['dermatology', 'hand-front-right-outline'],
  ['pediatrics', 'baby-face-outline'],
  ['nutrition', 'food-apple-outline'],
  ['psychology', 'head-heart-outline'],
  ['other', 'medical-bag'],
]);

const specialtyAliases = new Map<string, string>([
  ['general_practice', 'general'],
  ['da_khoa', 'general'],
  ['tong_quat', 'general'],
  ['bac_si_tu_van', 'general'],
  ['noi_khoa', 'internal_medicine'],
  ['noi_tong_quat', 'internal_medicine'],
  ['tim_mach', 'cardiology'],
  ['noi_tiet_va_dai_thao_duong', 'endocrinology'],
  ['endocrinology_and_diabetes', 'endocrinology'],
  ['noi_tiet', 'endocrinology'],
  ['dai_thao_duong', 'endocrinology'],
  ['da_lieu', 'dermatology'],
  ['nhi_khoa', 'pediatrics'],
  ['nhi', 'pediatrics'],
  ['dinh_duong', 'nutrition'],
  ['tam_ly', 'psychology'],
  ['wellness', 'other'],
  ['khac', 'other'],
  ['chuyen_khoa_khac', 'other'],
  ['other_specialties', 'other'],
]);

export const doctorSpecialtyCodes = [...specialtyIcons.keys()];

export function normalizeDoctorSpecialties(values: readonly string[] = []) {
  return [...new Set(values.map((value) => {
    const code = value
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return specialtyAliases.get(code) ?? code;
  }).filter(Boolean))];
}

export function doctorSpecialtyIcon(code: string) {
  return specialtyIcons.get(code) ?? 'medical-bag';
}

export function doctorSpecialtyLabel(t: TFunction<'home'>, code: string) {
  return t(`doctorConsultationSpecialty_${code}`, { defaultValue: code.replaceAll('_', ' ') });
}
