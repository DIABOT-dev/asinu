import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

let checks = 0;
const test = async (label, work) => {
  await work();
  checks++;
  console.log(`PASS ${label}`);
};
const read = (file) => fs.readFileSync(file, "utf8");
const parse = (file) =>
  ts.createSourceFile(
    file,
    read(file),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

function evaluate(source, imports = {}, scope = {}) {
  const module = { exports: {} };
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  // Execute the app's actual store and route guard with isolated dependencies.
  // eslint-disable-next-line no-new-func
  new Function("module", "exports", "require", ...Object.keys(scope), output)(
    module,
    module.exports,
    (name) => {
      assert.ok(name in imports, `Missing stub: ${name}`);
      return imports[name];
    },
    ...Object.values(scope)
  );
  return module.exports;
}

await test("the Metro Christmas preview only fills a flag missing from older backends", async () => {
  const fetchFlags = (flags, dev, preview = "true") => evaluate(read("src/features/app-config/flags.api.ts"), {
    "../../lib/apiClient": { apiClient: async () => flags },
  }, { __DEV__: dev, process: { env: { EXPO_PUBLIC_CHRISTMAS_PREVIEW: preview } } }).flagsApi.fetchFlags();

  assert.deepEqual(await fetchFlags({}, true), { christmas_theme: { enabled: true } });
  const disabled = { christmas_theme: { enabled: false } };
  assert.equal(await fetchFlags(disabled, true), disabled);
  assert.deepEqual(await fetchFlags({}, false), {});
  assert.deepEqual(await fetchFlags({}, true, "false"), {});
});

function createStore(initialize) {
  let state;
  const store = (selector) => selector(state);
  store.getState = () => state;
  store.setState = (patch) => {
    state = { ...state, ...patch };
  };
  state = initialize(store.setState);
  return store;
}

const enabledFlags = {
  FEATURE_DAILY_CHECKIN: true,
  FEATURE_AI_FEED: true,
  checkin: { mode: "ai" },
  care_circle: {
    enabled: true,
    connection_limit: 8,
    caregiver_alert_enabled: true,
    caregiver_view_logs_enabled: true,
    caregiver_ack_enabled: true,
  },
};
const serverVariants = [
  { ...enabledFlags, FEATURE_AI_CHAT: true },
  {
    ...enabledFlags,
    FEATURE_AI_CHAT: false,
    chatbot: {
      enabled: true,
      available: true,
      daily_limit: null,
      unlimited: true,
    },
  },
  {
    ...enabledFlags,
    FEATURE_AI_CHAT: true,
    chatbot: {
      enabled: true,
      available: true,
      daily_limit: 5,
      unlimited: false,
    },
  },
];
const loadedStores = [];

await test("legacy and structured server flags cannot reopen chatbot UI", async () => {
  for (const flags of serverVariants) {
    const loaded = evaluate(read("src/features/app-config/flags.store.ts"), {
      zustand: { create: createStore },
      "./flags.api": { flagsApi: { fetchFlags: async () => flags } },
      "../../lib/tokenStore": { tokenStore: { getToken: () => "test-session", subscribeSession() {} } },
    });
    await loaded.useFlagsStore.getState().fetchFlags();
    const state = loaded.useFlagsStore.getState();
    assert.equal(state.status, "success");
    assert.equal(loaded.selectIsChatbotAvailable(state), false);
    assert.equal(state.FEATURE_DAILY_CHECKIN, true);
    assert.equal(state.FEATURE_AI_FEED, true);
    assert.deepEqual(state.checkin, enabledFlags.checkin);
    assert.deepEqual(state.care_circle, enabledFlags.care_circle);
    loadedStores.push(loaded);
  }
});

await test("flags share a short-lived read and discard results from a previous session", async () => {
  let token = "alice";
  let onSession;
  let now = 20_000;
  const requests = [];
  const { useFlagsStore: store } = evaluate(read("src/features/app-config/flags.store.ts"), {
    zustand: { create: createStore },
    "./flags.api": { flagsApi: { fetchFlags: () => new Promise(resolve => requests.push(resolve)) } },
    "../../lib/tokenStore": { tokenStore: {
      getToken: () => token,
      subscribeSession: listener => { onSession = listener; },
    } },
  }, { Date: { now: () => now } });

  const fetch = store.getState().fetchFlags;
  const first = fetch();
  const concurrent = fetch();
  assert.equal(requests.length, 1);
  requests[0](enabledFlags);
  await Promise.all([first, concurrent]);
  await fetch();
  assert.equal(requests.length, 1);

  now += 15_000;
  const expired = fetch();
  assert.equal(requests.length, 2);
  token = "bob";
  onSession();
  assert.equal(store.getState().checkin, undefined);
  const nextAccount = fetch();
  requests[1]({ plan_code: "antam_8" });
  await expired;
  assert.equal(store.getState().plan_code, undefined);
  requests[2]({ plan_code: "free" });
  await nextAccount;
  assert.equal(store.getState().plan_code, "free");
});

await test("direct chatbot links redirect home before chat content can mount", () => {
  const ast = parse("app/ai-chat.tsx");
  const guard = ast.statements.find(
    (node) =>
      ts.isFunctionDeclaration(node) &&
      node.modifiers?.some(
        (modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword
      )
  );
  assert.ok(guard, "chatbot route must have a default screen");
  function Redirect() {}
  function AiChatContent() {
    assert.fail("hidden chat content must not mount");
  }
  for (const loaded of loadedStores) {
    const route = evaluate(
      guard.getText(ast),
      {
        "react/jsx-runtime": { jsx: (type, props) => ({ type, props }) },
      },
      { ...loaded, Redirect, AiChatContent }
    );
    const rendered = route.default();
    assert.equal(rendered.type, Redirect);
    assert.equal(rendered.props.href, "/home");
  }
});

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return walk(file);
    return /\.(ts|tsx)$/.test(file) ? [file] : [];
  });
}

