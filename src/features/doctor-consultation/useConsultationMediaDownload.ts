import { randomUUID } from "expo-crypto";
import { File, Paths } from "expo-file-system";
import { requireOptionalNativeModule } from "expo-modules-core";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { runNativePermission } from "../../lib/native-permissions";
import { tokenStore } from "../../lib/tokenStore";

const extensions: Readonly<Record<string, string | undefined>> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
};

type DownloadStatus = "idle" | "downloading" | "saved" | "started" | "permission" | "unavailable" | "failed";
type BrowserLink = { href: string; download: string; click(): void; remove(): void };

async function saveMedia(
  mimeType: string,
  resolveUrl: () => Promise<string>,
  signal: AbortSignal,
  isCurrent: () => boolean,
  fileName?: string,
): Promise<DownloadStatus> {
  const type = mimeType.split(";")[0].trim().toLowerCase();
  const extension = extensions[type];
  if (!extension) return "failed";
  const name = fileName ?? (type === "video/mp4" ? "asinu-video-tu-van" : "asinu-anh-tu-van");

  let media: typeof import("expo-media-library") | undefined;
  if (Platform.OS !== "web") {
    if (!requireOptionalNativeModule("ExpoMediaLibraryNext")) return "unavailable";
    const library = await import("expo-media-library");
    media = library;
    if (!isCurrent()) return "idle";
    // Expo writes new assets directly to MediaStore on Android 11 and later.
    if (Platform.OS === "ios" || Number(Platform.Version) < 30) {
      const permission = await runNativePermission(() => library.requestPermissionsAsync(true, []), {
        key: "consultation-save-media",
        canRun: isCurrent,
      });
      if (!isCurrent()) return "idle";
      if (!permission.granted) return "permission";
    }
  }

  const url = await resolveUrl();
  if (!isCurrent()) return "idle";
  const address = new URL(url);
  if (address.protocol !== "https:" || !address.hostname || address.username || address.password) {
    return "failed";
  }

  if (!media) {
    const response = await fetch(url, { signal, credentials: "omit" });
    if (!response.ok) return "failed";
    const blob = await response.blob();
    if (!isCurrent()) return "idle";
    if (!blob.size) return "failed";
    const { document } = globalThis as typeof globalThis & {
      document: {
        createElement(tag: "a"): BrowserLink;
        body: { appendChild(link: BrowserLink): void };
      };
    };
    const link = document.createElement("a");
    const href = URL.createObjectURL(blob);
    try {
      link.href = href;
      link.download = `${name}.${extension}`;
      document.body.appendChild(link);
      link.click();
    } finally {
      link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 30_000);
    }
    return "started";
  }

  const file = new File(Paths.cache, `${name}-${randomUUID()}.${extension}`);
  try {
    const downloaded = await File.downloadFileAsync(url, file, { signal });
    if (!isCurrent()) return "idle";
    if (!downloaded.size) return "failed";
    await media.Asset.create(downloaded.uri);
    return "saved";
  } finally {
    // Android can leave a partial file when a download fails or is cancelled.
    try { if (file.exists) file.delete(); } catch {}
  }
}

export function useConsultationMediaDownload(fileName?: string) {
  const [status, setStatus] = useState<DownloadStatus>("idle");
  const activeDownload = useRef<AbortController | null>(null);
  useEffect(() => () => {
    const active = activeDownload.current;
    activeDownload.current = null;
    active?.abort();
  }, []);

  const download = async (mimeType: string, resolveUrl: () => Promise<string>) => {
    if (activeDownload.current) return;
    const token = tokenStore.getToken();
    if (!token) {
      setStatus("failed");
      return;
    }
    const controller = new AbortController();
    activeDownload.current = controller;
    const isCurrent = () =>
      activeDownload.current === controller && !controller.signal.aborted && tokenStore.getToken() === token;
    const unsubscribe = tokenStore.subscribeSession(() => controller.abort());
    setStatus("downloading");

    let result: DownloadStatus;
    try {
      result = await saveMedia(mimeType, resolveUrl, controller.signal, isCurrent, fileName);
    } catch {
      result = "failed";
    } finally {
      unsubscribe();
    }
    if (activeDownload.current === controller) {
      setStatus(isCurrent() ? result : "idle");
      activeDownload.current = null;
    }
  };

  return { status, download };
}
