import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useTranslation } from 'react-i18next';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { ScaledText as Text } from '../../components/ScaledText';
import { useThemeColors } from '../../hooks/useThemeColors';
import { apiClient } from '../../lib/apiClient';
import { isExpertConsultationEnabled } from '../../lib/appEnv';

type DoctorCareerRecord = {
  title: string;
  detail: string;
  startYear: number | null;
  endYear: number | null;
};

export type DoctorProfessionalProfile = {
  title: string;
  workplace: string;
  biography: string;
  experienceYears: number | null;
  languages: string[];
  expertise: string[];
  education: string[];
  experience: string[];
  credentials: string[];
  memberships: string[];
  honors: string[];
  publications: string[];
  careerRecords?: Partial<
    Record<CareerSection, (string | DoctorCareerRecord)[]>
  >;
};

type DoctorProfile = {
  id: string;
  name: string;
  avatarUrl?: string | null;
  specialties?: string[];
  availabilityLabel?: string;
  available?: boolean;
  estimatedWaitMinutes?: number;
  averageRating?: number | null;
  ratingCount?: number;
  professionalProfile?: DoctorProfessionalProfile | null;
};

type Review = { score: number; comment: string | null; createdAt: string };
type Reviews = {
  summary?: { averageRating: number; ratingCount: number };
  items: Review[];
};

const careerSections = [
  ['experience', 'doctorProfileWorkHistory'],
  ['education', 'doctorProfileEducation'],
  ['credentials', 'doctorProfileCredentials'],
  ['memberships', 'doctorProfileMemberships'],
  ['honors', 'doctorProfileHonors'],
  ['publications', 'doctorProfilePublications'],
] as const;

type CareerSection = (typeof careerSections)[number][0];

function cleanEntries(entries?: string[]) {
  return Array.isArray(entries)
    ? entries
        .filter((entry) => typeof entry === 'string' && entry.trim())
        .map((entry) => entry.trim())
    : [];
}

