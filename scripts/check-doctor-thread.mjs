import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

const read = (file) => fs.readFileSync(file, "utf8");
const jsx = (type, props, key) => ({ type, props, key });
function evaluate(file, imports = {}, globals = {}) {
  const module = { exports: {} };
  const output = ts.transpileModule(read(file), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  new Function("module", "exports", "require", ...Object.keys(globals), output)(
    module,
    module.exports,
    (id) => {
      if (id === "react/jsx-runtime") return { jsx, jsxs: jsx };
      if (id === "@/lib/display-date") return evaluate("src/lib/display-date.ts");
      if (id === '@/components/state/FeatureLoadingScreen') return { FeatureLoadingScreen: 'FeatureLoadingScreen', useFeatureLoading: Boolean };
      if (id.endsWith('/AppModal') && !Object.hasOwn(imports, id)) {
        return { AppModal: imports['react-native']?.Modal ?? 'NativeModal' };
      }
      assert.ok(id in imports, `Unexpected thread dependency ${id}`);
      return imports[id];
    },
    ...Object.values(globals)
  );
  return module.exports;
}
const theme = evaluate("src/styles/theme.ts");
const appFlags = evaluate("src/lib/appEnv.ts", {}, { process: { env: {} } });
const consultationCall = evaluate("src/features/doctor-consultation/consultation-call.ts");
const isEncryptionSessionRequest = (url) => /^\/api\/doctor\/e2ee\/tasks\/[^/]+\/session$/.test(url);
const nodes = (tree) =>
  !tree || typeof tree !== "object"
    ? []
    : Array.isArray(tree)
    ? tree.flatMap(nodes)
    : [tree, ...nodes(tree.props?.children)];
const tick = async () => {
  for (let i = 0; i < 45; i++) await Promise.resolve();
};
function hooks() {
  let cursor = 0,
    effects = [];
  const slots = [];
  return {
    Fragment: "Fragment",
    useRef: (value) => (slots[cursor++] ??= { current: value }),
    useCallback: (callback, deps) => {
      const index = cursor++;
      if (!slots[index] || deps.some((item, i) => !Object.is(item, slots[index].deps[i]))) {
        slots[index] = { callback, deps };
      }
      return slots[index].callback;
    },
    useState: (initial) => {
      const index = cursor++;
      slots[index] ??= {
        value: typeof initial === "function" ? initial() : initial,
      };
      return [
        slots[index].value,
        (value) => {
          slots[index].value =
            typeof value === "function" ? value(slots[index].value) : value;
        },
      ];
    },
    useEffect: (run, deps) => {
      const index = cursor++,
        old = slots[index];
      if (!old || deps.some((item, i) => !Object.is(item, old.deps[i]))) {
        slots[index] = { deps };
        effects.push(() => {
          old?.cleanup?.();
          slots[index].cleanup = run();
        });
      }
    },
    render(run) {
      cursor = 0;
      const tree = run(),
        pending = effects;
      effects = [];
      pending.forEach((work) => work());
      return tree;
    },
    unmount() {
      slots.forEach((slot) => slot?.cleanup?.());
    },
  };
}
function harness(language = "vi", initialStatus = null, media = {}) {
  let conversationRuntime = hooks(), threadRuntime = hooks();
  let runtime = conversationRuntime;
  let threadKey;
  const calls = [],
    navigation = [],
    openedUrls = [],
    scrolls = [],
    toasts = [],
    sockets = [],
    appStateListeners = new Set(),
    intervals = new Map(),
    timers = new Map();
  let sequence = 0,
    taskId = "new-task",
    focused = true,
    status = initialStatus,
    taskRevision,
    doctorPresence = null,
    messages = [],
    initialRequest = null,
    fallbackStatus = null,
    failMessages = false,
    failList = false,
    callStatus = "ringing",
    callMode = "voice",
    held,
    heldFull;
  let now = Date.now();
  const TestDate = class extends Date {
    static now() {
      return now;
    }
  };
  const catalog = JSON.parse(read(`src/i18n/locales/${language}/home.json`));
  const common = JSON.parse(read(`src/i18n/locales/${language}/common.json`));
  const t = (key, values = {}) => {
    const value = key.startsWith("common:")
      ? common[key.slice(7)]
      : key.split(".").reduce((entry, part) => entry?.[part], catalog);
    assert.equal(
      typeof (value || values.defaultValue),
      "string",
      `Missing copy ${key}`
    );
    return String(value || values.defaultValue).replace(
      /{{([^}]+)}}/g,
      (_, name) => values[name] ?? ""
    );
  };
  const apiClient = async (url, input) => {
    calls.push({ url, input });
    if (isEncryptionSessionRequest(url)) {
      return { ok: true, data: media.encryptionSession ?? { mode: "legacy" } };
    }
    if (url.endsWith("/retry")) return { ok: true, data: media.retryResponse?.() ?? { unpaid: true } };
    if (url.endsWith("/call-requests")) {
      const { action, mode, request_id } = input.body;
      if (action === "request") callMode = mode;
      return {
        ok: true,
        data: {
          request_id,
          mode: callMode,
          status: action === "cancel" ? "cancelled" : action === "request" ? "ringing" : callStatus,
          expires_at: new Date(now + 45_000).toISOString(),
          video_room: status?.video_room ?? null,
        },
      };
    }
    if (url.endsWith("/follow-up/close")) {
      status = { ...status, follow_up_open: false, follow_up_until: new Date(now).toISOString() };
      return { ok: true, data: status };
    }
    if (url.includes("/messages?")) {
      const response = {
        data: {
          task_id: decodeURIComponent(url.split("/")[4]),
          summary: "Ca kiểm thử vừa gửi.",
          initial_request: initialRequest,
          messages,
          doctor_presence: doctorPresence,
          task_status: status,
          task_revision: taskRevision,
          ...(!url.includes("view=messages") && media.paidRetryState?.()),
        },
      };
      if (!url.includes("view=messages") && heldFull) await heldFull;
      if (held) await held;
      if (failMessages) throw new Error("Offline");
      return response;
    }
    if (url.startsWith("/api/doctor/tasks?")) {
      if (failList) throw new Error("Directory offline");
      return {
        data: {
          tasks: fallbackStatus
            ? [{ task_id: "new-task", ...fallbackStatus }]
            : [],
        },
      };
    }
    return { ok: true };
  };
  class Socket {
    constructor() {
      sockets.push(this);
    }
    close() {
      this.closed = true;
      this.onclose?.();
    }
  }
  const Screen = evaluate(
    "app/doctor-consultation/[taskId].tsx",
    {
      "../../assets/images/doctor-consultation/asinu-consultation.webp": "Asinu consultation image",
      "../../assets/images/doctor-consultation/asinu-consultation-locked.webp": "Asinu locked consultation image",
      react: {
        Fragment: runtime.Fragment,
        useRef: (...args) => runtime.useRef(...args),
        useState: (...args) => runtime.useState(...args),
        useEffect: (...args) => runtime.useEffect(...args),
      },
      "../../src/features/doctor-ivr/DoctorIvrEntry": {
        DoctorIvrEntry: "IvrEntry",
        DoctorIvrInvitation: "IvrInvitation",
      },
      "@/components/Screen": { ChristmasBackdrop: "ChristmasBackdrop" },
      "../../src/features/christmas/christmas.store": { useChristmasEnabled: () => Boolean(media.christmas) },
      "../../src/lib/native-permissions": {
        runNativePermission: (run) => run(),
      },
      "../../src/features/doctor-consultation/ConsultationCallScreen": { ConsultationCallScreen: "ConsultationCall" },
      "../../src/features/doctor-consultation/ConsultationBusyModal": evaluate(
        "src/features/doctor-consultation/ConsultationBusyModal.tsx",
        {
          "@expo/vector-icons": { Ionicons: "Icon", MaterialCommunityIcons: "Icon" },
          "expo-blur": { BlurView: "Blur" },
          "expo-modules-core": { requireOptionalNativeModule: () => media.nativeBlur ? {} : null },
          "react-native": {
            Platform: { OS: "ios" }, Pressable: "Button", ScrollView: "ModalScroll", View: "View",
            StyleSheet: { create: (value) => value, absoluteFill: {} },
          },
          "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
          "react-i18next": { useTranslation: () => ({ t }) },
          "../../components/QueuedModal": { QueuedModal: "BusyModal" },
          "../../components/ScaledText": { ScaledText: "Text" },
          "../../hooks/useThemeColors": { useThemeColors: () => ({
            colors: media.isDark ? theme.darkColors : theme.lightColors,
            isDark: Boolean(media.isDark),
          }) },
        },
      ),
      "../../src/features/doctor-consultation/ConsultationPhotoViewer": { ConsultationPhotoViewer: "PhotoViewer" },
      "../../src/features/doctor-consultation/EncryptedConsultationChat": {
        ConsultationEncryptionPending: "EncryptionPending",
        EncryptedConsultationChat: "EncryptedChat",
      },
      "../../src/features/doctor-consultation/use-consultation-scroll": evaluate(
        "src/features/doctor-consultation/use-consultation-scroll.ts",
        { react: {
          useRef: (...args) => runtime.useRef(...args),
          useCallback: (...args) => runtime.useCallback(...args),
        } },
      ),
      "../../src/features/doctor-consultation/encrypted-consultation": evaluate(
        "src/features/doctor-consultation/encrypted-consultation.ts",
        {
          "../../lib/apiClient": { apiClient },
          "../../lib/appEnv": { isExpertConsultationEnabled: media.expertConsultationEnabled ?? true },
        },
      ),
      "../../src/features/doctor-consultation/ProfessionalProfileModal": { ProfessionalProfileModal: "ProfessionalProfile" },
      "../../src/features/doctor-consultation/consultation-call": consultationCall,
      "@expo/vector-icons": { Ionicons: "Icon" },
      "expo-clipboard": { setStringAsync: media.writeClipboard },
      "expo-file-system": { File: media.File, Paths: { cache: "file:///cache" } },
      "expo-image-picker": media.imagePicker ?? {},
      "expo-router": {
        Stack: { Screen: "Stack" },
        useIsFocused: () => focused,
        useLocalSearchParams: () => ({
          taskId,
          tenantId: "clinic-demo",
        }),
      },
      "react-i18next": { useTranslation: () => ({ t, i18n: { language } }) },
      "@/components/LoadingIndicator": { LoadingIndicator: "Spinner" },
      "react-native": {
        ActivityIndicator: "Spinner",
        AppState: {
          currentState: "active",
          addEventListener: (_event, listener) => {
            appStateListeners.add(listener);
            return { remove: () => appStateListeners.delete(listener) };
          },
        },
        KeyboardAvoidingView: "Keyboard",
        Platform: { OS: "ios" },
        Pressable: "Button",
        ScrollView: "Scroll",
        StyleSheet: { create: (value) => value },
        View: "View",
        Linking: { openURL: async (url) => { openedUrls.push(url); } },
        Image: "Image",
      },
      "react-native-svg": { default: "Svg", Path: "Path", Circle: "Circle" },
      "react-native-safe-area-context": {
        useSafeAreaInsets: () => ({ top: 20, bottom: 20 }),
      },
      "../../src/components/ScaledText": { ScaledText: "Text" },
      "../../src/components/ScaledTextInput": { ScaledTextInput: "Input" },
      "../../src/components/TypingIndicator": { TypingDots: "TypingDots" },
      "../../src/components/AppAlertModal": { AppAlertModal: "Alert" },
      "../../src/components/GlobalToastHost": { ModalToastHost: "ModalToast" },
      "../../src/components/QueuedModal": { QueuedModal: "RatingModal" },
      "../../src/components/AppActionSheetModal": {
        AppActionSheetModal: "Actions",
      },
      "../../src/components/ScreenHeaderButton": { ScreenBackButton: "Back" },
      "../../src/hooks/useThemeColors": {
        useThemeColors: () => ({
          colors: media.isDark ? theme.darkColors : theme.lightColors,
          isDark: Boolean(media.isDark),
        }),
      },
      "../../src/hooks/useGuardedRouter": {
        useGuardedRouter: () => ({
          back() {},
          replace: (value) => navigation.push(value),
          push: (value) => navigation.push(value),
        }),
      },
      "../../src/lib/apiClient": {
        apiClient,
        getApiErrorMessage: (_error, translate, key) => translate(key),
      },
      "../../src/lib/appEnv": {
        isPatientConsultationCallControlsEnabled: media.patientCallControls ?? appFlags.isPatientConsultationCallControlsEnabled,
      },
      "../../src/lib/env": {
        env: {
          doctorTenantId: "clinic-demo",
          apiBaseUrl: "https://fixture.invalid",
        },
      },
      "../../src/lib/tokenStore": {
        tokenStore: {
          loadToken: async () => "fixture-token",
          getToken: () => "fixture-token",
          subscribeSession: () => () => {},
        },
      },
      "../../src/stores/toast.store": { showToast: (message, type) => toasts.push({ message, type }) },
      "../../src/styles": theme,
      "@/lib/audio": { Audio: media.audio ?? {} },
    },
    {
      Date: TestDate,
      Math: Object.create(Math, { random: { value: media.random ?? (() => 0.5) } }),
      WebSocket: Socket,
      ...(media.FormData ? { FormData: media.FormData } : {}),
      setInterval: (work) => {
        const id = ++sequence;
        intervals.set(id, work);
        return id;
      },
      clearInterval: (id) => intervals.delete(id),
      setTimeout: (work, delay = 0) => {
        const id = ++sequence;
        timers.set(id, { work, deadline: now + delay });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
      requestAnimationFrame: (work) => work(),
      cancelAnimationFrame: () => undefined,
    }
  ).default;
  const render = () => {
    const route = Screen();
    if (threadKey !== route.key) {
      conversationRuntime.unmount();
      threadRuntime.unmount();
      conversationRuntime = hooks();
      threadRuntime = hooks();
      threadKey = route.key;
    }
    runtime = conversationRuntime;
    const view = runtime.render(() => route.type(route.props));
    if (typeof view.type !== "function") return view;
    runtime = threadRuntime;
    const tree = runtime.render(() => view.type(view.props));
    const scroll = nodes(tree).find((node) => node.type === "Scroll");
    if (scroll) {
      scroll.props.ref.current = {
        scrollTo: (options) => scrolls.push(options),
        scrollToEnd: () => scrolls.push({ end: true }),
      };
    }
    return tree;
  };
  const settle = async () => {
    let tree;
    for (let i = 0; i < 7; i++) {
      tree = render();
      await tick();
    }
    return tree;
  };
  const composer = (tree) =>
    nodes(tree).find(
      (node) =>
        node.type === "Input" &&
        node.props.placeholder === t("doctorConsultationReplyPlaceholder")
    );
  const texts = (tree) =>
    nodes(tree)
      .filter((node) => node.type === "Text")
      .map((node) => node.props.children);
  return {
    calls,
    sockets,
    navigation,
    openedUrls,
    scrolls,
    toasts,
    t,
    render,
    settle,
    composer,
    texts,
    cleanup: () => {
      conversationRuntime.unmount();
      threadRuntime.unmount();
    },
    advanceTime: async (elapsed) => {
      now += elapsed;
      for (const [id, timer] of timers) {
        if (timer.deadline > now) continue;
        timers.delete(id);
        timer.work();
      }
      return settle();
    },
    status(value) {
      status = value;
    },
    revision(value) {
      taskRevision = value;
    },
    callStatus(value) {
      callStatus = value;
    },
    doctorPresence(value) {
      doctorPresence = value;
    },
    presenceEvent: async (data) => {
      sockets[0].onmessage({ data: JSON.stringify({ type: "chat.doctor.presence.changed", data }) });
      return settle();
    },
    messages(value) {
      messages = value;
    },
    task(nextTaskId) {
      taskId = nextTaskId;
    },
    initialRequest(value) {
      initialRequest = value;
    },
    fallback(value) {
      fallbackStatus = value;
    },
    failList(value) {
      failList = value;
    },
    failMessages(value) {
      failMessages = value;
    },
    hold(value) {
      held = value;
    },
    holdFull(value) {
      heldFull = value;
    },
    poll: async () => {
      now += 36_000;
      for (const [id, timer] of timers) {
        if (timer.deadline > now) continue;
        timers.delete(id);
        timer.work();
      }
      intervals.forEach((work) => work());
      return settle();
    },
    socketOpen: async () => {
      sockets[0].onopen();
      return settle();
    },
    lifecycle: async () => {
      sockets.at(-1).onmessage({
        data: JSON.stringify({
          type: "chat.task.status.changed",
          data: { task_id: "new-task", status: status?.status },
        }),
      });
      return settle();
    },
    chatChange: async (data, type = "chat.message.changed") => {
      sockets.at(-1).onmessage({
        data: JSON.stringify({ type, data }),
      });
      return settle();
    },
    appState: async (state) => {
      appStateListeners.forEach((listener) => listener(state));
      return settle();
    },
    focus: async (value) => {
      focused = value;
      return settle();
    },
  };
}
let checks = 0;
async function test(name, run) {
  await run();
  checks++;
  console.log(`PASS ${name}`);
}

await test("encrypted consultations open the encrypted chat without starting the legacy thread", async () => {
  const session = { mode: "encrypted", room_id: "!fixture:example.test" };
  const h = harness("vi", { status: "in_progress" }, { encryptionSession: session });
  try {
    assert.equal(h.render().type, "EncryptionPending");
    const tree = await h.settle();
    assert.equal(tree.type, "EncryptedChat");
    assert.deepEqual(tree.props.session, session);
    assert.deepEqual(h.calls, [{
      url: "/api/doctor/e2ee/tasks/new-task/session",
      input: { method: "POST", body: { tenant_id: "clinic-demo" } },
    }]);
    assert.equal(h.sockets.length, 0);
  } finally {
    h.cleanup();
  }
});

await test("disabled consultations never request an encrypted session", async () => {
  const h = harness("vi", null, { expertConsultationEnabled: false });
  try {
    assert.equal((await h.settle()).type, "EncryptionPending");
    assert.equal(h.calls.length, 0);
    assert.equal(h.sockets.length, 0);
  } finally {
    h.cleanup();
  }
});

await test("chat opens private photos in the app and plays voice with progress and pause", async () => {
  const photoPath = "https://media.fixture.invalid/photo.jpg";
  const issuedAt = Math.floor(Date.now() / 1000);
  const photoUri = `${photoPath}?expires_at=${issuedAt + 60}`;
  const renewedPhotoUri = `${photoPath}?expires_at=${issuedAt + 300}`;
  const voiceUri = "https://media.fixture.invalid/voice.mp3";
  const events = [];
  let updatePlayback;
  const h = harness("vi", { status: "in_progress" }, {
    audio: {
      setAudioModeAsync: async (mode) => events.push(mode),
      Sound: { createAsync: async ({ uri }) => {
        assert.equal(uri, voiceUri);
        return { sound: {
          setOnPlaybackStatusUpdate: (listener) => { updatePlayback = listener; },
          play: () => { assert.ok(updatePlayback); events.push("play"); },
          pauseAsync: async () => events.push("pause"),
          unloadAsync: async () => events.push("unload"),
        } };
      } },
    },
  });
  const photoMessage = (url) => ({
    id: "photo", sender_type: "patient", created_at: "2026-12-02T08:00:00Z",
    content: `[ASINU_ATTACHMENT]${JSON.stringify({ url, name: "photo.jpg", mime_type: "image/jpeg" })}`,
  });
  const voiceMessage = {
    id: "voice", sender_type: "doctor", created_at: "2026-12-02T08:01:00Z",
    content: `[ASINU_VOICE]${JSON.stringify({ url: voiceUri, duration_ms: 2600, mime_type: "audio/mpeg" })}`,
  };
  h.messages([photoMessage(photoUri), voiceMessage]);
  const button = (tree, key) => nodes(tree).find((node) => node.props?.accessibilityLabel === h.t(key));
  let tree = await h.settle();
  button(tree, "doctorConsultationOpenImage").props.onPress();
  tree = await h.settle();
  const preview = nodes(tree).find((node) => node.type === "PhotoViewer");
  assert.equal(preview.props.uri, photoUri);
  assert.equal(preview.props.mimeType, "image/jpeg");
  const callsBeforeDownload = h.calls.length;
  assert.equal(await preview.props.resolveDownloadUrl(), photoUri);
  assert.equal(h.calls.length, callsBeforeDownload, "a valid signed photo URL needs no chat refresh");
  h.messages([photoMessage(renewedPhotoUri), voiceMessage]);
  await h.advanceTime(61_000);
  assert.equal(await preview.props.resolveDownloadUrl(), renewedPhotoUri);
  assert.deepEqual(h.openedUrls, []);
  preview.props.onClose();
  tree = await h.settle();
  assert.equal(nodes(tree).some((node) => node.type === "PhotoViewer"), false);
  button(tree, "doctorConsultationPlayVoice").props.onPress();
  await h.settle();
  assert.deepEqual(events, [{ allowsRecordingIOS: false, playsInSilentModeIOS: true }, "play"]);
  updatePlayback({ isLoaded: true, playing: true, positionMillis: 1200, durationMillis: 2600 });
  tree = await h.settle();
  const pause = button(tree, "doctorConsultationPauseVoice");
  assert.ok(h.texts(pause).includes("0:01"));
  pause.props.onPress();
  tree = await h.settle();
  assert.equal(events.at(-1), "pause");
  button(tree, "doctorConsultationPlayVoice").props.onPress();
  await h.settle();
  assert.equal(events.at(-1), "play");
  await h.focus(false);
  assert.equal(events.at(-1), "unload");
  h.cleanup();
});

await test("opening a new case clears the previous text, draft and photos before its messages load", async () => {
  const h = harness("vi", { status: "in_progress" });
  const created_at = "2026-12-02T08:00:00Z";
  const message = (task_id, kind, content) => ({
    id: `${task_id}-${kind}`, task_id,
    sender_type: "patient", created_at, content,
  });
  const photo = (taskId) => message(taskId, "photo", `[ASINU_ATTACHMENT]${JSON.stringify({
    url: `https://media.fixture.invalid/${taskId}.jpg`, name: "same-name.jpg", mime_type: "image/jpeg",
  })}`);
  const documentName = "old-case.pdf";
  const original = [
    message("new-task", "text", "Tin nhắn từ ca trước"),
    photo("new-task"),
    message("new-task", "document", `[ASINU_ATTACHMENT]${JSON.stringify({
      url: "https://media.fixture.invalid/old-case.pdf?expires_at=1",
      name: documentName,
      mime_type: "application/pdf",
    })}`),
  ];
  const photos = (tree) => nodes(tree).filter(
    (node) => node.props?.accessibilityLabel === h.t("doctorConsultationOpenImage"),
  );
  try {
    h.messages(original);
    let tree = await h.settle();
    h.composer(tree).props.onChangeText("Bản nháp ca trước");
    photos(tree)[0].props.onPress();
    tree = await h.settle();
    assert.ok(h.texts(tree).includes("Tin nhắn từ ca trước"));
    assert.equal(h.composer(tree).props.value, "Bản nháp ca trước");
    assert.equal(nodes(tree).find((node) => node.type === "PhotoViewer").props.uri,
      "https://media.fixture.invalid/new-task.jpg");

    let release;
    h.hold(new Promise((resolve) => { release = resolve; }));
    const document = nodes(tree).find((node) => node.props?.accessibilityLabel === documentName);
    assert.ok(document);
    document.props.onPress();
    h.messages([
      ...original,
      message("second-case", "text", "Tin nhắn của ca mới"),
      photo("second-case"),
    ]);
    h.task("second-case");
    tree = await h.settle();
    assert.ok(!h.texts(tree).includes("Tin nhắn từ ca trước"));
    assert.equal(h.composer(tree), undefined);
    assert.equal(photos(tree).length, 0);
    assert.ok(!nodes(tree).some((node) => node.type === "PhotoViewer"));
    assert.equal(h.sockets[0].closed, true);

    release();
    tree = await h.settle();
    assert.ok(h.texts(tree).includes("Tin nhắn của ca mới"));
    assert.ok(!h.texts(tree).includes("Tin nhắn từ ca trước"));
    assert.deepEqual(h.openedUrls, []);
    assert.equal(h.composer(tree).props.value, "");
    assert.equal(photos(tree).length, 1);
    photos(tree)[0].props.onPress();
    tree = await h.settle();
    assert.equal(nodes(tree).find((node) => node.type === "PhotoViewer").props.uri,
      "https://media.fixture.invalid/second-case.jpg");
  } finally {
    h.cleanup();
  }
});

await test("photo navigation stays in the current case, skips hidden media and ignores late URL refreshes", async () => {
  const h = harness("vi", { status: "in_progress" });
  const image = (id, fields = {}) => ({
    id, sender_type: "patient", created_at: "2026-12-02T08:00:00Z",
    content: `[ASINU_ATTACHMENT]${JSON.stringify({ name: id, mime_type: "image/jpeg", url: "https://example.org/" + id })}`,
    ...fields,
  });
  const current = (tree) => nodes(tree).find((node) => node.type === "PhotoViewer")?.props;
  const gallery = [
    image("first"), image("gone", { deleted_at: "2026-12-02T09:00:00Z" }),
    image("hidden", { is_deleted_for_me: true }), image("other", { task_id: "other" }),
    image("pdf", { content: '[ASINU_ATTACHMENT]{"name":"report.pdf","mime_type":"application/pdf","url":"https://example.org/doc"}' }),
    image("text", { content: "Hi" }), image("second", { sender_type: "doctor" }),
    image("third?expires_at=1"),
  ];
  try {
    h.messages(gallery);
    const tree = await h.settle();
    nodes(tree).find((node) => node.props?.accessibilityLabel === h.t("doctorConsultationOpenImage")).props.onPress();
    const first = current(await h.settle());
    assert.equal(first.total, 3);
    assert.equal(first.index, 0);
    first.onNavigate(1);
    const second = current(await h.settle());
    assert.equal(second.index, 1);
    assert.equal(await second.resolveDownloadUrl(), "https://example.org/second");
    let release;
    h.hold(new Promise((resolve) => { release = resolve; }));
    second.onNavigate(1);
    second.onNavigate(-1);
    release();
    assert.equal(current(await h.settle()).index, 0);
    h.messages(gallery.slice(1));
    assert.equal(current(await h.poll()), undefined);
  } finally {
    h.cleanup();
  }
});

await test("full-screen photo fits, rotates in 90° steps and clamps panning on the rotated axes", () => {
  const runtime = hooks();
  const downloads = [];
  const resolveDownloadUrl = async () => "https://fixture.invalid/photo.jpg";
  const gesture = () => {
    const config = {};
    for (const method of ["onStart", "onUpdate", "onChange", "onEnd", "onFinalize", "maxPointers", "numberOfTaps"]) {
      config[method] = (value) => { config[`${method}Value`] = value; return config; };
    }
    return config;
  };
  const { ConsultationPhotoViewer } = evaluate("src/features/doctor-consultation/ConsultationPhotoViewer.tsx", {
    "../../styles": theme,
    react: runtime,
    "@expo/vector-icons": { Ionicons: "Icon" },
    "@/components/LoadingIndicator": { LoadingIndicator: "Spinner" },
    "react-native": { ActivityIndicator: "Spinner", Image: "Image", Modal: "Modal", Pressable: "Button",
      StyleSheet: { create: (value) => value }, View: "View" },
    "react-native-gesture-handler": { Gesture: { Pinch: gesture, Pan: gesture, Tap: gesture, Simultaneous: (...items) => items },
      GestureDetector: "GestureDetector", GestureHandlerRootView: "GestureRoot" },
    "react-native-reanimated": { __esModule: true, default: { View: "AnimatedImage" }, withTiming: (value) => value,
      useSharedValue: (value) => runtime.useRef({ value }).current, useAnimatedStyle: (readStyle) => readStyle() },
    "react-native-worklets": { scheduleOnRN: (action, direction) => action(direction) },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    "react-i18next": { useTranslation: () => ({ t: (key) => key }) },
    "../../components/ScaledText": { ScaledText: "Text" },
    "./useConsultationMediaDownload": {
      useConsultationMediaDownload: () => ({ status: "idle", download: (...args) => downloads.push(args) }),
    },
  });
  const steps = [];
  const render = (index = 1) => runtime.render(() => {
    const modal = ConsultationPhotoViewer({
      uri: "https://fixture.invalid/photo.jpg", label: "photo", mimeType: "image/jpeg",
      resolveDownloadUrl, onClose() {}, onRetry() {}, attempt: 1, index, total: 3,
      onNavigate: (direction) => steps.push(direction),
    });
    const slide = modal.props.children;
    return slide.type(slide.props);
  });
  nodes(render()).find((node) => node.props?.onLayout).props.onLayout({ nativeEvent: { layout: { width: 300, height: 600 } } });
  nodes(render()).find((node) => node.type === "Image").props.onLoad({ nativeEvent: { source: { width: 800, height: 400 } } });
  const loaded = render();
  const photoButton = (tree, key) => nodes(tree).find((node) => node.props?.accessibilityLabel === key).props;
  assert.equal(photoButton(render(0), "doctorConsultationPreviousPhoto").accessibilityState.disabled, true);
  assert.equal(photoButton(render(2), "doctorConsultationNextPhoto").accessibilityState.disabled, true);
  const closeStyle = photoButton(loaded, "common:close").style({ pressed: false });
  assert.equal(closeStyle[0].minHeight, 44);
  assert.equal(closeStyle[1].width, 44);
  nodes(loaded).find((node) => node.props?.accessibilityLabel === "consultationMediaDownload.action").props.onPress();
  assert.deepEqual(downloads, [["image/jpeg", resolveDownloadUrl]]);
  assert.deepEqual(nodes(loaded).find((node) => node.type === "AnimatedImage").props.style.at(-1), { width: 300, height: 150 });
  const [pinch, pan, tap] = nodes(loaded).find((node) => node.type === "GestureDetector").props.gesture;
  const swipe = (gesture, translationX, translationY = 0) => {
    gesture.onStartValue();
    gesture.onFinalizeValue({ translationX, translationY, velocityX: 0 }, true);
  };
  swipe(pan, -100);
  swipe(pan, 100);
  swipe(pan, 15);
  swipe(pan, -80, 200);
  swipe(nodes(render(0)).find((node) => node.type === "GestureDetector").props.gesture[1], 100);
  swipe(nodes(render(2)).find((node) => node.type === "GestureDetector").props.gesture[1], -100);
  assert.deepEqual(steps, [1, -1]);
  pinch.onStartValue({ focalX: 150, focalY: 300 });
  pinch.onUpdateValue({ scale: 5, focalX: 150, focalY: 300 });
  swipe(pan, 150);
  assert.deepEqual(steps, [1, -1]);
  pan.onChangeValue({ changeX: 999, changeY: 999, numberOfPointers: 1 });
  const transform = () => nodes(render()).find((node) => node.type === "AnimatedImage").props.style[1].transform;
  assert.deepEqual(transform(), [{ translateX: 450 }, { translateY: 0 }, { scale: 4 }]);
  tap.onEndValue({}, true);
  assert.deepEqual(transform(), [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  const rotate = (angle) => {
    nodes(render()).find((node) => node.props?.accessibilityLabel === "doctorConsultationRotatePhoto").props.onPress();
    const tree = render();
    const image = nodes(tree).find((node) => node.type === "Image");
    assert.equal(image.props.style.at(-1).transform[0].rotate, `${angle}deg`);
    assert.equal(image.props.source.uri, "https://fixture.invalid/photo.jpg");
    assert.deepEqual(nodes(tree).find((node) => node.type === "AnimatedImage").props.style.at(-1),
      angle % 180 ? { width: 600, height: 300 } : { width: 300, height: 150 });
    return tree;
  };
  const sideways = rotate(90);
  const [, rotatedPan, rotatedTap] = nodes(sideways).find((node) => node.type === "GestureDetector").props.gesture;
  rotatedTap.onEndValue({}, true);
  rotatedPan.onChangeValue({ changeX: 999, changeY: -999, numberOfPointers: 1 });
  assert.deepEqual(transform(), [{ translateX: 150 }, { translateY: -300 }, { scale: 2 }]);
  rotate(180);
  assert.deepEqual(transform(), [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  rotate(270);
  rotate(0);
  runtime.unmount();
});

await test("consultation media saves with add-only access and removes partial files on failure or session change", async () => {
  const runtime = hooks();
  const uri = "https://media.fixture.invalid/download?signature=fixture";
  const files = [];
  const saved = [];
  let granted = false;
  let token = "patient";
  let onSessionChange;
  let transfer = async () => {};
  class File {
    static async downloadFileAsync(url, destination, { signal }) {
      assert.equal(url, uri);
      destination.exists = true;
      await transfer(signal);
      return destination;
    }
    constructor(cache, name) {
      this.uri = `file:///${cache}/${name}`;
      this.size = 2048;
      files.push(this);
    }
    delete() { this.exists = false; }
  }
  const { useConsultationMediaDownload } = evaluate(
    "src/features/doctor-consultation/useConsultationMediaDownload.ts",
    {
      react: runtime,
      "react-native": { Platform: { OS: "ios" } },
      "expo-crypto": { randomUUID: () => "unique" },
      "expo-file-system": { File, Paths: { cache: "cache" } },
      "expo-modules-core": { requireOptionalNativeModule: (name) => {
        assert.equal(name, "ExpoMediaLibraryNext");
        return {};
      } },
      "expo-media-library": {
        requestPermissionsAsync: async (writeOnly, types) => {
          assert.equal(writeOnly, true);
          assert.deepEqual(types, []);
          return { granted };
        },
        Asset: { create: async (file) => saved.push(file) },
      },
      "../../lib/native-permissions": { runNativePermission: (work) => work() },
      "../../lib/tokenStore": { tokenStore: {
        getToken: () => token,
        subscribeSession: (listener) => {
          onSessionChange = listener;
          return () => { onSessionChange = undefined; };
        },
      } },
    }
  );
  const render = () => runtime.render(useConsultationMediaDownload);
  const download = (type) => render().download(type, async () => uri);
  await render().download("video/mp4", () => assert.fail("Permission is needed before requesting a link"));
  assert.equal(render().status, "permission");
  assert.equal(files.length, 0);
  granted = true;
  await Promise.all([download("video/mp4"), download("video/mp4")]);
  assert.equal(render().status, "saved");
  assert.deepEqual(saved, ["file:///cache/asinu-video-tu-van-unique.mp4"]);
  assert.equal(files.length, 1);
  assert.equal(files[0].exists, false);
  await download("image/png");
  assert.equal(saved.at(-1), "file:///cache/asinu-anh-tu-van-unique.png");
  transfer = async () => { throw new Error("connection lost"); };
  await download("image/jpeg");
  assert.equal(render().status, "failed");
  assert.equal(files.at(-1).exists, false);
  transfer = async (signal) => {
    token = "new-patient";
    onSessionChange();
    assert.equal(signal.aborted, true);
  };
  await download("image/jpeg");
  assert.equal(render().status, "idle");
  assert.equal(files.at(-1).exists, false);
  assert.equal(saved.length, 2);
  runtime.unmount();
});

