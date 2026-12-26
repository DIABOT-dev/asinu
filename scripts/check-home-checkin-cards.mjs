import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { progressHarness } from "./helpers/checkin-progress-harness.mjs";

const read = (file) => fs.readFileSync(file, "utf8");
const flatten = (style) =>
  Array.isArray(style)
    ? Object.assign({}, ...style.filter(Boolean).map(flatten))
    : style ?? {};
const jsx = (type, props) => ({ type, props });

function evaluate(source, dependencies) {
  const module = { exports: {} };
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  // Exercise the actual JSX, text scaling and button handlers with native adapters.
  // eslint-disable-next-line no-new-func
  new Function("module", "exports", "require", output)(
    module,
    module.exports,
    (id) => {
      assert.ok(id in dependencies, `Missing adapter: ${id}`);
      return dependencies[id];
    }
  );
  return module.exports;
}

let checks = 0;
async function test(label, run) {
  await run();
  checks++;
  console.log(`PASS ${label}`);
}
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

function featureGridHarness({ language = 'vi', width = 393, multiplier = 1, fontScale = 1,
  medicationEnabled = true, coinsEnabled = true, expertEnabled = true, careEnabled = false, christmas = false } = {}) {
  const pushes = [], catalog = JSON.parse(read(`src/i18n/locales/${language}/home.json`)).quickActions;
  let cursor = 0;
  const slots = [];
  const viewport = { width, fontScale };
  const hooks = {
    useState: initial => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, value => { slots[index].value = typeof value === 'function' ? value(slots[index].value) : value; }];
    },
  };
  const source = read('src/components/HomeFeatureGrid.tsx');
  const assetAdapters = Object.fromEntries([...source.matchAll(/require\('([^']+)'\)/g)].map(match => [match[1], match[1]]));
  const palette = { textPrimary: '#213B35', surface: '#FEFFFE', primaryText: '#0F766E', primaryLight: '#E6FAF8', border: '#E7F0EC' };
  const { QuickActionTile } = evaluate(read('src/components/QuickActionTile.tsx'), {
    react: {}, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': { Pressable: 'Pressable', View: 'View', StyleSheet: { create: value => value } },
    './ScaledText': { ScaledText: 'Text' }, '../hooks/useThemeColors': { useThemeColors: () => ({ colors: palette, isDark: false }) },
  });
  const { HomeFeatureGrid } = evaluate(source, {
    ...assetAdapters, 'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    react: hooks,
    'react-native': { Image: 'Image', Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: value => value },
      useWindowDimensions: () => viewport },
    '@expo/vector-icons': { Ionicons: 'Icon' }, './ScaledText': { ScaledText: 'Text' },
    './QuickActionTile': { QuickActionTile },
    '../features/logs/logging-availability': { isJournalScreenEnabled: false },
    'react-i18next': { useTranslation: () => ({ t: (key, values = {}) => {
      const label = catalog[key.split('.')[1]]; assert.ok(label, `${language}/${key}`);
      return label.replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]);
    } }) },
    '../lib/appEnv': { isDoctorCareEnabled: careEnabled, isExpertConsultationEnabled: expertEnabled },
    '../hooks/useGuardedRouter': { useGuardedRouter: () => ({ push: route => pushes.push(route) }) },
    '../hooks/useThemeColors': { useThemeColors: () => ({ colors: palette, isDark: false }) },
    '../stores/font-size.store': { useFontSizeStore: select => select({ multiplier }) },
    '../features/v21/HealthCoinIcon': { HealthCoinIcon: 'GoldCoin' },
    '../features/christmas/ChristmasArtwork': { ChristmasGiftArtwork: 'ChristmasGiftArtwork' },
    '../features/christmas/ChristmasIcon': { ChristmasIcon: 'ChristmasIcon' },
  });
  const render = () => {
    cursor = 0;
    return HomeFeatureGrid({
      medicationEnabled, coinsEnabled, christmas,
      renderRewardsWalk: christmas ? (giftX, giftTileTop) => jsx('ChristmasWalk', { giftX, giftTileTop }) : undefined,
    });
  };
  const nodes = tree => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? tree.flatMap(nodes)
    : typeof tree.type === 'function' ? nodes(tree.type(tree.props))
      : [tree, ...nodes(typeof tree.props?.children === 'function' ? tree.props.children({ pressed: false }) : tree.props?.children)];
  const tiles = () => nodes(render()).filter(node => node.type === 'Pressable' && node.props.testID && !node.props.testID.startsWith('home-feature-page-'));
  return { render, nodes, tiles, pushes };
}

await test('Christmas icons preserve utility destinations and the gift lands over its tile column', () => {
  for (const width of [320, 393]) {
    const h = featureGridHarness({ width, christmas: true });
    const buttons = h.tiles();
    const gift = buttons.find(button => button.props.testID === 'home-feature-giftHistory');
    assert.ok(h.nodes(gift).some(node => node.type === 'ChristmasGiftArtwork'));
    for (const button of buttons.filter(button => button !== gift)) {
      const action = button.props.testID.replace('home-feature-', '');
      const artwork = h.nodes(button).find(node => node.type === 'ChristmasIcon');
      assert.equal(artwork?.props.name, action);
    }
    gift.props.onPress();
    assert.equal(h.pushes.at(-1), '/checkin-rewards/history');
    const tileTop = width === 320 ? 132 : 0;
    gift.props.onLayout({ nativeEvent: { layout: { y: tileTop } } });
    const walker = h.nodes(h.render()).find(node => node.type === 'ChristmasWalk');
    const tileWidth = flatten(gift.props.style({ pressed: false })).width;
    const giftColumn = width === 320 ? 0 : 3;
    assert.equal(walker.props.giftX, giftColumn * (tileWidth + 12) + tileWidth / 2);
    assert.equal(walker.props.giftTileTop, tileTop);
  }
  const normal = featureGridHarness();
  assert.ok(normal.nodes(normal.render()).every(node => !node.type?.startsWith?.('Christmas')));
});

await test('the walkway takes no layout space and passes touches through on Home and Rewards', () => {
  const { ChristmasWalk, christmasWalkHeight } = evaluate(read('src/features/christmas/ChristmasWalk.tsx'), {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useState: () => [0, () => {}] },
    'react-native': { View: 'View', StyleSheet: { create: value => value, hairlineWidth: 1 } },
    'react-native-reanimated': {}, 'react-native-worklets': {},
    '@expo/vector-icons': {}, 'react-i18next': {}, '../../hooks/useThemeColors': {},
    './ChristmasArtwork': {}, './ChristmasMascot': {},
  });
  const home = ChristmasWalk({ bottomInset: 84 });
  const rewards = ChristmasWalk({ giftX: 150, giftTileTop: 132 });
  for (const overlay of [home, rewards]) {
    assert.equal(overlay.props.pointerEvents, 'none');
    assert.equal(flatten(overlay.props.style).position, 'absolute');
  }
  assert.equal(flatten(home.props.style).bottom, 84);
  assert.equal(flatten(rewards.props.style).top, 132 - christmasWalkHeight + 4);
});

