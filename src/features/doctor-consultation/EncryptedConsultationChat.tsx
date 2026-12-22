import { Ionicons } from "@expo/vector-icons";
import { Stack } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { ScaledText as Text } from "../../components/ScaledText";
import { ScaledTextInput as TextInput } from "../../components/ScaledTextInput";
import { ScreenBackButton } from "../../components/ScreenHeaderButton";
import { useGuardedRouter } from "../../hooks/useGuardedRouter";
import { useThemeColors } from "../../hooks/useThemeColors";
import type { EncryptedConsultationSession } from "./encrypted-consultation";
import type { EncryptedText, openNativeEncryptedChat } from "./native-encrypted-chat";

type Connection = Awaited<ReturnType<typeof openNativeEncryptedChat>>;
type Phase = "loading" | "setup" | "recover" | "open" | "error";
const copy = {
  vi: {
    pendingTitle: "Cuộc tư vấn",
    title: "Hội thoại mã hóa đầu cuối",
    loading: "Đang mở hội thoại…",
    unavailable: "Chưa mở được hội thoại. Vui lòng thử lại.",
    retry: "Thử lại",
    pin: "PIN 6 số",
    setup: "Tạo PIN khôi phục",
    recover: "Khôi phục bằng PIN",
    code: "Mã khôi phục",
    useCode: "Dùng mã khôi phục",
    saveCode: "Lưu mã này để khôi phục khi quên PIN.",
    confirm: "Tôi đã lưu mã",
    failed: "Thao tác chưa thành công. Vui lòng thử lại.",
    pinLeft: (count: number) => count > 0
      ? `PIN chưa đúng. Còn ${count} lượt thử.`
      : "Đã hết lượt nhập PIN. Hãy dùng mã khôi phục.",
    empty: "Chưa có tin nhắn.",
    locked: "Đang chờ khóa giải mã",
    send: "Gửi tin nhắn",
    draft: "Nhập tin nhắn",
    closed: "Ca tư vấn đã đóng. Bạn vẫn có thể xem lại tin nhắn.",
  },
  en: {
    pendingTitle: "Consultation",
    title: "End-to-end encrypted chat",
    loading: "Opening the conversation…",
    unavailable: "Unable to open the conversation. Please try again.",
    retry: "Try again",
    pin: "6-digit PIN",
    setup: "Create a recovery PIN",
    recover: "Restore with PIN",
    code: "Recovery code",
    useCode: "Use a recovery code",
    saveCode: "Save this code in case you forget your PIN.",
    confirm: "I saved the code",
    failed: "The action failed. Please try again.",
    pinLeft: (count: number) => count > 0
      ? `Incorrect PIN. ${count} attempts remaining.`
      : "No PIN attempts remain. Use your recovery code.",
    empty: "No messages yet.",
    locked: "Waiting for a decryption key",
    send: "Send message",
    draft: "Write a message",
    closed: "This consultation is closed. You can still review its messages.",
  },
};

function useCopy() {
  const { i18n } = useTranslation("home");
  return i18n.language.startsWith("en") ? copy.en : copy.vi;
}

function ChatFrame({ title, children }: { title: string; children: ReactNode }) {
  const router = useGuardedRouter();
  const { colors } = useThemeColors();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.header}>
        <ScreenBackButton onPress={() => router.back()} />
        <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
      </View>
      {children}
    </SafeAreaView>
  );
}

function ChatButton({ title, onPress, disabled }: {
  title: string; onPress: () => void; disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress}
      style={[styles.button, disabled && styles.disabled]}>
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );
}

export function ConsultationEncryptionPending({ error, retry }: { error?: boolean; retry: () => void }) {
  const t = useCopy();
  const { colors } = useThemeColors();
  return (
    <ChatFrame title={t.pendingTitle}>
      <View style={styles.panel}>
        {!error && <LoadingIndicator />}
        <Text accessibilityLiveRegion="polite" style={{ color: colors.textPrimary }}>
          {error ? t.unavailable : t.loading}
        </Text>
        {error && <ChatButton title={t.retry} onPress={retry} />}
      </View>
    </ChatFrame>
  );
}