await test("consultation uploads send readable native files for voice and iPhone photos", async () => {
  const removed = [];
  const audioModes = [];
  class NativeFile {
    constructor(location, name) {
      this.name = name ?? location.split("/").at(-1);
      this.exists = true;
    }
    async bytes() {
      return this.content ?? Uint8Array.of(1);
    }
    write(encoded, { encoding }) {
      assert.equal(encoding, "base64");
      this.content = Buffer.from(encoded, "base64");
    }
    delete() {
      removed.push(this.name);
    }
  }
  class Multipart {
    parts = new Map();
    append(name, value) {
      assert.ok(typeof value === "string" || value instanceof NativeFile);
      this.parts.set(name, value);
    }
  }
  const h = harness("vi", { status: "in_progress" }, {
    File: NativeFile,
    FormData: Multipart,
    imagePicker: {
      requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
      launchImageLibraryAsync: async (options) => {
        assert.equal(options.base64, true);
        return { assets: [{ uri: "file:///picked.heic", base64: "/9j/AA==" }] };
      },
    },
    audio: {
      requestPermissionsAsync: async () => ({ granted: true }),
      setAudioModeAsync: async (mode) => audioModes.push(mode.allowsRecordingIOS),
      RecordingOptionsPresets: { HIGH_QUALITY: {} },
      Recording: {
        createAsync: async () => ({
          recording: {
            stopAndUnloadAsync: async () => {},
            getURI: () => "file:///recording.m4a",
          },
        }),
      },
    },
  });
  const press = (tree, key) => {
    nodes(tree).find((node) => node.props.accessibilityLabel === h.t(key)).props.onPress();
  };
  try {
    press(await h.settle(), "doctorConsultationAttachPhoto");
    await h.settle();
    const photo = h.calls.find(({ url }) => url.includes("/attachments?"));
    const photoFile = photo.input.body.parts.get("file");
    assert.match(photoFile.name, /\.jpg$/);
    assert.deepEqual(await photoFile.bytes(), Buffer.from("/9j/AA==", "base64"));
    assert.deepEqual(removed, [photoFile.name]);

    press(h.render(), "doctorConsultationRecordVoice");
    await h.settle();
    await h.advanceTime(1200);
    press(h.render(), "doctorConsultationStopVoice");
    await h.settle();
    const voice = h.calls.find(({ url }) => url.endsWith("/voice"));
    assert.equal(voice.input.body.parts.get("file").name, "recording.m4a");
    assert.equal(voice.input.body.parts.get("tenant_id"), "clinic-demo");
    assert.equal(voice.input.body.parts.get("duration_ms"), "1200");
    assert.deepEqual(audioModes, [true, false]);
    assert.ok(photo.input.headers["X-Client-Message-Id"]);
    assert.ok(voice.input.headers["X-Client-Message-Id"]);
  } finally {
    h.cleanup();
  }
});