for (const language of ['vi', 'en']) {
  await test(`${language}: Action groups expose the real destinations with labels and a gold coin`, () => {
    const h = featureGridHarness({ language }), tree = h.render(), nodes = h.nodes(tree);
    const buttons = h.tiles();
    assert.equal(buttons.length, 13);
    assert.ok(!buttons.some(button => ['home-feature-reminderSchedule', 'home-feature-journal', 'home-feature-consultationData', 'home-feature-permissions', 'home-feature-callPersonalization'].includes(button.props.testID)));
    assert.equal(buttons[0].props.testID, 'home-feature-healthHistory');
    for (const button of buttons) {
      assert.equal(button.props.accessibilityRole, 'button'); assert.ok(button.props.accessibilityLabel);
      assert.ok(flatten(button.props.style({ pressed: false })).minHeight >= 44);
      button.props.onPress();
    }
    assert.deepEqual(h.pushes, ['/(tabs)/tree', '/medication', '/logs/glucose', '/logs/blood-pressure', '/doctor-consultation', '/doctor-consultation-history', '/doctor-specialists', '/care-circle', '/checkin-call/settings',
      '/(tabs)/missions', '/coins', '/coins/redeem', '/checkin-rewards/history']);
    const shop = buttons.find(node => node.props.testID === 'home-feature-coinShop');
    assert.equal(shop.props.accessibilityLabel, language === 'vi' ? 'Đổi xu' : 'Coin shop');
    assert.ok(h.nodes(shop).some(node => node.type === 'Icon' && node.props.name === 'storefront-outline'));
    assert.equal(nodes.filter(node => node.type === 'GoldCoin').length, 1);
    assert.ok(nodes.filter(node => node.type === 'Text').every(node => node.props.allowFontScaling && !node.props.numberOfLines));
    assert.ok(nodes.filter(node => node.type === 'Image').every(node => node.props.accessible === false));
  });
  await test(`${language}: disabled medication and coin features have no Action groups`, () => {
    const h = featureGridHarness({ language, medicationEnabled: false, coinsEnabled: false });
    const ids = h.tiles().map(node => node.props.testID);
    assert.equal(ids.length, 10);
    for (const id of ['medication', 'coins', 'coinShop', 'dailyGift']) {
      assert.ok(!ids.includes(`home-feature-${id}`));
    }
    assert.ok(ids.includes('home-feature-giftHistory'));
    assert.equal(ids[0], 'home-feature-healthHistory');
    assert.ok(ids.includes('home-feature-expert'));
  });
}
for (const [width, multiplier, fontScale, columns] of [[393, 1, 1, 4], [430, 1, 1, 4],
  [320, 1, 1, 3], [393, 1.25, 1, 3], [393, 1.25, 1.4, 2]]) {
  await test(`Action groups fit ${width}px with app font ${multiplier} and system font ${fontScale}`, () => {
    const h = featureGridHarness({ width, multiplier, fontScale });
    let tree = h.render(); tree.props.onLayout({ nativeEvent: { layout: { width: width - 32 } } }); tree = h.render();
    const button = h.nodes(tree).find(node => node.type === 'Pressable');
    const tile = flatten(button.props.style({ pressed: false }));
    assert.ok(tile.width >= 64); assert.ok(Math.abs(tile.width * columns + 12 * (columns - 1) - (width - 32)) < 0.01);
  });
}

await test('the care plan flag restores its shortcut while the consultation flag still controls its group', () => {
  const enabled = featureGridHarness({ careEnabled: true });
  const care = enabled.tiles().find(node => node.props.testID === 'home-feature-carePlan');
  care.props.onPress();
  assert.deepEqual(enabled.pushes, ['/doctor-care']);
  const h = featureGridHarness({ expertEnabled: false, careEnabled: true });
  const ids = h.tiles().map(node => node.props.testID);
  for (const id of ['expert', 'consultationHistory', 'specialistDirectory', 'carePlan']) assert.ok(!ids.includes(`home-feature-${id}`));
  assert.ok(ids.includes('home-feature-family'));
});

for (const [width, multiplier] of [[393, 1], [320, 1], [393, 1.6]]) {
  await test(`Action groups at ${width}px/font ${multiplier} expose every feature without hidden horizontal pages`, () => {
    const h = featureGridHarness({ width, multiplier }), nodes = h.nodes(h.render());
    assert.ok(!nodes.some(n => n.type === 'ScrollView'));
    const groups = nodes.filter(n => n.props?.testID?.startsWith('operations-group-'));
    assert.deepEqual(groups.map(n => n.props.testID), ['operations-group-health', 'operations-group-consultation', 'operations-group-connections', 'operations-group-rewards']);
    assert.deepEqual(groups.map(g => h.nodes(g).filter(n => n.type === 'Pressable').length), [4, 3, 2, 4]);
    assert.equal(h.tiles().length, 13);
  });
}
await test('a disabled consultation feature removes the entire empty group', () => {
  const h = featureGridHarness({ expertEnabled: false });
  assert.ok(!h.nodes(h.render()).some(n => n.props?.testID === 'operations-group-consultation'));
});
await test('consultation and directory use distinct illustrations', () => {
  const h = featureGridHarness({ medicationEnabled: false, coinsEnabled: false });
  const group = h.nodes(h.render()).find(n => n.props?.testID === 'operations-group-consultation');
  const nodes = h.nodes(group);
  const expert = nodes.find(n => n.props?.testID === 'home-feature-expert');
  const directory = nodes.find(n => n.props?.testID === 'home-feature-specialistDirectory');
  assert.equal(expert.props.accessibilityLabel, 'Tư vấn chuyên gia');
  const consultationImage = h.nodes(expert).find(n => n.type === 'Image');
  assert.ok(consultationImage.props.source.endsWith('expert-consultation-illustration.png'));
  assert.equal(flatten(expert.props.children({ pressed: false }).props.children[0].props.style).borderWidth, undefined);
  assert.equal(directory.props.accessibilityLabel, 'Danh sách chuyên gia');
  const directoryImage = h.nodes(directory).find(n => n.type === 'Image');
  assert.ok(directoryImage.props.source.endsWith('specialist-directory-illustration.png'));
  assert.equal(flatten(directory.props.children({ pressed: false }).props.children[0].props.style).borderWidth, undefined);
  expert.props.onPress();
  assert.equal(h.pushes.at(-1), '/doctor-consultation');
  directory.props.onPress();
  assert.equal(h.pushes.at(-1), '/doctor-specialists');
});

