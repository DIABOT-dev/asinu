import { getRandomBytes, digestStringAsync, CryptoDigestAlgorithm } from "expo-crypto";
import { Directory, Paths } from "expo-file-system";
import { fetch } from "expo/fetch";
import * as SecureStore from "expo-secure-store";
import type { TimelineDiff, TimelineItemLike } from "@unomed/react-native-matrix-sdk";
import {
  consultationEncryptionSession,
  type EncryptedConsultationSession,
} from "./encrypted-consultation";

export type EncryptedText = {
  id: string;
  own: boolean;
  text: string | null;
  timestamp: number;
};

const recoveryContext = "asinu-matrix-storage-v1";
const ascii = (value: string) => Uint8Array.from(value, (character) => character.charCodeAt(0));
const secureOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
let activeNativeChat: Promise<void> | undefined;

function applyTimelineDiff(items: TimelineItemLike[], diff: TimelineDiff) {
  switch (diff.tag) {
    case "Append": items.push(...diff.inner.values); break;
    case "Clear": items.length = 0; break;
    case "PushFront": items.unshift(diff.inner.value); break;
    case "PushBack": items.push(diff.inner.value); break;
    case "PopFront": items.shift(); break;
    case "PopBack": items.pop(); break;
    case "Insert": items.splice(diff.inner.index, 0, diff.inner.value); break;
    case "Set": items[diff.inner.index] = diff.inner.value; break;
    case "Remove": items.splice(diff.inner.index, 1); break;
    case "Truncate": items.length = diff.inner.length; break;
    case "Reset": items.splice(0, items.length, ...diff.inner.values); break;
  }
}