export function EncryptedConsultationChat({ taskId, tenantId, session }: {
  taskId: string; tenantId: string; session: EncryptedConsultationSession;
}) {
  const t = useCopy();
  const { colors } = useThemeColors();
  const [phase, setPhase] = useState<Phase>("loading");
  const [attempt, setAttempt] = useState(0);
  const [items, setItems] = useState<EncryptedText[]>([]);
  const [pin, setPin] = useState("");
  const [code, setCode] = useState("");
  const [savedCode, setSavedCode] = useState("");
  const [withCode, setWithCode] = useState(false);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const connection = useRef<Connection>(null);
  const transcript = useRef<ScrollView>(null);
  const initial = useRef(session);

  useEffect(() => {
    const abort = new AbortController();
    setPhase("loading");
    setProblem("");
    void import("./native-encrypted-chat").then(({ openNativeEncryptedChat }) =>
      openNativeEncryptedChat({
        taskId, tenantId, session: initial.current,
        onMessages: setItems, signal: abort.signal,
      }),
    ).then((chat) => {
      if (abort.signal.aborted) return chat.close();
      connection.current = chat;
      setPhase(!chat.recoveryExists ? "setup" : chat.verified ? "open" : "recover");
    }).catch(() => {
      if (!abort.signal.aborted) setPhase("error");
    });
    return () => {
      abort.abort();
      const chat = connection.current;
      connection.current = null;
      if (chat) void chat.close().catch(() => {});
    };
  }, [attempt, taskId, tenantId]);

  async function authenticate() {
    const chat = connection.current;
    if (busy || !chat) return;
    setProblem("");
    setBusy(true);
    setPin("");
    setCode("");
    try {
      if (phase === "setup") {
        setSavedCode(await chat.setup(pin));
        return;
      }
      if (withCode) await chat.recover(code);
      else {
        const remaining = await chat.unlock(pin);
        if (remaining !== undefined) {
          setProblem(t.pinLeft(remaining));
          return;
        }
      }
      setPhase("open");
    } catch {
      setProblem(t.failed);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!connection.current || busy || !draft.trim()) return;
    setProblem("");
    setBusy(true);
    try {
      await connection.current.send(draft.trim());
      setDraft("");
    } catch {
      setProblem(t.failed);
    } finally {
      setBusy(false);
    }
  }

  const text = { color: colors.textPrimary };
  const field = [styles.field, text, { borderColor: colors.border }];
  return (
    <ChatFrame title={t.title}>
      <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {phase === "loading" && <View style={styles.panel}><LoadingIndicator /><Text style={text}>{t.loading}</Text></View>}
        {phase === "error" && (
          <View style={styles.panel}>
            <Text style={text}>{t.unavailable}</Text>
            <ChatButton title={t.retry} onPress={() => setAttempt((value) => value + 1)} />
          </View>
        )}
        {(phase === "setup" || phase === "recover") && (
          <View style={styles.panel}>
            {savedCode ? (
              <>
                <Text style={text}>{t.saveCode}</Text>
                <Text selectable style={field}>{savedCode}</Text>
                <ChatButton title={t.confirm} onPress={() => { setSavedCode(""); setPhase("open"); }} />
              </>
            ) : (
              <>
                <Text style={text}>{withCode ? t.code : t.pin}</Text>
                <TextInput style={field} accessibilityLabel={withCode ? t.code : t.pin}
                  secureTextEntry keyboardType={withCode ? "default" : "number-pad"}
                  autoComplete="off" autoCorrect={false} autoCapitalize="none"
                  maxLength={withCode ? 100 : 6} editable={!busy}
                  value={withCode ? code : pin}
                  onChangeText={(value) => withCode ? setCode(value) : setPin(value.replace(/\D/g, ""))} />
                <ChatButton title={phase === "setup" ? t.setup : withCode ? t.useCode : t.recover}
                  disabled={busy || (withCode ? !code.trim() : pin.length !== 6)}
                  onPress={() => void authenticate()} />
                {phase === "recover" && (
                  <ChatButton title={withCode ? t.recover : t.useCode} disabled={busy}
                    onPress={() => { setPin(""); setCode(""); setProblem(""); setWithCode(!withCode); }} />
                )}
              </>
            )}
          </View>
        )}
        {phase === "open" && (
          <>
            <ScrollView ref={transcript} style={styles.screen} contentContainerStyle={styles.chat}
              onContentSizeChange={() => transcript.current?.scrollToEnd({ animated: false })}>
              {!items.length && <Text style={text}>{t.empty}</Text>}
              {items.map((item) => (
                <View key={item.id} style={[
                  styles.bubble,
                  { alignSelf: item.own ? "flex-end" : "flex-start", backgroundColor: colors.surface },
                ]}>
                  <Text style={text}>{item.text ?? t.locked}</Text>
                  <Text style={{ color: colors.textSecondary, fontSize: 11 }}>
                    {new Date(item.timestamp).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                  </Text>
                </View>
              ))}
            </ScrollView>
            {session.can_send ? (
              <View style={styles.composer}>
                <TextInput style={[...field, styles.screen]} placeholder={t.draft} accessibilityLabel={t.draft}
                  value={draft} editable={!busy} onChangeText={setDraft} multiline maxLength={4000} />
                <Pressable accessibilityRole="button" accessibilityLabel={t.send}
                  disabled={busy || !draft.trim()} onPress={() => void send()}
                  style={[styles.button, (busy || !draft.trim()) && styles.disabled]}>
                  <Ionicons name="send" size={19} color="#fff" />
                </Pressable>
              </View>
            ) : <Text style={[text, styles.notice]}>{t.closed}</Text>}
          </>
        )}
        {problem ? <Text accessibilityLiveRegion="polite" style={[text, styles.notice]}>{problem}</Text> : null}
      </KeyboardAvoidingView>
    </ChatFrame>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  title: { fontSize: 16, fontWeight: "700", flexShrink: 1 },
  panel: { padding: 20, gap: 14 },
  field: { borderWidth: 1, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12 },
  button: { backgroundColor: "#286C66", borderRadius: 10, padding: 12, alignItems: "center", justifyContent: "center" },
  buttonText: { color: "#fff", fontWeight: "600" },
  disabled: { opacity: 0.5 },
  chat: { padding: 16, gap: 12 },
  bubble: { maxWidth: "85%", borderRadius: 14, gap: 4, padding: 10 },
  composer: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
  notice: { paddingHorizontal: 16, paddingBottom: 10 },
});
