import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

type SpeechModule = typeof import('expo-speech-recognition').ExpoSpeechRecognitionModule;
export type LiveDictation = { start(): void; stop(): void; cancel(): void };

/** Older development clients keep the existing recording/upload path until rebuilt. */
export function getLiveDictationModule(): SpeechModule | null {
  if (Platform.OS === 'web') {return null;}
  try {
    const module = requireOptionalNativeModule<SpeechModule>('ExpoSpeechRecognition');
    return module?.isRecognitionAvailable() ? module : null;
  } catch {
    return null;
  }
}

/** One short utterance. Interim hypotheses replace each other, never append. */
export function createLiveDictation(module: SpeechModule, options: {
  language: string;
  onInterim(text: string): void;
  recording?: { maxSeconds: number; onStart(timestamp: number): void; onDiscard(uri: string): void };
  onDone(result: { text: string; error?: string; audio?: { uri: string; seconds: number } }): void;
}): LiveDictation {
  const recording = options.recording;
  let settled = false;
  let stopping = false;
  let latest = '';
  let committed = '';
  let audioStart = 0;
  let recordedUri: string | null = null;
  let audio: { uri: string; seconds: number } | undefined;
  let terminalError: string | undefined;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;
  let limitTimer: ReturnType<typeof setTimeout> | undefined;
  const subscriptions: { remove(): void }[] = [];
  const clean = () => {
    subscriptions.splice(0).forEach(subscription => subscription.remove());
    clearTimeout(stopTimer);
    clearTimeout(limitTimer);
  };
  const finish = (error = terminalError) => {
    if (settled) {return;}
    settled = true;
    clean();
    if (!audio && recordedUri) recording?.onDiscard(recordedUri);
    options.onDone({ text: latest, ...(error ? { error } : {}), ...(audio ? { audio } : {}) });
  };
  const waitForEnd = () => {
    if (stopTimer || settled) {return;}
    stopTimer = setTimeout(() => {
      try { module.abort(); } catch {}
      finish();
    }, 2500);
  };
  const stop = () => {
    if (settled || stopping) {return;}
    stopping = true;
    // Some recognizers never emit a final event after Stop. Preserve the latest
    // visible hypothesis instead of leaving the input locked indefinitely.
    waitForEnd();
    try { module.stop(); } catch { finish('audio-capture'); }
  };
  return {
    start() {
      if (settled || subscriptions.length) {return;}
      subscriptions.push(
        module.addListener('result', event => {
          if (settled) {return;}
          const text = event.results[0]?.transcript?.trim();
          if (text) {
            const combined = committed && !text.startsWith(committed) ? `${committed} ${text}` : text;
            if (latest !== combined) {
              latest = combined;
              options.onInterim(combined);
            }
            if (recording && event.isFinal) committed = combined;
          }
          if (event.isFinal && !recording) {waitForEnd();}
        }),
        module.addListener('error', event => { terminalError = event.error; waitForEnd(); }),
        module.addListener('nomatch', waitForEnd),
        module.addListener('end', () => finish()),
      );
      if (recording) {
        subscriptions.push(
          module.addListener('audiostart', event => {
            audioStart = event.timestamp;
            recordedUri = event.uri;
            clearTimeout(limitTimer);
            limitTimer = setTimeout(stop, recording.maxSeconds * 1000);
            recording.onStart(event.timestamp);
          }),
          module.addListener('audioend', event => {
            if (event.uri && audioStart) {
              audio = { uri: event.uri, seconds: Math.max(0, (event.timestamp - audioStart) / 1000) };
            }
          }),
        );
      }
      limitTimer = setTimeout(stop, recording ? 10000 : 60000);
      try {
        module.start({
          lang: options.language.startsWith('en') ? 'en-US' : 'vi-VN',
          interimResults: true,
          continuous: Boolean(recording),
          maxAlternatives: 1,
          recordingOptions: recording ? {
            persist: true,
            outputSampleRate: 16000,
            outputEncoding: 'pcmFormatInt16',
          } : { persist: false },
        });
      } catch { finish('audio-capture'); }
    },
    stop,
    cancel() {
      if (settled) {return;}
      settled = true;
      clean();
      try { module.abort(); } catch {}
      if (recordedUri) recording?.onDiscard(recordedUri);
    },
  };
}