for (const language of ["vi", "en"])
  await test(`${language}: a newly queued task without status is syncing, never completed or permanently closed`, async () => {
    const h = harness(language);
    try {
      const tree = await h.settle();
      assert.ok(h.texts(tree).includes(h.t("doctorConsultationStatusSyncingHint")));
      assert.ok(
        !h.texts(tree).includes(h.t("doctorConsultationStatus_completed"))
      );
      assert.ok(
        !h.texts(tree).includes(h.t("doctorConsultationConversationClosed"))
      );
      assert.equal(
        h.composer(tree),
        undefined,
        "Unknown status never bypasses server write permissions"
      );
      assert.ok(
        nodes(tree).some(
          (n) => n.props.accessibilityLabel === h.t("common:retry")
        )
      );
    } finally {
      h.cleanup();
    }
  });

await test("unknown status keeps polling with WebSocket connected and opens the same task once assigned", async () => {
  const h = harness();
  try {
    await h.settle();
    await h.socketOpen();
    h.status({ status: "assigned", rateable: false });
    const tree = await h.poll();
    assert.ok(h.composer(tree));
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationChatProgress.assigned")));
    assert.ok(
      !h.texts(tree).includes(h.t("doctorConsultationStatus_completed"))
    );
    assert.equal(
      h.calls.filter(({ input, url }) => input?.method === "POST" && !isEncryptionSessionRequest(url)).length,
      0,
      "Refreshing does not create a case or send a message"
    );
  } finally {
    h.cleanup();
  }
});

await test("queued -> assigned still polls while chat is connected, before the expert accepts", async () => {
  const h = harness("vi", { status: "queued", rateable: false });
  try {
    await h.settle();
    await h.socketOpen();
    h.status({ status: "assigned", rateable: false });
    assert.ok(
      h.texts(await h.poll()).includes(h.t("doctorConsultationChatProgress.assigned"))
    );
  } finally {
    h.cleanup();
  }
});

await test("fallback backs off and only fetches Doctor status when the task revision changes", async () => {
  const h = harness("vi", { status: "in_progress", rateable: false });
  const messageLoads = () => h.calls.filter(({ url }) => url.includes("view=messages")).length;
  const statusLoads = () => h.calls.filter(({ url }) => url.includes("/messages?") && !url.includes("view=messages")).length;
  h.revision("accepted");
  try {
    await h.settle();
    await h.advanceTime(4_999);
    assert.equal(messageLoads(), 0);
    await h.advanceTime(1);
    assert.equal(messageLoads(), 1);
    await h.advanceTime(9_999);
    assert.equal(messageLoads(), 1);
    await h.advanceTime(1);
    assert.equal(messageLoads(), 2);
    assert.equal(statusLoads(), 1);

    h.revision("completed");
    h.status({ status: "completed", rateable: true });
    const tree = await h.advanceTime(20_000);
    assert.equal(messageLoads(), 3);
    assert.equal(statusLoads(), 2);
    assert.equal(h.composer(tree), undefined);
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationConversationClosed")));
    await h.advanceTime(30_000);
    assert.equal(statusLoads(), 2);
  } finally {
    h.cleanup();
  }
});

await test("repeated short WebSocket connections use increasing, staggered retry delays", async () => {
  const active = { status: "in_progress", rateable: false };
  const early = harness("vi", active, { random: () => 0 });
  const late = harness("vi", active, { random: () => 0.999 });
  try {
    await early.settle();
    await late.settle();
    early.sockets[0].close();
    late.sockets[0].close();
    await early.advanceTime(4_000);
    await late.advanceTime(4_000);
    assert.equal(early.sockets.length, 2);
    assert.equal(late.sockets.length, 1);
    await late.advanceTime(2_000);
    assert.equal(late.sockets.length, 2);

    early.sockets[1].onopen();
    early.sockets[1].close();
    await early.advanceTime(7_999);
    assert.equal(early.sockets.length, 2);
    await early.advanceTime(1);
    assert.equal(early.sockets.length, 3);
  } finally {
    early.cleanup();
    late.cleanup();
  }
});

await test("lifecycle WebSocket updates refresh an active conversation into a real completed state", async () => {
  const h = harness("vi", { status: "in_progress", rateable: false });
  try {
    assert.ok(h.composer(await h.settle()));
    await h.socketOpen();
    h.status({ status: "completed", rateable: true });
    const tree = await h.lifecycle();
    assert.equal(h.composer(tree), undefined);
    assert.ok(
      !h.texts(tree).includes(h.t("doctorConsultationStatus_completed"))
    );
    assert.ok(
      h.texts(tree).includes(h.t("doctorConsultationConversationClosed"))
    );
    const closedNotice = nodes(tree).find((node) =>
      node.type === "Text" && node.props.children === h.t("doctorConsultationConversationClosed")
    );
    assert.equal(closedNotice.props.style[0].textAlign, "left");
    assert.ok(nodes(tree).some((node) => node.type === "Image" && node.props.source === "Asinu locked consultation image"));
  } finally {
    h.cleanup();
  }
});

await test("reconnecting WebSocket refreshes lifecycle changes missed while disconnected", async () => {
  const h = harness("vi", { status: "in_progress", rateable: false });
  try {
    assert.ok(h.composer(await h.settle()));
    await h.socketOpen();
    h.status({ status: "completed", rateable: true });
    assert.equal(h.composer(await h.socketOpen()), undefined);
  } finally {
    h.cleanup();
  }
});

await test("background closes the task socket and foreground reconnects it", async () => {
  const h = harness("vi", { status: "in_progress", rateable: false });
  try {
    await h.settle();
    await h.socketOpen();
    assert.equal(h.sockets.length, 1);
    await h.appState("background");
    assert.equal(h.sockets[0].closed, true);
    await h.appState("active");
    assert.equal(h.sockets.length, 2);
  } finally {
    h.cleanup();
  }
});

await test("leaving the consultation closes its socket even when the route remains mounted", async () => {
  const h = harness("vi", { status: "in_progress", rateable: false });
  try {
    await h.settle();
    await h.socketOpen();
    await h.focus(false);
    assert.equal(h.sockets[0].closed, true);
    assert.equal(h.sockets.length, 1);
    await h.focus(true);
    assert.equal(h.sockets.length, 2);
    assert.equal(h.sockets[1].closed, undefined);
  } finally {
    h.cleanup();
  }
});

for (const status of [
  "cancelled",
  "expired",
  "failed",
  "forwarded",
  "emergency_referred",
])
  await test(`${status}: read-only conversations display their closed notice without a status banner`, async () => {
    const h = harness("vi", { status, rateable: false });
    try {
      const tree = await h.settle();
      assert.equal(h.composer(tree), undefined);
      assert.ok(
        !h.texts(tree).includes(h.t(`doctorConsultationStatus_${status}`))
      );
      assert.ok(
        h.texts(tree).includes(h.t("doctorConsultationConversationClosed"))
      );
      const continueSearch = nodes(tree).find(({ props }) =>
        props.accessibilityLabel === h.t("doctorConsultationContinueFindingDoctor")
      );
      assert.equal(Boolean(continueSearch), status === "expired");
      if (continueSearch) {
        const busyModal = nodes(tree).find(({ type }) => type?.name === "ConsultationBusyModal");
        assert.ok(busyModal);
        const renderedModal = busyModal.type(busyModal.props);
        assert.equal(renderedModal.type, "BusyModal");
        assert.equal(renderedModal.props.animationType, "fade");
        assert.equal(renderedModal.props.children.props.style[0].justifyContent, "center");
        assert.ok(!nodes(renderedModal).some(({ type }) => type === "Blur"));
        const keepWaiting = nodes(renderedModal).find(({ props }) =>
          props.accessibilityLabel === h.t("doctorConsultationKeepWaiting")
        );
        keepWaiting.props.onPress();
        assert.deepEqual(h.navigation, []);
        assert.equal(h.calls.filter(({ url }) => url.endsWith("/retry")).length, 0);
        assert.ok(!nodes(await h.settle()).some(({ type }) => type?.name === "ConsultationBusyModal"));
        continueSearch.props.onPress();
        await h.settle();
        assert.deepEqual(h.navigation, ["/doctor-consultation"]);
      }
    } finally {
      h.cleanup();
    }
  });

