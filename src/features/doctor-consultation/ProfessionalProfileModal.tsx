import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { AppModal as Modal } from '../../components/AppModal';
import { useTranslation } from 'react-i18next';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { LoadingIndicator } from '../../components/LoadingIndicator';
import { ScaledText as Text } from '../../components/ScaledText';
import { ScreenBackButton } from '../../components/ScreenHeaderButton';
import { useThemeColors } from '../../hooks/useThemeColors';
import { apiClient } from '../../lib/apiClient';
import { isExpertConsultationEnabled } from '../../lib/appEnv';
import { DoctorIdentityCard, type DoctorIdentity } from './DoctorIdentityCard';
import { DoctorReviewCarousel, type DoctorReview } from './DoctorReviewCarousel';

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

type DoctorProfile = DoctorIdentity & {
  id: string;
  professionalProfile?: DoctorProfessionalProfile | null;
};

type Reviews = {
  summary?: { averageRating: number; ratingCount: number };
  items: DoctorReview[];
};

const careerSections = [
  ['experience', 'doctorProfileWorkHistory', 'briefcase-outline'],
  ['education', 'doctorProfileEducation', 'school-outline'],
  ['credentials', 'doctorProfileCredentials', 'file-certificate-outline'],
  ['memberships', 'doctorProfileMemberships', 'account-group-outline'],
  ['honors', 'doctorProfileHonors', 'medal-outline'],
  ['publications', 'doctorProfilePublications', 'book-open-variant-outline'],
] as const;