await test('the old Quick actions permissions link redirects to Profile', () => {
  const { default: OperationsScreen } = evaluate(read('src/features/operations/OperationsScreen.tsx'), {
    react: {},
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { StyleSheet: { create: value => value } },
    'expo-router': { Redirect: 'Redirect', useLocalSearchParams: () => ({ assistant_permissions: '1' }) },
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    '../../components/Screen': { Screen: 'Screen' },
    '../../components/ScaledText': { ScaledText: 'Text' },
    '../../components/HomeFeatureGrid': { HomeFeatureGrid: 'HomeFeatureGrid' },
    '../../hooks/useThemeColors': { useThemeColors: () => ({ colors: {} }) },
    '../../styles': { spacing: { md: 16, sm: 8 } },
    '../profile/ProfileHealthcareBackground': { ProfileHealthcareBackground: 'Background' },
    '../v21/V21HomeCard': { V21HomeCard: 'V21HomeCard' },
    '../christmas/christmas.store': { useChristmasEnabled: () => false },
    '../christmas/ChristmasWalk': { ChristmasWalk: 'ChristmasWalk', christmasWalkHeight: 96 },
    '../christmas/useChristmasWalk': {},
  });
  const redirect = OperationsScreen();
  assert.equal(redirect.type, 'Redirect');
  assert.equal(redirect.props.href, '/account?assistant_permissions=1');
});
await test('Home avatar opens standalone settings and a failed photo falls back to the current account initial', () => {
  const source = read('src/components/HomeProfileAvatar.tsx');
  let failedAvatar = null;
  const pushes = [];
  const { HomeProfileAvatar } = evaluate(source, {
    react: { useState: () => [failedAvatar, value => { failedAvatar = value; }] },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Image: 'Image', Pressable: 'Pressable', StyleSheet: { create: value => value } },
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '../hooks/useGuardedRouter': { useGuardedRouter: () => ({ push: route => pushes.push(route) }) },
    '../hooks/useThemeColors': { useThemeColors: () => ({ colors: {} }) },
    './ScaledText': { ScaledText: 'Text' }, '../assets/tab-icons/profile.png': 'default-avatar',
  });
  const profile = { id: 'A', name: 'Anh Đức', avatarUrl: 'avatar-a' };
  let tree = HomeProfileAvatar({ profile });
  assert.equal(tree.props.children.props.source.uri, 'avatar-a');
  assert.equal(flatten(tree.props.style({ pressed: false })).width, 48);
  tree.props.onPress(); assert.deepEqual(pushes, ['/account']);
  tree.props.children.props.onError();
  tree = HomeProfileAvatar({ profile });
  assert.equal(tree.props.children.props.children, 'Đ');
  const other = HomeProfileAvatar({ profile: { id: 'B', name: 'Lan', avatarUrl: 'avatar-b' } });
  assert.equal(other.props.children.props.source.uri, 'avatar-b');
  assert.equal(HomeProfileAvatar({ profile: { id: 'C', name: '' } }).props.children.props.source, 'default-avatar');
  const home = read('app/(tabs)/home/index.tsx');
  assert.ok(home.includes('<HomeProfileAvatar profile={profile} />'));
  assert.ok(!home.includes('<HomeFeatureGrid'));
  assert.match(read('src/features/operations/OperationsScreen.tsx'), /<HomeFeatureGrid\s+\{\.\.\.access\}/);
});
await test('legacy profile links, assistant destinations and protected standalone settings remain reachable', () => {
  const routes = evaluate(read('src/features/app-assistant/assistant-navigation.ts'), {
    './app-assistant.api': { isAssistantActionEnabled: () => true },
  });
  assert.equal(routes.assistantRoute('profile'), '/account');
  assert.equal(routes.assistantRoute('app_permissions'), '/account?assistant_permissions=1');
  assert.equal(routes.assistantRoute('voice_settings'), '/checkin-call/settings?section=voice');
  const legacy = evaluate(read('app/(tabs)/profile/index.tsx'), {
    'react/jsx-runtime': { jsx }, 'expo-router': { Redirect: 'Redirect' },
  });
  assert.equal(legacy.default().props.href, '/account');
  for (const allowed of [false, true]) {
    const account = evaluate(read('app/account.tsx'), {
      'react/jsx-runtime': { jsx },
      '../src/features/profile/ProfileScreen': { __esModule: true, default: 'ProfileScreen' },
      '../src/features/auth/useOnboardingGate': { useOnboardingGate: () => allowed },
    });
    assert.equal(account.default()?.props.standalone ?? null, allowed ? true : null);
  }
});
await test('paused journal, meal and water links route to Quick actions without opening their forms', () => {
  for (const route of ['index', 'meal', 'water']) {
    const file = `app/logs/${route}.tsx`;
    const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const routeEntry = source.statements.find(node => ts.isFunctionDeclaration(node) &&
      node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DefaultKeyword));
    const flags = route === 'index' ? 'isJournalScreenEnabled' : 'isFoodAndWaterLoggingEnabled';
    const screen = evaluate(`const ${flags} = false; import { Redirect } from 'expo-router';
${routeEntry.getText(source)}`, {
      'react/jsx-runtime': { jsx }, 'expo-router': { Redirect: 'Redirect' },
    });
    assert.equal(screen.default().type, 'Redirect');
    assert.equal(screen.default().props.href, '/(tabs)/operations');
  }
});
await test('shared back button has the circular contrast and touch size from the reference', () => {
  let backs = 0;
  const { ScreenBackButton } = evaluate(read('src/components/ScreenHeaderButton.tsx'), {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '@/components/LoadingIndicator': { LoadingIndicator: 'Loading' },
    'react-native': { Pressable: 'Pressable', StyleSheet: { create: value => value } },
    '@expo/vector-icons': { Ionicons: 'Icon' }, 'react-i18next': { useTranslation: () => ({ t: key => key }) },
    '../styles': { colors: {} }, './ScaledText': { ScaledText: 'Text' }, '../../assets/asinu_chat_sticker.png': 'mascot',
    '../features/christmas/ChristmasMascot': { ChristmasMascot: 'ChristmasMascot' },
    '../features/christmas/christmas.store': { useChristmasEnabled: () => false },
  });
  const back = ScreenBackButton({ onPress: () => { backs++; } });
  const style = flatten(back.props.style({ pressed: false }));
  assert.equal(style.width, 44); assert.equal(style.height, 44);
  assert.ok(style.borderRadius >= 22); assert.equal(style.backgroundColor, '#71817E');
  assert.equal(back.props.children.props.color, '#F4FFFC');
  assert.equal(back.props.accessibilityLabel, 'back');
  back.props.onPress(); assert.equal(backs, 1);
});

await test('health history leaves the bottom bar and stays available through its existing route', () => {
  const source = read('app/(tabs)/_layout.tsx');
  const assets = Object.fromEntries([...source.matchAll(/require\('([^']+)'\)/g)].map(match => [match[1], match[1]]));
  const loading = [];
  const Tabs = Object.assign(() => null, { Screen: 'TabScreen' });
  const { default: TabsLayout } = evaluate(source, {
    ...assets,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useCallback: fn => fn, useMemo: fn => fn(), useEffect: () => {},
      useState: () => [['home-loaded', 'connect-loaded', 'profile-loaded', null], () => {}] },
    'expo-asset': { Asset: {} },
    'expo-router': { Tabs },
    'react-i18next': { useTranslation: () => ({ t: key => key }) },
    'react-native': { Image: 'Image', StyleSheet: { create: value => value }, useWindowDimensions: () => ({ width: 393, fontScale: 1 }), View: 'View' },
    'react-native-reanimated': {},
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 0 }) },
    '../../src/hooks/useInitialLoadingGate': { useInitialLoadingGate: ready => { loading.push(ready); return !ready; } },
    '../../src/hooks/useScaledTypography': { useScaledFontSize: size => size },
    '../../src/hooks/useThemeColors': { useThemeColors: () => ({ colors: {} }) },
    '../../src/styles': { bottomTabBar: { horizontalInset: 16, maxWidth: 600, contentHeight: 60, verticalPadding: 8, minimumBottomPadding: 8 } },
    '../../src/features/auth/useOnboardingGate': { useOnboardingGate: () => true },
    '../../src/features/christmas/christmas-screen-layout': { renderChristmasScreenLayout: () => null },
    '../../src/features/christmas/christmas.store': { useChristmasEnabled: () => false },
    '../../src/features/christmas/ChristmasIcon': { ChristmasIcon: 'ChristmasIcon' },
  });
  const tabs = TabsLayout();
  assert.equal(tabs.props.screenOptions.tabBarShowLabel, true);
  assert.equal(tabs.props.screenOptions.tabBarLabelPosition, 'below-icon');
  const screens = tabs.props.children.filter(child => child?.type === 'TabScreen');
  assert.deepEqual(screens.filter(screen => screen.props.options.href !== null).map(screen => [screen.props.name, screen.props.options.title]),
    [['home/index', 'tabHome'], ['care-circle/index', 'tabConnect'], ['operations/index', 'tabActions']]);
  assert.equal(screens.find(screen => screen.props.name === 'tree/index').props.options.href, null);
  assert.ok(fs.existsSync('app/(tabs)/tree/index.tsx'));
  assert.deepEqual(loading, [true], 'Hidden tabs do not delay the three visible icons');
});