export async function openNativeEncryptedChat({
  taskId, tenantId, session: initial, onMessages, signal,
}: {
  taskId: string;
  tenantId: string;
  session: EncryptedConsultationSession;
  onMessages: (items: EncryptedText[]) => void;
  signal: AbortSignal;
}) {
  while (activeNativeChat) {
    await activeNativeChat;
    if (signal.aborted) throw new Error("Encrypted consultation closed");
  }
  let release: () => void = () => {};
  activeNativeChat = new Promise<void>((resolve) => { release = resolve; });
  let stop: (() => Promise<void>) | undefined;
  let closed = false;
  let recoveryCode: string | undefined;
  const close = async () => {
    if (closed) return;
    closed = true;
    recoveryCode = undefined;
    try {
      await stop?.();
    } finally {
      activeNativeChat = undefined;
      release();
    }
  };
  const currentGrant = async () => {
    if (closed || signal.aborted) throw new Error("Encrypted consultation closed");
    const grant = await consultationEncryptionSession(taskId, tenantId);
    if (
      grant.mode !== "encrypted" || grant.room_id !== initial.room_id ||
      grant.peer_user_id !== initial.peer_user_id || grant.matrix.user_id !== initial.matrix.user_id ||
      grant.matrix.base_url !== initial.matrix.base_url
    ) {
      await close();
      throw new Error("Encrypted consultation access changed");
    }
    if (signal.aborted) throw new Error("Encrypted consultation closed");
    return grant;
  };
  try {
    const [matrixSdk, juicebox, grant] = await Promise.all([
      import("@unomed/react-native-matrix-sdk"),
      import("@phantom/react-native-juicebox-sdk"),
      currentGrant(),
    ]);
    const base = new URL(grant.matrix.base_url);
    if (base.protocol !== "https:") throw new Error("HTTPS is required");
    const self = grant.matrix.user_id;
    const namespace = await digestStringAsync(CryptoDigestAlgorithm.SHA256, `${base.origin}:${self}`);
    const deviceKey = `asinu.e2ee.device.${namespace}`;
    const databaseKey = `asinu.e2ee.store.${namespace}`;
    const storedDevice = await SecureStore.getItemAsync(deviceKey, secureOptions);
    let password = await SecureStore.getItemAsync(databaseKey, secureOptions);
    if (!password) {
      if (storedDevice) throw new Error("Encrypted device storage is unavailable");
      password = Array.from(getRandomBytes(32), (byte) => byte.toString(16).padStart(2, "0")).join("");
      await SecureStore.setItemAsync(databaseKey, password, secureOptions);
    }
    const login = await fetch(new URL("/_matrix/client/v3/login", base).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      redirect: "error",
      signal,
      body: JSON.stringify({
        type: "org.matrix.login.jwt",
        token: grant.matrix.login_token,
        ...(storedDevice && { device_id: storedDevice }),
        initial_device_display_name: "Asinu",
      }),
    });
    const identity = await login.json();
    if (!login.ok || identity.user_id !== self ||
      typeof identity.device_id !== "string" || typeof identity.access_token !== "string") {
      throw new Error("Encrypted consultation login failed");
    }
    await SecureStore.setItemAsync(deviceKey, identity.device_id, secureOptions);

    const directory = new Directory(Paths.document, "encrypted-consultations", namespace);
    directory.create({ intermediates: true, idempotent: true });
    const sqlitePath = decodeURIComponent(directory.uri.replace(/^file:\/\//, ""));
    const client = await new matrixSdk.ClientBuilder()
      .homeserverUrl(base.origin)
      .slidingSyncVersionBuilder(matrixSdk.SlidingSyncVersionBuilder.DiscoverNative)
      .autoEnableCrossSigning(true)
      .sqliteStore(new matrixSdk.SqliteStoreBuilder(sqlitePath, sqlitePath).passphrase(password))
      .roomKeyRecipientStrategy(matrixSdk.CollectStrategy.IdentityBasedStrategy)
      .build({ signal });
    await client.restoreSession({
      userId: self,
      deviceId: identity.device_id,
      accessToken: identity.access_token,
      homeserverUrl: base.origin,
      slidingSyncVersion: matrixSdk.SlidingSyncVersion.Native,
    }, { signal });
    const sync = await client.syncService().finish({ signal });
    stop = async () => {
      await sync.stop();
      await client.pause();
    };
    await sync.start({ signal });
    const room = await client.joinRoomById(grant.room_id, { signal });
    const peer = grant.peer_user_id;
    async function validateRoom(requirePeer: boolean) {
      if (room.membership() !== matrixSdk.Membership.Joined ||
        room.encryptionState() !== matrixSdk.EncryptionState.Encrypted) {
        throw new Error("Matrix room encryption is unavailable");
      }
      const iterator = await room.members({ signal });
      let peerJoined = false;
      for (let members = iterator.nextChunk(16); members?.length; members = iterator.nextChunk(16)) {
        for (const member of members) {
          const joined = member.membership.tag === matrixSdk.MembershipState_Tags.Join;
          if (!joined && member.membership.tag !== matrixSdk.MembershipState_Tags.Invite) continue;
          if (member.userId !== self && member.userId !== peer) throw new Error("Unexpected room member");
          peerJoined ||= joined && member.userId === peer;
        }
      }
      if (requirePeer && !peerJoined) throw new Error("The other participant has not joined");
    }
    for (let attempt = 0; attempt < 60 && room.encryptionState() === matrixSdk.EncryptionState.Unknown; attempt++) {
      if (signal.aborted) throw new Error("Encrypted consultation closed");
      await new Promise<void>((resolve) => setTimeout(resolve, 200));
    }
    await validateRoom(false);
    const timeline = await room.timeline({ signal });
    const items: TimelineItemLike[] = [];
    const listener = await timeline.addListener({
      onUpdate(diffs) {
        if (closed || signal.aborted) return;
        for (const diff of diffs) applyTimelineDiff(items, diff);
        onMessages(items.flatMap<EncryptedText>((item) => {
          const event = item.asEvent();
          if (!event || !event.isRemote || (event.sender !== self && event.sender !== peer) ||
            !matrixSdk.TimelineItemContent.MsgLike.instanceOf(event.content)) return [];
          const kind = event.content.inner.content.kind;
          const entry = { id: item.uniqueId().id, own: event.isOwn, timestamp: Number(event.timestamp) };
          if (matrixSdk.MsgLikeKind.UnableToDecrypt.instanceOf(kind)) return [{ ...entry, text: null }];
          const raw = event.lazyProvider.debugInfo().originalJson;
          if (!raw) return [];
          try {
            if (JSON.parse(raw).type !== "m.room.encrypted") return [];
          } catch {
            return [];
          }
          if (!matrixSdk.MsgLikeKind.Message.instanceOf(kind)) return [];
          const message = kind.inner.content.msgType;
          return matrixSdk.MessageType.Text.instanceOf(message)
            ? [{ ...entry, text: message.inner.content.body }]
            : [];
        }));
      },
    }, { signal });
    stop = async () => {
      listener.cancel();
      await sync.stop();
      await client.pause();
    };
    const encryption = client.encryption();
    await encryption.waitForE2eeInitializationTasks({ signal });
    const recoveryExists = await encryption.backupExistsOnServer({ signal });
    return {
      close,
      recoveryExists,
      verified: encryption.verificationState() === matrixSdk.VerificationState.Verified,
      async setup(pin: string) {
        if (!/^\d{6}$/.test(pin)) throw new Error("Invalid PIN");
        const { recovery } = await currentGrant();
        if (!recoveryCode) {
          if (recoveryExists) throw new Error("Recovery already exists");
          recoveryCode = await encryption.enableRecovery(false, undefined, { onUpdate: () => {} }, { signal });
        }
        const generated = recoveryCode;
        if (!generated) throw new Error("Recovery key is unavailable");
        const pinBytes = ascii(pin);
        const codeBytes = ascii(generated);
        try {
          await juicebox.default.register(recovery.config, recovery.tokens, pinBytes, codeBytes, ascii(recoveryContext), 10);
          return generated;
        } finally {
          pinBytes.fill(0);
          codeBytes.fill(0);
        }
      },
      async unlock(pin: string) {
        if (!/^\d{6}$/.test(pin)) throw new Error("Invalid PIN");
        const { recovery } = await currentGrant();
        const bytes = ascii(pin);
        try {
          const code = await juicebox.default.recover(recovery.config, recovery.tokens, bytes, ascii(recoveryContext));
          try {
            await encryption.recover(String.fromCharCode(...code), { signal });
          } finally {
            code.fill(0);
          }
        } catch (error) {
          if (error instanceof juicebox.RecoverError && error.reason === juicebox.RecoverErrorReason.InvalidPin) {
            return error.guessesRemaining ?? 0;
          }
          throw error;
        } finally {
          bytes.fill(0);
        }
      },
      async recover(code: string) {
        await currentGrant();
        await encryption.recover(code.trim(), { signal });
      },
      async send(text: string) {
        const current = await currentGrant();
        if (!current.can_send) throw new Error("The consultation is closed");
        await validateRoom(true);
        await room.sendRaw("m.room.message", JSON.stringify({ msgtype: "m.text", body: text }), { signal });
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
