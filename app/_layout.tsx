import "../src/observability/init";
import {
  Stack,
  usePathname,
  type NativeStackNavigationProp,
} from "expo-router";
import { registerGlobals } from "@livekit/react-native";
import type { ParamListBase, RouteProp } from "expo-router/react-navigation";
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from "@expo-google-fonts/inter";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Appearance, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  initialWindowMetrics,
  SafeAreaProvider,
} from "react-native-safe-area-context";
import { useAuthStore } from "../src/features/auth/auth.store";
import { GlobalToastHost } from "../src/components/GlobalToastHost";
import { CareCircleInvitationModal } from "../src/components/CareCircleInvitationModal";
import { ConsultationEntryPrompt } from "../src/features/doctor-consultation/ConsultationEntryPrompt";
import {
  QueuedModalHost,
  QueuedModalProvider,
} from "../src/components/QueuedModal";
import { ScaledText as Text } from "../src/components/ScaledText";
import { CarePulseProvider } from "../src/features/care-pulse";
import { WellnessProvider } from "../src/features/wellness";
import { useThemeColors } from "../src/hooks/useThemeColors";
import { useThemeStore } from "../src/stores/theme.store";
import {
  configureReanimatedLogger,
  ReanimatedLogLevel,
} from "react-native-reanimated";
configureReanimatedLogger({ level: ReanimatedLogLevel.warn, strict: false });
import "../src/i18n";
import "../src/lib/initErrorHandler";
import { initializeIap, teardownIap } from "../src/features/iap/iap.service";
import { QueryProvider } from "../src/providers/QueryProvider";
import { SessionProvider } from "../src/providers/SessionProvider";
import { GuidanceProvider } from "../src/features/guidance/GuidanceProvider";
import { ErrorBoundary } from "../src/components/ErrorBoundary";
import { renderChristmasScreenLayout } from "../src/features/christmas/christmas-screen-layout";
import { ChristmasFlagSync } from "../src/features/christmas/ChristmasFlagSync";
import { applyTheme, spacing } from "../src/styles";
import { useScaledTypography } from "../src/hooks/useScaledTypography";
import { trackScreenViewed } from "../src/lib/screenTracking";
import { useGuardedRouter } from "../src/hooks/useGuardedRouter";
import {
  isDoctorCareEnabled,
  isDoctorFeaturesEnabled,
  isDoctorIvrCallEnabled,
  isExpertConsultationEnabled,
} from "../src/lib/appEnv";
import { AppUpdateGate } from "../src/features/app-update/AppUpdateGate";

registerGlobals();

type NavigationProp = NativeStackNavigationProp<ParamListBase>;
type ScreenOptionsProps = {
  route: RouteProp<ParamListBase, string>;
  navigation: NavigationProp;
};

function renderScreenLayout({ children, route }: { children: ReactNode; route: { name: string } }) {
  // Each tab owns its own cover and the tab bar sits outside those covers.
  return route.name === "(tabs)" ? <>{children}</> : renderChristmasScreenLayout({ children, route });
}

