import { useCallback, useEffect, useRef, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { Audio } from '../../lib/audio';
import { createAndroidCallSound } from '../../lib/android-call-audio';
import { setVoipCallUIActive } from '../../lib/voip';
import { CheckinCallAudio, isFamilyNoticePrompt, type CallAudioPrompt, type CallAudioState } from './checkin-call.audio';
import { checkinCallApi, type CheckinCallAttempt } from './checkin-call.api';
import { CheckinCallAutoplay } from './checkin-call.autoplay';
import { readNarratorPreference, type NarratorId } from './narrator-preference';

const autoplay = new CheckinCallAutoplay(AsyncStorage);

export const CALL_AUDIO_TRANSLATIONS: Record<string, string> = {
  user_prompt: 'audio.userPrompt',
  triage_location_prompt: 'audio.triageLocationPrompt',
  triage_symptom_prompt: 'audio.triageSymptomPrompt',
  triage_intensity_prompt: 'audio.triageIntensityPrompt',
  user_ok: 'audio.userOk',
  user_mild: 'audio.userMild',
  user_urgent: 'audio.userUrgent',
  user_retry: 'audio.userRetry',
  family_mild: 'audio.familyMild',
  family_urgent: 'audio.familyUrgent',
  family_unknown: 'audio.familyUnknown',
};

// Cache identity includes the backend voice revision, transcript and recipient.
function textHash(text: string) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(16);
}

