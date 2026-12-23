import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LoadingIndicator } from "@/components/LoadingIndicator";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { AppModal as Modal } from "../../components/AppModal";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ScaledText as Text } from "../../components/ScaledText";
import { darkColors, radius, spacing, typography } from "../../styles";
import { useConsultationMediaDownload } from "./useConsultationMediaDownload";

const maxScale = 4;
const foreground = darkColors.textPrimary;

function boundOffset(offset: number, frame: number, image: number, scale: number) {
  "worklet";
  const limit = Math.max(0, (image * scale - frame) / 2);
  return Math.max(-limit, Math.min(limit, offset));
}

type PhotoProps = {
  uri: string;
  label: string;
  mimeType: string;
  index: number;
  total: number;
  onNavigate: (direction: -1 | 1) => void;
  resolveDownloadUrl: () => Promise<string>;
  onClose: () => void;
  onRetry: () => void;
};

export function ConsultationPhotoViewer({ attempt, ...props }: PhotoProps & { attempt: number }) {
  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={props.onClose}>
      <PhotoSlide key={attempt} {...props} />
    </Modal>
  );
}

function PhotoSlide({ uri, label, mimeType, index, total, onNavigate, resolveDownloadUrl, onClose, onRetry }: PhotoProps) {
  const { t } = useTranslation("home");
  const insets = useSafeAreaInsets();
  const { status: downloadStatus, download } = useConsultationMediaDownload();
  const downloading = downloadStatus === "downloading";
  const hasPrevious = !downloading && index > 0;
  const hasNext = !downloading && index + 1 < total;
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [source, setSource] = useState<{ width: number; height: number } | null>(null);
  const [rotation, setRotation] = useState(0);
  const [failed, setFailed] = useState(false);
  const scale = useSharedValue(1);
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const pinchScale = useSharedValue(1);
  const swiping = useSharedValue(false);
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
    if (swiping.value) offsetX.value = 0;
    swiping.value = false;
    pinchScale.value = scale.value;
    anchorX.value = (focalX - width / 2 - offsetX.value) / scale.value;
    anchorY.value = (focalY - height / 2 - offsetY.value) / scale.value;
  }).onUpdate(({ scale: multiplier, focalX, focalY }) => {
    const next = Math.max(1, Math.min(maxScale, pinchScale.value * multiplier));
    scale.value = next;
    offsetX.value = boundOffset(focalX - width / 2 - anchorX.value * next, width, imageWidth, next);
    offsetY.value = boundOffset(focalY - height / 2 - anchorY.value * next, height, imageHeight, next);
  });
  const pan = Gesture.Pan().maxPointers(1)
    .onStart(() => {
      swiping.value = scale.value === 1 && (hasPrevious || hasNext);
    })
    .onChange(({ changeX, changeY, translationX, translationY, numberOfPointers }) => {
      if (numberOfPointers !== 1) return;
      if (swiping.value) {
        const allowed = translationX < 0 ? hasNext : hasPrevious;
        offsetX.value = allowed && Math.abs(translationX) > Math.abs(translationY) ? translationX * 0.6 : 0;
        return;
      }
      if (scale.value <= 1) return;
      offsetX.value = boundOffset(offsetX.value + changeX, width, imageWidth, scale.value);
      offsetY.value = boundOffset(offsetY.value + changeY, height, imageHeight, scale.value);
    })
    .onFinalize(({ translationX, translationY, velocityX }, succeeded) => {
      if (!swiping.value) return;
      swiping.value = false;
      offsetX.value = withTiming(0, { duration: 140 });
      const distance = Math.abs(translationX);
      if (!succeeded || scale.value !== 1 || distance <= Math.abs(translationY) * 1.25) return;
      if (distance < Math.min(90, width * 0.22) && (distance < 30 || Math.abs(velocityX) < 700)) return;
      if (translationX < 0 ? hasNext : hasPrevious) scheduleOnRN(onNavigate, translationX < 0 ? 1 : -1);
    });
  const doubleTap = Gesture.Tap().numberOfTaps(2).onEnd((_event, succeeded) => {
    if (succeeded) zoom(scale.value > 1 ? 1 : 2);
  });
  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.value }, { translateY: offsetY.value }, { scale: scale.value }],
  }));

  return (
      <GestureHandlerRootView style={[styles.viewer, {
        paddingTop: insets.top, paddingBottom: insets.bottom, paddingLeft: insets.left, paddingRight: insets.right,
      }]}>
        <View style={styles.toolbar}>
          {total > 1 && (
            <View style={styles.navigation}>
              <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationPreviousPhoto")}
                disabled={!hasPrevious} onPress={() => onNavigate(-1)} accessibilityState={{ disabled: !hasPrevious }}
                style={({ pressed }) => [styles.control, styles.iconButton, !hasPrevious && styles.disabled, pressed && styles.pressed]}>
                <Ionicons accessible={false} name="chevron-back" color={foreground} size={21} />
              </Pressable>
              <Text accessibilityLiveRegion="polite" numberOfLines={1} adjustsFontSizeToFit style={styles.position}
                accessibilityLabel={t("doctorConsultationPhotoPosition", { current: index + 1, total })}>
                {index + 1} / {total}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationNextPhoto")}
                disabled={!hasNext} onPress={() => onNavigate(1)} accessibilityState={{ disabled: !hasNext }}
                style={({ pressed }) => [styles.control, styles.iconButton, !hasNext && styles.disabled, pressed && styles.pressed]}>
                <Ionicons accessible={false} name="chevron-forward" color={foreground} size={21} />
              </Pressable>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("consultationMediaDownload.action")}
            accessibilityState={{ busy: downloading, disabled: downloading }}
            disabled={downloading}
            onPress={() => void download(mimeType, resolveDownloadUrl)}
            style={iconButtonStyle}
          >
            {downloading ? <LoadingIndicator color={foreground} labelStyle={{ display: "none" }} /> : (
              <Ionicons accessible={false} name="download-outline" color={foreground} size={22} />
            )}
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t("common:close")} onPress={onClose} style={iconButtonStyle}>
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
              <Pressable accessibilityRole="button" onPress={onRetry} style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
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
                onPress={() => zoom(scale.value / 1.5)} style={iconButtonStyle}>
                <Ionicons name="remove" color={foreground} size={22} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationZoomIn")}
                onPress={() => zoom(scale.value * 1.5)} style={iconButtonStyle}>
                <Ionicons name="add" color={foreground} size={22} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationRotatePhoto")}
                onPress={() => setRotation((angle) => (angle + 90) % 360)} style={({ pressed }) => [styles.control, styles.rotate, pressed && styles.pressed]}>
                <Ionicons accessible={false} name="refresh-outline" color={foreground} size={21} />
                <Text style={styles.statusText}>90°</Text>
              </Pressable>
            </>
          )}
        </View>
      </GestureHandlerRootView>
  );
}