await test("the paid retry updates from waiting to a replacement without another search", async () => {
  let retryStarted = false;
  let waiting = true;
  const retry = { task_id: "retry-task", tenant_id: "fixture-clinic" };
  const h = harness("vi", { status: "expired", rateable: false }, {
    retryResponse: () => {
      retryStarted = true;
      return { ...retry, waiting_for_doctor: true };
    },
    paidRetryState: () => {
      if (retryStarted) return waiting ? { paid_retry_waiting: true } : { paid_retry: retry };
    },
    nativeBlur: true,
  });
  try {
    const findAction = (tree) => nodes(tree).find(({ props }) =>
      props.accessibilityLabel === h.t("doctorConsultationContinueFindingDoctor")
    );
    const busyModal = nodes(await h.settle()).find(({ type }) => type?.name === "ConsultationBusyModal");
    const renderedModal = busyModal.type(busyModal.props);
    assert.ok(nodes(renderedModal).some(({ type }) => type === "Blur"));
    const action = findAction(renderedModal);
    action.props.onPress();
    action.props.onPress();
    let tree = await h.settle();
    assert.equal(h.calls.filter(({ url }) => url.endsWith("/retry")).length, 1);
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationPaidRetryWaiting")));
    assert.deepEqual(h.navigation, []);
    assert.equal(findAction(tree), undefined);
    await h.socketOpen();
    waiting = false;
    tree = await h.advanceTime(15_000);
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationPaidRetryCreated")));
    assert.equal(findAction(tree), undefined);
    nodes(tree).find(({ props }) => props.accessibilityLabel === h.t("doctorConsultationOpenPaidRetry")).props.onPress();
    await h.settle();
    assert.deepEqual(h.navigation, [{
      pathname: "/doctor-consultation/[taskId]",
      params: { taskId: "retry-task", tenantId: "fixture-clinic" },
    }]);
    assert.ok(h.calls.every(({ input, url }) =>
      input?.method !== "POST" || isEncryptionSessionRequest(url) || url.endsWith("/retry")
    ));
    assert.equal(h.calls.filter(({ url }) => url.endsWith("/retry")).length, 1);
  } finally {
    h.cleanup();
  }
});

await test("reopening an expired consultation with a replacement shows the link even if the status service is offline", async () => {
  for (const status of [{ status: "expired", rateable: false }, null]) {
    const h = harness("vi", status, {
      paidRetryState: () => ({ paid_retry: { task_id: "existing-retry", tenant_id: "other-clinic" } }),
    });
    try {
      const tree = await h.settle();
      assert.equal(h.composer(tree), undefined);
      assert.ok(!nodes(tree).some(({ type, props }) => type?.name === "ConsultationBusyModal" ||
        props.accessibilityLabel === h.t("doctorConsultationContinueFindingDoctor")));
      nodes(tree).find(({ props }) => props.accessibilityLabel === h.t("doctorConsultationOpenPaidRetry")).props.onPress();
      assert.deepEqual(h.navigation, [{
        pathname: "/doctor-consultation/[taskId]",
        params: { taskId: "existing-retry", tenantId: "other-clinic" },
      }]);
      assert.ok(!h.calls.some(({ url }) => url.endsWith("/retry")));
    } finally {
      h.cleanup();
    }
  }
});

await test("closed conversations omit repeated status labels in both themes", async () => {
  for (const isDark of [false, true]) {
    for (const status of ["completed", "expired"]) {
      const h = harness("vi", { status, rateable: false }, { isDark });
      try {
        const text = h.texts(await h.settle());
        assert.ok(!text.includes(h.t(`doctorConsultationStatus_${status}`)));
        assert.equal(text.filter((value) => value === h.t("doctorConsultationConversationClosed")).length, 1);
      } finally {
        h.cleanup();
      }
    }
  }
});

await test("completed follow-up stays messageable only within the server-approved window", async () => {
  const deadline = new Date(Date.now() + 600_000);
  const h = harness("vi", {
    status: "completed",
    rateable: true,
    follow_up_open: true,
    follow_up_until: deadline.toISOString(),
  });
  try {
    const tree = await h.settle();
    const date = deadline.toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const time = deadline.toLocaleTimeString("vi-VN", {
      hour: "numeric",
      minute: "2-digit",
    });
    const deadlineLabel = `${date}, ${time}`;
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationFollowUpWindow", { deadline: deadlineLabel })));
    const composer = h.composer(tree);
    const resultEntry = nodes(tree).find((node) => node.type === "IvrEntry");
    let focused = false;
    composer.props.ref.current = {
      focus() {
        focused = true;
      },
    };
    resultEntry.props.onAskDoctor();
    assert.equal(focused, true);

    const expired = await h.advanceTime(600_100);
    assert.equal(nodes(expired).find((node) => node.type === "IvrEntry").props.onAskDoctor, undefined);
    assert.ok(h.texts(expired).includes(h.t("doctorConsultationConversationClosed")));
  } finally {
    h.cleanup();
  }
});

await test("follow-up actions focus the same chat and close the completed case immediately", async () => {
  const h = harness("vi", {
    status: "completed",
    rateable: true,
    follow_up_open: true,
    follow_up_until: new Date(Date.now() + 600_000).toISOString(),
  });
  try {
    h.messages([{
      id: "earlier",
      sender_type: "doctor",
      content: "Lời tư vấn trước đó.",
      created_at: new Date().toISOString(),
    }]);
    const tree = await h.settle();
    const action = (key) => nodes(tree).find((node) =>
      node.type === "Button" && h.texts(node).includes(h.t(key))
    );
    const composer = h.composer(tree);
    let focused = false;
    composer.props.ref.current = { focus: () => { focused = true; }, blur() {} };
    action("doctorConsultationFollowUpAsk").props.onPress();
    assert.equal(focused, true);
    action("doctorConsultationFollowUpEnd").props.onPress();
    const closed = await h.settle();
    const request = h.calls.find(({ url }) => url.endsWith("/follow-up/close"));
    assert.equal(request.url, "/api/doctor/tasks/new-task/follow-up/close");
    assert.equal(h.composer(closed), undefined);
    assert.equal(nodes(closed).find(({ type }) => type === "Keyboard").props.enabled, false);
    assert.ok(h.texts(closed).includes(h.t("doctorConsultationConversationClosed")));
    const transcript = nodes(closed).find(({ type }) => type === "Scroll");
    assert.ok(h.texts(transcript).includes("Lời tư vấn trước đó."));
    const offset = (y) => ({
      nativeEvent: { contentSize: { height: 1000 }, contentOffset: { y }, layoutMeasurement: { height: 400 } },
    });
    const scrollCount = h.scrolls.length;
    transcript.props.onScrollBeginDrag();
    transcript.props.onScroll(offset(550));
    transcript.props.onContentSizeChange();
    transcript.props.onScrollEndDrag(offset(200));
    transcript.props.onContentSizeChange();
    assert.equal(h.scrolls.length, scrollCount, "Updates cannot pull a reader back down after closing.");
    transcript.props.onMomentumScrollBegin();
    transcript.props.onMomentumScrollEnd(offset(600));
    transcript.props.onContentSizeChange();
    assert.deepEqual(h.scrolls.at(-1), { end: true });
    assert.equal(h.scrolls.length, scrollCount + 1);
    assert.ok(h.toasts.some(({ message, type }) => message === h.t("doctorConsultationFollowUpEnded") && type === "success"));
  } finally {
    h.cleanup();
  }
});

await test("a read-only encrypted transcript stays at the reader's scroll position when its content resizes", async () => {
  const runtime = hooks();
  const text = "Lời tư vấn đã lưu.";
  const { EncryptedConsultationChat } = evaluate(
    "src/features/doctor-consultation/EncryptedConsultationChat.tsx",
    {
      react: runtime,
      "@expo/vector-icons": { Ionicons: "Icon" },
      "expo-router": { Stack: { Screen: "Stack" } },
      "react-i18next": { useTranslation: () => ({ t: (key) => key }) },
      "react-native": {
        KeyboardAvoidingView: "Keyboard", Platform: { OS: "ios" },
        ScrollView: "Scroll", Pressable: "Button", StyleSheet: { create: (style) => style }, View: "View",
      },
      "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
      "../../components/LoadingIndicator": { LoadingIndicator: "Spinner" },
      "../../components/Screen": { ChristmasBackdrop: "ChristmasBackdrop" },
      "../../components/ScaledText": { ScaledText: "Text" },
      "../../components/ScaledTextInput": { ScaledTextInput: "Input" },
      "../../components/ScreenHeaderButton": { ScreenBackButton: "Back" },
      "../../hooks/useGuardedRouter": { useGuardedRouter: () => ({ back() {} }) },
      "../../hooks/useThemeColors": { useThemeColors: () => ({ colors: {} }) },
      "./use-consultation-scroll": evaluate("src/features/doctor-consultation/use-consultation-scroll.ts", { react: runtime }),
      "./native-encrypted-chat": {
        async openNativeEncryptedChat({ onMessages }) {
          onMessages([{ id: "previous", text, own: false, timestamp: Date.now() }]);
          return { recoveryExists: true, verified: true, async close() {} };
        },
      },
    },
  );
  const render = () => runtime.render(() => EncryptedConsultationChat({
    taskId: "closed-task", tenantId: "fixture", session: { mode: "encrypted", can_send: false },
  }));
  try {
    render();
    await tick();
    const tree = render();
    assert.equal(nodes(tree).find(({ type }) => type === "Keyboard").props.enabled, false);
    assert.ok(!nodes(tree).some(({ type }) => type === "Input"));
    const transcript = nodes(tree).find(({ type }) => type === "Scroll");
    assert.ok(nodes(transcript).some((node) => node.type === "Text" && node.props.children === text));
    let bottomJumps = 0;
    transcript.props.ref.current = { scrollToEnd: () => bottomJumps++ };
    transcript.props.onContentSizeChange();
    transcript.props.onScrollBeginDrag();
    transcript.props.onContentSizeChange();
    transcript.props.onScrollEndDrag({
      nativeEvent: { contentSize: { height: 1000 }, contentOffset: { y: 200 }, layoutMeasurement: { height: 400 } },
    });
    transcript.props.onContentSizeChange();
    assert.equal(bottomJumps, 1);
  } finally {
    runtime.unmount();
  }
});

await test("stars open a keyboard-aware rating dialog and a saved rating stays visible", async () => {
  const h = harness("vi", { status: "completed", rateable: true });
  try {
    const starButtons = (tree) => nodes(tree).filter((node) =>
      node.type === "Button" && ["star", "star-outline"].includes(node.props.children?.props?.name)
    );
    const thread = await h.settle();
    const field = (tree) => nodes(tree).find((node) =>
      node.type === "Input" && node.props.placeholder === h.t("doctorConsultationRatingPlaceholder")
    );
    assert.equal(field(thread), undefined);
    starButtons(thread)[4].props.onPress();
    const modal = () => nodes(h.render()).find((node) => node.type === "RatingModal");
    const dialog = modal();
    assert.equal(nodes(dialog).find((node) => node.type === "Keyboard").props.behavior, "padding");
    assert.equal(nodes(dialog).find((node) => node.type === "Scroll").props.keyboardShouldPersistTaps, "handled");
    assert.equal(field(dialog).props.multiline, true);
    assert.equal(starButtons(dialog)[4].props.accessibilityState.selected, true);
    starButtons(dialog)[3].props.onPress();
    field(modal()).props.onChangeText("  Tư vấn rõ ràng  ");
    const submit = nodes(modal()).find((node) => node.props?.accessibilityLabel === h.t("doctorConsultationSubmitRating"));
    submit.props.onPress();
    submit.props.onPress();
    const ratings = h.calls.filter(({ url }) => url.endsWith("/rating"));
    assert.equal(ratings.length, 1);
    assert.equal(ratings[0].input.body.score, 4);
    assert.equal(ratings[0].input.body.comment, "Tư vấn rõ ràng");
    assert.ok(h.texts(await h.settle()).includes(h.t("doctorConsultationRatingSuccess")));
    assert.equal(modal(), undefined);

    const reopened = harness("vi", { status: "completed", rateable: false, rating_score: 4 });
    try {
      const tree = await reopened.settle();
      assert.equal(nodes(tree).filter((node) => node.type === "Icon" && node.props.name === "star").length, 4);
      assert.equal(starButtons(tree).length, 0);
      assert.ok(!reopened.texts(tree).includes(reopened.t("doctorConsultationSubmitRating")));
    } finally {
      reopened.cleanup();
    }
  } finally {
    h.cleanup();
  }
});

await test("persisted lifecycle fallback unlocks assigned tasks when the remote status is unavailable", async () => {
  const h = harness();
  h.fallback({ status: "assigned" });
  try {
    assert.ok(h.composer(await h.settle()));
  } finally {
    h.cleanup();
  }
});

await test("unavailable status and fallback remain unknown and Retry can recover without a new consultation", async () => {
  const h = harness();
  h.failList(true);
  try {
    let tree = await h.settle();
    assert.ok(
      !h.texts(tree).includes(h.t("doctorConsultationStatus_completed"))
    );
    h.failList(false);
    h.status({ status: "assigned", rateable: false });
    await nodes(tree)
      .find((n) => n.props.accessibilityLabel === h.t("common:retry"))
      .props.onPress();
    tree = await h.settle();
    assert.ok(h.composer(tree));
  } finally {
    h.cleanup();
  }
});

await test("polling and realtime bursts do not overlap the initial pending request", async () => {
  const h = harness();
  let resolve;
  h.hold(
    new Promise((done) => {
      resolve = done;
    })
  );
  try {
    await h.settle();
    await h.socketOpen();
    await h.poll();
    await h.poll();
    await h.lifecycle();
    assert.equal(h.calls.filter((c) => c.url.includes("/messages?")).length, 1);
    h.hold(null);
    resolve();
    await h.settle();
    h.status({ status: "assigned", rateable: false });
    assert.ok(h.composer(await h.poll()));
  } finally {
    h.cleanup();
  }
});

await test("temporary lifecycle outage preserves a typed reply until the known active status returns", async () => {
  const h = harness("vi", { status: "assigned", rateable: false });
  try {
    let tree = await h.settle();
    h.composer(tree).props.onChangeText("Nội dung đang soạn.");
    await h.settle();
    h.status(null);
    tree = await h.lifecycle();
    assert.equal(h.composer(tree), undefined);
    h.status({ status: "assigned", rateable: false });
    tree = await h.poll();
    assert.equal(h.composer(tree).props.value, "Nội dung đang soạn.");
  } finally {
    h.cleanup();
  }
});

