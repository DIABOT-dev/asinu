import { VideoTrack } from "@livekit/react-native";
import { useEffect, useRef, type ComponentProps } from "react";
import { Platform, StyleSheet } from "react-native";

export type CameraReference = NonNullable<ComponentProps<typeof VideoTrack>["trackRef"]>;

export function CallCamera({ camera, local = false }: { camera: CameraReference; local?: boolean }) {
  const element = useRef<HTMLVideoElement>(null);
  const track = camera.publication.videoTrack;
  useEffect(() => {
    const target = element.current;
    if (!target || !track) return;
    track.attach(target);
    return () => {
      track.detach(target);
    };
  }, [track]);
  if (Platform.OS === "web") {
    return (
      <video
        ref={element}
        autoPlay
        playsInline
        muted
        style={{ width: "100%", height: "100%", objectFit: "cover", transform: local ? "scaleX(-1)" : undefined }}
      />
    );
  }
  return (
    <VideoTrack
      trackRef={camera}
      style={StyleSheet.absoluteFill}
      objectFit="cover"
      mirror={local}
      zOrder={local ? 1 : 0}
    />
  );
}