type CareerSection = (typeof careerSections)[number][0];
type ProfileSection = CareerSection | 'reviews';
type SectionIcon = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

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
  const { t } = useTranslation('home');
  const { colors, isDark } = useThemeColors();
  const reducedMotion = useReducedMotion();
  const profile = doctor.professionalProfile;
  const sections = careerSections.map(([key, label, icon]) => ({
    key,
    label,
    icon,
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
  const reviewsFrame = useRef({ y: 0, height: 0 });
  const viewport = useRef({ y: 0, height: 0 });
  const modalShown = useRef(false);
  const pendingReviewScroll = useRef(openReviews);
  const [expandedSections, setExpandedSections] = useState<Partial<Record<ProfileSection, boolean>>>(
    { experience: !openReviews, reviews: openReviews },
  );
  const reviewsExpanded = Boolean(expandedSections.reviews);
  const [reviewsInView, setReviewsInView] = useState(false);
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
  const scrollToReviewsWhenReady = () => {
    if (
      !modalShown.current ||
      !pendingReviewScroll.current ||
      !reviewsExpanded ||
      !reviewsFrame.current.height ||
      !scroll.current
    ) {
      return;
    }
    scroll.current.scrollTo({ y: reviewsFrame.current.y, animated: !openReviews && !reducedMotion });
    pendingReviewScroll.current = false;
  };
  const openReviewSection = () => {
    pendingReviewScroll.current = true;
    if (reviewsExpanded) {
      scrollToReviewsWhenReady();
    } else {
      setExpandedSections((previous) => ({ ...previous, reviews: true }));
    }
  };
  const updateReviewsVisibility = () => {
    const frame = reviewsFrame.current;
    const visible = viewport.current;
    setReviewsInView(
      frame.height > 0 &&
      visible.y + visible.height >= frame.y + Math.min(160, frame.height) &&
      visible.y < frame.y + frame.height,
    );
  };
  const heading = (label: string, icon: SectionIcon, expanded?: boolean) => (
    <>
      <MaterialCommunityIcons name={icon} size={25} color={colors.primaryText} accessible={false} />
      <Text
        accessibilityRole={expanded === undefined ? 'header' : undefined}
        style={[styles.sectionTitle, { color: colors.textPrimary }]}
      >
        {label}
      </Text>
      {expanded !== undefined ? (
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={colors.primaryText} accessible={false} />
      ) : null}
    </>
  );
  const section = (label: string, icon: SectionIcon, content: ReactNode) => (
    <View style={styles.section}>
      <View style={styles.sectionHeading}>{heading(label, icon)}</View>
      {content}
    </View>
  );
  const accordionHeading = (key: ProfileSection, label: string, icon: SectionIcon) => {
    const expanded = Boolean(expandedSections[key]);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded }}
        onPress={() => {
          if (key === 'reviews') {
            pendingReviewScroll.current = false;
          }
          setExpandedSections((previous) => ({ ...previous, [key]: !previous[key] }));
        }}
        style={({ pressed }) => [styles.sectionHeading, styles.accordionHeading, pressed && styles.pressed]}
      >
        {heading(label, icon, expanded)}
      </Pressable>
    );
  };

  return (
    <Modal
      animationType={reducedMotion ? 'none' : 'slide'}
      presentationStyle="fullScreen"
      statusBarTranslucent
      navigationBarTranslucent
      visible
      onShow={() => {
        modalShown.current = true;
        scrollToReviewsWhenReady();
      }}
      onRequestClose={onClose}
    >
      <SafeAreaProvider style={styles.screen}>
        <SafeAreaView
          style={[styles.screen, { backgroundColor: isDark ? colors.background : colors.surface }]}
          accessibilityViewIsModal
        >
          <View style={styles.header}>
            <ScreenBackButton
              onPress={onClose}
              iconColor={colors.primaryText}
              style={styles.back}
            />
            <Text
              accessibilityRole="header"
              style={[styles.headerTitle, { color: colors.textPrimary }]}
            >
              {t('doctorProfileTitle')}
            </Text>
            <View style={styles.headerSpacer} />
          </View>
          <ScrollView
            ref={scroll}
            contentContainerStyle={styles.content}
            showsVerticalScrollIndicator={false}
            scrollEventThrottle={32}
            onLayout={({ nativeEvent }) => {
              viewport.current.height = nativeEvent.layout.height;
              updateReviewsVisibility();
            }}
            onScroll={({ nativeEvent }) => {
              viewport.current.y = nativeEvent.contentOffset.y;
              updateReviewsVisibility();
            }}
          >
            <DoctorIdentityCard
              doctor={{ ...doctor, averageRating: rating, ratingCount: count }}
              onOpenReviews={openReviewSection}
            />
            {hasProfile ? (
              <Text style={[styles.attribution, { color: colors.textSecondary }]}>
                {t('doctorProfileAttribution')}
              </Text>
            ) : null}
            {profile?.biography
              ? section(
                  t('doctorProfileAbout'),
                  'account-outline',
                  <Text style={[styles.body, { color: colors.textSecondary }]}>
                    {profile.biography}
                  </Text>,
                )
              : null}
            {languages.length
              ? section(
                  t('doctorProfileLanguages'),
                  'web',
                  <Text style={[styles.body, styles.languages, { color: colors.textSecondary }]}>
                    {languages.join(' · ')}
                  </Text>,
                )
              : null}
            {expertise.length
              ? section(
                  t('doctorProfileExpertise'),
                  'stethoscope',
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
            <View style={styles.accordions}>
              {sections.filter(({ entries }) => entries.length > 0).map(({ key, label, icon, entries }) => (
                <View key={key} style={[styles.accordionSection, { borderBottomColor: colors.border }]}>
                  {accordionHeading(key, t(label), icon)}
                  {expandedSections[key] ? (
                    <View style={styles.entries}>
                      {entries.map(({ title, detail, startYear, endYear }, index) => {
                        const recordYears = startYear && endYear && startYear !== endYear
                          ? `${startYear}–${endYear}`
                          : (startYear ?? endYear);
                        const caption = [detail, recordYears].filter(Boolean).join(' · ');
                        return (
                          <View key={`${index}-${title}`}>
                            <Text style={[styles.entryTitle, { color: colors.textPrimary }]}>
                              {title}
                            </Text>
                            {caption ? (
                              <Text style={[styles.body, { color: colors.textSecondary }]}>
                                {caption}
                              </Text>
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
            <View
              style={styles.reviewSection}
              onLayout={({ nativeEvent }) => {
                reviewsFrame.current = nativeEvent.layout;
                updateReviewsVisibility();
                scrollToReviewsWhenReady();
              }}
            >
              {accordionHeading('reviews', t('doctorProfileReviews'), 'message-star-outline')}
              {reviewsExpanded ? (
                <View style={styles.reviewBody}>
                  {reviews === null ? (
                    <LoadingIndicator color={colors.primaryText} />
                  ) : reviews === 'error' ? (
                    <View style={styles.reviewError}>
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
                        <Text style={[styles.retryLabel, { color: colors.primaryText }]}>
                          {t('doctorProfileRetry')}
                        </Text>
                      </Pressable>
                    </View>
                  ) : reviews.items.length ? (
                    <DoctorReviewCarousel reviews={reviews.items} inView={reviewsInView} />
                  ) : (
                    <Text style={[styles.body, { color: colors.textSecondary }]}>
                      {t('doctorConsultationNoReviews')}
                    </Text>
                  )}
                </View>
              ) : null}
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
      </SafeAreaProvider>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  back: { backgroundColor: 'transparent' },
  headerTitle: { flex: 1, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  headerSpacer: { width: 44 },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 16,
  },
  attribution: { paddingHorizontal: 4, paddingTop: 10, fontSize: 13, lineHeight: 19 },
  section: { gap: 8, paddingHorizontal: 4, marginTop: 22 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sectionTitle: { flex: 1, fontSize: 17, fontWeight: '700', lineHeight: 24 },
  accordions: { marginTop: 18, paddingHorizontal: 4 },
  accordionSection: { borderBottomWidth: StyleSheet.hairlineWidth },
  accordionHeading: { minHeight: 52, paddingVertical: 12 },
  pressed: { opacity: 0.72 },
  body: { fontSize: 15, lineHeight: 23 },
  entries: { gap: 12, paddingLeft: 16, paddingBottom: 14 },
  languages: { paddingLeft: 37 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 8, rowGap: 6, paddingLeft: 16 },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    fontSize: 13,
  },
  entryTitle: { fontSize: 15, fontWeight: '700', lineHeight: 23 },
  reviewSection: { paddingHorizontal: 4 },
  reviewBody: { paddingBottom: 8 },
  reviewError: { gap: 8 },
  retryLabel: { fontSize: 13, lineHeight: 19, fontWeight: '500' },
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