for (const language of ["vi", "en"]) await test(`${language}: chat updates its single system message once a minute while waiting for the specialist`, async () => {
  const h = harness(language, { status: "queued" });
  const doctor = { id: "progress-expert", name: "Dr. Nguyen", avatar_url: null };
  const progress = (tree) => nodes(tree).filter((node) => node.props.testID === "consultation-chat-progress");
  const copy = (key) => h.t(`doctorConsultationChatProgress.${key}`, { name: doctor.name });
  const check = (tree, ...keys) => {
    const cards = progress(tree);
    assert.equal(cards.length, 1);
    assert.deepEqual(h.texts(cards[0]).filter(Boolean), [h.t("doctorConsultationSystem"), ...keys.map(copy)]);
    assert.ok(nodes(cards[0]).some((node) => node.type === "Image" && node.props.source === "Asinu consultation image"));
  };
  try {
    check(await h.settle(), "received", "support0");
    check(await h.advanceTime(59_999), "received", "support0");
    check(await h.advanceTime(1), "received", "support1");
    check(await h.advanceTime(59_999), "received", "support1");
    check(await h.advanceTime(1), "received", "support2");
    h.status({ status: "accepted", doctor });
    check(await h.lifecycle(), "acceptedNamed", "support0");
    h.status({ status: "in_progress" });
    check(await h.lifecycle(), "reviewing", "support0");
    await h.appState("background");
    check(await h.advanceTime(120_000), "reviewing", "support0");
    await h.appState("active");
    check(await h.advanceTime(59_999), "reviewing", "support0");
    check(await h.advanceTime(1), "reviewing", "support1");
    h.messages([
      { id: "system-1", sender_type: "system", content: "Queue update.", created_at: new Date().toISOString() },
    ]);
    check(await h.chatChange({}), "reviewing", "support1");
    const specialistReply = { id: "doctor-1", sender_type: "doctor", content: "I have reviewed your case.", created_at: new Date().toISOString() };
    h.messages([specialistReply]);
    assert.equal(progress(await h.chatChange({})).length, 0);
    assert.equal(progress(await h.advanceTime(60_000)).length, 0);
    h.status({ status: "waiting_user" });
    assert.equal(progress(await h.lifecycle()).length, 0);
    const patientReply = { id: "patient-1", sender_type: "patient", message_type: "reply", content: "I have more to share.", created_at: new Date().toISOString() };
    h.messages([specialistReply, patientReply]);
    check(await h.chatChange({}), "waitingDoctor", "messageReceived");
    check(await h.advanceTime(59_999), "waitingDoctor", "messageReceived");
    check(await h.advanceTime(1), "waitingDoctor", "support1");
    h.messages([specialistReply, patientReply, { ...specialistReply, id: "doctor-2" }]);
    assert.equal(progress(await h.chatChange({})).length, 0);
    h.messages([specialistReply, patientReply]);
    h.status({ status: "completed", follow_up_open: true });
    assert.equal(progress(await h.lifecycle()).length, 0);
    h.messages([specialistReply, { ...patientReply, id: "patient-follow-up", message_type: "follow_up" }]);
    check(await h.chatChange({}), "waitingDoctor", "messageReceived");
    h.status({ status: "completed", follow_up_open: false });
    assert.equal(progress(await h.lifecycle()).length, 0);
  } finally {
    h.cleanup();
  }
});

console.log(
  `Doctor conversation lifecycle: ${checks} runtime regressions passed.`
);

await test("completed consultations do not show the consult-again action in chat", async () => {
  const h = harness("vi", { status: "completed", rateable: true });
  try {
    assert.ok(!h.texts(await h.settle()).includes(h.t("doctorReconsult")));
  } finally {
    h.cleanup();
  }
});

await test("a completed consultation shows only the summary fields the doctor filled in", async () => {
  for (const [summary, hasNextSteps] of [
    [{ assessment: "   " }, false],
    [{ assessment: "   ", next_steps: "Synthetic next steps" }, true],
  ]) {
    const h = harness("vi", { status: "completed", consultation_summary: summary });
    try {
      const texts = h.texts(await h.settle());
      assert.equal(texts.includes(h.t("doctorConsultationOutcomeTitle")), hasNextSteps);
      assert.equal(texts.includes(h.t("doctorConsultationOutcomeNextSteps")), hasNextSteps);
      assert.ok(!texts.includes(h.t("doctorConsultationOutcomeAssessment")));
    } finally {
      h.cleanup();
    }
  }
});

const callButton = (tree, label) =>
  nodes(tree).find((node) => node.type === "Button" && node.props.accessibilityLabel === label);

const assignedDoctor = {
  id: "expert-1",
  name: "Chuyên gia kiểm thử",
  avatar_url: "https://fixture.invalid/expert.jpg",
};

await test("an automatically assigned doctor is visible in the chat only after accepting the consultation", async () => {
  const pending = { status: "assigned", doctor: assignedDoctor, call_available: true };
  const h = harness("vi", pending, { patientCallControls: true });
  const profileLabel = h.t("doctorProfileOpenNamed", { name: assignedDoctor.name });
  try {
    let tree = await h.settle();
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationChatProgress.assigned")));
    assert.ok(!h.texts(tree).includes(assignedDoctor.name));
    assert.ok(!nodes(tree).some((node) => node.props.accessibilityLabel === profileLabel ||
      node.props.source?.uri === assignedDoctor.avatar_url));
    assert.equal(callButton(tree, h.t("doctorConsultationVoiceCall")).props.disabled, true);

    await h.socketOpen();
    h.status({ ...pending, status: "in_progress" });
    tree = await h.lifecycle();
    assert.ok(h.texts(tree).includes(assignedDoctor.name));
    assert.ok(nodes(tree).some((node) => node.props.accessibilityLabel === profileLabel));
    assert.equal(callButton(tree, h.t("doctorConsultationVoiceCall")).props.disabled, false);
  } finally {
    h.cleanup();
  }
});

await test("each specialist message shows its author, including after a removed message", async () => {
  const h = harness("vi", { status: "in_progress", call_available: true, doctor: assignedDoctor });
  const content = "Ca tư vấn của bạn đang được ưu tiên xử lý.";
  const date = "2026-11-19T01:00:00.000Z";
  const reply = "Chào bạn";
  const previousDoctorReply = "Tôi đã chuyển ca tư vấn.";
  h.messages([
    { id: "1", content, sender_type: "doctor", sender_ref: "doctor-sla-worker", created_at: date },
    { id: "2", content: "", sender_type: "doctor", sender_ref: assignedDoctor.id, created_at: date, is_deleted: true },
    { id: "3", content: reply, sender_type: "doctor", sender_ref: assignedDoctor.id, created_at: date },
    { id: "4", content: previousDoctorReply, sender_type: "doctor", sender_ref: "expert-previous", created_at: date },
  ]);
  const tree = await h.settle();
  assert.ok(h.texts(tree).includes(h.t("doctorConsultationSystem")));
  assert.ok(h.texts(tree).includes(content));
  const bubbleTexts = (message) => h.texts(nodes(tree).find((node) =>
    node.type === "Button" && h.texts(node).includes(message)
  ));
  assert.ok(bubbleTexts(h.t("doctorConsultationMessageUnsent")).includes(assignedDoctor.name));
  assert.ok(bubbleTexts(reply).includes(assignedDoctor.name));
  assert.ok(bubbleTexts(previousDoctorReply).includes(h.t("doctorConsultationDoctor")));
  assert.ok(!bubbleTexts(previousDoctorReply).includes(assignedDoctor.name));
  assert.equal(h.texts(tree).filter((text) => text === h.t("doctorConsultationDoctor")).length, 1);
  assert.equal(nodes(tree).filter((node) =>
    node.type === "Image" && node.props.source.uri === assignedDoctor.avatar_url
  ).length, 3);
  assert.ok(!h.texts(tree).includes("Hủy ca tư vấn"));
  assert.equal(h.texts(tree).filter((text) => text === h.t("doctorConsultationExpertStatusUnknown")).length, 1);
  assert.equal(h.calls.filter((call) => call.url.endsWith("/cancel")).length, 0);
  h.cleanup();
});

await test("the profile folds career details and opens patient reviews from the rating", async () => {
  const runtime = hooks();
  let closed = 0;
  const scrolls = [];
  const { ProfessionalProfileModal } = evaluate("src/features/doctor-consultation/ProfessionalProfileModal.tsx", {
    react: runtime,
    "@expo/vector-icons": { Ionicons: "Icon", MaterialCommunityIcons: "Icon" },
    "react-native": { Image: "Image", Modal: "Modal", Pressable: "Button", ScrollView: "Scroll",
      StyleSheet: { create: (style) => style }, View: "View" },
    "react-i18next": { useTranslation: () => ({ t: (key) => key, i18n: { language: "en" } }) },
    "react-native-safe-area-context": { SafeAreaProvider: "SafeAreaProvider", SafeAreaView: "SafeArea" },
    "react-native-reanimated": { useReducedMotion: () => false },
    "../../components/LoadingIndicator": { LoadingIndicator: "Spinner" },
    "../../components/ScaledText": { ScaledText: "Text" },
    "../../components/ScreenHeaderButton": { ScreenBackButton: "Back" },
    "../../hooks/useThemeColors": { useThemeColors: () => ({ colors: {}, isDark: false }) },
    "../../lib/apiClient": { apiClient: async () => ({ ok: true, data: {
      items: [{ score: 5, comment: "Thoughtful consultation", createdAt: "2026-11-19T01:00:00Z" }],
    } }) },
    "../../lib/appEnv": { isExpertConsultationEnabled: true },
    "./DoctorIdentityCard": { DoctorIdentityCard: "DoctorIdentityCard" },
    "./DoctorReviewCarousel": { DoctorReviewCarousel: "DoctorReviewCarousel" },
  });
  const render = () => runtime.render(() => ProfessionalProfileModal({
    doctor: {
      id: "doctor-demo",
      name: "Demo doctor",
      specialties: ["General practice"],
      professionalProfile: {
        education: ["Demo university"],
        experience: ["Demo consultant · Demo clinic · 2020–2024"],
        careerRecords: { experience: [
          { title: "Demo consultant", detail: "Demo clinic", startYear: 2020, endYear: 2024 },
        ] },
      },
    },
    onClose() { closed += 1; },
  }));
  const tree = render();
  const section = (profile, label) => nodes(profile).find(({ type, props }) =>
    type === "Button" && props.accessibilityLabel === label
  );
  const text = (profile) => nodes(profile).filter(({ type }) => type === "Text").map(({ props }) => props.children);
  assert.equal(tree.props.animationType, "slide");
  assert.equal(tree.props.children.type, "SafeAreaProvider");
  const header = tree.props.children.props.children.props.children[0];
  assert.equal(header.props.children[0].type, "Back");
  header.props.children[0].props.onPress();
  assert.equal(closed, 1);
  assert.deepEqual(nodes(tree).find(({ type }) => type === "DoctorIdentityCard").props.doctor.specialties, ["General practice"]);
  assert.ok(nodes(tree).some(({ type, props }) => type === "Icon" && props.name === "message-star-outline"));
  assert.equal(section(tree, "doctorProfileWorkHistory").props.accessibilityState.expanded, true);
  assert.equal(section(tree, "doctorProfileEducation").props.accessibilityState.expanded, false);
  assert.equal(section(tree, "doctorProfileReviews").props.accessibilityState.expanded, false);
  assert.ok(!text(tree).includes("Demo university"));
  assert.ok(text(tree).includes("Demo consultant"));
  assert.ok(text(tree).includes("Demo clinic · 2020–2024"));
  assert.ok(!text(tree).includes("Demo consultant · Demo clinic · 2020–2024"));
  section(tree, "doctorProfileEducation").props.onPress();
  assert.ok(text(render()).includes("Demo university"));
  section(render(), "doctorProfileWorkHistory").props.onPress();
  assert.ok(!text(render()).includes("Demo consultant"));

  const scroll = nodes(tree).find(({ type }) => type === "Scroll");
  scroll.props.ref.current = { scrollTo: (options) => scrolls.push(options) };
  tree.props.onShow();
  nodes(tree).find(({ type }) => type === "DoctorIdentityCard").props.onOpenReviews();
  await tick();
  const opened = render();
  const reviewRow = section(opened, "doctorProfileReviews");
  assert.equal(reviewRow.props.accessibilityState.expanded, true);
  assert.deepEqual(scrolls, []);
  const reviewSection = nodes(opened).find(({ props }) => props.children?.[0] === reviewRow);
  reviewSection.props.onLayout({ nativeEvent: { layout: { y: 480, height: 190 } } });
  assert.deepEqual(scrolls, [{ y: 480, animated: true }]);
  assert.equal(nodes(opened).find(({ type }) => type === "DoctorReviewCarousel").props.reviews[0].score, 5);
  reviewRow.props.onPress();
  assert.ok(!nodes(render()).some(({ type }) => type === "DoctorReviewCarousel"));
  runtime.unmount();
});

await test("doctor ratings always render five stars and fill only the scored portion", () => {
  const { DoctorRatingStars } = evaluate("src/features/doctor-consultation/DoctorRatingStars.tsx", {
    react: {},
    "@expo/vector-icons": { Ionicons: "Icon" },
    "react-native": { StyleSheet: { create: (style) => style }, View: "View" },
    "../../hooks/useThemeColors": { useThemeColors: () => ({ colors: theme.lightColors }) },
  });
  for (const [rating, expectedWidths] of [[3, [20, 20, 20]], [4.5, [20, 20, 20, 20, 10]], [5, [20, 20, 20, 20, 20]]]) {
    const stars = DoctorRatingStars({ rating, size: 20 }).props.children;
    assert.equal(stars.length, 5);
    const fills = stars.flatMap((star) => {
      const [unfilled, fill] = star.props.children;
      assert.equal(unfilled.props.name, "star");
      assert.ok(unfilled.props.style.opacity < 1);
      return fill ? [fill.props.style[1].width] : [];
    });
    assert.deepEqual(fills, expectedWidths);
  }
});

await test("review slides run without buttons and resume automatically after a swipe", () => {
  const runtime = hooks();
  const moves = [];
  let onAdvance;
  const { DoctorReviewCarousel } = evaluate("src/features/doctor-consultation/DoctorReviewCarousel.tsx", {
    react: runtime,
    "@expo/vector-icons": { Ionicons: "Icon" },
    "react-native": { AppState: { currentState: "active" }, ScrollView: "Scroll",
      AccessibilityInfo: {
        addEventListener: () => ({ remove() {} }),
        isScreenReaderEnabled: async () => false,
      },
      StyleSheet: { create: (style) => style }, View: "View" },
    "react-i18next": { useTranslation: () => ({ t: (key) => key, i18n: { language: "vi" } }) },
    "react-native-reanimated": { useReducedMotion: () => false },
    "../../components/ScaledText": { ScaledText: "Text" },
    "../../hooks/useThemeColors": { useThemeColors: () => ({ colors: theme.lightColors }) },
    "./DoctorRatingStars": { DoctorRatingStars: "DoctorRatingStars" },
  }, {
    setInterval: (work, delay) => { assert.equal(delay, 4500); onAdvance = work; return 1; },
    clearInterval: () => { onAdvance = undefined; },
  });
  const reviews = [
    { score: 3, comment: "First", createdAt: "2026-12-17T12:00:00Z" },
    { score: 5, comment: null, createdAt: "2026-12-16T12:00:00Z" },
  ];
  const render = (inView) => runtime.render(() => DoctorReviewCarousel({ reviews, inView }));
  render(false).props.onLayout({ nativeEvent: { layout: { width: 320 } } });
  assert.ok(!onAdvance);
  const tree = nodes(render(true));
  const carousel = tree.find(({ type }) => type === "Scroll");
  carousel.props.ref.current = { scrollTo: (options) => moves.push(options) };
  assert.equal(carousel.props.snapToInterval, 300);
  assert.ok(!tree.some(({ props }) => props.accessibilityRole === "button"));
  assert.deepEqual(nodes(carousel).filter(({ type }) => type === "DoctorRatingStars").map(({ props }) => props.rating), [3, 5, 3]);
  onAdvance();
  assert.deepEqual(moves.at(-1), { x: 300, animated: true });
  carousel.props.onScroll({ nativeEvent: { contentOffset: { x: 300 } } });
  carousel.props.onScrollBeginDrag();
  render(true);
  assert.ok(!onAdvance);
  carousel.props.onScrollEndDrag();
  render(true);
  onAdvance();
  assert.deepEqual(moves.at(-1), { x: 600, animated: true });
  carousel.props.onMomentumScrollEnd({ nativeEvent: { contentOffset: { x: 600 } } });
  assert.deepEqual(moves.at(-1), { x: 0, animated: false });
  runtime.unmount();
});

