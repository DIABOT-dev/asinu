import { FeatureLoadingScreen, useFeatureLoading } from "@/components/state/FeatureLoadingScreen";
import { formatMeasurementValue } from "./measurement-ruler";
import { useGuardedRouter as useRouter } from "@/hooks/useGuardedRouter";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Image as PlanImage } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import {
  Image,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Switch,
  TouchableOpacity,
  View,
} from "react-native";
import { AppModal as Modal } from "../../components/AppModal";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import DeleteAccountModal from "../../../src/components/DeleteAccountModal";
import { RippleRefreshScrollView } from "../../../src/components/RippleRefresh";
import { ScaledText as Text } from "../../../src/components/ScaledText";
import { Screen } from "../../../src/components/Screen";
import { ScreenBackButton } from "../../../src/components/ScreenHeaderButton";
import { ANDROID_STORE_URL, IOS_STORE_URL } from "../../../src/features/app-update/update-policy";
import { authApi } from "../../../src/features/auth/auth.api";
import { useAuthStore } from "../../../src/features/auth/auth.store";
import { useChristmasAvailable, useChristmasEnabled, useChristmasPreference } from "../christmas/christmas.store";
import { FontSizePickerModal } from "../../../src/features/profile/FontSizePickerModal";
import { LanguagePickerModal } from "../../../src/features/profile/LanguagePickerModal";
import { ProfileHealthcareBackground } from "../../../src/features/profile/ProfileHealthcareBackground";
import { PlanDetailsModal } from "../../../src/features/subscription/components/PlanDetailsModal";
import { getPlanArtwork } from "../../../src/features/subscription/planArtwork";
import { localizedPlanName } from "../../../src/features/subscription/planName";
import type { SubscriptionStatus } from "../../../src/features/subscription/subscription.types";
import { useDropdownHeight } from "../../../src/hooks/useDropdownHeight";
import { useScaledTypography } from "../../../src/hooks/useScaledTypography";
import { useThemeColors } from "../../../src/hooks/useThemeColors";
import { ApiError, apiClient, getApiErrorMessage } from "../../../src/lib/apiClient";
import { isExpertConsultationEnabled } from "../../../src/lib/appEnv";
import { runNativePermission } from "../../../src/lib/native-permissions";
import { useFontSizeStore } from "../../../src/stores/font-size.store";
import { useLanguageStore } from "../../../src/stores/language.store";
import { setPendingToast, showToast } from "../../../src/stores/toast.store";
import { colors, getBottomTabBarHeight, spacing } from "../../../src/styles";
import { AppPermissionsModal } from "./AppPermissionsModal";
import { ProfileFieldSheet } from "./ProfileFieldSheet";
import {
  formatProfileAddress,
  type PersonalProfileField,
} from "./profile-fields";

const LOGOUT_ART = require("../../../assets/images/profile/logout_art.png");

const STORAGE_KEY_NOTIFICATIONS = "@app/notifications_enabled";
const STORAGE_KEY_REMINDERS = "@app/reminders_enabled";

const ChangePasswordModal = React.lazy(
  () => import("../../../src/components/ChangePasswordModal")
);