await test('Christmas decorations extend across routes with edge snow around chats, reading forms, calls, and QR', () => {
  const { renderChristmasScreenLayout } = evaluate(read('src/features/christmas/christmas-screen-layout.tsx'), {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    '../../components/state/FeatureLoadingScreen': { renderFeatureLoadingScope: (props) => props },
    './ChristmasDecorations': { ChristmasDecorations: 'ChristmasDecorations' },
  });
  const decoration = (name) => renderChristmasScreenLayout({ children: null, route: { name } }).decoration;
  for (const route of [
    'home/index', 'care-circle/index', 'operations/index', 'wallet/index', 'notifications/index', 'logs/index',
    'medication/index', 'doctor-consultation-history', 'subscription/plans',
    'care-circle/notifications/[id]', 'login/email',
  ]) {
    assert.equal(decoration(route).props.edgeOnly, false);
  }
  for (const route of [
    'logs/blood-pressure', 'logs/glucose', 'doctor-consultation/[taskId]', 'doctor-call/[sessionId]',
    'care-circle/scan', 'care-circle/qr', 'medication/call/[doseId]',
  ]) {
    assert.equal(decoration(route).props.edgeOnly, true);
  }
  for (const route of ['index', 'auth/google/callback']) {
    assert.equal(decoration(route), undefined);
  }
});

await test('shared screens use the Christmas background only while the app theme is enabled', () => {
  let enabled = false;
  const colors = { primaryLight: '#F0FAF7', background: '#F8FAFC' };
  const { Screen, ChristmasBackdrop } = evaluate(read('src/components/Screen.tsx'), {
    'react-native': { StyleSheet: { absoluteFill: {} }, View: 'View' },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'expo-linear-gradient': { LinearGradient: 'Gradient' },
    '../hooks/useThemeColors': { useThemeColors: () => ({ colors, isDark: false }) },
    '../features/christmas/christmas.store': { useChristmasEnabled: () => enabled },
  });
  const original = [colors.primaryLight, colors.background, colors.background];
  assert.deepEqual(Screen({ children: null, christmas: true }).props.colors, original);
  assert.equal(ChristmasBackdrop(), null);
  enabled = true;
  assert.deepEqual(Screen({ children: null }).props.colors, ['#DDF4EF', '#EEF9F7', '#F3FBFA']);
  assert.equal(ChristmasBackdrop().props.pointerEvents, 'none');
});

