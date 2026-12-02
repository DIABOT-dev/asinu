import { Asset } from 'expo-asset';
import { Audio } from '../../lib/audio';
import { CheckinCallAudio, type CallAudioState } from './checkin-call.audio';
import type { NarratorId } from './narrator-preference';

const samples: Record<'vi' | 'en', Record<NarratorId, number>> = {
  vi: {
    'tuan-anh': require('../../../assets/sounds/narrator-preview/vi-tuan-anh.mp3'),
    'anh-khoi': require('../../../assets/sounds/narrator-preview/vi-anh-khoi.mp3'),
    'ngoc-lan': require('../../../assets/sounds/narrator-preview/vi-ngoc-lan.mp3'),
  },
  en: {
    'tuan-anh': require('../../../assets/sounds/narrator-preview/en-tuan-anh.mp3'),
    'anh-khoi': require('../../../assets/sounds/narrator-preview/en-anh-khoi.mp3'),
    'ngoc-lan': require('../../../assets/sounds/narrator-preview/en-ngoc-lan.mp3'),
  },
};

export function createNarratorPreview(onState: (state: CallAudioState) => void) {
  return new CheckinCallAudio({
    load: async ({ key, language }) => {
      const [asset] = await Asset.loadAsync(samples[language][key as NarratorId]);
      return asset.localUri || asset.uri;
    },
    prepare: () => Audio.setAudioModeAsync({ playsInSilentModeIOS: true, allowsRecordingIOS: false }),
    create: async (uri) => (await Audio.Sound.createAsync({ uri })).sound,
    stopSpeech: async () => {},
    allowDeviceSpeech: () => false,
    speak: (_prompt, callbacks) => callbacks.onError(),
    onState,
  });
}