export default function RootLayout() {
  const router = useGuardedRouter();
  const { t } = useTranslation("auth");
  const { colors, isDark } = useThemeColors();
  const authScreenOptions = useMemo(
    () => ({
      animation: "none" as const,
      contentStyle: { backgroundColor: isDark ? "#0A1A2F" : "#FAFCFE" },
    }),
    [isDark]
  );
  const scaledTypography = useScaledTypography();
  const setSystemScheme = useThemeStore((s) => s.setSystemScheme);
  // Load Inter font weights — chuẩn typography cho healthcare app.
  // Render null cho đến khi font ready (~200ms first launch, sau đó cached).
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  // Apply theme colors globally when resolved theme changes
  const resolved = useThemeStore((s) => s.resolved);
  useEffect(() => {
    applyTheme(resolved);
  }, [resolved]);

  // Sync system color scheme
  useEffect(() => {
    const scheme = Appearance.getColorScheme();
    if (scheme === "light" || scheme === "dark") setSystemScheme(scheme);
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      if (colorScheme === "light" || colorScheme === "dark")
        setSystemScheme(colorScheme);
    });
    return () => sub.remove();
  }, [setSystemScheme]);

  // IAP listeners must live for the whole app lifetime — pending purchases
  // (renewals, deferred actions) are delivered through purchaseUpdatedListener,
  // and finishTransaction has to fire from the same listener that started it.
  useEffect(() => {
    initializeIap();
    return () => {
      teardownIap();
    };
  }, []);

  const screenOptions = useMemo(
    () => ({
      headerShown: false,
      contentStyle: { backgroundColor: colors.background },
    }),
    [colors]
  );

  const legalScreenOptions = useCallback(
    (_props: ScreenOptionsProps) => ({
      presentation: "modal" as const,
      headerShown: true,
      title: t("legalTitle"),
      headerTitleAlign: "center" as const,
      headerTitleStyle: {
        color: colors.textPrimary,
        fontSize: scaledTypography.scaledSize.md,
        fontWeight: "700" as const,
      },
      headerStyle: { backgroundColor: colors.primaryLight },
      headerShadowVisible: false,
      headerBackVisible: false,
      headerLeft: () => (
        <Pressable
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace("/")
          }
          style={styles.headerCloseButton}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t("legalClose")}
        >
          <Ionicons name="close" size={22} color={colors.primary} />
        </Pressable>
      ),
    }),
    [t, colors, scaledTypography, router]
  );

  // Block render đến khi font load xong → tránh flash of unstyled text
  if (!fontsLoaded) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ErrorBoundary>
        <QueryProvider>
          <QueuedModalProvider>
            <SessionProvider>
              <ScreenViewTracker />
              <ChristmasFlagSync />
              <SafeAreaProvider initialMetrics={initialWindowMetrics}>
                <GuidanceProvider>
                  <WellnessProvider>
                    <CarePulseProvider>
                      <StatusBar style={isDark ? "light" : "dark"} />
                      <Stack screenOptions={screenOptions} screenLayout={renderScreenLayout}>
                        <Stack.Protected guard={isExpertConsultationEnabled}>
                          <Stack.Screen name="doctor-consultation" />
                          <Stack.Screen name="doctor-consultation/[taskId]" />
                          <Stack.Screen name="doctor-consultation-history" />
                          <Stack.Screen name="doctor-specialists" options={{ headerShown: false }} />
                          <Stack.Screen
                            name="doctor-interview/[sessionId]"
                            options={{ presentation: "fullScreenModal" }}
                          />
                          <Stack.Screen name="privacy-center" />
                        </Stack.Protected>
                        <Stack.Protected guard={isDoctorCareEnabled}>
                          <Stack.Screen name="doctor-care" />
                        </Stack.Protected>
                        <Stack.Protected guard={isDoctorIvrCallEnabled}>
                          <Stack.Screen name="doctor-call/[sessionId]" />
                        </Stack.Protected>
                        <Stack.Protected guard={isDoctorFeaturesEnabled}>
                          <Stack.Screen name="doctor-interview/preview" />
                        </Stack.Protected>
                        <Stack.Screen
                          name="login/index"
                          options={authScreenOptions}
                        />
                        <Stack.Screen
                          name="login/email"
                          options={authScreenOptions}
                        />
                        <Stack.Screen
                          name="register/index"
                          options={authScreenOptions}
                        />
                        <Stack.Screen
                          name="legal/content"
                          options={legalScreenOptions}
                        />
                        <Stack.Screen
                          name="legal/sources"
                          options={legalScreenOptions}
                        />
                      </Stack>
                      <GlobalToastHost />
                      <CareCircleInvitationModal />
                      {isExpertConsultationEnabled && <ConsultationEntryPrompt />}
                      <AppUpdateGate />
                      <QueuedModalHost />
                    </CarePulseProvider>
                  </WellnessProvider>
                </GuidanceProvider>
              </SafeAreaProvider>
            </SessionProvider>
          </QueuedModalProvider>
        </QueryProvider>
      </ErrorBoundary>
    </GestureHandlerRootView>
  );
}

function ScreenViewTracker() {
  const pathname = usePathname();
  const token = useAuthStore((s) => s.token);
  const hydrated = useAuthStore((s) => s.hydrated);
  const lastTrackedPath = useRef<string | null>(null);

  useEffect(() => {
    if (
      !hydrated ||
      !token ||
      !pathname ||
      pathname === "/login" ||
      pathname === "/register"
    )
      return;
    if (lastTrackedPath.current === pathname) return;

    lastTrackedPath.current = pathname;
    const screenName = pathname.replace(/^\/+/, "").trim() || "home";
    trackScreenViewed(screenName).catch(() => {
      // Telemetry must never interrupt navigation or show an error to users.
    });
  }, [hydrated, pathname, token]);

  return null;
}

const styles = StyleSheet.create({
  headerCloseButton: {
    width: 36,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: spacing.xs,
  },
});