function permissionModalHarness({ language = 'vi', platform = 'ios', request, doctorEnabled = false } = {}) {
  const catalogs = Object.fromEntries(['settings', 'common', 'checkinCall', 'profile'].map(name =>
    [name, JSON.parse(read(`src/i18n/locales/${language}/${name}.json`))]));
  const translate = (namespace, key) => key.split('.').reduce((value, part) => value?.[part], catalogs[namespace]);
  const calls = { requests: [], close: 0, native: 0, nativeReads: 0, nativeOff: 0, toasts: [], retries: [] };
  const auth = { token: 'account-a' };
  let cursor = 0, visible = true, focusCleanup, lastTree;
  const slots = [], effects = [];
  const states = Object.fromEntries(['notifications', 'microphone', 'photos'].map(kind => [kind, {
    permission: { granted: kind === 'microphone', canAskAgain: true, accessPrivileges: kind === 'photos' ? 'limited' : 'all' },
    loading: false, pending: false, failed: false,
    refresh: async () => states[kind].permission,
    change: async value => {
      calls.requests.push(kind);
      if (request) await request();
      states[kind].permission.granted = value;
      return states[kind].permission;
    },
  }]));
  const hooks = {
    useCallback: work => work,
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
    useRef: initial => { const index = cursor++; slots[index] ??= { current: initial }; return slots[index]; },
    useState: initial => { const index = cursor++; slots[index] ??= { value: initial };
      return [slots[index].value, value => { slots[index].value = value; }]; },
    useEffect: (work, deps) => { const index = cursor++;
      if (!slots[index] || deps.some((value, i) => !Object.is(value, slots[index].deps[i]))) {
        const previous = slots[index]; slots[index] = { deps };
        effects.push(() => { previous?.cleanup?.(); slots[index].cleanup = work(); });
      }
    },
  };
  let nativeAccess = { notifications: true, channels: true, fullScreen: false };
  const data = { ai: { value: false, loading: false }, feed: { value: false, loading: false }, busy: false, prompt: null,
    refresh: async kind => { calls.retries.push(kind); },
    change: (kind, value) => { data.prompt = value ? kind : null; },
    cancel: () => { data.prompt = null; }, agreeAi: () => { data.ai.value = true; data.prompt = null; },
    agreeFeed: () => { data.feed.value = true; data.prompt = null; } };
  const camera = { granted: false };
  const saved = {};
  const reminders = { enabled: false, available: true, loading: false,
    pending: false, failed: false, change: async () => { calls.requests.push('reminders'); }, refresh: () => {} };
  const sharing = { decision: null, enabled: null, loading: true,
    request: () => { calls.requests.push('sharing'); } };

  const { AppPermissionsModal } = evaluate(read('src/features/profile/AppPermissionsModal.tsx'), {
    react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Platform: { OS: platform }, AppState: { addEventListener: () => ({ remove() {} }) },
      Pressable: 'Pressable', ScrollView: 'ScrollView', Switch: 'Switch', View: 'View', StyleSheet: { create: value => value, absoluteFill: {} } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    '../../components/QueuedModal': { QueuedModal: 'QueuedPermissionDialog' },
    '../../components/GlobalToastHost': { ModalToastHost: 'ToastHost' },
    '../../components/ScaledText': { ScaledText: 'Text' },
    '../../hooks/useThemeColors': { useThemeColors: () => ({ colors: {}, isDark: false }) },
    'expo-router': { useFocusEffect: work => { focusCleanup ??= work(); } },
    'react-i18next': { useTranslation: namespace => ({ t: (key, args = {}) => {
      const value = translate(namespace, key); assert.equal(typeof value, 'string', `${namespace}/${key}`); return value.replace(/\{\{(\w+)\}\}/g, (_, k) => args[k] ?? '');
    } }) },
    './useDevicePermission': { useDevicePermission: kind => states[kind] },
    '../care-circle/useQrCameraPermission': { useQrCameraPermission: () => ({ permission: camera, pending: false,
      change: async value => { calls.requests.push('camera'); camera.granted = value; return camera; } }) },
    '../auth/auth.store': { useAuthStore: Object.assign(select => select(auth), { getState: () => auth }) },
    '../../lib/android-checkin-call': { getAndroidCallPermissions: async () => { calls.nativeReads++; return nativeAccess; },
      openAndroidCallSettings: async () => { calls.nativeOff++; nativeAccess = { ...nativeAccess, fullScreen: false }; return true; } },
    '../../lib/android-call-access': { requestAndroidCallAccess: async () => {
      calls.native++; nativeAccess = { notifications: true, channels: true, fullScreen: true }; return true;
    } },
    '../../stores/toast.store': { showToast: (...args) => calls.toasts.push(args) },
    '../../components/AiDataConsentModal': { AiDataConsentModal: 'AiConsent' },
    './useDataReminderPermissions': { useDataReminderPermissions: () => data },
    './useTaskReminderPreference': { useTaskReminderPreference: () => reminders },
    './useSpecialistSharingPermission': { useSpecialistSharingPermission: () => sharing },
    './SpecialistSharingPermission': { SpecialistSharingDialog: 'SharingDialog' },
    '../../lib/appEnv': { isDoctorFeaturesEnabled: doctorEnabled },
    '../../lib/permission-display-cache': { permissionDisplayCache: { getSnapshot: () => saved } },
  });
  const onClose = () => { calls.close++; visible = false; };
  const render = () => { cursor = 0; const tree = AppPermissionsModal({ visible, onClose });
    lastTree = tree;
    effects.splice(0).forEach(work => work()); return nodes(tree).find(node => node.type === 'QueuedPermissionDialog');
  };
  const nodes = tree => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree) ? tree.flatMap(nodes)
    : [tree, ...nodes(tree.props?.children)];
  const switches = () => nodes(render()).filter(node => node.type === 'Switch');
  return { calls, states, auth, data, saved, reminders, sharing, render, translate, switches, dialogs: () => nodes(lastTree),
    settle: async () => { render(); await flush(); return render(); },
    blur: () => focusCleanup(),
    change: async (index, enabled = true) => { switches()[index].props.onValueChange(enabled); await render().props.onDismiss(); },
  };
}
for (const language of ['vi', 'en']) {
  await test(`${language}: permission switches show actual OS states and opening never requests access`, async () => {
    const h = permissionModalHarness({ language }), dialog = await h.settle();
    assert.equal(dialog.type, 'QueuedPermissionDialog');
    assert.equal(h.switches().length, 7);
    assert.equal(h.switches()[0].props.value, false);
    assert.equal(h.switches()[1].props.value, true);
    assert.equal(h.switches()[3].props.value, true, 'Limited photo access is already granted');
    assert.deepEqual(h.calls.requests, []); assert.equal(h.calls.nativeReads, 0);
    h.switches()[0].props.onValueChange(true);
    assert.deepEqual(h.calls.requests, [], 'The OS request must wait for actual app-modal dismissal');
    assert.equal(h.render().props.visible, false);
    await h.render().props.onDismiss();
    assert.deepEqual(h.calls.requests, ['notifications']); assert.equal(h.calls.close, 0);
    assert.equal(h.render().props.visible, true); assert.equal(h.switches()[0].props.value, true);
    await h.change(0, false);
    assert.equal(h.switches()[0].props.value, false);
    assert.deepEqual(h.calls.toasts.map(x => x[1]), ['success', 'success']);
  });
  await test(`${language}: concurrent permission reads keep their controls in place without moving the list`, async () => {
    const h = permissionModalHarness({ language });
    const loadingControls = () => h.dialogs().filter(node => node.props.accessibilityRole === 'progressbar');
    h.data.ai = { value: null, loading: true };
    h.data.feed = { value: null, loading: true };
    const local = h.states.notifications;
    const knownPermission = local.permission;
    local.permission = null;
    local.loading = true;
    await h.settle();
    assert.equal(loadingControls().length, 3);
    const scroll = () => h.dialogs().find(node => node.type === 'ScrollView');
    const rowSizes = () => scroll().props.children.flat(Infinity)
      .filter(node => node?.type === 'View')
      .map(node => [node.props.style.minHeight, node.props.children.at(-1).props.style]);
    const sizes = rowSizes();
    assert.ok(loadingControls().every(node => node.props.accessibilityLabel.includes(h.translate('common', 'loadingIndicator'))));
    assert.equal(h.dialogs().filter(node => node.type === 'Loading').length, 0);
    h.data.ai = { value: true, loading: false };
    h.render();
    assert.equal(loadingControls().length, 2);
    assert.deepEqual(rowSizes(), sizes);
    h.data.feed = { value: true, loading: false };
    local.permission = knownPermission;
    local.loading = false;
    h.render();
    assert.equal(loadingControls().length, 0);
    assert.deepEqual(rowSizes(), sizes);
  });
}
await test('repeated permission callbacks share one pending request and a blurred screen cannot reopen the dialog', async () => {
  let complete;
  const h = permissionModalHarness({ request: () => new Promise(resolve => { complete = resolve; }) });
  await h.settle();
  const first = h.change(0), duplicate = h.change(0);
  assert.deepEqual(h.calls.requests, ['notifications']);
  h.blur(); complete(); await Promise.all([first, duplicate]);
  assert.equal(h.render().props.visible, false);
});
await test('data permissions live inside Permissions and yield the presenter for explicit AI consent', async () => {
  const h = permissionModalHarness(); await h.settle();
  const labels = h.switches().map(node => node.props.accessibilityLabel);
  for (const key of ['aiDataConsentSettings', 'taskReminders']) assert.ok(labels.includes(h.translate('settings', key)));
  assert.ok(labels.includes(h.translate('profile', 'healthFeed')));
  h.switches().find(node => node.props.accessibilityLabel === h.translate('settings', 'aiDataConsentSettings')).props.onValueChange(true);
  assert.equal(h.render().props.visible, false);
  const consent = h.dialogs().find(node => node.type === 'AiConsent');
  assert.equal(consent.props.visible, true); assert.deepEqual(h.calls.requests, []);
  consent.props.onDecline(); assert.equal(h.render().props.visible, true);
  assert.deepEqual(h.calls.toasts, []);
});
await test('data permissions avoid an off switch for an unknown value and keep confirmed states visible while checking', async () => {
  const h = permissionModalHarness();
  const labels = [h.translate('settings', 'aiDataConsentSettings'), h.translate('profile', 'healthFeed')];
  const dataSwitches = () => h.switches().filter(node => labels.includes(node.props.accessibilityLabel));
  h.data.ai = { value: null, loading: true };
  h.data.feed = { value: null, loading: true };
  await h.settle();
  assert.equal(dataSwitches().length, 0);
  assert.equal(h.dialogs().filter(node => node.props.accessibilityRole === 'progressbar').length, 2);
  h.data.ai.value = h.data.feed.value = true;
  assert.equal(dataSwitches().length, 2);
  assert.ok(dataSwitches().every(node => node.props.value && node.props.disabled));
  assert.equal(h.dialogs().filter(node => node.props.accessibilityRole === 'progressbar').length, 0);
  h.data.ai.loading = false;
  assert.deepEqual(dataSwitches().map(node => node.props.disabled), [false, true]);
  h.data.feed = { value: null, loading: false };
  h.render();
  const retry = h.dialogs().find(node => node.type === 'Pressable' &&
    node.props.accessibilityLabel === h.translate('settings', 'devicePermissionRetry').replace('{{name}}', labels[1]));
  retry.props.onPress();
  assert.deepEqual(h.calls.retries, ['feed']);
});
await test('saved permission switches are visible after launch and cannot be edited before confirmation', async () => {
  const h = permissionModalHarness({ doctorEnabled: true });
  Object.assign(h.saved, { ai: true, feed: true, sharing: true, reminders: true });
  h.data.ai = h.data.feed = { value: null, loading: true };
  h.reminders.loading = true;
  h.reminders.available = false;
  h.states.notifications.permission.granted = true;
  const labels = ['aiDataConsentSettings', 'specialistSharing', 'taskReminders'].map(key => h.translate('settings', key));
  labels.push(h.translate('profile', 'healthFeed'));
  const toggles = () => h.switches().filter(node => labels.includes(node.props.accessibilityLabel));
  await h.settle();
  assert.equal(toggles().length, 4);
  assert.ok(toggles().every(node => node.props.value && node.props.disabled));
  toggles().forEach(node => node.props.onValueChange(false));
  assert.equal(h.data.prompt, null);
  assert.deepEqual(h.calls.requests, []);

  h.states.notifications.permission.granted = false;
  assert.equal(toggles().find(node => node.props.accessibilityLabel === labels[2]).props.value, false);
  h.data.ai = { value: false, loading: false };
  const ai = toggles().find(node => node.props.accessibilityLabel === labels[0]);
  assert.equal(ai.props.value, false);
  assert.equal(ai.props.disabled, false);
});
await test('a stale permission switch cannot request access for a different account', async () => {
  const h = permissionModalHarness(); await h.settle();
  h.switches()[0].props.onValueChange(true);
  h.auth.token = 'account-b'; await h.render().props.onDismiss();
  assert.deepEqual(h.calls.requests, []);
});
await test('Android call switch refreshes native state after granting and revoking through Settings', async () => {
  const h = permissionModalHarness({ platform: 'android' }); await h.settle();
  assert.equal(h.switches().length, 8); assert.equal(h.switches()[4].props.value, false);
  assert.equal(h.calls.native, 0);
  await h.change(4); await h.settle();
  assert.equal(h.calls.native, 1); assert.equal(h.switches()[4].props.value, true);
  await h.change(4, false); await h.settle();
  assert.equal(h.calls.nativeOff, 1); assert.equal(h.switches()[4].props.value, false);
});

