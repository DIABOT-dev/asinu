import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Image, Keyboard, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Dropdown } from "../src/components/Dropdown";
import { FeatureLoadingScreen, useFeatureLoading } from "@/components/state/FeatureLoadingScreen";
import { LoadingIndicator } from "../src/components/LoadingIndicator";
import { ScaledText as Text } from "../src/components/ScaledText";
import { ScaledTextInput } from "../src/components/ScaledTextInput";
import { ScreenBackButton } from "../src/components/ScreenHeaderButton";
import { useAuthStore } from "../src/features/auth/auth.store";
import { DoctorSpecialtyList } from "../src/features/doctor-consultation/DoctorSpecialtyList";
import {
  ProfessionalProfileModal,
  type DoctorProfessionalProfile,
} from "../src/features/doctor-consultation/ProfessionalProfileModal";
import {
  doctorSpecialtyCodes,
  doctorSpecialtyIcon,
  doctorSpecialtyLabel,
  normalizeDoctorSpecialties,
} from "../src/features/doctor-consultation/doctor-specialties";
import { useGuardedRouter } from "../src/hooks/useGuardedRouter";
import { useThemeColors } from "../src/hooks/useThemeColors";
import { apiClient } from "../src/lib/apiClient";
import { spacing, typography } from "../src/styles";

type Specialist = {
  doctorId: string;
  fullName: string;
  avatarUrl: string | null;
  specialties: string[];
  professionalProfile: DoctorProfessionalProfile | null;
  ratingCount: number;
  averageRating: number | null;
};

type DirectoryPage = { items: Specialist[]; nextOffset: number | null; specialties?: string[] };