await test("the chat header opens the assigned doctor's profile without a separate selection action", async () => {
  const doctor = { ...assignedDoctor, professional_profile: { title: "Demo title", workplace: "Demo clinic" } };
  const h = harness("vi", { status: "in_progress", doctor });
  try {
    let tree = await h.settle();
    const open = nodes(tree).find((node) =>
      node.props.accessibilityLabel === h.t("doctorProfileOpenNamed", { name: doctor.name })
    );
    open.props.onPress();
    tree = await h.settle();
    const profile = nodes(tree).find((node) => node.type === "ProfessionalProfile");
    assert.equal(profile.props.doctor.id, doctor.id);
    assert.deepEqual(profile.props.doctor.professionalProfile, doctor.professional_profile);
    assert.equal(profile.props.onSelect, undefined);
    profile.props.onClose();
    assert.ok(!nodes(await h.settle()).some(({ type }) => type === "ProfessionalProfile"));
  } finally {
    h.cleanup();
  }
});

await test("waiting-user chat shows only the assigned expert's presence, and live presence expires", async () => {
  const h = harness("vi", { status: "waiting_user", doctor: assignedDoctor });
  const availableUntil = new Date(Date.now() + 45_000).toISOString();
  try {
    h.doctorPresence({ doctor_ref: assignedDoctor.id, status: "offline", expires_at: null });
    let tree = await h.settle();
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationExpertOffline")));
    assert.ok(!h.texts(tree).includes(h.t("doctorConsultationStatus_waiting_user")));
    assert.ok(h.composer(tree));
    await h.socketOpen();
    tree = await h.presenceEvent({ doctor_ref: "other-expert", status: "online", expires_at: availableUntil });
    assert.ok(!h.texts(tree).includes(h.t("doctorConsultationExpertOnline")));
    tree = await h.presenceEvent({ doctor_ref: assignedDoctor.id, status: "online", expires_at: availableUntil });
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationExpertOnline")));
    tree = await h.presenceEvent({ doctor_ref: "other-expert", status: "offline", expires_at: null });
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationExpertOnline")));
    tree = await h.presenceEvent({ doctor_ref: assignedDoctor.id, status: "offline", expires_at: null });
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationExpertOffline")));
    tree = await h.presenceEvent({ doctor_ref: assignedDoctor.id, status: "online", expires_at: availableUntil });
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationExpertOnline")));
    tree = await h.advanceTime(46_000);
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationExpertOffline")));
    assert.ok(!h.texts(tree).includes(h.t("doctorConsultationExpertOnline")));
  } finally {
    h.cleanup();
  }
});

await test("the patient sees an active shift when the expert's live connection is unavailable", async () => {
  const status = {
    status: "waiting_user",
    doctor: { ...assignedDoctor, on_duty_expires_at: new Date(Date.now() + 90_000).toISOString() },
  };
  const h = harness("vi", status);
  try {
    h.doctorPresence({ doctor_ref: assignedDoctor.id, status: "offline", expires_at: null });
    const onDuty = h.t("doctorConsultationExpertOnDuty");
    const online = h.t("doctorConsultationExpertOnline");
    assert.ok(h.texts(await h.settle()).includes(onDuty));
    await h.socketOpen();
    const availableUntil = new Date(Date.now() + 45_000).toISOString();
    let tree = await h.presenceEvent({ doctor_ref: assignedDoctor.id, status: "online", expires_at: availableUntil });
    assert.ok(h.texts(tree).includes(online));
    tree = await h.advanceTime(46_000);
    assert.ok(h.texts(tree).includes(onDuty));
    assert.ok(!h.texts(tree).includes(online));

    h.status({ ...status, doctor: { ...assignedDoctor, on_duty_expires_at: null } });
    tree = await h.advanceTime(15_000);
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationExpertOffline")));
    assert.ok(!h.texts(tree).includes(onDuty));
  } finally {
    h.cleanup();
  }
});

await test("the initial request renders the original description and screening questions as distinct fields", async () => {
  const h = harness("vi", { status: "in_progress" });
  h.initialRequest({
    description: "Đau đầu",
    answers: [{
      step: "onset",
      question: "Vấn đề này bắt đầu từ khi nào?",
      answer: "Hôm nay",
    }],
    risk_label: "Mức cần chú ý: cần theo dõi",
  });
  const tree = await h.settle();
  const text = h.texts(tree);
  const position = text.indexOf(h.t("doctorConsultationInitialRequest"));
  assert.ok(position >= 0);
  assert.deepEqual(text.slice(position, position + 6), [
    h.t("doctorConsultationInitialRequest"), "Đau đầu", h.t("doctorConsultationDeclaredAnswers"),
    "Vấn đề này bắt đầu từ khi nào?", "Hôm nay", "Mức cần chú ý: cần theo dõi",
  ]);
  assert.ok(!text.includes("Ca kiểm thử vừa gửi."));
  const card = nodes(tree).find((node) => node.props.testID === "consultation-initial-request");
  card.props.onLayout({ nativeEvent: { layout: { y: 240 } } });
  const review = nodes(tree).find((node) => node.props.testID === "consultation-review-initial-answers");
  assert.deepEqual(h.texts(review), [h.t("doctorConsultationReviewInitialAnswers")]);
  review.props.onPress();
  assert.deepEqual(h.scrolls.at(-1), { y: 240 - theme.spacing.sm, animated: true });
  h.initialRequest(null);
  h.task("second-case");
  const nextCase = await h.settle();
  assert.ok(!h.texts(nextCase).includes("Vấn đề này bắt đầu từ khi nào?"));
  assert.ok(!nodes(nextCase).some((node) => node.props.testID === "consultation-review-initial-answers"));
  h.cleanup();
});

await test("questionnaire invitations refresh their status in the patient thread", async () => {
  const h = harness("vi", { status: "in_progress" });
  const sessionId = "11111111-1111-4111-8111-111111111111";
  const invitation = {
    id: "question-invitation",
    sender_type: "system",
    content: "Bác sĩ đã gửi câu hỏi",
    created_at: "2026-11-19T01:00:00.000Z",
    ivr_session_id: sessionId,
    ivr_session_status: "sent",
  };
  h.messages([invitation]);
  let tree = await h.settle();
  const invitationProps = () => nodes(tree).find((node) => node.type === "IvrInvitation").props;
  assert.equal(invitationProps().sessionId, sessionId);
  assert.equal(invitationProps().status, "sent");
  assert.deepEqual(nodes(tree).find((node) => node.type === "IvrEntry").props.linkedSessionIds, [sessionId]);
  h.messages([{ ...invitation, ivr_session_status: "reported" }]);
  tree = await h.chatChange({ session_id: sessionId }, "chat.ivr.invitation.changed");
  assert.equal(invitationProps().showReviewHint, true);
  h.messages([{ ...invitation, ivr_session_status: "reported" }, {
    id: "doctor-response", sender_type: "doctor", content: "Fixture reply", created_at: "2026-11-19T02:00:00.000Z",
  }]);
  tree = await h.chatChange({ message_id: "doctor-response" });
  assert.equal(invitationProps().showReviewHint, false);
  h.messages([{ ...invitation, ivr_session_status: "cancelled" }]);
  tree = await h.chatChange({ session_id: sessionId }, "chat.ivr.invitation.changed");
  assert.equal(invitationProps().status, "cancelled");
  h.cleanup();
});

await test("Doctor's pin, quote, edit and reactions appear in the patient thread", async () => {
  const h = harness("vi", { status: "in_progress", doctor: assignedDoctor });
  const created_at = "2026-11-18T04:00:00.000Z";
  const replyDate = "2026-11-19T04:00:00.000Z";
  const older = { id: "older", content: "Ghim cũ", sender_type: "patient", created_at, pinned_at: created_at };
  const original = {
    id: "pinned", content: "Nội dung đã ghim", sender_type: "doctor",
    sender_ref: assignedDoctor.id, created_at, pinned_at: "2026-11-20T04:00:00.000Z",
  };
  h.messages([
    older,
    original,
    {
      id: "reply", content: "Tôi đã đọc.", sender_type: "patient", created_at: replyDate,
      reply_to_message_id: original.id,
      reply_to: { id: original.id, sender_type: "doctor", kind: "text", content: original.content },
      is_edited: true,
      reactions: [{ emoji: "👍", count: 2, reacted_by_me: true }],
    },
    { ...older, id: "hidden", content: "Không hiện dòng này.", is_deleted_for_me: true },
    { ...older, id: "removed", content: null, created_at: replyDate, deleted_at: replyDate },
  ]);
  const tree = await h.settle();
  const dateFormat = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "2-digit", year: "numeric",
  });
  for (const date of [created_at, replyDate]) {
    assert.equal(h.texts(tree).filter((value) => value === dateFormat.format(new Date(date))).length, 1);
  }
  assert.ok(h.texts(tree).includes(h.t("doctorConsultationMessageEdited")));
  assert.ok(h.texts(tree).includes(h.t("doctorConsultationOwnMessageUnsent")));
  assert.ok(!h.texts(tree).includes("Không hiện dòng này."));

  const jumpButtons = nodes(tree).filter((node) => node.type === "Button" &&
    node.props.accessibilityHint === h.t("doctorConsultationJumpToMessage"));
  assert.equal(jumpButtons.length, 2);
  assert.deepEqual(h.texts(jumpButtons[0]), [h.t("doctorConsultationPinnedMessage"), original.content]);
  assert.deepEqual(h.texts(jumpButtons[1]), [assignedDoctor.name, original.content]);
  const scroll = nodes(tree).find((node) => node.type === "Scroll");
  const originalRow = nodes(scroll).find((node) => node.props.onLayout &&
    h.texts(node).includes(original.content));
  originalRow.props.onLayout({ nativeEvent: { layout: { y: 240 } } });
  scroll.props.onContentSizeChange();
  assert.equal(h.scrolls.at(-1).end, true);
  for (const button of jumpButtons) button.props.onPress();
  assert.deepEqual(h.scrolls.slice(-2).map(({ y }) => y), [240 - theme.spacing.sm, 240 - theme.spacing.sm]);
  const scrollCount = h.scrolls.length;
  scroll.props.onContentSizeChange();
  assert.equal(h.scrolls.length, scrollCount);

  const reaction = nodes(tree).find((node) => node.props.accessibilityLabel ===
    `${h.t("doctorConsultationReact")} 👍 2`);
  assert.equal(reaction.props.accessibilityState.selected, true);
  reaction.props.onPress();
  await h.settle();
  assert.ok(h.calls.some(({ input }) => input?.body?.action === "react" &&
    input.body.message_id === "reply" && input.body.reaction === null));
  h.cleanup();
});

await test("a Doctor chat change during a pending request triggers a fresh thread read", async () => {
  const h = harness("en", { status: "in_progress", doctor: assignedDoctor });
  const requestCount = () => h.calls.filter(({ url }) => url.includes("/messages?")).length;
  try {
    await h.settle();
    await h.socketOpen();
    const baseline = requestCount();
    let unblock;
    h.hold(new Promise((done) => { unblock = done; }));
    await h.chatChange({ action: "created", message_id: "first" });
    h.messages([{
      id: "new-while-loading", sender_type: "doctor", sender_ref: assignedDoctor.id,
      created_at: "2026-11-19T04:00:00.000Z", content: "Follow-up from Doctor", is_pinned: true,
    }]);
    await h.chatChange({ action: "pin", message_id: "new-while-loading" });
    assert.equal(requestCount(), baseline + 1);
    h.hold(null);
    unblock();
    const tree = await h.settle();
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationPinnedMessage")));
    assert.ok(h.texts(tree).includes("Follow-up from Doctor"));
    assert.equal(requestCount(), baseline + 2);
  } finally {
    h.cleanup();
  }
});

await test("a new message appears while the consultation status request is still pending", async () => {
  const h = harness("en", { status: "in_progress", doctor: assignedDoctor });
  let unblock;
  h.holdFull(new Promise((done) => { unblock = done; }));
  try {
    await h.settle();
    await h.socketOpen();
    const message = {
      id: "realtime-while-status-pending",
      sender_type: "doctor",
      sender_ref: assignedDoctor.id,
      content: "New reply",
      created_at: "2026-11-19T04:00:00.000Z",
    };
    h.messages([message]);
    const tree = await h.chatChange({ action: "created", message_id: message.id });
    assert.ok(h.texts(tree).includes(message.content));
    assert.equal(h.calls.filter(({ url }) => url.includes("/messages?") && !url.includes("view=messages")).length, 1);
    assert.equal(h.calls.filter(({ url }) => url.includes("view=messages")).length, 1);
    h.holdFull(null);
    unblock();
    assert.ok(h.texts(await h.settle()).includes(message.content));
  } finally {
    unblock();
    h.cleanup();
  }
});

await test("the patient chat hides both call buttons even when the doctor is available", async () => {
  const h = harness("vi", { status: "in_progress", call_available: true, doctor: assignedDoctor });
  const tree = await h.settle();
  assert.equal(callButton(tree, h.t("doctorConsultationVoiceCall")), undefined);
  assert.equal(callButton(tree, h.t("doctorConsultationVideoCall")), undefined);
  assert.equal(h.calls.some(({ url }) => url.endsWith("/call-requests")), false);
  h.cleanup();
});