export function ProfessionalProfileModal({
  doctor,
  onClose,
  onSelect,
  selected = false,
  openReviews = false,
}: {
  doctor: DoctorProfile;
  onClose: () => void;
  onSelect?: () => void;
  selected?: boolean;
  openReviews?: boolean;
}) {
  const { t, i18n } = useTranslation('home');
  const { colors, isDark } = useThemeColors();
  const profile = doctor.professionalProfile;
  const sections = careerSections.map(([key, label]) => ({
    key,
    label,
    entries: (
      profile?.careerRecords?.[key] ?? cleanEntries(profile?.[key])
    ).map((entry) =>
      typeof entry === 'string'
        ? { title: entry, detail: '', startYear: null, endYear: null }
        : entry,
    ),
  }));
  const languages = cleanEntries(profile?.languages);
  const expertise = cleanEntries(profile?.expertise);
  const specialties = cleanEntries(doctor.specialties);
  const years = profile?.experienceYears;
  const hasYears =
    typeof years === 'number' && Number.isFinite(years) && years > 0;
  const hasProfile = Boolean(
    profile?.biography ||
    profile?.title ||
    profile?.workplace ||
    hasYears ||
    languages.length ||
    expertise.length ||
    sections.some(({ entries }) => entries.length),
  );
  const scroll = useRef<ScrollView>(null);
  const reviewsOffset = useRef(0);
  const openedReviews = useRef(false);
  const [retry, setRetry] = useState(0);
  const [reviews, setReviews] = useState<Reviews | null | 'error'>(null);

  useEffect(() => {
    if (!isExpertConsultationEnabled) {
      return;
    }
    const controller = new AbortController();
    apiClient<{ ok: boolean; data?: Reviews }>(
      `/api/doctor/specialists/${encodeURIComponent(doctor.id)}/reviews`,
      { signal: controller.signal },
    ).then(
      ({ ok, data }) => {
        if (!controller.signal.aborted) {
          setReviews(ok ? (data ?? { items: [] }) : 'error');
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setReviews('error');
        }
      },
    );
    return () => controller.abort();
  }, [doctor.id, retry]);

  if (!isExpertConsultationEnabled) {
    return null;
  }

  const rating =
    reviews && reviews !== 'error'
      ? (reviews.summary?.averageRating ?? doctor.averageRating)
      : doctor.averageRating;
  const count =
    reviews && reviews !== 'error'
      ? (reviews.summary?.ratingCount ?? doctor.ratingCount)
      : doctor.ratingCount;
  const showRating = Boolean(
    count &&
    typeof rating === 'number' &&
    Number.isFinite(rating) &&
    rating > 0,
  );
  const ratingLabel = showRating
    ? t('doctorConsultationDoctorRating', { rating: rating?.toFixed(1), count })
    : '';
  const initials = doctor.name
    .trim()
    .split(/\s+/)
    .slice(-2)
    .map((word) => Array.from(word)[0])
    .join('');
  const scrollToReviews = () =>
    scroll.current?.scrollTo({ y: reviewsOffset.current, animated: true });
  const openReviewsWhenReady = () => {
    if (
      !openReviews ||
      openedReviews.current ||
      !scroll.current ||
      !reviewsOffset.current
    ) {
      return;
    }
    scroll.current.scrollTo({ y: reviewsOffset.current, animated: false });
    openedReviews.current = true;
  };
  const section = (label: string, content: ReactNode) => (
    <View style={[styles.section, { borderTopColor: colors.border }]}>
      <Text
        accessibilityRole="header"
        style={[styles.sectionTitle, { color: colors.textPrimary }]}
      >
        {label}
      </Text>
      {content}
    </View>
  );

  return (
    <Modal
      animationType="slide"
      visible
      onShow={openReviewsWhenReady}
      onRequestClose={onClose}
    >
      <SafeAreaView
        style={[styles.screen, { backgroundColor: colors.surface }]}
        accessibilityViewIsModal
      >
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text
            accessibilityRole="header"
            style={[styles.headerTitle, { color: colors.textPrimary }]}
          >
            {t('doctorProfileTitle')}
          </Text>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel={t('common:close')}
            style={[styles.close, { backgroundColor: colors.surfaceMuted }]}
          >
            <Ionicons name="close" size={23} color={colors.textPrimary} />
          </Pressable>
        </View>
        <ScrollView
          ref={scroll}
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View
            style={[styles.identity, { backgroundColor: colors.surfaceMuted }]}
          >
            <View
              style={[styles.avatar, { backgroundColor: colors.primaryLight }]}
            >
              <Text style={[styles.initials, { color: colors.primaryText }]}>
                {initials}
              </Text>
              {doctor.avatarUrl ? (
                <Image
                  source={{ uri: doctor.avatarUrl }}
                  style={styles.avatarImage}
                  resizeMode="cover"
                />
              ) : null}
            </View>
            <View style={styles.identityText}>
              {profile?.title ? (
                <Text
                  style={[
                    styles.professionalTitle,
                    { color: colors.primaryText },
                  ]}
                >
                  {profile.title}
                </Text>
              ) : null}
              <Text
                accessibilityRole="header"
                style={[styles.name, { color: colors.textPrimary }]}
              >
                {doctor.name}
              </Text>
              {specialties.length ? (
                <Text
                  style={[
                    styles.identityDetail,
                    { color: colors.textSecondary },
                  ]}
                >
                  {specialties.join(' · ')}
                </Text>
              ) : null}
              {profile?.workplace ? (
                <Text
                  style={[
                    styles.identityDetail,
                    { color: colors.textSecondary },
                  ]}
                >
                  {profile.workplace}
                </Text>
              ) : null}
            </View>
            <View style={styles.facts}>
              {doctor.availabilityLabel ? (
                <View style={styles.fact}>
                  <View
                    style={[
                      styles.dot,
                      {
                        backgroundColor: doctor.available
                          ? colors.primaryText
                          : colors.textSecondary,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      styles.detail,
                      {
                        color: doctor.available
                          ? colors.primaryText
                          : colors.textSecondary,
                      },
                    ]}
                  >
                    {doctor.availabilityLabel}
                  </Text>
                </View>
              ) : null}
              {hasYears ? (
                <Text style={[styles.detail, { color: colors.textSecondary }]}>
                  {t('doctorProfileExperienceYears', { years })}
                </Text>
              ) : null}
              {doctor.estimatedWaitMinutes &&
              doctor.estimatedWaitMinutes > 0 ? (
                <View style={styles.fact}>
                  <Ionicons
                    name="time-outline"
                    size={16}
                    color={colors.textSecondary}
                  />
                  <Text
                    style={[styles.detail, { color: colors.textSecondary }]}
                  >
                    {t('doctorConsultationDoctorWait', {
                      minutes: doctor.estimatedWaitMinutes,
                    })}
                  </Text>
                </View>
              ) : null}
              {showRating ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityHint={t('doctorConsultationViewReviews')}
                  style={[styles.fact, styles.ratingAction]}
                  onPress={scrollToReviews}
                >
                  <Ionicons name="star" size={16} color={colors.premiumDark} />
                  <Text style={[styles.detail, { color: colors.primaryText }]}>
                    {ratingLabel}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          {hasProfile ? (
            <Text style={[styles.attribution, { color: colors.textSecondary }]}>
              {t('doctorProfileAttribution')}
            </Text>
          ) : null}
          {profile?.biography
            ? section(
                t('doctorProfileAbout'),
                <Text style={[styles.body, { color: colors.textSecondary }]}>
                  {profile.biography}
                </Text>,
              )
            : null}
          {languages.length
            ? section(
                t('doctorProfileLanguages'),
                <Text style={[styles.body, { color: colors.textSecondary }]}>
                  {languages.join(' · ')}
                </Text>,
              )
            : null}
          {expertise.length
            ? section(
                t('doctorProfileExpertise'),
                <View style={styles.tags}>
                  {expertise.map((name, index) => (
                    <Text
                      key={`${index}-${name}`}
                      style={[
                        styles.tag,
                        {
                          color: colors.primaryText,
                          backgroundColor: colors.primaryLight,
                        },
                      ]}
                    >
                      {name}
                    </Text>
                  ))}
                </View>,
              )
            : null}
          {sections.map(({ key, label, entries }) =>
            entries.length ? (
              <View key={key}>
                {section(
                  t(label),
                  <View style={styles.entries}>
                    {entries.map(
                      ({ title, detail, startYear, endYear }, index) => {
                        const recordYears =
                          startYear && endYear && startYear !== endYear
                            ? `${startYear}–${endYear}`
                            : (startYear ?? endYear);
                        const caption = [detail, recordYears]
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <View key={`${index}-${title}`} style={styles.entry}>
                            <View
                              style={[
                                styles.entryMark,
                                { backgroundColor: colors.primaryText },
                              ]}
                            />
                            <View style={styles.entryText}>
                              <Text
                                style={[
                                  styles.entryTitle,
                                  { color: colors.textPrimary },
                                ]}
                              >
                                {title}
                              </Text>
                              {caption ? (
                                <Text
                                  style={[
                                    styles.body,
                                    { color: colors.textSecondary },
                                  ]}
                                >
                                  {caption}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                        );
                      },
                    )}
                  </View>,
                )}
              </View>
            ) : null,
          )}
          <View
            onLayout={({ nativeEvent }) => {
              reviewsOffset.current = nativeEvent.layout.y;
              openReviewsWhenReady();
            }}
          >
            {section(
              t('doctorProfileReviews'),
              reviews === null ? (
                <LoadingIndicator color={colors.primaryText} />
              ) : reviews === 'error' ? (
                <View style={styles.entries}>
                  <Text style={[styles.body, { color: colors.textSecondary }]}>
                    {t('doctorConsultationReviewsError')}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setReviews(null);
                      setRetry((attempt) => attempt + 1);
                    }}
                  >
                    <Text
                      style={[styles.detail, { color: colors.primaryText }]}
                    >
                      {t('doctorProfileRetry')}
                    </Text>
                  </Pressable>
                </View>
              ) : reviews.items.length ? (
                <View style={styles.entries}>
                  {reviews.items.map((review, index) => (
                    <View
                      key={`${review.createdAt}-${index}`}
                      style={[styles.review, { borderColor: colors.border }]}
                    >
                      <View style={styles.reviewHeading}>
                        <Text
                          style={[styles.detail, { color: colors.textPrimary }]}
                        >
                          {t('doctorConsultationAnonymizedReview')}
                        </Text>
                        <Text
                          style={[styles.detail, { color: colors.premiumDark }]}
                        >
                          {review.score} / 5 ★
                        </Text>
                      </View>
                      {review.comment ? (
                        <Text
                          style={[styles.body, { color: colors.textSecondary }]}
                        >
                          {review.comment}
                        </Text>
                      ) : null}
                      <Text
                        style={[styles.detail, { color: colors.textSecondary }]}
                      >
                        {new Date(review.createdAt).toLocaleDateString(
                          i18n.language.startsWith('en') ? 'en-US' : 'vi-VN',
                        )}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={[styles.body, { color: colors.textSecondary }]}>
                  {t('doctorConsultationNoReviews')}
                </Text>
              ),
            )}
          </View>
        </ScrollView>
        {onSelect ? (
          <View style={[styles.footer, { borderTopColor: colors.border }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={onSelect}
              style={({ pressed }) => [
                styles.action,
                {
                  backgroundColor: colors.primaryText,
                  opacity: pressed ? 0.84 : 1,
                },
              ]}
            >
              <Text
                style={[
                  styles.actionText,
                  { color: isDark ? colors.background : colors.surface },
                ]}
              >
                {t(
                  selected
                    ? 'doctorConsultationExpertSelected'
                    : 'doctorConsultationSelectExpert',
                )}
              </Text>
              <Ionicons
                name={selected ? 'checkmark' : 'arrow-forward'}
                size={18}
                color={isDark ? colors.background : colors.surface}
              />
            </Pressable>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { flex: 1, fontSize: 17, fontWeight: '700' },
  close: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 16,
  },
  identity: {
    borderRadius: 16,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 12,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 20,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarImage: { position: 'absolute', width: '100%', height: '100%' },
  initials: { fontSize: 23, fontWeight: '700' },
  identityText: { flexGrow: 1, flexBasis: 150, gap: 3 },
  professionalTitle: { fontSize: 13, fontWeight: '600', lineHeight: 19 },
  name: { fontSize: 24, fontWeight: '700', lineHeight: 31 },
  identityDetail: { fontSize: 14, lineHeight: 20 },
  facts: {
    flexBasis: '100%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 10,
  },
  fact: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  dot: { width: 7, height: 7, borderRadius: 4, flexShrink: 0 },
  detail: { fontSize: 13, lineHeight: 19, fontWeight: '500', flexShrink: 1 },
  ratingAction: { minHeight: 36 },
  attribution: { paddingTop: 12, fontSize: 13, lineHeight: 19 },
  section: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 8,
    paddingVertical: 16,
    marginTop: 6,
  },
  sectionTitle: { fontSize: 17, fontWeight: '700', lineHeight: 24 },
  body: { fontSize: 15, lineHeight: 23 },
  entries: { gap: 9 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    fontSize: 13,
  },
  entryText: { flex: 1, minWidth: 0 },
  entryTitle: { fontSize: 15, fontWeight: '600', lineHeight: 23 },
  entry: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  entryMark: { width: 6, height: 6, borderRadius: 3, marginTop: 9 },
  review: {
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
    padding: 12,
    borderRadius: 10,
  },
  reviewHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 6,
  },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
    maxWidth: 680,
    minHeight: 48,
    borderRadius: 12,
    padding: 12,
  },
  actionText: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
});
