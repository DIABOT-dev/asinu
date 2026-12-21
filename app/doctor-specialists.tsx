import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Image, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LoadingIndicator } from "../src/components/LoadingIndicator";
import { ScaledText as Text } from "../src/components/ScaledText";
import { Screen } from "../src/components/Screen";
import { ScreenBackButton } from "../src/components/ScreenHeaderButton";
import { useAuthStore } from "../src/features/auth/auth.store";
import {
  ProfessionalProfileModal,
  type DoctorProfessionalProfile,
} from "../src/features/doctor-consultation/ProfessionalProfileModal";
import { useGuardedRouter } from "../src/hooks/useGuardedRouter";
import { useThemeColors } from "../src/hooks/useThemeColors";
import { apiClient } from "../src/lib/apiClient";
import { radius, spacing, typography } from "../src/styles";

type Specialist = {
  doctorId: string;
  fullName: string;
  avatarUrl: string | null;
  specialties: string[];
  professionalProfile: DoctorProfessionalProfile | null;
  ratingCount: number;
  averageRating: number | null;
};

type DirectoryPage = { items: Specialist[]; nextOffset: number | null };

export default function DoctorSpecialistsScreen() {
  const { t } = useTranslation("home");
  const { t: tc } = useTranslation("common");
  const { colors } = useThemeColors();
  const router = useGuardedRouter();
  const insets = useSafeAreaInsets();
  const viewerId = useAuthStore((state) => state.profile?.id);
  const [selectedDoctorId, setSelectedDoctorId] = useState<string | null>(null);
  const directory = useInfiniteQuery({
    queryKey: ["doctor-specialist-directory", viewerId],
    enabled: Boolean(viewerId),
    initialPageParam: 0,
    queryFn: async ({ pageParam, signal }) => {
      const { data } = await apiClient<{ data: DirectoryPage }>(
        `/api/doctor/specialists?offset=${pageParam}`,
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
  const selectedDoctor = specialists.find(
    (doctor) => doctor.doctorId === selectedDoctorId
  );
  const specialtyNames = (doctor: Specialist) => [
    ...new Set(
      doctor.specialties.map((code) =>
        t(`doctorConsultationSpecialty_${code}`, {
          defaultValue: code.replaceAll("_", " "),
        })
      )
    ),
  ];

  return (
    <Screen>
      <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
        <ScreenBackButton
          onPress={() =>
            router.canGoBack()
              ? router.back()
              : router.replace("/(tabs)/profile")
          }
          accessibilityLabel={tc("back")}
        />
        <Text
          accessibilityRole="header"
          style={[styles.heading, { color: colors.textPrimary }]}
        >
          {t("quickActions.specialistDirectory")}
        </Text>
        <View style={styles.headerSpacer} />
      </View>
      <FlatList
        data={specialists}
        keyExtractor={(doctor) => doctor.doctorId}
        contentContainerStyle={[
          styles.list,
          { paddingBottom: insets.bottom + spacing.lg },
        ]}
        refreshing={directory.isRefetching && !directory.isFetchingNextPage}
        onRefresh={() => void directory.refetch()}
        renderItem={({ item }) => {
          const detail =
            item.professionalProfile?.title ||
            item.professionalProfile?.workplace ||
            specialtyNames(item).join(", ");
          const rating =
            item.averageRating && item.ratingCount
              ? t("doctorConsultationDoctorRating", {
                  rating: item.averageRating.toFixed(1),
                  count: item.ratingCount,
                })
              : t("doctorSpecialistNoRatings");
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => setSelectedDoctorId(item.doctorId)}
              style={({ pressed }) => [
                styles.card,
                {
                  backgroundColor: pressed
                    ? colors.surfaceMuted
                    : colors.surface,
                  borderColor: colors.border,
                },
              ]}
            >
              {item.avatarUrl ? (
                <Image
                  source={{ uri: item.avatarUrl }}
                  style={styles.avatar}
                  accessible={false}
                />
              ) : (
                <View
                  style={[
                    styles.avatar,
                    styles.avatarFallback,
                    { backgroundColor: colors.primaryLight },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="doctor"
                    size={24}
                    color={colors.primaryText}
                    accessible={false}
                  />
                </View>
              )}
              <View style={styles.cardBody}>
                <Text style={[styles.name, { color: colors.textPrimary }]}>
                  {item.fullName}
                </Text>
                {detail ? (
                  <Text
                    numberOfLines={2}
                    style={[styles.secondary, { color: colors.textSecondary }]}
                  >
                    {detail}
                  </Text>
                ) : null}
                <View style={styles.rating}>
                  {item.averageRating && item.ratingCount ? (
                    <Ionicons
                      name="star"
                      size={14}
                      color={colors.premiumDark}
                      accessible={false}
                    />
                  ) : null}
                  <Text
                    style={[styles.secondary, { color: colors.textSecondary }]}
                  >
                    {rating}
                  </Text>
                </View>
              </View>
              <Ionicons
                name="chevron-forward"
                size={18}
                color={colors.textSecondary}
                accessible={false}
              />
            </Pressable>
          );
        }}
        ListEmptyComponent={
          directory.isPending ? (
            <LoadingIndicator color={colors.primaryText} />
          ) : (
            <View style={styles.empty}>
              <Text style={[styles.secondary, { color: colors.textSecondary }]}>
                {t(
                  directory.isError
                    ? "doctorSpecialistDirectoryError"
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
              onPress={() => void directory.fetchNextPage()}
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
            specialties: specialtyNames(selectedDoctor),
            professionalProfile: selectedDoctor.professionalProfile,
            averageRating: selectedDoctor.averageRating,
            ratingCount: selectedDoctor.ratingCount,
          }}
          onClose={() => setSelectedDoctorId(null)}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  headerSpacer: { width: 44 },
  heading: {
    flex: 1,
    textAlign: "center",
    fontSize: typography.size.lg,
    fontWeight: "700",
  },
  list: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: { width: 48, height: 48, borderRadius: radius.full },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  cardBody: { flex: 1, minWidth: 0, gap: spacing.xs },
  name: { fontSize: typography.size.md, fontWeight: "700" },
  secondary: { fontSize: typography.size.sm },
  rating: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  empty: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xl },
  action: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  actionText: { fontSize: typography.size.sm, fontWeight: "700" },
});