await test("app screens do not mount chatbot launchers, modals, or navigation links", () => {
  for (const file of walk("app")) {
    const ast = parse(file);
    const inspect = (node) => {
      if (ts.isStringLiteral(node)) {
        assert.doesNotMatch(
          node.text,
          /(?:^|\/)(?:ChatModal|AsinuChatSticker)(?:\.[^/]*)?$/,
          `${file} imports a chatbot entry point`
        );
        assert.doesNotMatch(
          node.text,
          /^\/?ai-chat(?:[/?]|$)/,
          `${file} links to chatbot`
        );
      }
      if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
        assert.ok(
          !["ChatModal", "AsinuChatSticker"].includes(
            node.tagName.getText(ast)
          ),
          `${file} mounts chatbot UI`
        );
      }
      ts.forEachChild(node, inspect);
    };
    inspect(ast);
  }
  const home = read("app/(tabs)/home/index.tsx");
  for (const component of [
    "DailyCheckinCard",
    "InstantCheckinCard",
    "EarlySignalDialog",
    "HomeConnections",
  ]) {
    assert.match(
      home,
      new RegExp(`<${component}\\b`),
      `${component} must stay on Home`
    );
  }
});

function flattenStrings(value, prefix = "") {
  return Object.entries(value).flatMap(([key, item]) => {
    const location = prefix ? `${prefix}.${key}` : key;
    return typeof item === "string"
      ? [[location, item]]
      : flattenStrings(item, location);
  });
}

const catalogs = Object.fromEntries(
  ["vi", "en"].map((language) => [
    language,
    JSON.parse(read(`src/i18n/locales/${language}/subscription.json`)),
  ])
);

await test("both subscription catalogs and FAQs contain no chatbot benefits", () => {
  for (const [language, catalog] of Object.entries(catalogs)) {
    for (const [key, copy] of flattenStrings(catalog)) {
      assert.doesNotMatch(
        key,
        /chatHistory|chatContext|voiceChat|voiceTranscribe/i,
        `${language}:${key} retains a chatbot feature`
      );
      assert.doesNotMatch(
        copy,
        /chatbot|\bchat\b|trò chuyện|hội thoại/i,
        `${language}:${key} advertises chatbot`
      );
    }
    assert.match(
      catalog.v2FreeFeature5,
      language === "en" ? /health journal.*own words/i : /nhật ký.*lời nói/i
    );
    assert.match(
      catalog.faq.a1,
      language === "en" ? /log readings by voice/i : /nhập chỉ số bằng giọng nói/i
    );
    assert.match(catalog.v2FreeFeature1, /check-in/i);
    assert.match(
      catalog.v2AnTamFeature1,
      language === "en" ? /AI.*calls/i : /AI.*gọi/i
    );
    assert.match(
      catalog.faq.a6,
      language === "en" ? /AI check-in calls/i : /cuộc gọi check-in AI/i
    );
  }
});

await test("rendered package descriptions retain voice logging, check-in, and AI call center", () => {
  const ast = parse("src/features/subscription/components/PlanDetailsModal.tsx");
  const benefitNames = { FREE_PLAN_BENEFITS: "FREE_FEATURES", AN_TAM_PLAN_BENEFITS: "AN_TAM_FEATURES" };
  const selected = new Map();
  const inspect = (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      Object.hasOwn(benefitNames, node.name.text)
    ) {
      const initializer = node.initializer && ts.isAsExpression(node.initializer)
        ? node.initializer.expression : node.initializer;
      assert.ok(initializer && ts.isArrayLiteralExpression(initializer));
      selected.set(
        benefitNames[node.name.text],
        initializer.elements.map((element) => {
          assert.ok(ts.isStringLiteral(element));
          return element.text;
        })
      );
    }
    ts.forEachChild(node, inspect);
  };
  inspect(ast);
  assert.ok(selected.get("FREE_FEATURES")?.includes("v2FreeFeature1"));
  assert.ok(selected.get("FREE_FEATURES")?.includes("v2FreeFeature5"));
  assert.ok(selected.get("AN_TAM_FEATURES")?.includes("v2AnTamFeature1"));
  for (const [language, catalog] of Object.entries(catalogs)) {
    for (const key of [...selected.values()].flat()) {
      assert.equal(
        typeof catalog[key],
        "string",
        `${language}:${key} must resolve`
      );
      assert.doesNotMatch(
        catalog[key],
        /chatbot|\bchat\b|trò chuyện|hội thoại/i
      );
    }
  }
});

console.log(`Hidden chatbot UI: ${checks} regressions passed.`);