await test("header calls wait for an answer, open accepted rooms, and preserve the draft", async () => {
  const active = { status: "in_progress", call_available: true, doctor: assignedDoctor };
  const h = harness("vi", active, { patientCallControls: true });
  let tree = await h.settle();
  callButton(tree, h.t("doctorConsultationVoiceCall")).props.onPress();
  tree = await h.settle();
  const posted = h.calls.filter(({ url }) => url.endsWith("/call-requests"));
  assert.equal(posted.length, 1);
  assert.equal(posted[0].input.body.tenant_id, "clinic-demo");
  assert.equal(posted[0].input.body.action, "request");
  assert.equal(posted[0].input.body.mode, "voice");
  const ringing = nodes(tree).find((node) => node.type === "ConsultationCall");
  assert.equal(ringing.props.call, null);
  assert.equal(ringing.props.doctorName, assignedDoctor.name);
  assert.equal(callButton(tree, h.t("doctorConsultationVideoCall")).props.disabled, true);

  const roomId = "e4caf221-1bda-4251-9cc6-066f69f1d23b";
  // An accepted native call only needs the backend room ID, even without a browser invitation.
  h.status({ ...active, video_room: { provider: "livekit", id: roomId } });
  h.callStatus("accepted");
  const draft = "Tôi có câu hỏi sau cuộc gọi";
  h.composer(tree).props.onChangeText(draft);
  tree = await h.settle();
  tree = await h.advanceTime(1000);
  let call = nodes(tree).find((node) => node.type === "ConsultationCall");
  assert.equal(call.props.call.directRoom.id, roomId);
  assert.equal(call.props.call.directRoom.tenantId, "clinic-demo");
  assert.equal(call.props.call.mode, "voice");
  const acceptedRequest = call.props.call.requestId;
  assert.equal(acceptedRequest, posted[0].input.body.request_id);
  call.props.onClose();
  tree = await h.settle();
  assert.ok(h.calls.some(({ url, input }) => url.endsWith("/call-requests") &&
    input.body.action === "cancel" && input.body.request_id === acceptedRequest));
  assert.equal(h.composer(tree).props.value, draft);
  const videoJoin = "https://meet.fixture.invalid/asinu-room";
  h.status({ ...active, video_room: { provider: "jitsi", join_url: videoJoin } });
  callButton(tree, h.t("doctorConsultationVideoCall")).props.onPress();
  tree = await h.settle();
  assert.equal(nodes(tree).find((node) => node.type === "ConsultationCall")?.props.pendingMode, "video");
  tree = await h.advanceTime(1000);
  call = nodes(tree).find((node) => node.type === "ConsultationCall");
  assert.equal(call.props.call.url.href, videoJoin);
  assert.equal(call.props.call.mode, "video");
  assert.deepEqual(h.openedUrls, []);

  h.status({ status: "completed", call_available: false });
  tree = await h.lifecycle();
  assert.equal(callButton(tree, h.t("doctorConsultationVideoCall")).props.disabled, true);
  assert.equal(h.openedUrls.length, 0);
  assert.equal(nodes(tree).some((node) => node.type === "ConsultationCall"), false);
  assert.equal(h.calls.filter(({ url, input }) => url.endsWith("/messages") && input?.method === "POST").length, 0);
  h.cleanup();
});

await test("the patient sees an early specialist hangup and stops checking call status once media connects", async () => {
  const active = { status: "in_progress", call_available: true, doctor: assignedDoctor,
    video_room: { provider: "jitsi", join_url: "https://meet.fixture.invalid/asinu-room" } };
  const h = harness("vi", active, { patientCallControls: true });
  try {
    for (const connected of [false, true]) {
      let tree = await h.settle();
      callButton(tree, h.t("doctorConsultationVoiceCall")).props.onPress();
      await h.settle();
      h.callStatus("accepted");
      tree = await h.advanceTime(1000);
      const screen = nodes(tree).find(node => node.type === "ConsultationCall");
      assert.ok(screen.props.call.requestId);
      if (connected) screen.props.onPeerConnected(screen.props.call.requestId);
      await h.settle();
      const polls = () => h.calls.filter(({ input }) => input?.body?.action === "status").length;
      const previous = polls();
      h.callStatus("unavailable");
      tree = await h.advanceTime(8000);
      assert.equal(polls() - previous, connected ? 0 : 1);
      assert.equal(nodes(tree).some(node => node.type === "ConsultationCall"), connected);
      if (!connected) assert.equal(h.toasts.at(-1).message, h.t("doctorConsultationCallEnded"));
    }
  } finally {
    h.cleanup();
  }
});

await test("declined and cancelled calls return the patient to chat without opening a room", async () => {
  const h = harness("vi", { status: "in_progress", call_available: true, doctor: assignedDoctor }, { patientCallControls: true });
  let tree = await h.settle();
  callButton(tree, h.t("doctorConsultationVideoCall")).props.onPress();
  tree = await h.settle();
  assert.equal(nodes(tree).find((node) => node.type === "ConsultationCall")?.props.pendingMode, "video");
  h.callStatus("declined");
  tree = await h.advanceTime(1000);
  assert.equal(h.toasts.at(-1).message, h.t("doctorConsultationCallDeclined"));
  assert.equal(nodes(tree).some((node) => node.type === "ConsultationCall"), false);
  assert.equal(callButton(tree, h.t("doctorConsultationVideoCall")).props.disabled, false);

  h.callStatus("ringing");
  callButton(tree, h.t("doctorConsultationVoiceCall")).props.onPress();
  tree = await h.settle();
  nodes(tree).find((node) => node.type === "ConsultationCall" && !node.props.call).props.onClose();
  tree = await h.settle();
  assert.equal(h.calls.at(-1).input.body.action, "cancel");
  assert.equal(nodes(tree).some((node) => node.type === "ConsultationCall"), false);
  assert.equal(callButton(tree, h.t("doctorConsultationVoiceCall")).props.disabled, false);
  h.cleanup();
});

await test("current invitations open an in-app call, stale invitations cannot reopen a room, and resource links still open externally", async () => {
  const videoUrl = "https://meet.fixture.invalid/asinu-doctor-0123456789abcdef01234567";
  const voiceUrl = `${videoUrl}#config.startAudioOnly=true&config.startWithVideoMuted=true`;
  const staleUrl = "https://meet.fixture.invalid/asinu-doctor-1123456789abcdef01234567";
  const resourceUrl = "https://health.fixture.invalid/resource";
  const h = harness("vi", {
    status: "in_progress",
    doctor: assignedDoctor,
    call_available: true,
    video_room: { provider: "jitsi", join_url: videoUrl },
  });
  h.messages([voiceUrl, videoUrl, staleUrl, resourceUrl].map((content, index) => ({
    id: `call-invitation-${index}`,
    sender_type: "doctor",
    sender_ref: assignedDoctor.id,
    created_at: "2026-11-19T01:00:00.000Z",
    content,
  })));

  let tree = await h.settle();
  const joinLinks = nodes(tree).filter(
    (node) => node.props?.accessibilityRole === "link"
  );
  assert.deepEqual(joinLinks.map((link) => h.texts(link).at(-1)), [
    h.t("doctorConsultationJoinVoice"),
    h.t("doctorConsultationJoinVideo"),
    h.t("doctorConsultationJoinVideo"),
    h.t("doctorConsultationOpenLink"),
  ]);
  for (const [index, mode] of ["voice", "video"].entries()) {
    joinLinks[index].props.onPress();
    tree = await h.settle();
    const call = nodes(tree).find((node) => node.type === "ConsultationCall");
    assert.equal(call.props.call.mode, mode);
    assert.equal(call.props.call.url.href, videoUrl);
    assert.equal(call.props.doctorName, assignedDoctor.name);
    call.props.onClose();
    tree = await h.settle();
    assert.equal(nodes(tree).some((node) => node.type === "ConsultationCall"), false);
  }
  joinLinks[2].props.onPress();
  tree = await h.settle();
  assert.equal(nodes(tree).some((node) => node.type === "ConsultationCall"), false);
  assert.equal(h.toasts.at(-1).message, h.t("doctorConsultationInvitationExpired"));
  joinLinks[3].props.onPress();
  assert.deepEqual(h.openedUrls, [resourceUrl]);
  h.cleanup();
});

await test("video invitations and accepted requests join the authorized camera room inside the app", async () => {
  const id = "e4caf221-1bda-4251-9cc6-066f69f1d23b";
  const url = `https://doctor.fixture.invalid/vi/tasks/8fc83fb2-a56e-4f50-9175-8feac7a2710d?video_call=${id}`;
  const active = { status: "in_progress", call_available: true, doctor: assignedDoctor,
    video_room: { provider: "livekit", id, mode: "video", join_url: url } };
  assert.equal(consultationCall.consultationInvitationMode(url), "video");
  const h = harness("vi", active, { patientCallControls: true });
  try {
    let tree = await h.settle();
    callButton(tree, h.t("doctorConsultationVideoCall")).props.onPress();
    tree = await h.settle();
    assert.equal(h.calls.find(({ input }) => input?.body?.action === "request").input.body.direct_video, true);
    h.callStatus("accepted");
    tree = await h.advanceTime(1000);
    const call = nodes(tree).find((node) => node.type === "ConsultationCall").props.call;
    assert.equal(call.directRoom.id, id);
    assert.equal(call.directRoom.mode, "video");
    assert.deepEqual(h.openedUrls, []);
  } finally { h.cleanup(); }
});

await test("specialist typing shows the assigned avatar before the label and stops on the specialist stop signal", async () => {
  const doctor = { ...assignedDoctor, avatar_url: "https://fixture.invalid/doctor-avatar.png" };
  const h = harness("vi", { status: "in_progress", doctor });
  const title = h.t("doctorConsultationDoctorTyping");
  const indicator = (tree) => nodes(tree).find((node) => node.props?.accessibilityLabel === title);
  const typingEvent = (actor_type, is_typing) => {
    h.sockets[0].onmessage({ data: JSON.stringify({
      type: "chat.typing.changed",
      data: { actor_type, is_typing },
    }) });
    return h.settle();
  };
  try {
    await h.settle();
    assert.equal(indicator(await h.socketOpen()), undefined);
    const [avatar, label, dots] = indicator(await typingEvent("doctor", true)).props.children;
    assert.equal(nodes(avatar).find((node) => node.type === "Image").props.source.uri, doctor.avatar_url);
    assert.equal(label.props.children, title);
    assert.equal(dots.type, "TypingDots");
    assert.ok(indicator(await typingEvent("patient", true)));
    assert.equal(indicator(await typingEvent("doctor", false)), undefined);
  } finally {
    h.cleanup();
  }
});

await test("voice calls use actual peer and microphone events and hang up when the other person leaves", async () => {
  const call = { ...consultationCall.parseConsultationRoom("https://meet.fixture.invalid/asinu-room"), mode: "voice" };
  const html = consultationCall.consultationCallHtml(call, "vi", "Tư vấn cùng Asinu");
  const bridge = html.match(/<script nonce="asinu-call">([\s\S]+?)<\/script>/)[1];
  const events = new Map();
  const signals = [];
  const commands = [];
  let participants = 1;
  const host = { ReactNativeWebView: { postMessage: (signal) => signals.push(signal) } };
  class Provider {
    constructor(domain, options) {
      assert.equal(options.configOverwrite.prejoinConfig.enabled, false);
      assert.equal(options.configOverwrite.startWithVideoMuted, true);
      options.onload();
    }
    addListener(event, listener) { events.set(event, listener); }
    getNumberOfParticipants() { return participants; }
    async isAudioMuted() { return false; }
    executeCommand(action) { commands.push(action); }
  }
  new Function("window", "document", "JitsiMeetExternalAPI", bridge)(host, { querySelector: () => ({}) }, Provider);
  events.get("videoConferenceJoined")();
  await tick();
  assert.deepEqual(signals, ["loaded", "joined", "unmuted"]);
  participants = 2;
  events.get("participantJoined")();
  events.get("participantJoined")();
  assert.equal(signals.filter(signal => signal === "connected").length, 1);
  host.toggleConsultationMicrophone();
  assert.deepEqual(commands, ["toggleAudio"]);
  events.get("audioMuteStatusChanged")({ muted: true });
  assert.equal(signals.at(-1), "muted");
  participants = 1;
  events.get("participantLeft")();
  assert.equal(commands.at(-1), "hangup");
  assert.equal(signals.at(-1), "closed");
});

await test("call duration formats minute and hour boundaries and video starts timing only with both people present", () => {
  assert.deepEqual(
    [0, 59, 60, 3599, 3600, 3661].map(consultationCall.formatCallDuration),
    ["00:00", "00:59", "01:00", "59:59", "1:00:00", "1:01:01"],
  );
  const call = { ...consultationCall.parseConsultationRoom("https://meet.fixture.invalid/asinu-room"), mode: "video" };
  const html = consultationCall.consultationCallHtml(call, "vi", "Tư vấn cùng Asinu");
  const bridge = html.match(/<script nonce="asinu-call">([\s\S]+?)<\/script>/)[1];
  const events = new Map();
  const signals = [];
  let participants = 2;
  class Provider {
    addListener(event, listener) { events.set(event, listener); }
    getNumberOfParticipants() { return participants; }
  }
  const host = { ReactNativeWebView: { postMessage: (signal) => signals.push(signal) } };
  new Function("window", "document", "JitsiMeetExternalAPI", bridge)(host, { querySelector: () => ({}) }, Provider);
  events.get("participantJoined")();
  assert.deepEqual(signals, []);
  events.get("videoConferenceJoined")();
  events.get("participantJoined")();
  assert.deepEqual(signals, ["joined", "connected"]);
  participants = 1;
  events.get("participantLeft")();
  participants = 2;
  events.get("participantJoined")();
  assert.deepEqual(signals, ["joined", "connected", "peer-left", "connected"]);
});

await test("closing a direct voice call while the phone opens its microphone releases the late track", async () => {
  const runtime = hooks();
  let started = 0, stopped = 0, published = 0, releaseMicrophone;
  let room;
  class TestRoom {
    remoteParticipants = new Map();
    localParticipant = { publishTrack: () => { published++; } };
    constructor() { room = this; }
    on() { return this; }
    removeAllListeners() {}
    async connect() {}
    async disconnect() {}
  }
  const { useConsultationMedia } = evaluate("src/features/doctor-consultation/useConsultationMedia.ts", {
    react: { ...runtime, useCallback: (callback) => callback },
    "react-native": { Platform: { OS: "ios" } },
    "@livekit/react-native": {
      AndroidAudioTypePresets: { communication: {} },
      AudioSession: { configureAudio: async () => {}, startAudioSession: async () => { started++; },
        stopAudioSession: async () => { stopped++; } },
    },
    "expo-audio": { requestRecordingPermissionsAsync: async () => ({ granted: true }) },
    "livekit-client": { Room: TestRoom, RoomEvent: {}, Track: { Source: { Microphone: "microphone" } },
      createLocalAudioTrack: () => new Promise(resolve => { releaseMicrophone = resolve; }) },
    "../../lib/apiClient": { apiClient: async () => ({ data: { url: "ws://localhost", token: "fixture" } }) },
    "../../lib/appEnv": { isExpertConsultationEnabled: true },
  });
  const voice = { id: "fixture-room", taskId: "task", tenantId: "clinic" };
  runtime.render(() => useConsultationMedia(voice, 0, () => assert.fail(), () => assert.fail()));
  await tick();
  assert.ok(room);
  assert.equal(started, 1);
  assert.equal(typeof releaseMicrophone, "function");
  runtime.unmount();
  let trackStops = 0;
  releaseMicrophone({ stop() { trackStops++; } });
  await tick();
  assert.equal(trackStops, 1);
  assert.equal(stopped, 1);
  assert.equal(published, 0);
});