export function useCheckinCallAudio(
  attempt: CheckinCallAttempt | null,
  language: 'vi' | 'en',
  translate: (key: string) => string,
  accountId?: string | number,
  enabled = true,
) {
  const [audio, setAudio] = useState<CallAudioState>({ phase: 'idle', prompt: null, fallback: false });
  const player = useRef<CheckinCallAudio | null>(null);
  const context = useRef({ attempt, language, translate, accountId });
  context.current = { attempt, language, translate, accountId };

  useEffect(() => {
    if (!enabled) return;
    // Coalesce repeated replay taps. They invalidate playback, not the same
    // pending synthesis/download (which would otherwise hit rate limits).
    const downloads = new Map<string, Promise<{ uri: string; audioVersion?: string; mimeType?: string }>>();
    const versions = new Map<string, Promise<{ version?: string; mimeType?: string }>>();
    const loaded = new Set<string>();
    const invalidations = new Map<string, Promise<void>>();
    let ownsNativeAudioSession = false;
    const currentVersion = async (locale: 'vi' | 'en', narrator: NarratorId) => {
      const key = `${locale}:${narrator}`;
      let pending = versions.get(key);
      if (!pending) {
        pending = checkinCallApi.audioConfig(locale, narrator)
          .then(result => ({
            version: typeof result.version === 'string' && result.version ? result.version : undefined,
            mimeType: result.mimeType,
          }))
          // Older backends still work, but their unversioned recordings are
          // downloaded afresh instead of trusting a potentially stale cache.
          .catch(() => ({}));
        versions.set(key, pending);
      }
      try { return await pending; } finally {
        if (versions.get(key) === pending) versions.delete(key);
      }
    };
    const identity = (prompt: CallAudioPrompt) => {
      const personalizedFamily = isFamilyNoticePrompt(prompt.key) && Boolean(prompt.attemptId);
      const personalizedUser = Boolean(prompt.personalizedUser && prompt.attemptId);
      const extension = ['audio/wav', 'audio/x-wav', 'audio/wave'].includes(prompt.mimeType?.split(';')[0] || '') ? 'wav' : 'mp3';
      const key = 'audio-v2-' + encodeURIComponent(prompt.audioVersion || 'unversioned') + '-' + prompt.language + '-' +
        (personalizedFamily || personalizedUser ? prompt.attemptId + '-' : '') +
        (personalizedUser ? (prompt.noticeVersion || '') + '-' : '') + prompt.key + '-' + textHash(prompt.text) + '-' + extension;
      const uri = (FileSystem.cacheDirectory || FileSystem.documentDirectory) + 'checkin-call-' + key + '.' + extension;
      return { key, uri, personalizedFamily, personalizedUser };
    };
    const owner = new CheckinCallAudio({
      claimAutoplay: (scope, key) => autoplay.claim(scope, key),
      load: async (prompt) => {
        // Revalidate on each playback, including replay in an already open call.
        const { accountId } = context.current;
        const narrator = await readNarratorPreference(accountId);
        if (context.current.accountId !== accountId) throw new Error('Account changed');
        const config = await currentVersion(prompt.language, narrator);
        prompt.audioVersion = config.version;
        prompt.mimeType = config.mimeType;
        const { key: localizedKey, uri, personalizedFamily, personalizedUser } = identity(prompt);
        await invalidations.get(localizedKey);
        if (prompt.audioVersion && loaded.has(localizedKey)) return uri;
        let download = downloads.get(localizedKey);
        if (!download) {
          download = (async () => {
            if (prompt.audioVersion) {
              const info = await FileSystem.getInfoAsync(uri);
              if (info.exists && !info.isDirectory && info.size > 0) {
                loaded.add(localizedKey);
                return { uri, audioVersion: prompt.audioVersion, mimeType: prompt.mimeType };
              }
            }
            const result = personalizedUser
              ? await checkinCallApi.userAudio(prompt.attemptId!, prompt.key, prompt.noticeVersion, prompt.language, narrator)
              : personalizedFamily
                ? await checkinCallApi.familyAudio(prompt.attemptId!, prompt.language, narrator)
                : CALL_AUDIO_TRANSLATIONS[prompt.key]
                  ? await checkinCallApi.audio(prompt.key, prompt.language, narrator)
                  : await checkinCallApi.conclusionAudio(prompt.text, prompt.language, narrator);
            // The voice can change between metadata and synthesis. Store under
            // the actual response version so the old version cannot be poisoned.
            const saved = identity({ ...prompt, audioVersion: result.audioVersion, mimeType: result.mimeType });
            await invalidations.get(saved.key);
            await FileSystem.writeAsStringAsync(saved.uri, result.base64, { encoding: 'base64' });
            if (result.audioVersion) loaded.add(saved.key);
            return { uri: saved.uri, audioVersion: result.audioVersion, mimeType: result.mimeType };
          })();
          downloads.set(localizedKey, download);
        }
        try {
          const result = await download;
          prompt.audioVersion = result.audioVersion;
          prompt.mimeType = result.mimeType;
          return result.uri;
        } finally {
          if (downloads.get(localizedKey) === download) downloads.delete(localizedKey);
        }
      },
      invalidate: async prompt => {
        const { key, uri } = identity(prompt);
        loaded.delete(key);
        const removing = FileSystem.deleteAsync(uri, { idempotent: true });
        invalidations.set(key, removing);
        try { await removing; } finally { invalidations.delete(key); }
      },
      prepare: async () => {
        const current = context.current.attempt;
        ownsNativeAudioSession = current ? await setVoipCallUIActive(current.id, true,
          current.episode_state === 'TRIAGE_USER' ? current.next_action_at : current.confirm_deadline) : false;
        // CallKit owns category/activation. Expo must not replace it with a
        // playback session or deactivate it when a short prompt finishes.
        if (!ownsNativeAudioSession) await Audio.setAudioModeAsync({ playsInSilentModeIOS: true, allowsRecordingIOS: false });
      },
      create: async uri => ownsNativeAudioSession && Platform.OS === 'android' && context.current.attempt
        ? createAndroidCallSound(context.current.attempt.id, uri)
        : (await Audio.Sound.createAsync({ uri }, { shouldPlay: false, keepAudioSessionActive: ownsNativeAudioSession })).sound,
      stopSpeech: async () => {},
      allowDeviceSpeech: () => false,
      speak: (_prompt, callbacks) => callbacks.onError(),
      onState: setAudio,
    });
    player.current = owner;
    return () => {
      player.current = null;
      owner.dispose();
    };
  }, [enabled]);

  const stopAudio = useCallback((clearPrompt = true) => player.current?.stop(clearPrompt) ?? Promise.resolve(), []);
  const buildPrompt = useCallback((key: string, text?: string): CallAudioPrompt => {
    const current = context.current;
    const userText = current.attempt?.target_role === 'USER' ? current.attempt.user_notice?.prompts[key] : null;
    const personalized = isFamilyNoticePrompt(key) ? current.attempt?.family_notice?.audio_text : userText;
    return {
      key,
      text: text || personalized || current.translate(CALL_AUDIO_TRANSLATIONS[key] || 'audio.userRetry'),
      language: current.language,
      attemptId: current.attempt?.id,
      personalizedUser: !!userText,
      noticeVersion: userText ? current.attempt?.user_notice?.version : undefined,
    };
  }, []);

  const showPrompt = useCallback((key: string, text?: string) =>
    player.current?.showPrompt(buildPrompt(key, text)) ?? Promise.resolve(), [buildPrompt]);
  const play = useCallback((key: string, text?: string, automatic = false) => {
    const current = context.current;
    const scope = current.accountId != null && current.attempt ? {
      accountId: String(current.accountId), episodeId: current.attempt.episode_id, attemptId: current.attempt.id,
    } : undefined;
    return player.current?.play(buildPrompt(key, text), { automatic, scope }) ?? Promise.resolve();
  }, [buildPrompt]);

  return { audio, play, stopAudio, showPrompt };
}
