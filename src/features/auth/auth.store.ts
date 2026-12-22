import { clearIvrVoiceQueue } from '../doctor-ivr/ivr-voice-queue';
import { create } from 'zustand';
import { localCache } from '../../lib/localCache';
import { tokenStore } from '../../lib/tokenStore';
import { useNotificationStore } from '../../stores/notification.store';
import { useCarePulseStore } from '../care-pulse/store/carePulse.store';
import { useLogsStore } from '../logs/logs.store';
import { useMissionsStore } from '../missions/missions.store';
import { useProfileStore } from '../profile/profile.store';
import { useTreeStore } from '../tree/tree.store';
import { useWellnessStore } from '../wellness/store/wellness.store';
import { AppLanguage, useLanguageStore } from '../../stores/language.store';
import { apiClient } from '../../lib/apiClient';
import { authApi, LoginPayload, UpdateProfilePayload } from './auth.api';
import { authService, SocialProvider, SocialAuthCancelledError } from './auth.service';

export type Profile = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  nationalIdentifierLast4?: string | null;
  address?: { province: string; ward: string; street: string; provinceCode?: string; wardCode?: string } | null;
  // Kept locally so flows that need provider-specific UX can distinguish
  // Apple from password and other social sign-ins after profile hydration.
  authProvider?: 'email' | 'phone' | SocialProvider;
  relationship?: string;
  avatarUrl?: string;
  // Health profile fields
  dateOfBirth?: string | null;
  age?: number | null;
  checkinAddressing?: { honorific: string; Honorific: string; CallName?: string };
  heightCm?: number | null;
  weightKg?: number | null;
  bloodType?: string | null;
  chronicDiseases?: string[];
  // Onboarding fields
  onboardingCompleted?: boolean;
  ageRange?: string;
  gender?: string;
  goal?: string;
  bodyType?: string;
  // Care circle
  careCircle?: Array<{
    id: string;
    guardianId: string;
    name: string;
    phone?: string;
    email?: string;
    status: string;
  }>;
  languagePreference?: string;
  consentVersion?: string;
  hasPassword?: boolean;
};

type AuthState = {
  profile: Profile | null;
  token: string | null;
  loading: boolean;
  error?: string;
  hydrated: boolean;
  setHydrated: (value: boolean) => void;
  bootstrap: () => Promise<void>;
  login: (payload: LoginPayload) => Promise<void>;
  loginWithPhone: (phone: string) => Promise<void>;
  loginWithSocial: (provider: SocialProvider) => Promise<void>;
  updateProfile: (payload: UpdateProfilePayload) => Promise<void>;
  deleteAccount: () => Promise<void>;
  logout: () => Promise<void>;
};

let bootstrapInFlight: Promise<void> | null = null;

