import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';
import { DoctorRatingStars } from './DoctorRatingStars';
import { DoctorSpecialtyList } from './DoctorSpecialtyList';

export type DoctorIdentity = {
  name: string;
  avatarUrl?: string | null;
  specialties?: string[];
  averageRating?: number | null;
  ratingCount?: number;
  professionalProfile?: {
    title: string;
    workplace: string;
    experienceYears: number | null;
  } | null;
  availabilityLabel?: string;
  available?: boolean;
  estimatedWaitMinutes?: number;
};

export function DoctorIdentityCard({
  doctor, onOpenProfile, onOpenReviews,
}: {
  doctor: DoctorIdentity;
  onOpenProfile?: () => void;
  onOpenReviews?: () => void;
}) {
  const { t } = useTranslation('home');
  const { colors, isDark } = useThemeColors();
  const { name, avatarUrl, averageRating, ratingCount = 0, availabilityLabel, available } = doctor;
  const { title, workplace, experienceYears } = doctor.professionalProfile ?? {};
  const years = experienceYears ?? 0;
  const wait = doctor.estimatedWaitMinutes ?? 0;
  const showYears = Number.isFinite(years) && years > 0;
  const hasRating = typeof averageRating === 'number' && Number.isFinite(averageRating) &&
    averageRating > 0 && ratingCount > 0;
  const showReviewsLink = hasRating && !onOpenProfile && Boolean(onOpenReviews);
  const cardStyle = [styles.card, { backgroundColor: isDark ? colors.primaryLight : '#e6f4f0' }];
  const rating = (
    <>
      <View style={styles.ratingSummary}>
        {hasRating ? <DoctorRatingStars rating={averageRating} size={17} /> : null}
        <Text style={[styles.ratingLabel, { color: hasRating ? colors.textPrimary : colors.textSecondary }]}>
          {hasRating
            ? t('doctorConsultationDoctorRating', { rating: averageRating.toFixed(1), count: ratingCount })
            : t('doctorSpecialistNoRatings')}
        </Text>
      </View>
      {onOpenProfile || showReviewsLink ? (
        <Ionicons
          name={onOpenProfile ? 'chevron-forward' : 'chevron-down'}
          size={20}
          color={colors.primaryText}
          accessible={false}
        />
      ) : null}
    </>
  );
  const content = (
    <>
      <View style={styles.identity}>
        <View style={[styles.avatar, { backgroundColor: colors.surface }]}>
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} resizeMode="cover" style={styles.avatarImage} accessible={false} />
          ) : (
            <Text style={[styles.initials, { color: colors.primaryText }]}>
              {name.trim().split(/\s+/).slice(-2).map((word) => Array.from(word)[0]).join('')}
            </Text>
          )}
        </View>
        <View style={styles.identityText}>
          {title ? <Text style={[styles.professionalTitle, { color: colors.primaryText }]}>{title}</Text> : null}
          <Text accessibilityRole={onOpenProfile ? undefined : 'header'} style={[styles.name, { color: colors.textPrimary }]}>
            {name}
          </Text>
          <DoctorSpecialtyList specialties={doctor.specialties} />
          {workplace ? (
            <View style={styles.identityFact}>
              <MaterialCommunityIcons name="hospital-building" size={18} color={colors.primaryText} accessible={false} />
              <Text style={[styles.identityDetail, { color: colors.textSecondary }]}>{workplace}</Text>
            </View>
          ) : null}
          {showYears ? (
            <View style={styles.identityFact}>
              <Ionicons name="briefcase-outline" size={18} color={colors.primaryText} accessible={false} />
              <Text style={[styles.identityDetail, { color: colors.textSecondary }]}>
                {t('doctorProfileExperienceYears', { years })}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {availabilityLabel || wait > 0 ? (
        <View style={styles.facts}>
          {availabilityLabel ? (
            <View style={styles.fact}>
              <View style={[styles.dot, { backgroundColor: available ? colors.primaryText : colors.textSecondary }]} />
              <Text style={[styles.detail, { color: available ? colors.primaryText : colors.textSecondary }]}>
                {availabilityLabel}
              </Text>
            </View>
          ) : null}
          {wait > 0 ? (
            <View style={styles.fact}>
              <Ionicons name="time-outline" size={16} color={colors.textSecondary} accessible={false} />
              <Text style={[styles.detail, { color: colors.textSecondary }]}>
                {t('doctorConsultationDoctorWait', { minutes: wait })}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
      {showReviewsLink ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={t('doctorConsultationViewReviews')}
          onPress={onOpenReviews}
          style={({ pressed }) => [styles.rating, pressed && styles.pressed]}
        >
          {rating}
        </Pressable>
      ) : <View style={styles.rating}>{rating}</View>}
    </>
  );

  return onOpenProfile ? (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={t('doctorProfileOpen')}
      onPress={onOpenProfile}
      style={({ pressed }) => [cardStyle, pressed && styles.pressed]}
    >
      {content}
    </Pressable>
  ) : <View style={cardStyle}>{content}</View>;
}

const styles = StyleSheet.create({
  card: { borderRadius: 18, paddingHorizontal: 14, paddingTop: 14, paddingBottom: 8, gap: 10 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 86,
    height: 103,
    borderRadius: 13,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { width: '100%', height: '100%' },
  initials: { fontSize: 23, fontWeight: '700' },
  identityText: { flex: 1, minWidth: 0, gap: 6 },
  professionalTitle: { fontSize: 13, fontWeight: '600', lineHeight: 19 },
  name: { fontSize: 23, fontWeight: '700', lineHeight: 29 },
  identityFact: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  identityDetail: { fontSize: 14, lineHeight: 20, flex: 1 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, flexShrink: 0 },
  detail: { fontSize: 13, lineHeight: 19, fontWeight: '500', flexShrink: 1 },
  rating: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pressed: { opacity: 0.75 },
  ratingSummary: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  ratingLabel: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
});
