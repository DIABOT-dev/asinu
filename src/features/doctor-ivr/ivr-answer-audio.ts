import { Asset } from "expo-asset";

export const ivrPromptAudio = {
  vi: {
    instruction: require("../../../assets/sounds/ivr-confirmation/vi-instruction.mp3"),
    skipped: require("../../../assets/sounds/ivr-confirmation/vi-skipped.mp3"),
    confirmation: require("../../../assets/sounds/ivr-confirmation/vi-completed.mp3"),
  },
  en: {
    instruction: require("../../../assets/sounds/ivr-confirmation/en-instruction.mp3"),
    skipped: require("../../../assets/sounds/ivr-confirmation/en-skipped.mp3"),
    confirmation: require("../../../assets/sounds/ivr-confirmation/en-completed.mp3"),
  },
};

export const ivrPreviewAudio = {
  vi: {
    q1: require("../../../assets/sounds/ivr-confirmation/vi-preview-q1.mp3"),
    q2: require("../../../assets/sounds/ivr-confirmation/vi-preview-q2.mp3"),
    q3: require("../../../assets/sounds/ivr-confirmation/vi-preview-q3.mp3"),
    q_final: require("../../../assets/sounds/ivr-confirmation/vi-preview-q_final.mp3"),
    reply: require("../../../assets/sounds/ivr-confirmation/vi-preview-reply.mp3"),
  },
  en: {
    q1: require("../../../assets/sounds/ivr-confirmation/en-preview-q1.mp3"),
    q2: require("../../../assets/sounds/ivr-confirmation/en-preview-q2.mp3"),
    q3: require("../../../assets/sounds/ivr-confirmation/en-preview-q3.mp3"),
    q_final: require("../../../assets/sounds/ivr-confirmation/en-preview-q_final.mp3"),
    reply: require("../../../assets/sounds/ivr-confirmation/en-preview-reply.mp3"),
  },
};

export async function loadIvrAnswerAudio(source: number) {
  const asset = Asset.fromModule(source);
  await asset.downloadAsync();
  return asset.localUri || asset.uri;
}