await test("an older development client can open a consultation call in the browser without loading WebView", async () => {
  const runtime = hooks();
  const opened = [];
  const h = harness("vi");
  let closed = false;
  const { ConsultationCallScreen } = evaluate("src/features/doctor-consultation/ConsultationCallScreen.tsx", {
    "@/components/LoadingIndicator": { LoadingIndicator: "Spinner" },
    "@expo/vector-icons": { Ionicons: "Icon" },
    "expo-audio": { useAudioPlayer: () => null },
    "react": { ...runtime, useMemo: (make) => make() },
    "react-i18next": { useTranslation: () => ({ t: h.t, i18n: { language: "vi" } }) },
    "react-native": {
      Linking: { openURL: async (url) => opened.push(url) },
      Modal: "Modal",
      Pressable: "Button",
      StyleSheet: { create: (styles) => styles },
      TurboModuleRegistry: { get: () => null },
      View: "View",
    },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 20, bottom: 20 }) },
    "../../components/ScaledText": { ScaledText: "Text" },
    "../../hooks/useThemeColors": { useThemeColors: () => ({ colors: theme.lightColors }) },
    "../../stores/toast.store": { showToast: () => assert.fail("Opening the browser should succeed") },
    "./consultation-call": consultationCall,
    "./CallCamera": { CallCamera: "CallCamera" },
    "./useConsultationMedia": { useConsultationMedia: () => ({}) },
  });
  const call = {
    ...consultationCall.parseConsultationRoom("https://meet.fixture.invalid/asinu-room"),
    mode: "voice",
  };
  const tree = runtime.render(() => ConsultationCallScreen({ call, onClose: () => { closed = true; } }));
  assert.ok(h.texts(tree).includes(h.t("doctorConsultationCallUpdateRequired")));
  const fallback = nodes(tree).find((node) => node.type === "Button" &&
    h.texts(node).includes(h.t("doctorConsultationCallOpenBrowser")));
  fallback.props.onPress();
  await tick();
  assert.equal(opened.length, 1);
  const joined = new URL(opened[0]);
  assert.equal(joined.pathname, call.url.pathname);
  const subject = joined.hash.split("config.localSubject=")[1].split("&")[0];
  assert.equal(JSON.parse(decodeURIComponent(subject)), "Tư vấn cùng Asinu");
  assert.equal(new URLSearchParams(joined.hash.slice(1)).get("config.startAudioOnly"), "true");
  const html = consultationCall.consultationCallHtml(call, "vi", "Tư vấn cùng Asinu");
  assert.ok(html.includes('"roomName":"asinu-room"'));
  assert.ok(html.includes('"localSubject":"Tư vấn cùng Asinu"'));
  assert.equal(closed, true);
  runtime.unmount();
  h.cleanup();
});

await test("patient typing starts immediately, renews during input and stops after idle, blur, send or exit", async () => {
  const h = harness("vi", { status: "in_progress" });
  let tree = await h.settle();
  const signals = () =>
    h.calls
      .filter(({ input }) => input?.body?.action === "typing")
      .map(({ url, input }) => {
        assert.equal(url, "/api/doctor/tasks/new-task/messages/action");
        assert.equal(input.body.tenant_id, "clinic-demo");
        assert.equal("content" in input.body, false);
        return input.body.is_typing;
      });
  const type = async (draft) => {
    h.composer(tree).props.onChangeText(draft);
    tree = await h.settle();
  };

  assert.deepEqual(signals(), []);
  await type("Tôi");
  assert.deepEqual(signals(), [true]);
  tree = await h.advanceTime(1_000);
  await type("Tôi đang");
  assert.deepEqual(signals(), [true]);
  tree = await h.advanceTime(1_000);
  await type("Tôi đang trả lời");
  assert.deepEqual(signals(), [true, true]);
  tree = await h.advanceTime(2_999);
  assert.deepEqual(signals(), [true, true]);
  tree = await h.advanceTime(1);
  assert.deepEqual(signals(), [true, true, false]);

  await type("Sửa lại");
  h.composer(tree).props.onBlur();
  tree = await h.settle();
  await type("Gửi phản hồi");
  const sendButton = nodes(tree).find(
    (node) => node.type === "Button" && node.props.children?.props?.name === "paper-plane",
  );
  assert.ok(sendButton);
  sendButton.props.onPress();
  tree = await h.settle();
  assert.ok(h.calls.some(({ input }) => input?.body?.content === "Gửi phản hồi"));
  await type("Tin nháp");
  h.cleanup();
  await tick();
  assert.deepEqual(signals(), [true, true, false, true, false, true, false, true, false]);
});

await test("long press copies only current consultation text and reports clipboard failures", async () => {
  const writes = [];
  const h = harness("vi", { status: "in_progress" }, {
    writeClipboard: async (text) => {
      writes.push(text);
      if (writes.length === 3) throw new Error("denied");
      return writes.length !== 2;
    },
  });
  const incoming = {
    id: "msg", sender_type: "doctor", created_at: new Date().toISOString(),
    content: "Tin ban đầu", read_at: new Date().toISOString(),
  };
  const sheet = (tree) => nodes(tree).find((node) => node.type === "Actions").props;
  const open = async (tree) => {
    nodes(tree).find((node) => node.props?.onLongPress).props.onLongPress();
    return sheet(await h.settle());
  };
  const copy = (menu) => menu.actions.find((action) => action.key === "copy");
  try {
    h.messages([incoming]);
    await open(await h.settle());
    assert.equal(writes.length, 0);
    const edited = "Dòng một\nDòng hai https://example.org";
    h.messages([{ ...incoming, content: edited }]);
    const updated = sheet(await h.poll());
    assert.equal(copy(updated).label, "Sao chép");
    updated.onDismiss();
    copy(updated).onPress();
    await tick();
    assert.deepEqual(writes, [edited]);
    assert.deepEqual(h.toasts.at(-1), { type: "success", message: h.t("common:contentCopied") });
    h.messages([{ ...incoming, sender_type: "patient", content: "Cảm ơn bác sĩ" }]);
    for (let i = 0; i < 2; i++) {
      const menu = await open(await h.poll());
      menu.onDismiss();
      copy(menu).onPress();
      await tick();
      assert.equal(writes.at(-1), "Cảm ơn bác sĩ");
      assert.deepEqual(h.toasts.at(-1), { type: "error", message: h.t("common:contentCopyFailed") });
    }
    for (const content of [
      '[ASINU_ATTACHMENT]{"name":"photo.jpg","url":"https://example.org/private"}',
      '[ASINU_VOICE]{"url":"https://example.org/private"}',
      "Mời tham gia https://example.org/asinu-doctor-0123456789abcdef01234567?jwt=test",
      "  ",
    ]) {
      h.messages([{ ...incoming, content }]);
      const menu = await open(await h.poll());
      assert.equal(copy(menu), undefined);
      menu.onDismiss();
    }
    h.messages([incoming]);
    await open(await h.poll());
    h.messages([{ ...incoming, is_deleted: true }]);
    assert.equal(sheet(await h.poll()).visible, false);
    assert.equal(writes.length, 3);
  } finally {
    h.cleanup();
  }
});

await test("consultation reacts and replies to a specialist message and displays projected results", async () => {
  const doctor = { id: "doctor-test", name: "Chuyên gia Kiểm thử" };
  const h = harness("vi", { status: "in_progress", doctor });
  const incoming = {
    id: "11111111-1111-4111-8111-111111111111",
    sender_type: "doctor",
    sender_ref: doctor.id,
    message_type: "question",
    content: "Nội dung được trích dẫn",
    created_at: new Date().toISOString(),
    read_at: new Date().toISOString(),
  };
  h.messages([incoming]);
  try {
    let tree = await h.settle();
    const openActions = async () => {
      nodes(tree).find((node) => node.props?.onLongPress).props.onLongPress();
      tree = await h.settle();
      return nodes(tree).find((node) => node.type === "Actions" && node.props.visible);
    };
    let sheet = await openActions();
    assert.equal(nodes(sheet.props.headerContent).filter((node) =>
      node.props?.accessibilityLabel?.startsWith(h.t("doctorConsultationReact"))
    ).length, 12);
    nodes(sheet.props.headerContent).find((node) =>
      node.props?.accessibilityLabel === `${h.t("doctorConsultationReact")} 😆`
    ).props.onPress();
    tree = await h.settle();
    assert.ok(h.calls.some(({ input }) =>
      input?.body?.action === "react" && input.body.message_id === incoming.id && input.body.reaction === "😆"
    ));

    h.messages([{ ...incoming, reactions: [{ emoji: "😆", count: 1, reacted_by_me: true }] }]);
    tree = await h.poll();
    const chip = nodes(tree).find((node) =>
      node.props?.accessibilityLabel === `${h.t("doctorConsultationReact")} 😆 1`
    );
    assert.equal(chip?.props.accessibilityState?.selected, true);
    const bubbleStack = nodes(tree).find((node) => Array.isArray(node.props?.children) &&
      node.props.children[0]?.props?.onLongPress &&
      nodes(node.props.children[1]).includes(chip)
    );
    assert.equal(bubbleStack?.props.children[1].props.style.alignSelf, "flex-end");
    assert.ok(bubbleStack.props.children[1].props.style.marginTop < 0);
    chip.props.onPress();
    tree = await h.settle();
    assert.ok(h.calls.some(({ input }) => input?.body?.action === "react" && input.body.reaction === null));

    sheet = await openActions();
    sheet.props.onDismiss();
    sheet.props.actions.find((action) => action.key === "reply").onPress();
    tree = await h.settle();
    assert.ok(h.texts(tree).includes(h.t("doctorConsultationReplyingTo", { name: doctor.name })));
    h.composer(tree).props.onChangeText("Tin trả lời");
    tree = await h.settle();
    nodes(tree).find((node) => node.type === "Button" && node.props.children?.props?.name === "paper-plane").props.onPress();
    tree = await h.settle();
    assert.ok(h.calls.some(({ input }) => input?.body?.content === "Tin trả lời" && input.body.reply_to_message_id === incoming.id));
    assert.ok(!h.texts(tree).includes(h.t("doctorConsultationReplyingTo", { name: doctor.name })));

    h.messages([incoming, {
      ...incoming,
      id: "22222222-2222-4222-8222-222222222222",
      sender_type: "patient",
      content: "Tin trả lời",
      reply_to_message_id: incoming.id,
      reply_to: { id: incoming.id, sender_type: "doctor", content: incoming.content, kind: "text" },
    }]);
    tree = await h.poll();
    assert.equal(h.texts(tree).filter((text) => text === incoming.content).length, 2);
  } finally {
    h.cleanup();
  }
});

function entryPromptFixture() {
  const runtime = hooks();
  const routes = [];
  const requests = [];
  let pathname = "/home";
  let auth = { token: "fixture", hydrated: true, loading: false, profile: { id: 1, onboardingCompleted: true } };
  let guidanceReady = true;
  let blocked = false;
  let requestsHeld;
  let tasks = [];
  let foregroundListener;
  const authStore = Object.assign((select) => select(auth), { getState: () => auth });
  const feature = { isExpertConsultationEnabled: true };
  const taskService = evaluate("src/features/doctor-consultation/consultation-tasks.ts", {
    "../../lib/appEnv": feature,
    "../../lib/env": { env: { doctorTenantId: "clinic-default" } },
    "../../lib/apiClient": {
      async apiClient(url) {
        requests.push(url);
        if (url === "/api/doctor/clinics") {
          return { data: { items: [{ tenant_id: "clinic-other" }] } };
        }
        const response = { data: { tasks: url.includes("clinic-other") ? tasks : [] } };
        if (requestsHeld) await requestsHeld;
        return response;
      },
    },
  });
  const { ConsultationEntryPrompt: Prompt } = evaluate(
    "src/features/doctor-consultation/ConsultationEntryPrompt.tsx",
    {
      "expo-router": { usePathname: () => pathname },
      "react": runtime,
      "react-i18next": { useTranslation: () => ({ t: (key) => key }) },
      "react-native": { AppState: {
        currentState: "active",
        addEventListener(_event, listener) {
          foregroundListener = listener;
          return { remove() { foregroundListener = undefined; } };
        },
      } },
      "../../components/AppAlertModal": { AppAlertModal: "Alert" },
      "../../hooks/useCheckinPresentation": { useCheckinPresentationBlocked: () => blocked },
      "../../hooks/useGuardedRouter": { useGuardedRouter: () => ({ push: (route) => routes.push(route) }) },
      "../../lib/appEnv": feature,
      "../auth/auth.store": { useAuthStore: authStore },
      "../guidance/guidance.store": { useGuidanceStore: (select) => select({
        account: String(auth.profile?.id), ready: guidanceReady,
        progress: { welcomeSeen: true }, welcomeOpen: !guidanceReady,
      }) },
      "./consultation-tasks": taskService,
    },
  );
  return {
    routes,
    requests,
    tasks(value) { tasks = value; },
    path(value) { pathname = value; },
    foreground(value) { foregroundListener(value); },
    guidance(value) { guidanceReady = value; },
    checkin(value) { blocked = value; },
    logout() { auth = { ...auth, token: null, profile: null }; },
    hold(value) { requestsHeld = value; },
    async settle() {
      runtime.render(Prompt);
      await tick();
      return runtime.render(Prompt).props;
    },
    cleanup: () => runtime.unmount(),
  };
}

await test("Home prompts for an open consultation only once per entry and resumes the matching clinic chat", async () => {
  const h = entryPromptFixture();
  try {
    h.tasks([
      {
        task_id: "completed-with-follow-up",
        status: "completed",
        created_at: "2026-11-21",
        follow_up_until: new Date(Date.now() + 3600000).toISOString(),
      },
      { task_id: "open", status: "waiting_user", created_at: "2026-11-20" },
    ]);
    h.guidance(false);
    assert.equal((await h.settle()).visible, false);
    assert.deepEqual(h.requests, []);
    h.guidance(true);
    const modal = await h.settle();
    assert.equal(modal.visible && modal.queued, true);
    assert.equal(modal.buttons[1].text, "doctorConsultationContinueLater");
    modal.onDismiss();
    h.path("/account");
    await h.settle();
    h.path("/home");
    h.foreground("inactive");
    h.foreground("active");
    assert.equal((await h.settle()).visible, false);
    assert.equal(h.requests.length, 3);

    h.foreground("background");
    assert.equal((await h.settle()).visible, false);
    h.foreground("active");
    const nextModal = await h.settle();
    assert.equal(nextModal.visible, true);
    nextModal.onDismiss();
    nextModal.buttons[0].onPress();
    assert.deepEqual(h.routes, [{
      pathname: "/doctor-consultation/[taskId]",
      params: { taskId: "open", tenantId: "clinic-other" },
    }]);
  } finally {
    h.cleanup();
  }
});

await test("startup ignores closed and unknown cases, deep links to chat and results received after logout", async () => {
  const h = entryPromptFixture();
  try {
    h.path("/doctor-consultation/open");
    assert.equal((await h.settle()).visible, false);
    h.path("/home");
    assert.equal((await h.settle()).visible, false);
    assert.deepEqual(h.requests, []);

    h.tasks([{ task_id: "unknown", status: null, created_at: "2026-11-20" }]);
    h.foreground("background");
    h.foreground("active");
    assert.equal((await h.settle()).visible, false);

    h.foreground("background");
    h.foreground("active");
    h.checkin(true);
    assert.equal((await h.settle()).visible, false);
    assert.equal(h.requests.length, 3);
    h.checkin(false);
    h.tasks([{ task_id: "open", status: "in_progress", created_at: "2026-11-20" }]);
    let release;
    h.hold(new Promise((resolve) => { release = resolve; }));
    await h.settle();
    h.logout();
    release();
    assert.equal((await h.settle()).visible, false);
    assert.deepEqual(h.routes, []);
  } finally {
    h.cleanup();
  }
});