export default function DoctorSpecialistsScreen() {
  const { t } = useTranslation("home");
  const { t: tc } = useTranslation("common");
  const { colors, isDark } = useThemeColors();
  const router = useGuardedRouter();
  const insets = useSafeAreaInsets();
  const viewerId = useAuthStore((state) => state.profile?.id);
  const [selection, setSelection] = useState<{ viewerId: string; doctor: Specialist } | null>(null);
  const selectedDoctor = selection?.viewerId === viewerId ? selection?.doctor : undefined;
  const [searchText, setSearchText] = useState("");
  const [search, setSearch] = useState("");
  const [specialty, setSpecialty] = useState("");
  const borderColor = isDark ? colors.border : "#d5dbdf";

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchText.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    setSelection(null);
  }, [viewerId]);

  const directory = useInfiniteQuery({
    queryKey: ["doctor-specialist-directory", viewerId, search, specialty],
    enabled: Boolean(viewerId),
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const query = [
        `offset=${pageParam}`,
        ...(search ? [`search=${encodeURIComponent(search)}`] : []),
        ...(specialty ? [`specialty=${encodeURIComponent(specialty)}`] : []),
      ].join("&");
      const { data } = await apiClient<{ data: DirectoryPage }>(
        `/api/doctor/specialists?${query}`,
        { signal }
      );
      return data;
    },
    getNextPageParam: (lastPage) => lastPage.nextOffset ?? undefined,
  });
  const entries = directory.data?.pages.flatMap((page) => page.items) ?? [];
  const specialists = [
    ...new Map(entries.map((doctor) => [doctor.doctorId, doctor])).values(),
  ];
  const availableSpecialties = directory.data?.pages[0]?.specialties ?? doctorSpecialtyCodes;
  const specialtyOptions = [
    { id: "", label: t("doctorSpecialistAllSpecialties") },
    ...normalizeDoctorSpecialties([...availableSpecialties, specialty]).map((code) => ({
      id: code,
      label: doctorSpecialtyLabel(t, code),
    })),
  ];
  const showLoading = useFeatureLoading(Boolean(viewerId) && directory.isPending);
  const loadMore = () => {
    if (directory.hasNextPage && !directory.isFetching) void directory.fetchNextPage();
  };

  return (
    <View style={[styles.screen, { backgroundColor: isDark ? colors.background : colors.surface }]}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <ScreenBackButton
          onPress={() =>
            router.canGoBack()
              ? router.back()
              : router.replace("/(tabs)/profile")
          }
          accessibilityLabel={tc("back")}
          iconColor={colors.primaryText}
          style={styles.back}
        />
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: colors.textPrimary }]}
        >
          {t("quickActions.specialistDirectory")}
        </Text>
        <View style={styles.headerSpacer} />
      </View>
      <View style={styles.filters}>
        <View style={[styles.search, { borderColor }]}>
          <Ionicons name="search-outline" size={22} color={colors.textPrimary} accessible={false} />
          <ScaledTextInput
            value={searchText}
            onChangeText={(value) => {
              setSearchText(value);
              if (!value) setSearch("");
            }}
            onSubmitEditing={() => setSearch(searchText.trim())}
            placeholder={t("doctorSpecialistSearch")}
            placeholderTextColor={colors.textSecondary}
            accessibilityLabel={t("doctorSpecialistSearch")}
            returnKeyType="search"
            autoCorrect={false}
            maxLength={100}
            style={[styles.searchInput, { color: colors.textPrimary }]}
          />
          {searchText ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("doctorSpecialistClearSearch")}
              hitSlop={8}
              onPress={() => {
                setSearchText("");
                setSearch("");
              }}
              style={styles.clear}
            >
              <Ionicons name="close-circle" size={19} color={colors.textSecondary} accessible={false} />
            </Pressable>
          ) : null}
        </View>
        <Dropdown
          accessibilityLabel={t("doctorSpecialistSpecialtyFilter")}
          options={specialtyOptions}
          value={specialtyOptions.find((option) => option.id === specialty) ?? null}
          onChange={({ id }) => setSpecialty(id)}
          searchable={specialtyOptions.length > 12}
          leftIcon={(
            <MaterialCommunityIcons
              name={doctorSpecialtyIcon(specialty || "general")}
              size={22}
              color={colors.primaryText}
              accessible={false}
              style={styles.filterIcon}
            />
          )}
          renderOptionIcon={({ id }) => (
            <MaterialCommunityIcons
              name={doctorSpecialtyIcon(id || "general")}
              size={19}
              color={colors.primaryText}
              accessible={false}
            />
          )}
          chevronColor={colors.primaryText}
          containerStyle={styles.filterContainer}
          triggerStyle={[
            styles.filterTrigger,
            { backgroundColor: "transparent", borderColor },
          ]}
          triggerTextStyle={{ color: colors.textPrimary }}
        />
      </View>
      <FlatList
        data={showLoading ? [] : specialists}
        keyExtractor={(doctor) => doctor.doctorId}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + spacing.lg },
          showLoading && { flexGrow: 1 },
        ]}
        refreshing={directory.isRefetching && !directory.isFetchingNextPage}
        onRefresh={() => void directory.refetch()}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReached={loadMore}
        renderItem={({ item }) => {
          const rating = item.averageRating;
          const hasRating = typeof rating === "number" && Number.isFinite(rating) &&
            rating > 0 && item.ratingCount > 0;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityHint={t("doctorProfileOpen")}
              onPress={() => {
                if (!viewerId) return;
                Keyboard.dismiss();
                setSelection({ viewerId, doctor: item });
              }}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
              <View style={[styles.avatar, { backgroundColor: colors.surfaceMuted }]}>
                {item.avatarUrl ? (
                  <Image source={{ uri: item.avatarUrl }} style={styles.avatarImage} resizeMode="cover" accessible={false} />
                ) : (
                  <Text style={[styles.initials, { color: colors.primaryText }]}>
                    {item.fullName.trim().split(/\s+/).slice(-2).map((word) => Array.from(word)[0]).join("")}
                  </Text>
                )}
              </View>
              <View style={styles.doctorDetails}>
                <Text style={[styles.doctorName, { color: colors.textPrimary }]}>{item.fullName}</Text>
                <DoctorSpecialtyList specialties={item.specialties} />
                <View style={styles.rating}>
                  {hasRating ? <Ionicons name="star" size={16} color={colors.premium} accessible={false} /> : null}
                  <Text style={[
                    styles.ratingText,
                    { color: hasRating ? colors.textPrimary : colors.textSecondary },
                    hasRating && styles.ratingMeasured,
                  ]}>
                    {hasRating
                      ? t("doctorConsultationDoctorRating", { rating: rating.toFixed(1), count: item.ratingCount })
                      : t("doctorSpecialistNoRatings")}
                  </Text>
                </View>
              </View>
              <Text style={[styles.profileAction, { color: colors.primaryText }]}>
                {t("doctorSpecialistViewProfile")}
              </Text>
            </Pressable>
          );
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          showLoading ? (
            <FeatureLoadingScreen />
          ) : (
            <View style={styles.empty}>
              <Text style={[styles.secondary, { color: colors.textSecondary }]}>
                {t(
                  directory.isError
                    ? "doctorSpecialistDirectoryError"
                    : search || specialty
                      ? "doctorSpecialistFilteredEmpty"
                      : "doctorSpecialistDirectoryEmpty"
                )}
              </Text>
              {directory.isError && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void directory.refetch()}
                  style={styles.action}
                >
                  <Text
                    style={[styles.actionText, { color: colors.primaryText }]}
                  >
                    {tc("retry")}
                  </Text>
                </Pressable>
              )}
            </View>
          )
        }
        ListFooterComponent={
          directory.hasNextPage ? (
            <Pressable
              accessibilityRole="button"
              disabled={directory.isFetching}
              onPress={loadMore}
              style={styles.action}
            >
              {directory.isFetchingNextPage ? (
                <LoadingIndicator color={colors.primaryText} />
              ) : (
                <Text
                  style={[styles.actionText, { color: colors.primaryText }]}
                >
                  {t("doctorSpecialistDirectoryMore")}
                </Text>
              )}
            </Pressable>
          ) : null
        }
      />
      {selectedDoctor && (
        <ProfessionalProfileModal
          key={selectedDoctor.doctorId}
          doctor={{
            id: selectedDoctor.doctorId,
            name: selectedDoctor.fullName,
            avatarUrl: selectedDoctor.avatarUrl,
            specialties: selectedDoctor.specialties,
            professionalProfile: selectedDoctor.professionalProfile,
            averageRating: selectedDoctor.averageRating,
            ratingCount: selectedDoctor.ratingCount,
          }}
          onClose={() => setSelection(null)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    gap: spacing.sm,
  },
  back: { backgroundColor: "transparent", marginLeft: -spacing.xs },
  headerSpacer: { width: 44 - spacing.xs },
  heading: {
    flex: 1,
    textAlign: "center",
    fontSize: typography.size.lg,
    fontWeight: "700",
  },
  list: {
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  filters: {
    width: "100%",
    maxWidth: 680,
    alignSelf: "center",
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  search: {
    minHeight: 45,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: 11,
  },
  searchInput: { minHeight: 43, flex: 1, fontSize: 16, paddingVertical: spacing.sm },
  clear: { padding: spacing.xs },
  filterContainer: { marginBottom: 0 },
  filterTrigger: { minHeight: 45, borderWidth: 1, borderRadius: 11, paddingVertical: spacing.sm },
  filterIcon: { marginRight: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.md, minHeight: 88 },
  pressed: { opacity: 0.72 },
  avatar: { width: 80, height: 84, borderRadius: 12, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  avatarImage: { width: "100%", height: "100%" },
  initials: { fontSize: 21, fontWeight: "700" },
  doctorDetails: { flex: 1, minWidth: 0, gap: 5 },
  doctorName: { fontSize: 18, fontWeight: "700", lineHeight: 23 },
  rating: { flexDirection: "row", alignItems: "center", gap: 6 },
  ratingText: { fontSize: 14, flexShrink: 1, lineHeight: 19 },
  ratingMeasured: { fontWeight: "600" },
  profileAction: { fontSize: 14, fontWeight: "700", maxWidth: "26%", textAlign: "right" },
  separator: { height: spacing.lg },
  secondary: { fontSize: typography.size.sm },
  empty: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xl },
  action: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  actionText: { fontSize: typography.size.sm, fontWeight: "700" },
});
