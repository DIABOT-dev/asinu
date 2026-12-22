import { File } from 'expo-file-system';
import { apiClient } from '../../lib/apiClient';
import { tokenStore } from '../../lib/tokenStore';
import { clearAssistantConversation } from '../app-assistant/assistant-conversation.storage';
import { Profile } from './auth.store';

const AUTH_TIMEOUT_MS = 30000;

export type LoginPayload = {
  identifier: string; // Email or phone
  password: string;
};

export type RegisterPayload = {
  email: string;
  phone_number?: string;
  password: string;
  full_name?: string;
};

export type UpdateProfilePayload = {
  name?: string;
  phone?: string;
  address?: { province: string; ward: string; street: string; provinceCode?: string; wardCode?: string } | null;
  dateOfBirth?: string;
  heightCm?: number;
  weightKg?: number;
  bloodType?: string | null;
  chronicDiseases?: string[];
  ageRange?: string;
  gender?: string;
  goal?: string;
  bodyType?: string;
  language?: string;
};

export type LoginResponse = {
  ok: boolean;
  token?: string;
  user?: { id: number; email: string; full_name?: string | null; phone_number?: string | null };
  profile?: Profile;
};

export type VerifyResponse = {
  ok: boolean;
  token?: string;
  profile?: Profile;
};

export type ProfileResponse = {
  ok: boolean;
  profile: Profile;
};

export const authApi = {
  login(payload: LoginPayload) {
    return apiClient<LoginResponse>('/api/auth/email/login', {
      method: 'POST',
      body: payload,
      timeoutMs: AUTH_TIMEOUT_MS,
    });
  },
  register(payload: RegisterPayload) {
    return apiClient<LoginResponse>('/api/auth/email/register', {
      method: 'POST',
      body: payload,
      timeoutMs: AUTH_TIMEOUT_MS,
    });
  },
  verify() {
    return apiClient<VerifyResponse>('/api/auth/verify', {
      method: 'POST',
      body: {},
      timeoutMs: AUTH_TIMEOUT_MS,
    });
  },
  fetchBasicProfile() {
    // Dùng khi bootstrap — 1 query nhẹ, không load care circle / health data
    return apiClient<ProfileResponse>('/api/mobile/profile/basic').then(res => res.profile);
  },
  fetchProfile() {
    // Dùng khi user mở màn Profile — load đầy đủ
    return apiClient<ProfileResponse>('/api/mobile/profile').then(res => res.profile);
  },
  updateProfile(payload: UpdateProfilePayload) {
    return apiClient<ProfileResponse>('/api/mobile/profile', { method: 'PUT', body: payload }).then(res => res.profile);
  },
  updateNationalIdentifier(nationalIdentifier: string | null) {
    return apiClient<{ ok: boolean; nationalIdentifierLast4: string | null }>('/api/mobile/profile/national-identifier', {
      method: 'PUT',
      body: { nationalIdentifier },
    });
  },
  uploadAvatar(uri: string) {
    const formData = new FormData();
    formData.append('avatar', new File(uri));
    return apiClient<ProfileResponse>('/api/mobile/profile/avatar', {
      method: 'POST',
      body: formData,
      timeoutMs: 30000,
    }).then(res => res.profile);
  },
  updatePushToken(
    pushToken: string | null,
    fcmToken: string | null = null,
    voipToken: string | null = null,
    voipEnvironment: 'sandbox' | 'production' | null = null,
    clearVoipToken = false,
    clearRegularPushTokens = false,
  ) {
    return apiClient<{ ok: boolean; message: string }>('/api/mobile/profile/push-token', { 
      method: 'POST', 
      body: {
        push_token: pushToken,
        fcm_token: fcmToken,
        voip_token: voipToken,
        voip_environment: voipEnvironment,
        clear_voip_token: clearVoipToken,
        clear_push_tokens: clearRegularPushTokens,
      }
    });
  },
  logout() {
    return apiClient<{ ok: boolean; message: string }>('/api/mobile/auth/logout', { method: 'POST' });
  },
  async deleteAccount(owner?: string) {
    const result = await apiClient<{ ok: boolean; message: string }>('/api/mobile/profile', { method: 'DELETE' });
    if (result.ok && owner) await clearAssistantConversation(owner).catch(() => {});
    return result;
  },
  async changePassword(currentPassword: string, newPassword: string) {
    const finishRotation = tokenStore.beginTokenRotation();
    try {
      const result = await apiClient<{ ok: boolean; token?: string; message?: string; error?: string }>('/api/mobile/auth/change-password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      if (result.token) await tokenStore.setToken(result.token);
      return result;
    } finally {
      finishRotation();
    }
  }
};