const iconButtonStyle = ({ pressed }: { pressed: boolean }) => [
  styles.control, styles.iconButton, pressed && styles.pressed,
];

const styles = StyleSheet.create({
  viewer: { flex: 1, backgroundColor: darkColors.background },
  toolbar: {
    minHeight: 52, flexDirection: "row", justifyContent: "flex-end", alignItems: "center",
    gap: spacing.sm, paddingHorizontal: spacing.md,
  },
  navigation: { flex: 1, flexDirection: "row", alignItems: "center", gap: spacing.xs },
  position: {
    flexShrink: 1, minWidth: 52, textAlign: "center", color: foreground,
    fontSize: typography.size.sm, fontWeight: "600", fontVariant: ["tabular-nums"],
  },
  disabled: { opacity: 0.4 },
  zoomToolbar: { justifyContent: "center", paddingVertical: spacing.sm, gap: spacing.md },
  rotate: { flexDirection: "row", gap: spacing.xs },
  control: {
    minWidth: 44, minHeight: 44, paddingHorizontal: spacing.md, alignItems: "center",
    justifyContent: "center", borderRadius: radius.full, backgroundColor: darkColors.surfaceMuted,
  },
  iconButton: { width: 44, paddingHorizontal: 0 },
  pressed: { backgroundColor: darkColors.border },
  stage: { flex: 1, overflow: "hidden" },
  imageArea: { flex: 1, alignItems: "center", justifyContent: "center" },
  imagePosition: { position: "absolute" },
  image: { width: "100%", height: "100%" },
  status: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.md, paddingHorizontal: spacing.xl },
  statusText: { color: foreground, fontSize: typography.size.sm, textAlign: "center" },
  downloadStatus: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
});
