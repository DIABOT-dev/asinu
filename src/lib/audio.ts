import { runNativePermission } from './native-permissions';
import {
  AudioModule,
  RecordingPresets,
  createAudioPlayer,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync as setExpoAudioModeAsync,
} from 'expo-audio';
import { Platform } from 'react-native';

type LegacyAudioMode = {
  allowsRecordingIOS?: boolean;
  playsInSilentModeIOS?: boolean;
  staysActiveInBackground?: boolean;
};

type RecordingStatus = {
  metering?: number;
  durationMillis?: number;
  isFinished?: boolean;
  hasError?: boolean;
  error?: string | null;
  url?: string | null;
};

type RecordingStatusListener = (status: RecordingStatus) => void;

type PlaybackStatus = {
  didJustFinish: boolean;
  isLoaded: boolean;
  playing: boolean;
  error: string | null;
  positionMillis: number;
  durationMillis: number;
};

type RecordingOptions = Record<string, any>;

function normalizeRecordingOptions(options: RecordingOptions, metering = false) {
  const platformOptions = Platform.OS === 'ios'
    ? options.ios
    : Platform.OS === 'android'
      ? options.android
      : options.web;

  return {
    extension: options.extension,
    sampleRate: options.sampleRate,
    numberOfChannels: options.numberOfChannels,
    bitRate: options.bitRate,
    isMeteringEnabled: metering || options.isMeteringEnabled || false,
    ...(options.directory ? { directory: options.directory } : {}),
    ...(platformOptions ?? {}),
  };
}

class LegacyRecording {
  private readonly nativeRecorder: any;
  private readonly statusSubscription?: { remove: () => void };
  private readonly statusTimer?: ReturnType<typeof setInterval>;
  private recordingUri: string | null = null;
  private stopPromise?: Promise<void>;

  constructor(options: RecordingOptions, listener?: RecordingStatusListener) {
    const Recorder = (AudioModule as any).AudioRecorder ?? (AudioModule as any).AudioRecorderWeb;
    this.nativeRecorder = new Recorder(normalizeRecordingOptions(options, Boolean(listener)));
    if (listener) {
      this.statusSubscription = this.nativeRecorder.addListener('recordingStatusUpdate', listener);
      this.statusTimer = setInterval(() => {
        try {
          listener(this.nativeRecorder.getStatus());
        } catch {
          // The native recorder can be released while a status tick is queued.
        }
      }, 100);
    }
  }

  async startAsync() {
    await this.nativeRecorder.prepareToRecordAsync();
    this.nativeRecorder.record();
    // Native record() may return without throwing when the audio session
    // cannot start. Do not present an idle recorder as a live microphone.
    if (this.nativeRecorder.isRecording === false) {
      throw new Error('RECORDING_NOT_STARTED');
    }
  }

  stopAndUnloadAsync() {
    if (!this.stopPromise) {
      this.stopPromise = (async () => {
        try {
          await this.nativeRecorder.stop();
          // SharedObject properties are no longer readable after remove().
          // Keep the finalized file URL for the caller's subsequent upload.
          this.recordingUri = this.nativeRecorder.uri ?? this.recordingUri;
        } finally {
          if (this.statusTimer) clearInterval(this.statusTimer);
          this.statusSubscription?.remove();
          this.nativeRecorder.clearTimeouts?.();
          this.nativeRecorder.remove?.();
        }
      })();
    }
    return this.stopPromise;
  }

  getURI() {
    return this.stopPromise ? this.recordingUri : this.nativeRecorder.uri ?? null;
  }

  getStatus(): RecordingStatus {
    return this.nativeRecorder.getStatus();
  }
}

class LegacySound {
  private readonly player: any;
  private playbackSubscription?: { remove: () => void };

  constructor(source: any, keepAudioSessionActive = false) {
    this.player = createAudioPlayer(source, { keepAudioSessionActive });
  }

  async pauseAsync() {
    this.player.pause();
  }

  async unloadAsync() {
    this.playbackSubscription?.remove();
    this.playbackSubscription = undefined;
    this.player.remove();
  }

  setOnPlaybackStatusUpdate(listener: (status: PlaybackStatus) => void) {
    this.playbackSubscription?.remove();
    this.playbackSubscription = this.player.addListener('playbackStatusUpdate', (status: any) => {
      listener({
        didJustFinish: Boolean(status.didJustFinish),
        isLoaded: Boolean(status.isLoaded),
        playing: Boolean(status.playing),
        error: typeof status.error === 'string' ? status.error : null,
        positionMillis: (Number.isFinite(status.currentTime) ? status.currentTime : 0) * 1000,
        durationMillis: (Number.isFinite(status.duration) ? status.duration : 0) * 1000,
      });
    });
  }

  play() {
    this.player.play();
  }

  async setRateAsync(rate: number) {
    this.player.setPlaybackRate(rate);
  }
}

export const Audio = {
  RecordingOptionsPresets: {
    HIGH_QUALITY: RecordingPresets.HIGH_QUALITY,
  },
  Recording: {
    async createAsync(
      options: RecordingOptions,
      listener?: RecordingStatusListener,
      _progressUpdateInterval?: number,
    ) {
      const recording = new LegacyRecording(options, listener);
      try {
        await recording.startAsync();
      } catch (error) {
        await recording.stopAndUnloadAsync().catch(() => {});
        throw error;
      }
      return { recording };
    },
  },
  Sound: {
    async createAsync(source: any, initialStatus?: { shouldPlay?: boolean; keepAudioSessionActive?: boolean }) {
      const sound = new LegacySound(source, initialStatus?.keepAudioSessionActive);
      if (initialStatus?.shouldPlay) sound.play();
      return { sound, status: { isLoaded: true } };
    },
  },
  requestPermissionsAsync: (canRun?: () => boolean) => runNativePermission(requestRecordingPermissionsAsync, { key: 'microphone', canRun }),
  getPermissionsAsync: getRecordingPermissionsAsync,
  setAudioModeAsync: async (mode: LegacyAudioMode) => {
    const mapped: Record<string, boolean> = {};
    if (mode.allowsRecordingIOS !== undefined) mapped.allowsRecording = mode.allowsRecordingIOS;
    if (mode.playsInSilentModeIOS !== undefined) mapped.playsInSilentMode = mode.playsInSilentModeIOS;
    if (mode.staysActiveInBackground !== undefined) mapped.shouldPlayInBackground = mode.staysActiveInBackground;
    await setExpoAudioModeAsync(mapped);
  },
};