await test('Action groups reuse V2.1 access without requesting unused coin balances or showing another account flags', async () => {
  let cursor = 0, focus, auth = { profile: { id: 7 }, token: 'session-a' };
  const slots = [], calls = [];
  const hooks = { useState: initial => {
    const index = cursor++; if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
    return [slots[index], value => { slots[index] = value; }];
  }, useCallback: work => work };
  const { V21HomeCard } = evaluate(read('src/features/v21/V21HomeCard.tsx'), {
    react: hooks, 'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Pressable: 'Pressable', View: 'View', AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } },
    'expo-router': { useFocusEffect: work => { focus = work; } },
    '../../hooks/useGuardedRouter': { useGuardedRouter: () => ({}) }, '@expo/vector-icons': {},
    'react-i18next': { useTranslation: () => ({ t: key => key }) }, '../../components/ScaledText': {},
    '../../hooks/useThemeColors': { useThemeColors: () => ({ colors: {} }) },
    '../auth/auth.store': { useAuthStore: select => select(auth) }, '../../lib/health-action-events': { subscribeHealthAction: () => () => {} },
    './v21.api': { v21Api: {
      flags: async () => { calls.push('flags'); return { medication: true, coins: true, patients: [{ id: 7 }] }; },
      coins: () => assert.fail('A shortcut grid must not fetch a hidden balance'),
    } }, '../../lib/apiClient': { ApiError: Error },
  });
  const render = () => { cursor = 0; return V21HomeCard({ renderShortcuts: access => access }); };
  assert.deepEqual(render(), { medicationEnabled: false, coinsEnabled: false });
  const cleanup = focus();
  try {
    await flush(); assert.deepEqual(render(), { medicationEnabled: true, coinsEnabled: true });
    assert.deepEqual(calls, ['flags']);
    auth = { profile: { id: 8 }, token: 'session-b' };
    assert.deepEqual(render(), { medicationEnabled: false, coinsEnabled: false });
  } finally { cleanup(); }
});

await test('Home shows the signed-in member’s coin balance just before the bell and opens coins', async () => {
  const home = read('app/(tabs)/home/index.tsx');
  assert.match(home, /<HomeCoinBalance \/>\s*<NotificationBell/);
  let snapshot, focus, refresh, auth = { profile: { id: '7' }, token: 'session-a' };
  let balance = 0;
  const destinations = [];
  const useAuthStore = Object.assign(select => select(auth), { getState: () => auth });
  const { HomeCoinBalance } = evaluate(read('src/features/v21/HomeCoinBalance.tsx'), {
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useCallback: work => work, useState: () => [snapshot, value => { snapshot = value; }] },
    'expo-router': { useFocusEffect: work => { focus = work; } },
    'react-i18next': { useTranslation: () => ({ t: (_key, vars) => vars?.count, i18n: { language: 'vi' } }) },
    'react-native': { Pressable: 'Button', StyleSheet: { create: value => value },
      AppState: { addEventListener: () => ({ remove() {} }) } },
    '../../components/ScaledText': { ScaledText: 'Text' },
    '../../hooks/useGuardedRouter': { useGuardedRouter: () => ({ push: route => destinations.push(route) }) },
    '../../hooks/useThemeColors': { useThemeColors: () => ({ colors: {} }) },
    '../../lib/apiClient': { ApiError: Error },
    '../../lib/health-action-events': { subscribeHealthAction: callback => { refresh = callback; return () => {}; } },
    '../auth/auth.store': { useAuthStore },
    './HealthCoinIcon': { HealthCoinIcon: 'CoinIcon' },
    './v21.api': { v21Api: { coins: async () => ({ balance }) } },
  });
  assert.equal(HomeCoinBalance(), null);
  const cleanup = focus();
  try {
    await flush();
    assert.equal(HomeCoinBalance().props.children[1].props.children, '0');
    HomeCoinBalance().props.onPress();
    assert.deepEqual(destinations, ['/coins']);
    balance = 35; refresh(); await flush();
    assert.equal(HomeCoinBalance().props.children[1].props.children, '35');
    auth = { profile: { id: '8' }, token: 'session-b' };
    assert.equal(HomeCoinBalance(), null);
  } finally { cleanup(); }
});

function harness({
  language = "vi",
  isDark = false,
  multiplier = 1,
  session = null,
  fail = false,
  practice = false,
  draft = null,
  getToday,
} = {}) {
  let cursor = 0;
  const slots = [];
  let focus;
  const progress = progressHarness();
  const pushes = [];
  const catalog = JSON.parse(read(`src/i18n/locales/${language}/home.json`));
  const t = (key) => {
    assert.equal(
      typeof catalog[key],
      "string",
      `${language}:${key} must be translated`
    );
    return catalog[key];
  };
  const native = {
    Text: "Text",
    View: "View",
    Pressable: "Pressable",
    Platform: { OS: "ios" },
    StyleSheet: { create: (styles) => styles, flatten },
  };
  const typography = { size: { xs: 13, sm: 15, md: 18, lg: 22, xl: 30 } };
  const colors = {
    surface: isDark ? "#18181b" : "#fefefe",
    border: "#eeeeef",
    primary: "#08b8a2",
    primaryLight: isDark ? "#0f2b28" : "#e6faf8",
    premiumDark: isDark ? "#f59e0b" : "#d97706",
    premiumLight: isDark ? "#3b2e10" : "#fef3c7",
    textPrimary: isDark ? "#f0f0f5" : "#221f1f",
    textSecondary: isDark ? "#b2b2ba" : "#656565",
  };
  const { ScaledText } = evaluate(read("src/components/ScaledText.tsx"), {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    "react-native": native,
    "../hooks/useScaledTypography": {
      useScaledFontSize: (size) => Math.round(size * multiplier),
    },
  });
  const hooks = {
    memo: (component) => component,
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useEffect: (work, deps) => {
      const index = cursor++;
      const old = slots[index];
      if (!old || deps.some((value, i) => !Object.is(value, old.deps[i]))) {
        old?.cleanup?.();
        slots[index] = { deps, cleanup: work() };
      }
    },
    useState: (initial) => {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [
        slots[index],
        (value) => {
          slots[index] = value;
        },
      ];
    },
  };
  const components = evaluate(read("src/components/DailyCheckinCard.tsx"), {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: { __esModule: true, default: hooks, ...hooks },
    "react-native": native,
    "expo-router": {
      useFocusEffect: (callback) => {
        focus = callback;
      },
    },
    "@/hooks/useGuardedRouter": {
      useGuardedRouter: () => ({ push: (value) => pushes.push(value) }),
    },
    "@expo/vector-icons": { Ionicons: "Icon" },
    "expo-image": { Image: "Image" },
    "expo-linear-gradient": { LinearGradient: "LinearGradient" },
    "../../assets/images/home/checkin-fine-background-v1.png": "fine-card-image",
    "../../assets/images/home/checkin-unwell-background-v1.png": "unwell-card-image",
    "react-i18next": { useTranslation: () => ({ t }) },
    "./ScaledText": { ScaledText },
    "../features/guidance/GuidanceProvider": { GuideTarget: props => props.children },
    "../features/guidance/useCheckinPracticeEntry": { useCheckinPracticeEntry: () => practice },
    "../hooks/useScaledTypography": { useScaledTypography: () => typography },
    "../hooks/useThemeColors": { useThemeColors: () => ({ isDark }) },
    "../styles": {
      colors,
      radius: { lg: 16, xl: 20 },
      spacing: { xs: 4, md: 12, lg: 16, xxl: 28 },
    },
    "../features/auth/auth.store": { useAuthStore: select => select({ profile: { id: 7 } }) },
    "../features/checkin/checkin-progress": { ...progress.progress, readLocationDraft: async () => draft },
    "../features/checkin/checkin-card-cache": progress.cardCache,
    "../features/checkin/checkin.api": {
      checkinApi: {
        getToday: getToday || (() =>
          fail
            ? Promise.reject(new Error("offline"))
            : Promise.resolve({ ok: true, session })),
      },
    },
  });
  const render = (name) => {
    cursor = 0;
    const nodes = [];
    const visit = (node) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) return node.forEach(visit);
      if (typeof node.type === "function") return visit(node.type(node.props));
      nodes.push(node);
      visit(node.props?.children);
    };
    visit(components[name]());
    return nodes;
  };
  return {
    render,
    t,
    pushes,
    colors,
    invalidate: () => progress.cardCache.invalidateCheckinCard(7),
    setServerSession: value => { session = value; },
    focus: async () => {
      focus();
      await flush();
    },
  };
}

