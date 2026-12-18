import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import { Image, Modal, Pressable, StyleSheet, View } from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScaledText as Text } from "../../components/ScaledText";
import { useConsultationMediaDownload } from "./useConsultationMediaDownload";

const maxScale = 4;
const background = "#101a19";
const foreground = "#eaf6f2";

function boundOffset(offset: number, frame: number, image: number, scale: number) {
  "worklet";
  const limit = Math.max(0, (image * scale - frame) / 2);
  return Math.max(-limit, Math.min(limit, offset));
}

export function ConsultationPhotoViewer({ uri, label, mimeType, resolveDownloadUrl, onClose, onRetry }: {
  uri: string;
  label: string;
  mimeType: string;
  resolveDownloadUrl: () => Promise<string>;
  onClose: () => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation("home");
  const insets = useSafeAreaInsets();
  const { status: downloadStatus, download } = useConsultationMediaDownload();
  const downloading = downloadStatus === "downloading";
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [source, setSource] = useState<{ width: number; height: number } | null>(null);
  const [rotation, setRotation] = useState(0);
  const [failed, setFailed] = useState(false);
  const scale = useSharedValue(1);
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const pinchScale = useSharedValue(1);
  const anchorX = useSharedValue(0);
  const anchorY = useSharedValue(0);
  const { width, height } = viewport;
  const sideways = rotation % 180 !== 0;
  // Fit and constrain panning on screen axes, then size the image before rotation.
  const sourceWidth = sideways ? source?.height : source?.width;
  const sourceHeight = sideways ? source?.width : source?.height;
  const fit = sourceWidth && sourceHeight ? Math.min(width / sourceWidth, height / sourceHeight) : 0;
  const imageWidth = sourceWidth && fit ? sourceWidth * fit : width;
  const imageHeight = sourceHeight && fit ? sourceHeight * fit : height;

  useEffect(() => {
    scale.value = 1;
    offsetX.value = 0;
    offsetY.value = 0;
  }, [width, height, rotation, scale, offsetX, offsetY]);

  const zoom = (value: number) => {
    "worklet";
    const next = Math.max(1, Math.min(maxScale, value));
    scale.value = withTiming(next);
    offsetX.value = withTiming(boundOffset(offsetX.value, width, imageWidth, next));
    offsetY.value = withTiming(boundOffset(offsetY.value, height, imageHeight, next));
  };

  const pinch = Gesture.Pinch().onStart(({ focalX, focalY }) => {
    pinchScale.value = scale.value;
    anchorX.value = (focalX - width / 2 - offsetX.value) / scale.value;
    anchorY.value = (focalY - height / 2 - offsetY.value) / scale.value;
  }).onUpdate(({ scale: multiplier, focalX, focalY }) => {
    const next = Math.max(1, Math.min(maxScale, pinchScale.value * multiplier));
    scale.value = next;
    offsetX.value = boundOffset(focalX - width / 2 - anchorX.value * next, width, imageWidth, next);
    offsetY.value = boundOffset(focalY - height / 2 - anchorY.value * next, height, imageHeight, next);
  });
  const pan = Gesture.Pan().maxPointers(1).onChange(({ changeX, changeY, numberOfPointers }) => {
    if (numberOfPointers !== 1 || scale.value <= 1) return;
    offsetX.value = boundOffset(offsetX.value + changeX, width, imageWidth, scale.value);
    offsetY.value = boundOffset(offsetY.value + changeY, height, imageHeight, scale.value);
  });
  const doubleTap = Gesture.Tap().numberOfTaps(2).onEnd((_event, succeeded) => {
    if (succeeded) zoom(scale.value > 1 ? 1 : 2);
  });
  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.value }, { translateY: offsetY.value }, { scale: scale.value }],
  }));

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={onClose}>
      <GestureHandlerRootView style={[styles.viewer, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.toolbar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("consultationMediaDownload.action")}
            accessibilityState={{ busy: downloading, disabled: downloading }}
            disabled={downloading}
            onPress={() => void download(mimeType, resolveDownloadUrl)}
            style={styles.control}
          >
            {downloading ? <LoadingIndicator color={foreground} labelStyle={{ color: foreground }} /> : (
              <Ionicons accessible={false} name="download-outline" color={foreground} size={22} />
            )}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t("common:close")} onPress={onClose} style={styles.control}>
            <Ionicons name="close" color={foreground} size={24} />
          </Pressable>
        </View>
        {downloadStatus !== "idle" && (
          <Text accessibilityLiveRegion="polite" style={[styles.statusText, styles.downloadStatus]}>
            {t(`consultationMediaDownload.${downloadStatus}`)}
          </Text>
        )}
        <View style={styles.stage} onLayout={({ nativeEvent: { layout } }) => {
          setViewport({ width: layout.width, height: layout.height });
        }}>
          {failed ? (
            <View style={styles.status}>
              <Text accessibilityRole="alert" style={styles.statusText}>{t("doctorConsultationImageLoadError")}</Text>
              <Pressable accessibilityRole="button" onPress={onRetry} style={styles.control}>
                <Text style={styles.statusText}>{t("common:retry")}</Text>
              </Pressable>
            </View>
          ) : width > 0 && height > 0 && (
            <GestureDetector gesture={Gesture.Simultaneous(pinch, pan, doubleTap)}>
              <View style={styles.imageArea} collapsable={false}>
                {!source && <LoadingIndicator color={foreground} labelStyle={{ color: foreground }} />}
                <Animated.View style={[styles.imagePosition, imageStyle, {
                  width: sideways ? imageHeight : imageWidth,
                  height: sideways ? imageWidth : imageHeight,
                }]}>
                  <Image
                    accessibilityLabel={label}
                    resizeMode="contain"
                    source={{ uri }}
                    style={[styles.image, { transform: [{ rotate: `${rotation}deg` }] }]}
                    onLoad={({ nativeEvent }) => setSource(nativeEvent.source)}
                    onError={() => setFailed(true)}
                  />
                </Animated.View>
              </View>
            </GestureDetector>
          )}
        </View>
        <View style={[styles.toolbar, styles.zoomToolbar]}>
          {source && !failed && (
            <>
              <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationZoomOut")}
                onPress={() => zoom(scale.value / 1.5)} style={styles.control}>
                <Ionicons name="remove" color={foreground} size={22} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationZoomIn")}
                onPress={() => zoom(scale.value * 1.5)} style={styles.control}>
                <Ionicons name="add" color={foreground} size={22} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationRotatePhoto")}
                onPress={() => setRotation((angle) => (angle + 90) % 360)} style={[styles.control, styles.rotate]}>
                <Ionicons accessible={false} name="refresh-outline" color={foreground} size={21} />
                <Text style={styles.statusText}>90°</Text>
              </Pressable>
            </>
          )}
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  viewer: { flex: 1, backgroundColor: background },
  toolbar: { minHeight: 52, flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 8, paddingHorizontal: 16 },
  zoomToolbar: { paddingBottom: 8 },
  rotate: { flexDirection: "row", gap: 4 },
  control: { minWidth: 44, minHeight: 44, paddingHorizontal: 12, alignItems: "center", justifyContent: "center", borderRadius: 22, backgroundColor: "#263531" },
  stage: { flex: 1, overflow: "hidden" },
  imageArea: { flex: 1, alignItems: "center", justifyContent: "center" },
  imagePosition: { position: "absolute" },
  image: { width: "100%", height: "100%" },
  status: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24 },
  statusText: { color: foreground, textAlign: "center" },
  downloadStatus: { paddingHorizontal: 16, paddingVertical: 8 },
});