export const useAuthStore = create<AuthState>()((set, get) => ({
      profile: null,
      token: null,
      loading: false,
      hydrated: false,
      setHydrated: (value: boolean) => set({ hydrated: value }),

      async bootstrap() {
        if (bootstrapInFlight) return bootstrapInFlight;

        const task = (async () => {
          set({ loading: true, error: undefined });

          try {
            // Remove sensitive values written in plaintext by older versions.
            await localCache.clearLegacyPlaintextCache();

            // Restore the token only from OS-protected storage.
            const savedToken = await tokenStore.loadToken();

            if (!savedToken) {
              useNotificationStore.getState().reset();
              // No token found, user is logged out
              set({ loading: false, profile: null, token: null, hydrated: true });
              return;
            }

            // Token exists, restore it
            set({ token: savedToken });

            // Fetch lightweight profile for bootstrap (1 query, no care circle / health data)
            try {
              const profile = await authApi.fetchBasicProfile();
              if (profile?.id !== get().profile?.id) useNotificationStore.getState().reset();
              if (profile?.languagePreference) {
                useLanguageStore.getState().applyLanguage(profile.languagePreference as AppLanguage);
              }
              if (profile?.id) localCache.setUserId(profile.id);
              // The API profile intentionally does not expose the auth provider.
              // Preserve it from the persisted session for provider-specific flows.
              const authProvider = get().profile?.authProvider;
              set({
                profile: profile ? { ...profile, authProvider } : profile,
                loading: false,
                hydrated: true,
              });
            } catch (err) {
              // If profile fetch fails but we have token, keep the token but clear profile
              set({ profile: null, loading: false, hydrated: true });
            }
          } catch (error) {
            // Storage may be unavailable during a locked CallKit launch.
            // Keep auth unresolved so protected routes cannot redirect to login.
            set({ loading: false, error: (error as Error).message, hydrated: false });
          }
        })();

        bootstrapInFlight = task;
        try {
          await task;
        } finally {
          if (bootstrapInFlight === task) bootstrapInFlight = null;
        }
      },

      async login(payload) {
        set({ loading: true, error: undefined });

        // Always use real API - no dev mode, no bypass

        try {
          const response = await authApi.login(payload);

          const token = response.token || null;

          if (token) {
            await tokenStore.setToken(token);
            useNotificationStore.getState().reset();
          }

          // Fetch lightweight profile after login — full profile loaded lazily on Profile screen
          let profile: Profile | null = null;
          try {
            profile = await authApi.fetchBasicProfile();
            if (profile?.languagePreference) {
              useLanguageStore.getState().applyLanguage(profile.languagePreference as AppLanguage);
            }
          } catch (err) {
            // Fallback: build minimal profile from login response
            if (response.user) {
              profile = {
                id: String(response.user.id),
                name: response.user.full_name || response.user.email?.split('@')[0] || `User ${response.user.id}`,
                email: response.user.email,
                phone: response.user.phone_number ?? undefined
              };
            }
          }

          if (profile) profile = { ...profile, authProvider: 'email' };
          if (profile?.id) localCache.setUserId(profile.id);
          set({ profile, token, loading: false });
        } catch (error) {

          set({ loading: false, error: (error as Error).message });
          throw error;
        }
      },

      async loginWithPhone(phone) {
        set({ loading: true, error: undefined });
        try {
          const response = await authService.submitPhoneAuth({ phone });
          const token = response.token || null;
          if (token) {
            await tokenStore.setToken(token);
            useNotificationStore.getState().reset();
          }

          let profile: Profile | null = null;
          try {
            profile = await authApi.fetchBasicProfile();
            if (profile?.languagePreference) {
              useLanguageStore.getState().applyLanguage(profile.languagePreference as AppLanguage);
            }
          } catch (err) {
            profile = response.profile || null;
          }

          if (profile) profile = { ...profile, authProvider: 'phone' };
          if (profile?.id) localCache.setUserId(profile.id);
          set({ profile, token, loading: false });
        } catch (error) {

          set({ loading: false, error: (error as Error).message });
          throw error;
        }
      },

      async loginWithSocial(provider) {
        set({ loading: true, error: undefined });
        try {
          // token and rawProfile are empty placeholders — submitSocialAuth
          // internally calls authenticateWithProvider() which performs the real
          // OAuth flow and obtains the actual token/profile from the provider.
          const response = await authService.submitSocialAuth({
            provider,
            token: '',
            rawProfile: {}
          });
          const token = response.token || null;
          if (token) {
            await tokenStore.setToken(token);
            useNotificationStore.getState().reset();
          }

          let profile: Profile | null = null;
          try {
            profile = await authApi.fetchBasicProfile();
            if (profile?.languagePreference) {
              useLanguageStore.getState().applyLanguage(profile.languagePreference as AppLanguage);
            }
          } catch (err) {
            profile = response.profile || null;
          }

          if (profile) profile = { ...profile, authProvider: provider };
          if (profile?.id) localCache.setUserId(profile.id);
          set({ profile, token, loading: false });
        } catch (error) {
          set({ loading: false, error: error instanceof SocialAuthCancelledError ? undefined : (error as Error).message });
          throw error;
        }
      },

      async deleteAccount() {
        set({ loading: true, error: undefined });
        try {
          await authApi.deleteAccount(get().profile?.id);
          useNotificationStore.getState().reset();
          await clearIvrVoiceQueue().catch(() => {});
          await tokenStore.clearToken();
          useNotificationStore.getState().reset();
          localCache.setUserId(null);
          useMissionsStore.getState().reset();
          useTreeStore.getState().reset();
          useLogsStore.getState().reset();
          useProfileStore.getState().reset();
          useWellnessStore.getState().reset();
          useCarePulseStore.getState().reset();
          await localCache.clearLegacyPlaintextCache();
          set({ profile: null, token: null, loading: false });
          await clearIvrVoiceQueue().catch(() => {});
        } catch (error) {
          set({ loading: false, error: (error as Error).message });
          throw error;
        }
      },

      async updateProfile(payload) {
        set({ loading: true, error: undefined });
        try {
          const updatedProfile = await authApi.updateProfile(payload);
          const authProvider = get().profile?.authProvider;
          set({
            profile: updatedProfile ? { ...updatedProfile, authProvider } : updatedProfile,
            loading: false,
          });
        } catch (error) {
          set({ loading: false, error: (error as Error).message });
          throw error;
        }
      },

      async logout() {
        useNotificationStore.getState().reset();
        try {
          await authApi.logout();
        } catch (error) {
          // Logout API failed (network error) — try clearing push token separately
          try {
            await apiClient('/api/mobile/profile/push-token', { method: 'DELETE' });
          } catch {}
        }
        await clearIvrVoiceQueue().catch(() => {});
          await tokenStore.clearToken();
        localCache.setUserId(null);

        // Reset all user-scoped stores
        useNotificationStore.getState().reset();
        useMissionsStore.getState().reset();
        useTreeStore.getState().reset();
        useLogsStore.getState().reset();
        useProfileStore.getState().reset();
        useWellnessStore.getState().reset();
        useCarePulseStore.getState().reset();

        // Remove any legacy plaintext sensitive data. Consent is not included.
        await localCache.clearLegacyPlaintextCache();

        set({ profile: null, token: null });
        await clearIvrVoiceQueue().catch(() => {});
      }
    }));