type ProfileSection = "preferences" | "policies";
type ActivePlan = Pick<SubscriptionStatus, "planCode" | "expiresAt"> & { profileId: string };
export default function ProfileScreen({
  personalInformation = false,
  standalone = false,
}: { personalInformation?: boolean; standalone?: boolean } = {}) {
  const { t } = useTranslation("profile");
  const { t: tc } = useTranslation("common");
  const { t: ts } = useTranslation("settings");
  const { t: tSubscription } = useTranslation("subscription");
  const profile = useAuthStore((state) => state.profile);
  const profileId = profile?.id;
  const router = useRouter();
  const { assistant_permissions } = useLocalSearchParams<{ assistant_permissions?: string }>();
  const insets = useSafeAreaInsets();
  const scaledTypography = useScaledTypography();
  // The tab bar is absolute; keep the artwork and scroll footer above it.
  const tabBarHeight = getBottomTabBarHeight(insets.bottom);
  const { isDark } = useThemeColors();
  const styles = useMemo(
    () => createStyles(scaledTypography, isDark),
    [scaledTypography, isDark]
  );

  const logout = useAuthStore((state) => state.logout);
  const { scale: fontScale, setScale: setFontScale } = useFontSizeStore();
  const { language, setLanguage } = useLanguageStore();
  const christmas = useChristmasEnabled();
  const christmasAvailable = useChristmasAvailable();
  const christmasLoaded = useChristmasPreference((state) => state.loaded);
  const setChristmasEnabled = useChristmasPreference((state) => state.setEnabled);

  // Modals & Popups
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [preferencePicker, setPreferencePicker] = useState<"font" | "language" | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
  const [permissionDialog, setPermissionDialog] = useState<"unopened" | "open" | "closed">("unopened");
  const closePermissions = useCallback(() => setPermissionDialog("closed"), []);
  useEffect(() => {
    if (!personalInformation && assistant_permissions === "1") {
      setPermissionDialog("open");
      router.setParams({ assistant_permissions: "" });
    }
  }, [assistant_permissions, personalInformation, router]);
  const [planDetailsProfileId, setPlanDetailsProfileId] = useState<string | null>(null);
  const [expandedSections, setExpandedSections] = useState<
    Record<ProfileSection, boolean>
  >({
    preferences: false,
    policies: false,
  });
  const dropdowns = {
    preferences: useDropdownHeight(expandedSections.preferences),
    policies: useDropdownHeight(expandedSections.policies),
  };

  const toggleSection = (section: ProfileSection) =>
    setExpandedSections((previous) => ({
      ...previous,
      [section]: !previous[section],
    }));

  const renderDropdown = (section: ProfileSection, children: React.ReactNode) => {
    const expanded = expandedSections[section];
    const { heightStyle, onLayout } = dropdowns[section];
    return (
      <Animated.View
        style={[styles.dropdownClip, heightStyle]}
        pointerEvents={expanded ? "auto" : "none"}
        accessibilityElementsHidden={!expanded}
        importantForAccessibility={expanded ? "auto" : "no-hide-descendants"}
      >
        <View style={styles.cardsStack} onLayout={onLayout}>
          {children}
        </View>
      </Animated.View>
    );
  };

  const renderMenuRow = ({
    title,
    icon,
    onPress,
    expanded,
    role = "button",
    hint,
  }: {
    title: string;
    icon: React.ComponentProps<typeof Ionicons>["name"];
    onPress: () => void;
    expanded?: boolean;
    role?: "button" | "link";
    hint?: string;
  }) => (
    <TouchableOpacity
      style={[styles.menuSection, styles.sectionHeaderRow]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole={role}
      accessibilityLabel={title}
      accessibilityHint={hint}
      accessibilityState={expanded === undefined ? undefined : { expanded }}
    >
      <View style={styles.sectionHeaderLeft}>
        <View style={styles.sectionIcon}>
          <Ionicons name={icon} size={26} color={colors.primaryText} accessible={false} />
        </View>
        <Text
          allowFontScaling
          style={[styles.sectionHeading, expanded && styles.sectionHeadingExpanded]}
        >
          {title}
        </Text>
      </View>
      {expanded !== undefined && (
        <Ionicons
          name={expanded ? "chevron-up" : "chevron-forward"}
          size={26}
          color={expanded ? colors.primaryText : colors.textSecondary}
          accessible={false}
        />
      )}
    </TouchableOpacity>
  );

  const fontLabel =
    fontScale === "small"
      ? ts("fontSmall")
      : fontScale === "normal"
      ? ts("fontNormal")
      : fontScale === "large"
      ? ts("fontLarge")
      : ts("fontXLarge");
  const langLabel = language === "vi" ? ts("languageVi") : ts("languageEn");
  const preferences = [
    { picker: "language", label: ts("language"), icon: "language-outline", value: langLabel },
    { picker: "font", label: ts("fontSize"), icon: "text-outline", value: fontLabel },
  ] as const;

  const [plan, setPlan] = useState<ActivePlan | null>(null);
  const planRequestRef = useRef(0);
  const activePlan = !personalInformation && plan?.profileId === profileId ? plan : null;
  const planName = activePlan ? localizedPlanName(activePlan.planCode, tSubscription) : "";

  const refreshPlan = useCallback(async () => {
    if (personalInformation || !profileId) return;

    const request = ++planRequestRef.current;
    const status = await apiClient<SubscriptionStatus>("/api/subscriptions/status").catch(() => null);
    if (request !== planRequestRef.current) return;

    if (!status?.ok || !status.isAnTam || status.planCode === "free") {
      setPlan(null);
      setPlanDetailsProfileId(null);
      return;
    }
    setPlan({ profileId, planCode: status.planCode, expiresAt: status.expiresAt });
  }, [personalInformation, profileId]);

  useFocusEffect(
    useCallback(() => {
      void refreshPlan();
      return () => { planRequestRef.current++; };
    }, [refreshPlan])
  );

  // Edit form state
  const [selectedField, setSelectedField] =
    useState<PersonalProfileField | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarPickerInFlightRef = useRef(false);
  useEffect(() => {
    setSelectedField(null);
    setPlanDetailsProfileId(null);
  }, [profileId]);
  const profileReadyRef = useRef(false);
  const [profileReady, setProfileReady] = useState(false);
  const showInitialLoading = useFeatureLoading(!profileReady && (standalone || personalInformation || !profile));

  const lastFetchRef = useRef(0);
  useFocusEffect(
    useCallback(() => {
      const now = Date.now();
      if (now - lastFetchRef.current < 3000) return;
      lastFetchRef.current = now;
      let cancelled = false;
      if (!profileReadyRef.current) setProfileReady(false);
      authApi
        .fetchProfile()
        .then((fullProfile) => {
          if (cancelled) return;
          if (fullProfile) {
            useAuthStore.setState({ profile: fullProfile });
          }
        })
        .catch(() => {})
        .finally(() => {
          if (cancelled) return;
          profileReadyRef.current = true;
          setProfileReady(true);
        });
      return () => {
        cancelled = true;
        if (!profileReadyRef.current) {
          profileReadyRef.current = true;
          setProfileReady(true);
        }
      };
    }, [])
  );

  const [refreshing, setRefreshing] = useState(false);
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    lastFetchRef.current = 0;
    await Promise.all([
      authApi
        .fetchProfile()
        .then((p) => {
          if (p) useAuthStore.setState({ profile: p });
        })
        .catch(() => {}),
      refreshPlan(),
    ]);
    setRefreshing(false);
  }, [refreshPlan]);

  const name = profile?.name?.trim() ?? "";
  const avatarInitial =
    Array.from(name.split(/\s+/).pop() ?? "")[0]?.toLocaleUpperCase() ?? "";
  const phone = profile?.phone?.trim() ?? "";
  const hasProfile = Boolean(profile);
  const identityTitle = hasProfile
    ? name || tc("notUpdated")
    : phone
    ? t("newCustomer")
    : t("notLoggedIn");
  const handleRateApp = async () => {
    const url =
      Platform.OS === "ios" ? `${IOS_STORE_URL}?action=write-review` : ANDROID_STORE_URL;
    try {
      await Linking.openURL(url);
    } catch {
      showToast(t("rateAppLinkError"), "error");
    }
  };

  const handleLogout = useCallback(async () => {
    setShowLogoutModal(false);
    await logout();
    // Login can already be mounted by the auth guard when logout finishes.
    showToast(t("logoutSuccess"), "success");
    router.replace("/login");
  }, [logout, t, router]);

  const handleDeleteAccount = useCallback(async () => {
    try {
      const result = await authApi.deleteAccount(profile?.id);
      if (result.ok) {
        await AsyncStorage.multiRemove([
          STORAGE_KEY_NOTIFICATIONS,
          STORAGE_KEY_REMINDERS,
          "@app/font_size_scale",
        ]);
        await logout();
        setShowDeleteModal(false);
        router.replace("/login");
        setPendingToast(ts("accountDeleted"), "success");
      } else {
        throw new Error(ts("deleteError"));
      }
    } catch (error) {
      if (error instanceof ApiError && error.code === "WALLET_BALANCE_OUTSTANDING") throw error;
      throw new Error(ts("deleteErrorGeneric"));
    }
  }, [logout, profile?.id, router, ts]);

  const handlePickAvatar = async () => {
    if (avatarPickerInFlightRef.current) return;
    avatarPickerInFlightRef.current = true;
    setIsUploadingAvatar(true);

    try {
      const permission = await runNativePermission(
        () => ImagePicker.requestMediaLibraryPermissionsAsync(),
        { key: "photo-library" }
      );
      if (!permission.granted) {
        showToast(t("avatarUploadPermission"), "error");
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
        presentationStyle:
          ImagePicker.UIImagePickerPresentationStyle.PAGE_SHEET,
      });
      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      const updatedProfile = await authApi.uploadAvatar(asset.uri);
      useAuthStore.setState({ profile: updatedProfile });
      showToast(t("avatarUpdated"), "success");
    } catch (error) {
      console.error("[Profile] avatar upload failed", error);
      showToast(getApiErrorMessage(error, t, "avatarUploadFailed"), "error");
    } finally {
      avatarPickerInFlightRef.current = false;
      setIsUploadingAvatar(false);
    }
  };

  const openPersonalInformation = () => router.push("/personal-information");
  const renderAvatar = () => (
    <View style={styles.avatarStage}>
      <LinearGradient
        colors={
          isDark
            ? ["#19463F", "#0DD4BC", "#237A6C"]
            : ["#D7F5EF", "#08B8A2", "#A8E5DC"]
        }
        start={{ x: 0.1, y: 0 }}
        end={{ x: 0.85, y: 1 }}
        style={styles.avatarFrame}
      >
        <View style={styles.avatarWrap}>
          {profile?.avatarUrl ? (
            <Image
              source={{ uri: profile.avatarUrl }}
              style={styles.avatarImg}
            />
          ) : avatarInitial ? (
            <Text style={styles.avatarInitial}>{avatarInitial}</Text>
          ) : (
            <Ionicons name="person" size={54} color={colors.primaryText} />
          )}
          {isUploadingAvatar && (
            <View style={styles.avatarLoadingOverlay}>
              <LoadingIndicator size="small" color="#ffffff" labelStyle={{ color: "#ffffff" }} />
            </View>
          )}
        </View>
      </LinearGradient>
      <TouchableOpacity
        style={styles.avatarCameraButton}
        onPress={handlePickAvatar}
        disabled={isUploadingAvatar || !hasProfile}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={t("uploadPhoto")}
        accessibilityState={{
          disabled: isUploadingAvatar || !hasProfile,
          busy: isUploadingAvatar,
        }}
      >
        <Ionicons
          name="camera"
          size={24}
          color={isDark ? "#D9E8E5" : "#536763"}
          accessible={false}
        />
      </TouchableOpacity>
    </View>
  );
  const personalFields: {
    key: PersonalProfileField;
    label: string;
    value: string;
  }[] = [
    { key: "name", label: t("fullName"), value: name || tc("notUpdated") },
    { key: "phone", label: t("phone"), value: phone || tc("notUpdated") },
    {
      key: "nationalIdentifier",
      label: t("nationalIdentifier"),
      value: profile?.nationalIdentifierLast4
        ? t("nationalIdentifierMasked", { last4: profile.nationalIdentifierLast4 })
        : tc("notUpdated"),
    },
    {
      key: "gender",
      label: t("gender"),
      value:
        profile?.gender === "Nam"
          ? tc("male")
          : profile?.gender === "Nữ"
          ? tc("female")
          : profile?.gender === "Khác"
          ? t("genderOther")
          : tc("notUpdated"),
    },
    {
      key: "dateOfBirth",
      label: t("dateOfBirth"),
      value: profile?.dateOfBirth
        ? profile.dateOfBirth.slice(0, 10).split("-").reverse().join("/")
        : tc("notUpdated"),
    },
    {
      key: "address",
      label: t("address"),
      value: formatProfileAddress(profile?.address) || tc("notUpdated"),
    },
  ];
  const healthFields: typeof personalFields = [
    {
      key: "heightCm",
      label: t("height"),
      value: profile?.heightCm
        ? t("heightValue", { value: formatMeasurementValue(profile.heightCm) })
        : tc("notUpdated"),
    },
    {
      key: "weightKg",
      label: t("weight"),
      value: profile?.weightKg
        ? t("weightValue", { value: formatMeasurementValue(profile.weightKg) })
        : tc("notUpdated"),
    },
    {
      key: "bloodType",
      label: t("bloodType"),
      value: profile?.bloodType || tc("notUpdated"),
    },
    {
      key: "chronicDiseases",
      label: t("chronicDiseases"),
      value: profile?.chronicDiseases?.length
        ? profile.chronicDiseases.join(", ")
        : t("noChronicDiseases"),
    },
  ];
  const renderInformationRows = (fields: typeof personalFields) => (
    <View style={styles.personalDetailsSurface}>
      {fields.map((field, index) => (
        <TouchableOpacity
          key={field.key}
          style={[
            styles.personalDetailRow,
            index < fields.length - 1 && styles.personalDetailRowDivider,
          ]}
          onPress={
            field.key === "phone"
              ? undefined
              : () => setSelectedField(field.key)
          }
          disabled={field.key === "phone"}
          activeOpacity={0.7}
          accessibilityRole={field.key === "phone" ? "text" : "button"}
          accessibilityLabel={field.label}
          accessibilityHint={
            field.key === "phone" ? undefined : t("editProfile")
          }
        >
          <Text style={styles.personalDetailLabel}>{field.label}</Text>
          <Text style={styles.personalDetailValue}>{field.value}</Text>
          {field.key !== "phone" && (
            <Ionicons
              name="chevron-forward"
              size={20}
              color={colors.textSecondary}
              accessible={false}
            />
          )}
        </TouchableOpacity>
      ))}
    </View>
  );

  return (
    <Screen christmas={christmas}>
      {!christmas && <ProfileHealthcareBackground />}
      {(personalInformation || standalone) && (
        <View
          style={[
            styles.personalPageHeader,
            { paddingTop: insets.top + spacing.sm },
          ]}
        >
          <ScreenBackButton
            accessibilityLabel={tc("back")}
            onPress={() =>
              router.canGoBack()
                ? router.back()
                : router.replace(
                    personalInformation ? "/account" : "/(tabs)/home"
                  )
            }
          />
          <Text accessibilityRole="header" style={styles.personalPageTitle}>
            {t(personalInformation ? "personalInfo" : "headerTitle")}
          </Text>
          {personalInformation ? (
            <View style={styles.personalHeaderSpacer} />
          ) : (
            <TouchableOpacity
              testID="profile-header-settings"
              style={styles.personalSettingsButton}
              onPress={() => setPermissionDialog("open")}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={t("settings")}
              accessibilityHint={ts("appPermissions")}
            >
              <Ionicons name="settings-outline" size={22} color={colors.primaryText} accessible={false} />
            </TouchableOpacity>
          )}
        </View>
      )}
      {!personalInformation && !showInitialLoading && (
        <View
          testID="profile-identity"
          style={[
            styles.userCard,
            { paddingTop: standalone ? spacing.sm : insets.top + spacing.md },
          ]}
        >
          {renderAvatar()}
          <TouchableOpacity
            style={styles.userNameButton}
            onPress={openPersonalInformation}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={identityTitle}
            accessibilityHint={t("personalInfo")}
            accessibilityState={{ disabled: !hasProfile }}
            disabled={!hasProfile}
          >
            <Text allowFontScaling style={styles.userName}>
              {identityTitle}
            </Text>
          </TouchableOpacity>
          {activePlan && (
            <TouchableOpacity
              testID="profile-current-plan"
              style={styles.planCard}
              onPress={() => setPlanDetailsProfileId(activePlan.profileId)}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={`${tSubscription("v2CurrentPlan")}: ${planName}`}
              accessibilityHint={tSubscription("v2ViewBenefits")}
            >
              <LinearGradient
                colors={isDark ? ["#153D36", "#206658"] : ["#DFF6F1", "#B9E9E0"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0.4 }}
                style={styles.planCardContent}
              >
                <View pointerEvents="none" style={styles.planCardArc} />
                <PlanImage
                  accessible={false}
                  cachePolicy="memory-disk"
                  contentFit="contain"
                  source={getPlanArtwork(activePlan.planCode)}
                  style={styles.planArtwork}
                />
                <Text allowFontScaling style={styles.planCardText}>{planName}</Text>
              </LinearGradient>
            </TouchableOpacity>
          )}
        </View>
      )}
      <RippleRefreshScrollView
        style={styles.menuScroll}
        refreshing={refreshing && !showInitialLoading}
        onRefresh={handleRefresh}
        contentContainerStyle={[
          styles.container,
          showInitialLoading && { flexGrow: 1 },
          {
            paddingTop:
              showInitialLoading && !personalInformation && !standalone
                ? insets.top + spacing.md
                : 4,
            paddingBottom:
              personalInformation || standalone
                ? insets.bottom + spacing.lg
                : tabBarHeight + spacing.sm,
          },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {showInitialLoading ? (
          <FeatureLoadingScreen />
        ) : personalInformation ? (
          <View style={styles.personalPageContent}>
            <View style={styles.personalPageAvatar}>{renderAvatar()}</View>
            <Text
              accessibilityRole="header"
              style={styles.personalSectionTitle}
            >
              {t("personalInfo")}
            </Text>
            {renderInformationRows(personalFields)}
            <Text
              accessibilityRole="header"
              style={styles.personalSectionTitle}
            >
              {t("healthInfo")}
            </Text>
            {renderInformationRows(healthFields)}
            {profile?.hasPassword && renderMenuRow({
              title: t("changePassword"),
              icon: "key-outline",
              onPress: () => setShowChangePasswordModal(true),
            })}
          </View>
        ) : (
          <>
            <View style={styles.dropdownPanel}>
              {renderMenuRow({
                title: t("personalInfo"),
                icon: "person-circle-outline",
                onPress: openPersonalInformation,
              })}
              <View style={styles.menuSection} testID="profile-group-preferences">
                {renderMenuRow({
                  title: t("sectionPreferences"),
                  icon: "language-outline",
                  onPress: () => toggleSection("preferences"),
                  expanded: expandedSections.preferences,
                })}
                {renderDropdown(
                  "preferences",
                  <>{preferences.map(({ picker, label, icon, value }) => (
                    <TouchableOpacity
                      key={picker}
                      style={styles.actionCard}
                      onPress={() => setPreferencePicker(picker)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={label}
                      accessibilityValue={{ text: value }}
                    >
                      <View style={styles.rowIconWrap}>
                        <Ionicons name={icon} size={24} color={colors.primaryText} accessible={false} />
                      </View>
                      <View style={styles.preferenceRowText}>
                        <Text allowFontScaling style={[styles.sectionHeading, styles.preferenceLabel]}>
                          {label}
                        </Text>
                        <Text allowFontScaling style={styles.rowMeta}>{value}</Text>
                      </View>
                    </TouchableOpacity>
                  ))}
                    <View style={styles.actionCard}>
                      <View style={styles.rowIconWrap}>
                        <Ionicons name="snow-outline" size={24} color={colors.primaryText} accessible={false} />
                      </View>
                      <View style={styles.preferenceRowText}>
                        <Text allowFontScaling style={[styles.sectionHeading, styles.preferenceLabel]}>
                          {ts("christmasTheme")}
                        </Text>
                        {!christmasAvailable && <Text allowFontScaling style={styles.rowMeta}>{ts("christmasThemeUnavailable")}</Text>}
                      </View>
                      <Switch
                        testID="christmas-theme-switch"
                        accessibilityLabel={ts("christmasTheme")}
                        accessibilityHint={christmasAvailable ? undefined : ts("christmasThemeUnavailable")}
                        value={christmas}
                        disabled={!christmasLoaded || !christmasAvailable}
                        onValueChange={setChristmasEnabled}
                        trackColor={{ false: colors.border, true: colors.primary }}
                      />
                    </View>
                  </>
                )}
              </View>
              {renderMenuRow({
                title: t("supportHotline"),
                icon: "headset-outline",
                role: "link",
                hint: ts("helpSupportDesc"),
                onPress: () => Linking.openURL("https://zalo.me/0898888917"),
              })}
              {renderMenuRow({
                title: t("rateApp"),
                icon: "star-outline",
                role: "link",
                onPress: handleRateApp,
              })}
              <View style={styles.menuSection} testID="profile-group-policies">
                {renderMenuRow({
                  title: t("sectionPolicies"),
                  icon: "document-text-outline",
                  onPress: () => toggleSection("policies"),
                  expanded: expandedSections.policies,
                })}
                {renderDropdown("policies", (
                  <>
                    <TouchableOpacity
                      style={styles.actionCard}
                      onPress={() =>
                        router.push({
                          pathname: "/legal/content",
                          params: { type: "terms" },
                        })
                      }
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={ts("termsOfService")}
                    >
                      <View style={styles.rowIconWrap}>
                        <Ionicons name="document-text-outline" size={24} color="#8b5cf6" accessible={false} />
                      </View>
                      <Text allowFontScaling style={styles.rowLabel}>{ts("termsOfService")}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.actionCard}
                      onPress={() =>
                        router.push({
                          pathname: "/legal/content",
                          params: { type: "privacy" },
                        })
                      }
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={ts("privacyPolicy")}
                    >
                      <View style={styles.rowIconWrap}>
                        <Ionicons name="shield-checkmark-outline" size={24} color="#14b8a6" accessible={false} />
                      </View>
                      <Text allowFontScaling style={styles.rowLabel}>{ts("privacyPolicy")}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.actionCard}
                      onPress={() => router.push("/legal/sources")}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={ts("healthSources")}
                    >
                      <View style={styles.rowIconWrap}>
                        <Ionicons name="book-outline" size={24} color="#0284c7" accessible={false} />
                      </View>
                      <Text allowFontScaling style={styles.rowLabel}>{ts("healthSources")}</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.actionCard}
                      onPress={() =>
                        router.push({
                          pathname: "/legal/content",
                          params: { type: "dataDeletion" },
                        })
                      }
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={ts("requestDataDeletion")}
                    >
                      <View style={styles.rowIconWrap}>
                        <Ionicons name="globe-outline" size={24} color="#0d9488" accessible={false} />
                      </View>
                      <Text allowFontScaling style={styles.rowLabel}>{ts("requestDataDeletion")}</Text>
                    </TouchableOpacity>
                  </>
                ))}
              </View>
            </View>
            <View style={styles.profileFooter}>
              {isExpertConsultationEnabled && renderMenuRow({
                title: ts("privacyCenterTitle"),
                icon: "finger-print-outline",
                onPress: () => router.push("/privacy-center"),
              })}
              <TouchableOpacity
                style={styles.footerButton}
                onPress={() => setShowDeleteModal(true)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={ts("deleteAccount")}
              >
                <View style={styles.sectionIcon}>
                  <Ionicons name="trash-outline" size={24} color={colors.danger} accessible={false} />
                </View>
                <Text allowFontScaling style={[styles.sectionHeading, styles.deleteAccountText]}>
                  {ts("deleteAccount")}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.footerButton}
                onPress={() => setShowLogoutModal(true)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={t("logout")}
              >
                <View style={styles.sectionIcon}>
                  <Ionicons name="log-out-outline" size={24} color={colors.primaryText} accessible={false} />
                </View>
                <Text allowFontScaling style={styles.sectionHeading}>{t("logout")}</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </RippleRefreshScrollView>

      {!personalInformation && permissionDialog !== "unopened" && (
        <AppPermissionsModal visible={permissionDialog === "open"} onClose={closePermissions} />
      )}

      {activePlan && planDetailsProfileId === activePlan.profileId && (
        <PlanDetailsModal
          visible
          premium
          currentPlanCode={activePlan.planCode}
          expiresAt={activePlan.expiresAt}
          onClose={() => setPlanDetailsProfileId(null)}
          onChoosePlan={() => {
            setPlanDetailsProfileId(null);
            router.push("/subscription/plans");
          }}
        />
      )}

      {selectedField && profile && (
        <ProfileFieldSheet
          key={String(profile.id) + ":" + selectedField}
          field={selectedField}
          profile={profile}
          onClose={() => setSelectedField(null)}
        />
      )}

      <FontSizePickerModal
        visible={preferencePicker === "font"}
        value={fontScale}
        onSelect={(size) => {
          setFontScale(size);
          setPreferencePicker(null);
        }}
        onClose={() => setPreferencePicker(null)}
      />

      <LanguagePickerModal
        visible={preferencePicker === "language"}
        value={language}
        onSelect={(lang) => {
          setLanguage(lang);
          setPreferencePicker(null);
        }}
        onClose={() => setPreferencePicker(null)}
      />

      {showDeleteModal && (
        <DeleteAccountModal
          visible={showDeleteModal}
          onClose={() => setShowDeleteModal(false)}
          onConfirm={handleDeleteAccount}
        />
      )}

      {showChangePasswordModal && (
        <Suspense fallback={null}>
          <ChangePasswordModal
            visible={showChangePasswordModal}
            onClose={() => setShowChangePasswordModal(false)}
          />
        </Suspense>
      )}

      {/* ==================== LOGOUT CONFIRM MODAL ==================== */}
      <Modal
        visible={showLogoutModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowLogoutModal(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setShowLogoutModal(false)}
        >
          <Pressable
            style={styles.logoutModalCard}
            onPress={(event) => event.stopPropagation()}
          >
            {/* Nút Đóng (x) góc phải */}
            <TouchableOpacity
              style={styles.logoutModalCloseBtn}
              onPress={() => setShowLogoutModal(false)}
              activeOpacity={0.7}
              hitSlop={{ top: 10, right: 10, bottom: 10, left: 10 }}
            >
              <Ionicons
                name="close"
                size={20}
                color={isDark ? "#94a3b8" : "#64748b"}
              />
            </TouchableOpacity>

            {/* Custom 3D Illustration Badge */}
            <View style={styles.logoutArtWrap}>
              <Image
                source={LOGOUT_ART}
                style={styles.logoutArtImage}
                resizeMode="contain"
              />
            </View>

            {/* Title */}
            <Text style={styles.logoutModalTitle}>
              {t("logoutConfirmTitle")}
            </Text>

            {/* Message */}
            <Text style={styles.logoutModalMessage}>
              {t("logoutConfirmMessage")}
            </Text>

            {/* Actions */}
            <View style={styles.logoutModalActions}>
              <TouchableOpacity
                style={[styles.logoutModalBtn, styles.logoutModalBtnCancel]}
                onPress={() => setShowLogoutModal(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.logoutModalBtnCancelText}>
                  {tc("cancel")}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.logoutModalBtn, styles.logoutModalBtnConfirm]}
                onPress={handleLogout}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={["#f43f5e", "#e11d48"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.logoutModalBtnConfirmGradient}
                >
                  <Ionicons
                    name="log-out-outline"
                    size={19}
                    color="#ffffff"
                    style={{ marginRight: 6 }}
                  />
                  <Text style={styles.logoutModalBtnConfirmText}>
                    {t("logout")}
                  </Text>
                </LinearGradient>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

function createStyles(
  typography: ReturnType<typeof useScaledTypography>,
  isDark: boolean
) {
  const cardBg = isDark ? "#1A1D27" : "#FDFFFE";
  const borderCol = isDark ? "#2D3140" : "#E0EAE4";
  const textPrimaryCol = isDark ? "#f3faf7" : "#102C27";
  const textSecondaryCol = isDark ? "#94a3b8" : "#64748b";

  return StyleSheet.create({
    container: {
      flexGrow: 1,
      backgroundColor: "transparent",
    },
    menuScroll: { flex: 1 },
    personalPageHeader: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingBottom: 8,
      gap: 8,
    },
    personalHeaderSpacer: { width: 44 },
    personalSettingsButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: cardBg,
      borderWidth: 1,
      borderColor: borderCol,
    },
    personalPageTitle: {
      flex: 1,
      fontSize: 20,
      fontWeight: "700",
      color: textPrimaryCol,
      textAlign: "center",
    },
    personalPageContent: { paddingHorizontal: 16 },
    personalPageAvatar: { alignItems: "center", paddingVertical: 24 },
    personalSectionTitle: {
      fontSize: 13,
      fontWeight: "600",
      color: textSecondaryCol,
      textTransform: "uppercase",
      marginHorizontal: 4,
      marginTop: 8,
      marginBottom: 10,
    },
    personalDetailsSurface: {
      backgroundColor: cardBg,
      borderRadius: 20,
      overflow: "hidden",
      marginBottom: 16,
    },
    personalDetailRow: {
      minHeight: 60,
      paddingHorizontal: 18,
      paddingVertical: 16,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    personalDetailRowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: borderCol,
    },
    personalDetailLabel: {
      flex: 1,
      fontSize: 16,
      fontWeight: "500",
      color: textPrimaryCol,
    },
    personalDetailValue: {
      maxWidth: "52%",
      flexShrink: 1,
      fontSize: 16,
      color: textSecondaryCol,
      textAlign: "right",
    },
    dropdownPanel: { marginHorizontal: 16, gap: 12, marginBottom: 12 },
    profileFooter: { marginHorizontal: 16, paddingBottom: 16, gap: 12 },
    menuSection: {
      backgroundColor: cardBg,
      borderRadius: 20,
      overflow: "hidden",
    },
    userCard: {
      flexShrink: 0,
      paddingHorizontal: 16,
      paddingBottom: 12,
      alignItems: "center",
    },
    avatarStage: {
      width: 124,
      height: 120,
      alignItems: "center",
    },
    avatarFrame: {
      width: 112,
      height: 112,
      borderRadius: 56,
      padding: 4,
    },
    avatarWrap: {
      width: 104,
      height: 104,
      borderRadius: 52,
      borderWidth: 2,
      borderColor: isDark ? "#55CDBA" : "#BDE9DF",
      backgroundColor: isDark ? "#166B60" : "#0EA18F",
      overflow: "hidden",
      justifyContent: "center",
      alignItems: "center",
      position: "relative",
    },
    avatarImg: {
      width: "100%",
      height: "100%",
      borderRadius: 52,
    },
    avatarInitial: {
      fontSize: 36,
      fontWeight: "500",
      color: "#F2FFFC",
      textAlign: "center",
    },
    avatarCameraButton: {
      position: "absolute",
      right: 0,
      bottom: 0,
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 3,
      borderColor: cardBg,
      backgroundColor: isDark ? "#334A4C" : "#E8EEEC",
      alignItems: "center",
      justifyContent: "center",
    },
    avatarLoadingOverlay: {
      ...StyleSheet.absoluteFill,
      borderRadius: 52,
      backgroundColor: "rgba(0,0,0,0.35)",
      justifyContent: "center",
      alignItems: "center",
    },
    userNameButton: {
      maxWidth: "100%",
      minHeight: 44,
      marginTop: 4,
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
    },
    userName: {
      flexShrink: 1,
      fontSize: 24,
      fontWeight: "700",
      color: textPrimaryCol,
      textAlign: "center",
    },
    planCard: {
      alignSelf: "stretch",
      marginTop: 16,
      borderRadius: 20,
      shadowColor: "#124A40",
      shadowOffset: { width: 0, height: 5 },
      shadowOpacity: isDark ? 0.12 : 0.07,
      shadowRadius: 12,
      elevation: 2,
    },
    planCardContent: {
      minHeight: 64,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 18,
      paddingVertical: 14,
      borderRadius: 20,
      overflow: "hidden",
    },
    planCardArc: {
      position: "absolute",
      right: -20,
      top: -48,
      width: 160,
      height: 160,
      borderRadius: 80,
      borderWidth: 1,
      borderColor: isDark ? "#3E7F70" : "#D3F0E9",
    },
    planArtwork: { width: 44, height: 44, flexShrink: 0 },
    planCardText: {
      flex: 1,
      fontSize: 18,
      fontWeight: "700",
      color: isDark ? "#DFFFF7" : "#0C5147",
    },
    sectionHeaderLeft: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
    },
    sectionHeading: {
      flexShrink: 1,
      fontSize: 17,
      fontWeight: "600",
      color: textPrimaryCol,
    },
    sectionHeaderRow: {
      minHeight: 64,
      paddingHorizontal: 18,
      paddingVertical: 16,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
    },
    sectionHeadingExpanded: { color: colors.primaryText },
    sectionIcon: {
      width: 32,
      height: 32,
      flexShrink: 0,
      alignItems: "center",
      justifyContent: "center",
    },
    dropdownClip: { overflow: "hidden" },
    cardsStack: {
      position: "absolute",
      top: 0,
      left: 0,
      right: 0,
      marginLeft: 14,
      marginRight: 14,
      paddingBottom: 8,
      backgroundColor: "transparent",
    },
    actionCard: {
      minHeight: 56,
      paddingVertical: 13,
      paddingHorizontal: 16,
      flexDirection: "row",
      alignItems: "center",
    },
    rowIconWrap: {
      width: 32,
      height: 32,
      justifyContent: "center",
      alignItems: "center",
      marginRight: 12,
    },
    rowLabel: {
      flex: 1,
      fontSize: 15,
      fontWeight: "600",
      color: textPrimaryCol,
    },
    rowMeta: {
      fontSize: 13,
      color: textSecondaryCol,
    },
    preferenceRowText: { flex: 1, gap: 2 },
    preferenceLabel: { fontSize: 15 },
    deleteAccountText: { color: colors.danger },
    footerButton: {
      minHeight: 64,
      borderRadius: 20,
      backgroundColor: cardBg,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 18,
      paddingVertical: 16,
    },
    modalOverlay: {
      flex: 1,
      backgroundColor: "rgba(0,0,0,0.5)",
      justifyContent: "center",
      alignItems: "center",
      padding: 24,
    },
    logoutModalCard: {
      backgroundColor: cardBg,
      borderRadius: 26,
      borderWidth: 1,
      borderColor: isDark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.04)",
      paddingTop: 28,
      paddingBottom: 22,
      paddingHorizontal: 22,
      width: "100%",
      maxWidth: 345,
      alignItems: "center",
      position: "relative",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 12 },
      shadowOpacity: isDark ? 0.4 : 0.12,
      shadowRadius: 24,
      elevation: 10,
    },
    logoutModalCloseBtn: {
      position: "absolute",
      top: 14,
      right: 14,
      width: 32,
      height: 32,
      borderRadius: 16,
      alignItems: "center",
      justifyContent: "center",
      zIndex: 2,
    },
    logoutArtWrap: {
      width: 140,
      height: 96,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 4,
      marginBottom: 8,
    },
    logoutArtImage: {
      width: "100%",
      height: "100%",
    },
    logoutModalTitle: {
      fontSize: 22,
      fontWeight: "800",
      color: textPrimaryCol,
      letterSpacing: -0.3,
      textAlign: "center",
      marginBottom: 8,
    },
    logoutModalMessage: {
      fontSize: 14,
      color: textSecondaryCol,
      textAlign: "center",
      lineHeight: 21,
      marginBottom: 22,
      paddingHorizontal: 4,
    },
    logoutModalActions: {
      flexDirection: "row",
      gap: 12,
      width: "100%",
    },
    logoutModalBtn: {
      minHeight: 48,
      borderRadius: 16,
      overflow: "hidden",
    },
    logoutModalBtnCancel: {
      flex: 1,
      backgroundColor: isDark ? "#334155" : "#f1f5f9",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 10,
      paddingVertical: 9,
    },
    logoutModalBtnCancelText: {
      fontSize: 15,
      fontWeight: "700",
      color: textPrimaryCol,
    },
    logoutModalBtnConfirm: {
      flex: 1.25,
      shadowColor: "#e11d48",
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: isDark ? 0.4 : 0.25,
      shadowRadius: 8,
      elevation: 4,
    },
    logoutModalBtnConfirmGradient: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 12,
      paddingVertical: 9,
    },
    logoutModalBtnConfirmText: {
      fontSize: 15,
      fontWeight: "700",
      color: "#ffffff",
    },
  });
}