await test('unfinished check-in guidance opens only practice routes for both real Home controls', async () => {
  const h = harness({ practice: true }); h.render('DailyCheckinCard'); await h.focus();
  h.render('DailyCheckinCard').find(node => node.type === 'Pressable').props.onPress();
  h.render('InstantCheckinCard').find(node => node.type === 'Pressable').props.onPress();
  assert.deepEqual(h.pushes, [
    { pathname: '/checkin', params: { preset_status: 'fine', mode: 'guide' } },
    { pathname: '/checkin', params: { mode: 'guide', entry: 'instant' } },
  ]);
});

for (const language of ["vi", "en"]) {
  for (const isDark of [false, true]) {
    for (const multiplier of [1, 1.6]) {
      await test(`${language}, ${
        isDark ? "dark" : "light"
      }, font ${multiplier}: larger wrapping cards keep their actions`, async () => {
        const h = harness({ language, isDark, multiplier });
        assert.deepEqual(h.render("DailyCheckinCard"), []);
        await h.focus();
        for (const [name, label, fontSize, route] of [
          [
            "DailyCheckinCard",
            "checkinFine",
            30,
            { pathname: "/checkin", params: { preset_status: "fine" } },
          ],
          [
            "InstantCheckinCard",
            "checkinInstantTitle",
            30,
            { pathname: "/checkin", params: { mode: "random" } },
          ],
        ]) {
          const nodes = h.render(name);
          const button = nodes.find((node) => node.type === "Pressable");
          assert.equal(button.props.accessibilityRole, "button");
          assert.equal(button.props.accessibilityLabel, h.t(label));
          const style = flatten(button.props.style({ pressed: false }));
          assert.ok(style.minHeight >= 184);
          assert.ok(style.paddingVertical >= 28);
          assert.equal(
            style.height,
            undefined,
            "cards must grow with wrapping content"
          );
          assert.notEqual(style.overflow, "hidden");
          assert.equal(
            flatten(button.props.style({ pressed: true })).opacity,
            0.9
          );
          const column = nodes.find(
            (node) => node.type === "View" && node.props.style?.flex === 1
          );
          assert.equal(column.props.style.minWidth, 0);
          const title = nodes.find(
            (node) => node.type === "Text" && node.props.children === h.t(label)
          );
          assert.ok(title);
          assert.equal(
            flatten(title.props.style).fontSize,
            Math.round(fontSize * multiplier)
          );
          assert.equal(flatten(title.props.style).color, h.colors.textPrimary);
          for (const text of nodes.filter((node) => node.type === "Text")) {
            assert.equal(
              text.props.numberOfLines,
              undefined,
              "never truncate the action or description"
            );
            assert.ok(
              !text.props.adjustsFontSizeToFit,
              "never shrink text to fit"
            );
            assert.ok(
              flatten(text.props.style).lineHeight >=
                flatten(text.props.style).fontSize * 1.49
            );
          }
          assert.ok(
            nodes.some((node) => node.type === "Icon" && node.props.size >= 48)
          );
          button.props.onPress();
          assert.deepEqual(h.pushes.at(-1), route);
        }
      });
    }
  }
}

await test("the simplified unwell action and contextual guide are available in both languages", () => {
  for (const [language, expected] of [
    ["vi", "Không ổn"],
    ["en", "I'm not feeling well"],
  ]) {
    const catalog = JSON.parse(read(`src/i18n/locales/${language}/home.json`));
    assert.equal(catalog.checkinInstantTitle, expected);
    const guide = JSON.parse(read(`src/i18n/locales/${language}/onboarding.json`)).guidance;
    assert.ok(guide.steps.home_unwell.length > 0);
  }
});

const active = {
  id: "demo-session",
  initial_status: "tired",
  triage_completed_at: "2026-10-01T08:00:00Z",
};
for (const [label, session, visible] of [
  [
    "resolved sessions stay hidden",
    { ...active, resolved_at: "2026-10-01T09:00:00Z" },
    false,
  ],
  [
    "scheduled follow-ups are hidden until due",
    { ...active, next_checkin_at: "2099-01-01T09:00:00Z" },
    false,
  ],
  [
    "overdue follow-ups can still be continued",
    { ...active, next_checkin_at: "2000-01-01T09:00:00Z" },
    true,
  ],
  [
    "incomplete triage can be continued before the next reminder",
    {
      ...active,
      triage_completed_at: null,
      next_checkin_at: "2099-01-01T09:00:00Z",
    },
    true,
  ],
  [
    "high-alert follow-up copy is preserved",
    { ...active, flow_state: "high_alert" },
    true,
  ],
]) {
  await test(label, async () => {
    const h = harness({ session });
    h.render("DailyCheckinCard");
    await h.focus();
    const nodes = h.render("DailyCheckinCard");
    assert.equal(nodes.length > 0, visible);
    if (visible) {
      nodes.find((node) => node.type === "Pressable").props.onPress();
      assert.equal(
        h.pushes.at(-1),
        (session.triage_completed_at ? "/checkin?mode=followup&checkin_id=demo-session" : "/checkin?mode=resume&checkin_id=demo-session")
      );
      const key =
        !session.triage_completed_at ? "checkinResumeTitle" : session.flow_state === "high_alert"
          ? "checkinFollowHighAlert"
          : "checkinFollowDefault";
      assert.ok(
        nodes.some(
          (node) => node.type === "Text" && node.props.children === h.t(key)
        )
      );
    }
    assert.ok(
      h.render("InstantCheckinCard").some((node) => node.type === "Pressable"),
      "immediate entry stays available"
    );
  });
}

