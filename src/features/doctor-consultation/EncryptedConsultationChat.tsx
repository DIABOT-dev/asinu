import { Ionicons } from "@expo/vector-icons";
import { Stack } from "expo-router";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { LoadingIndicator } from "../../components/LoadingIndicator";
import { ChristmasBackdrop } from "../../components/Screen";
import { ScaledText as Text } from "../../components/ScaledText";
import { ScaledTextInput as TextInput } from "../../components/ScaledTextInput";
import { ScreenBackButton } from "../../components/ScreenHeaderButton";
import { useGuardedRouter } from "../../hooks/useGuardedRouter";
import { useThemeColors } from "../../hooks/useThemeColors";
import type { EncryptedConsultationSession } from "./encrypted-consultation";
import type { EncryptedText, openNativeEncryptedChat } from "./native-encrypted-chat";
import { useConsultationScroll } from "./use-consultation-scroll";

type Connection = Awaited<ReturnType<typeof openNativeEncryptedChat>>;
type Phase = "loading" | "setup" | "recover" | "open" | "error";

function ChatFrame({ title, children }: { title: string; children: ReactNode }) {
  const router = useGuardedRouter();
  const { colors } = useThemeColors();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <ChristmasBackdrop />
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
  const { t } = useTranslation("home");
  const { colors } = useThemeColors();
  return (
    <ChatFrame title={t("doctorConsultationEncryptedChat.pendingTitle")}>
      <View style={styles.panel}>
        {!error && <LoadingIndicator />}
        <Text accessibilityLiveRegion="polite" style={{ color: colors.textPrimary }}>
          {error ? t("doctorConsultationEncryptedChat.unavailable") : t("doctorConsultationEncryptedChat.loading")}
        </Text>
        {error && <ChatButton title={t("doctorConsultationEncryptedChat.retry")} onPress={retry} />}
      </View>
    </ChatFrame>
  );
}

export function EncryptedConsultationChat({ taskId, tenantId, session }: {
  taskId: string; tenantId: string; session: EncryptedConsultationSession;
}) {
  const { t } = useTranslation("home");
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
  const { scrollRef, scrollHandlers } = useConsultationScroll();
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
          setProblem(remaining > 0 ? t("doctorConsultationEncryptedChat.pinLeft", { count: remaining }) : t("doctorConsultationEncryptedChat.pinExhausted"));
          return;
        }
      }
      setPhase("open");
    } catch {
      setProblem(t("doctorConsultationEncryptedChat.failed"));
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
      setProblem(t("doctorConsultationEncryptedChat.failed"));
    } finally {
      setBusy(false);
    }
  }

  const text = { color: colors.textPrimary };
  const field = [styles.field, text, { borderColor: colors.border }];
  return (
    <ChatFrame title={t("doctorConsultationEncryptedChat.title")}>
      <KeyboardAvoidingView
        style={styles.screen}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        enabled={phase !== "open" || session.can_send}
      >
        {phase === "loading" && <View style={styles.panel}><LoadingIndicator /><Text style={text}>{t("doctorConsultationEncryptedChat.loading")}</Text></View>}
        {phase === "error" && (
          <View style={styles.panel}>
            <Text style={text}>{t("doctorConsultationEncryptedChat.unavailable")}</Text>
            <ChatButton title={t("doctorConsultationEncryptedChat.retry")} onPress={() => setAttempt((value) => value + 1)} />
          </View>
        )}
        {(phase === "setup" || phase === "recover") && (
          <View style={styles.panel}>
            {savedCode ? (
              <>
                <Text style={text}>{t("doctorConsultationEncryptedChat.saveCode")}</Text>
                <Text selectable style={field}>{savedCode}</Text>
                <ChatButton title={t("doctorConsultationEncryptedChat.confirm")} onPress={() => { setSavedCode(""); setPhase("open"); }} />
              </>
            ) : (
              <>
                <Text style={text}>{withCode ? t("doctorConsultationEncryptedChat.code") : t("doctorConsultationEncryptedChat.pin")}</Text>
                <TextInput style={field} accessibilityLabel={withCode ? t("doctorConsultationEncryptedChat.code") : t("doctorConsultationEncryptedChat.pin")}
                  secureTextEntry keyboardType={withCode ? "default" : "number-pad"}
                  autoComplete="off" autoCorrect={false} autoCapitalize="none"
                  maxLength={withCode ? 100 : 6} editable={!busy}
                  value={withCode ? code : pin}
                  onChangeText={(value) => withCode ? setCode(value) : setPin(value.replace(/\D/g, ""))} />
                <ChatButton title={phase === "setup" ? t("doctorConsultationEncryptedChat.setup") : withCode ? t("doctorConsultationEncryptedChat.useCode") : t("doctorConsultationEncryptedChat.recover")}
                  disabled={busy || (withCode ? !code.trim() : pin.length !== 6)}
                  onPress={() => void authenticate()} />
                {phase === "recover" && (
                  <ChatButton title={withCode ? t("doctorConsultationEncryptedChat.recover") : t("doctorConsultationEncryptedChat.useCode")} disabled={busy}
                    onPress={() => { setPin(""); setCode(""); setProblem(""); setWithCode(!withCode); }} />
                )}
              </>
            )}
          </View>
        )}
        {phase === "open" && (
          <>
            <ScrollView {...scrollHandlers} ref={scrollRef}
              style={styles.transcript} contentContainerStyle={styles.chat}>
              {!items.length && <Text style={text}>{t("doctorConsultationEncryptedChat.empty")}</Text>}
              {items.map((item) => (
                <View key={item.id} style={[
                  styles.bubble,
                  { alignSelf: item.own ? "flex-end" : "flex-start", backgroundColor: colors.surface },
                ]}>
                  <Text style={text}>{item.text ?? t("doctorConsultationEncryptedChat.locked")}</Text>
                  <Text style={{ color: colors.textSecondary, fontSize: 11 }}>
                    {new Date(item.timestamp).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                  </Text>
                </View>
              ))}
            </ScrollView>
            {session.can_send ? (
              <View style={styles.composer}>
                <TextInput style={[...field, styles.screen]} placeholder={t("doctorConsultationEncryptedChat.draft")} accessibilityLabel={t("doctorConsultationEncryptedChat.draft")}
                  value={draft} editable={!busy} onChangeText={setDraft} multiline maxLength={4000} />
                <Pressable accessibilityRole="button" accessibilityLabel={t("doctorConsultationEncryptedChat.send")}
                  disabled={busy || !draft.trim()} onPress={() => void send()}
                  style={[styles.button, (busy || !draft.trim()) && styles.disabled]}>
                  <Ionicons name="send" size={19} color="#fff" />
                </Pressable>
              </View>
            ) : <Text style={[text, styles.notice]}>{t("doctorConsultationEncryptedChat.closed")}</Text>}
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
  transcript: { flex: 1, minHeight: 0 },
  chat: { padding: 16, gap: 12 },
  bubble: { maxWidth: "85%", borderRadius: 14, gap: 4, padding: 10 },
  composer: { flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingBottom: 10 },
  notice: { paddingHorizontal: 16, paddingBottom: 10 },
});