await test("a failed refresh does not offer a false completed-state reset", async () => {
  const h = harness({ fail: true }); h.render('DailyCheckinCard'); await h.focus();
  assert.deepEqual(h.render('DailyCheckinCard'), []);
  h.render('InstantCheckinCard').find(node => node.type === 'Pressable').props.onPress();
  assert.equal(h.pushes.length, 1);
});
await test('a local position draft exposes Continue before a session is created', async () => {
  const h = harness({ draft: { status: 'tired' } }); h.render('DailyCheckinCard'); await h.focus();
  const nodes = h.render('DailyCheckinCard');
  assert.ok(nodes.some(n => n.type === 'Text' && n.props.children === h.t('checkinResumeTitle')));
  assert.ok(!nodes.some(n => n.type === 'Text' && n.props.children === h.t('checkinFollowTitle')));
  nodes.find(n => n.type === 'Pressable').props.onPress(); assert.equal(h.pushes.at(-1), '/checkin');
});

const homeAst = ts.createSourceFile('home.tsx', read('app/(tabs)/home/index.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
await test('Home reset is temporarily hidden and the saved control still confirms the session and account', async () => {
  assert.match(homeAst.text, /\{\/\*\s*\{__DEV__ && <HomeCheckinReset[\s\S]*?\*\/\}/);
  const catalog = JSON.parse(read('src/i18n/locales/vi/home.json'));
  const session = { id: 123, user_id: 7 };
  const events = [];
  let dialog;
  let account = { profile: { id: '7' }, token: 'signed-in-token' };
  const useAuthStore = Object.assign(select => select(account), { getState: () => account });
  const { HomeCheckinReset } = evaluate(read('src/features/checkin/HomeCheckinReset.tsx'), {
    react: { useRef: value => ({ current: value }), useState: value => [value, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-i18next': { useTranslation: () => ({ t: key => catalog[key] || key }) },
    'react-native': { Pressable: 'Pressable', StyleSheet: { create: value => value } },
    '../../components/AppAlertModal': {
      AppAlertModal: 'Modal',
      useAppAlert: () => ({ alertState: {}, showAlert: (_title, _message, buttons) => { dialog = buttons; }, dismissAlert: () => {} }),
    },
    '../../components/ScaledText': { ScaledText: 'Text' },
    '../../hooks/useThemeColors': { useThemeColors: () => ({ colors: { danger: '#B91C1C' } }) },
    '../../stores/toast.store': { useToastStore: { getState: () => ({ show: (_message, status) => events.push(status) }) } },
    '../auth/auth.store': { useAuthStore },
    './checkin.api': { checkinApi: {
      getToday: async () => ({ ok: true, session }),
      resetToday: async (...args) => { events.push(args); return { ok: true, reset: true }; },
    } },
    './checkin-card-cache': { invalidateCheckinCard: (id, next) => events.push(['card', id, next]) },
    './checkin-progress': {
      checkinPhaseId: () => 'confirmed-phase',
      clearLocationDraft: async id => events.push(['location', id]),
      clearPendingAnswers: async (id, value) => events.push(['answers', id, value.id]),
    },
  });
  const button = HomeCheckinReset({ onReset: () => events.push('refreshed') }).props.children[0];
  await button.props.onPress();
  assert.deepEqual(events, []);
  assert.equal(dialog[1].style, 'destructive');
  account = { profile: { id: '8' }, token: 'another-token' };
  await dialog[1].onPress();
  assert.deepEqual(events, []);
  account = { profile: { id: '7' }, token: 'signed-in-token' };
  await button.props.onPress();
  await dialog[1].onPress();
  assert.deepEqual(events, [[123, 'confirmed-phase'], ['location', '7'], ['answers', '7', 123], ['card', '7', null], 'refreshed', 'success']);
});

let goToCheckinDeclaration;
const findEntry = node => {
  if (ts.isVariableStatement(node) && node.declarationList.declarations.some(d => d.name.getText(homeAst) === 'goToCheckin')) goToCheckinDeclaration = node.getText(homeAst);
  ts.forEachChild(node, findEntry);
};
findEntry(homeAst); assert.ok(goToCheckinDeclaration);
const { makeHomeEntry } = evaluate(`export function makeHomeEntry(checkinApi, isUnfinishedCheckin, readLocationDraft, profileId, router, setShowAlreadyDoneModal, useCallback) {
  ${goToCheckinDeclaration}
  return goToCheckin;
}`, {});
for (const [label, session, draft, expectedModal] of [
  ['pending follow-up after a fine morning', { initial_status: 'fine', current_status: 'tired', triage_completed_at: 'earlier', triage_state: { phase: 'followup' } }, null, false],
  ['completed fine check-in', { initial_status: 'fine', current_status: 'fine', triage_completed_at: 'earlier' }, null, true],
  ['new unfinished location selection after a fine check-in', { initial_status: 'fine', current_status: 'fine' }, { status: 'tired' }, false],
]) {
  await test(`Home mission entry preserves ${label}`, async () => {
    const pushes = [], modals = [];
    const run = makeHomeEntry({ getToday: async () => ({ ok: true, session }) }, progressHarness().progress.isUnfinishedCheckin,
      async () => draft, 7, { push: route => pushes.push(route) }, value => modals.push(value), callback => callback);
    await run(); assert.deepEqual(modals, expectedModal ? [true] : []);
    assert.deepEqual(pushes, expectedModal ? [] : ['/checkin']);
  });
}

await test('confirmed cancellation clears the mounted Home cache before its next focus request', async () => {
  const h = harness({ session: { ...active, triage_completed_at: null } });
  h.render('DailyCheckinCard'); await h.focus();
  assert.equal(h.render('DailyCheckinCard').find(node => node.type === 'Pressable').props.accessibilityLabel, h.t('checkinResumeTitle'));
  h.invalidate();
  assert.deepEqual(h.render('DailyCheckinCard'), [], 'Do not offer the cancelled session while Home refreshes');
  h.setServerSession(null); await h.focus();
  assert.equal(h.render('DailyCheckinCard').find(node => node.type === 'Pressable').props.accessibilityLabel, h.t('checkinFine'));
});
await test('a response started before cancellation cannot repopulate the Home cache', async () => {
  let resolve;
  const response = new Promise(done => { resolve = done; });
  const h = harness({ getToday: () => response });
  h.render('DailyCheckinCard'); await h.focus();
  h.invalidate();
  resolve({ ok: true, session: { ...active, triage_completed_at: null } });
  await flush(); await flush();
  assert.deepEqual(h.render('DailyCheckinCard'), []);
});
await test('an offline Home refresh never brings back the cancelled Continue button', async () => {
  let offline = false;
  const h = harness({ getToday: () => offline ? Promise.reject(new Error('offline')) : Promise.resolve({ ok:true, session:{...active,triage_completed_at:null} }) });
  h.render('DailyCheckinCard'); await h.focus();
  assert.ok(h.render('DailyCheckinCard').some(node => node.type === 'Pressable'));
  h.invalidate(); offline = true; await h.focus();
  assert.deepEqual(h.render('DailyCheckinCard'), []);
});
await test('cancel invalidation belongs to one account and cannot poison another account cache', () => {
  const { cardCache: cache } = progressHarness();
  cache.cacheCheckinCardSession(8, { ...active }, cache.checkinCardRevision(8));
  let updated = 0;
  const unsubscribe = cache.subscribeCheckinCardInvalidation(8, () => { updated++; });
  cache.invalidateCheckinCard(7);
  assert.deepEqual(cache.readCheckinCardCache(8), active);
  assert.equal(updated, 0);
  cache.invalidateCheckinCard(8);
  assert.equal(cache.readCheckinCardCache(8), undefined);
  assert.equal(updated, 1);
  unsubscribe();
});
console.log(`Home check-in cards: ${checks} regressions passed.`);
