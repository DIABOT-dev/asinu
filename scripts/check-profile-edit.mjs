import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const read = file => fs.readFileSync(file, 'utf8');
function evaluate(source, imports = {}, request = globalThis.fetch) {
  const module = { exports: {} };
  const output = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  } }).outputText;
  const jsx = (type, props, key) => ({ type, props: { ...props, key } });
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', 'require', '__DEV__', 'fetch', output)(module, module.exports, id => {
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'Fragment' };
    if (/\.(png|jpg|webp)$/.test(id)) return id;
    if (id.endsWith('/AppModal') && !Object.hasOwn(imports, id)) {
      return { AppModal: imports['react-native']?.Modal ?? 'NativeModal' };
    }
    assert.ok(id in imports, `Missing profile adapter: ${id}`);
    return imports[id];
  }, false, request);
  return module.exports;
}
function nodes(tree, includeHidden = false) {
  if (Array.isArray(tree)) return tree.flatMap(child => nodes(child, includeHidden));
  if (!tree || typeof tree !== 'object') return [];
  const styles = [tree.props?.style].flat(Infinity);
  if (!includeHidden && (tree.props?.accessibilityElementsHidden || styles.some(style => style?.display === 'none'))) return [];
  return [tree, ...nodes(tree.props?.children, includeHidden)];
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join(' ');
  if (typeof tree === 'string' || typeof tree === 'number') return String(tree);
  return tree && typeof tree === 'object' ? text(tree.props?.children) : '';
}
const theme = evaluate(read('src/styles/theme.ts'));
const administrative = evaluate(read('src/features/profile/administrative-units.ts'), { './data/vietnam-administrative-units.json': JSON.parse(read('src/features/profile/data/vietnam-administrative-units.json')) });
class ApiError extends Error {
  constructor(statusCode) { super('Fixture API failure'); this.statusCode = statusCode; }
}

function harness({ personalInformation: initialPersonalInformation = false, canGoBack = true, standalone = false, language = 'vi', bloodType = 'A+', save, uploadAvatar, multiplier = 1, isDark = false, doctorEnabled = false, expertEnabled = true, profile: profileOverrides = {}, coins: coinOverrides = {}, platform = 'ios', linkError = false, readSubscription, assistantPermissions, christmasAvailable = false } = {}) {
  const slots = [];
  let cursor = 0;
  let personalInformation = initialPersonalInformation;
  let pendingEffects = [];
  let focusEffects = [];
  let needsRender = false;
  const calls = { saves: [], uploads: [], toasts: [], profileWrites: [], focus: 0, routes: [], fontSizes: [], languages: [], coinReads: 0, links: [], subscriptionReads: 0 };
  const preferences = { fontScale: 'normal', language };
  const flags = christmasAvailable === null ? {} : { christmas_theme: { enabled: christmasAvailable } };
  let publicChristmasSetting;
  const christmas = evaluate(read('src/features/christmas/christmas.store.ts'), {
    '@react-native-async-storage/async-storage': {},
    '../app-config/flags.store': { useFlagsStore: select => select(flags) },
    '../../lib/env': { env: { apiBaseUrl: 'https://fixture.invalid' } },
    'zustand/middleware': { createJSONStorage: () => ({}), persist: initialize => initialize },
    zustand: {
      create: (initialize) => {
        const createStore = (init) => {
          const setState = patch => Object.assign(state, patch);
          const state = init(setState);
          const read = select => select(state);
          read.setState = setState;
          state.finishLoading?.();
          return read;
        };
        return initialize ? createStore(initialize) : createStore;
      },
    },
  }, async (url, { credentials }) => {
    assert.equal(url, 'https://fixture.invalid/api/mobile/appearance');
    assert.equal(credentials, 'omit');
    return { ok: true, json: async () => ({ christmas_theme: { enabled: publicChristmasSetting } }) };
  });
  const profile = { id: 'profile-fixture', name: 'Demo', phone: '', age: 40, gender: 'Nam',
    heightCm: 170, weightKg: 70, bloodType, chronicDiseases: [], ...profileOverrides };
  const auth = { profile, logout: async () => {} };
  const coinSummary = { enabled: true, balance: 12, earnedToday: 10, ...coinOverrides };
  const translate = ns => {
    const catalog = JSON.parse(read(`src/i18n/locales/${language}/${ns}.json`));
    return (key, values = {}) => {
      const value = key.split('.').reduce((entry, part) => entry?.[part], catalog) ?? key;
      return typeof value === 'string'
        ? value.replace(/\{\{(\w+)\}\}/g, (match, name) => values[name] ?? match)
        : value;
    };
  };
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial;
      return [slots[index], value => {
        const next = typeof value === 'function' ? value(slots[index]) : value;
        if (!Object.is(slots[index], next)) needsRender = true;
        slots[index] = next;
      }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useMemo: fn => fn(), useCallback: fn => fn,
    useEffect(effect, deps) {
      const index = cursor++;
      const previous = slots[index];
      if (!previous || !deps || deps.some((dep, i) => !Object.is(dep, previous.deps?.[i]))) {
        slots[index] = { deps };
        pendingEffects.push(effect);
      }
    },
    Suspense: 'Suspense', lazy: () => 'LazyModal',
  };
  const useAuthStore = selector => selector(auth);
  useAuthStore.getState = () => auth;
  useAuthStore.setState = update => { Object.assign(auth, update); calls.profileWrites.push(update); };
  const animation = { delay() { return this; }, duration() { return this; } };
  const imports = {
    '@/components/LoadingIndicator': { LoadingIndicator: 'ActivityIndicator' },
    './ProfileFieldSheet': { ProfileFieldSheet: 'ProfileFieldSheet' },
    './AppPermissionsModal': { AppPermissionsModal: 'PermissionModal' },
    './AppearancePickerModal': { AppearancePickerModal: 'AppearancePickerModal' },
    './measurement-ruler': evaluate(read('src/features/profile/measurement-ruler.ts')),
    './profile-fields': evaluate(read('src/features/profile/profile-fields.ts'), { './administrative-units': administrative }),
    react: { __esModule: true, default: hooks, ...hooks },
    'react-native': {
      ...Object.fromEntries(['ActivityIndicator', 'Image', 'KeyboardAvoidingView', 'Modal', 'Pressable', 'ScrollView', 'Switch', 'TouchableOpacity', 'View'].map(name => [name, name])),
      Dimensions: { get: () => ({ width: 390, height: 844 }) }, Platform: { OS: platform },
      StyleSheet: { create: value => value, absoluteFillObject: {} },
      Linking: { openURL: async url => {
        calls.links.push(url);
        if (linkError) throw new Error('Fixture link unavailable');
      } },
    },
    '@expo/vector-icons': { FontAwesome5: 'Icon', Ionicons: 'Icon', MaterialCommunityIcons: 'Icon' },
    'expo-image': { Image: 'PlanImage' },
    'expo-image-picker': {
      requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
      launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: 'fixture-avatar' }] }),
      MediaTypeOptions: { Images: 'images' }, UIImagePickerPresentationStyle: { PAGE_SHEET: 'page-sheet' },
    }, 'expo-router': { useFocusEffect: effect => focusEffects.push(effect), useLocalSearchParams: () => ({ assistant_permissions: assistantPermissions }) },
    '@react-native-async-storage/async-storage': { __esModule: true, default: {} },
    'react-native-reanimated': {
      __esModule: true,
      default: { View: 'AnimatedView' },
      FadeIn: animation,
      Easing: { inOut: easing => easing, cubic: value => value },
      ReduceMotion: { System: 'system' },
      useAnimatedStyle: render => render(),
      withTiming: target => target,
    },
    'react-i18next': { useTranslation: ns => ({ t: translate(ns), i18n: { language } }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '@/hooks/useGuardedRouter': { useGuardedRouter: () => ({ push: route => calls.routes.push(route), setParams: params => { assistantPermissions = params.assistant_permissions; }, replace: route => calls.routes.push(route), canGoBack: () => canGoBack, back: () => calls.routes.push('back') }) },
    '../../../src/components/AppAlertModal': { AppAlertModal: 'AppAlertModal', useAppAlert: () => ({ alertState: { visible: false }, showAlert() {}, dismissAlert() {} }) },
    '../../../src/components/AiDataConsentModal': { AiDataConsentModal: 'AiDataConsentModal', hasAiDataConsent: async () => false, revokeAiDataConsent: async () => {} },
    '../../../src/components/ScaledTextInput': { ScaledTextInput: 'TextInput' },
    '../../../src/components/RippleRefresh': { RippleRefreshScrollView: 'ScrollView' },
    '../../../src/components/ScaledText': { ScaledText: 'Text' },
    '../../../src/components/Screen': { Screen: 'Screen' },
    '../../../src/components/ScreenHeaderButton': { ScreenBackButton: 'ScreenBackButton' },
    '../../../src/components/DeleteAccountModal': { __esModule: true, default: 'DeleteAccountModal' },
    '../../../src/components/GlobalToastHost': { ModalToastHost: 'ModalToastHost' },
    '@/components/state/FeatureLoadingScreen': { FeatureLoadingScreen: 'FeatureLoadingScreen', useFeatureLoading: () => false },
    '../../../src/features/auth/auth.api': { authApi: {
      fetchProfile: async () => auth.profile,
      updateProfile: async payload => {
        calls.saves.push(payload);
        return save ? save(payload) : { ...auth.profile, ...payload };
      },
      uploadAvatar: async uri => {
        calls.uploads.push(uri);
        return uploadAvatar ? uploadAvatar(uri) : { ...auth.profile, avatarUrl: uri };
      },
    } },
    '../../../src/stores/toast.store': { showToast: (...args) => calls.toasts.push(args), setPendingToast() {} },
    '../../../src/features/auth/auth.store': { useAuthStore },
    '../app-config/flags.store': { useFlagsStore: select => select(flags) },
    '../christmas/christmas.store': christmas,
    '../../../src/features/checkin-call/AndroidCallAccessCard': { AndroidCallAccessCard: 'AndroidAccessCard' },
    '../../../src/features/logs/logs.store': { useLogsStore: selector => selector({ fetchRecent: async () => {} }) },
    '../../../src/features/missions/missions.store': { useMissionsStore: selector => selector({ fetchMissions: async () => {} }) },
    '../../../src/stores/font-size.store': { useFontSizeStore: () => ({ scale: preferences.fontScale, multiplier,
      setScale(value) { preferences.fontScale = value; calls.fontSizes.push(value); } }) },
    '../../../src/stores/language.store': { useLanguageStore: () => ({ language: preferences.language,
      setLanguage(value) { preferences.language = value; calls.languages.push(value); } }) },
    '../../../src/hooks/useScaledTypography': { useScaledTypography: () => ({
      ...theme.typography,
      scaledSize: Object.fromEntries(Object.entries(theme.typography.size).map(([key, value]) => [key, Math.round(value * multiplier)])),
    }) },
    '../../../src/lib/apiClient': { ApiError, apiClient: async path => {
      assert.equal(path, '/api/subscriptions/status');
      calls.subscriptionReads++;
      return readSubscription?.() ?? { ok: true, isAnTam: false, planCode: 'free' };
    }, getApiErrorMessage: (_error, t, key) => t(key) },
    '../../../src/lib/appEnv': { isDevBuild: false, isDoctorFeaturesEnabled: doctorEnabled, isExpertConsultationEnabled: expertEnabled, isCheckinUiGalleryEnabled: false },
    '../../../src/features/app-update/update-policy': evaluate(read('src/features/app-update/update-policy.ts')),
    '../../../src/features/subscription/planArtwork': evaluate(read('src/features/subscription/planArtwork.ts')),
    '../../../src/features/subscription/planName': evaluate(read('src/features/subscription/planName.ts')),
    '../../../src/features/subscription/components/PlanDetailsModal': { PlanDetailsModal: 'PlanDetailsModal' },
    '../../../src/features/profile/ProfileMascotGreeting': { ProfileMascotGreeting: 'MascotGreeting' },
    '../../../src/features/profile/ProfileHealthcareBackground': {
      ProfileHealthcareBackground: () => evaluate(read('src/features/profile/ProfileHealthcareBackground.tsx'), {
        react: {},
        'react-native': { View: 'View', StyleSheet: { create: styles => styles, absoluteFill: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 } } },
        'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
        'react-native-svg': { __esModule: true, default: 'Svg', Path: 'Path' },
        '../../hooks/useThemeColors': { useThemeColors: () => ({ isDark }) },
      }).ProfileHealthcareBackground(),
    },
    '../../../src/features/profile/FontSizePickerModal': { FontSizePickerModal: 'FontSizePickerModal' },
    '../../../src/features/profile/LanguagePickerModal': { LanguagePickerModal: 'LanguagePickerModal' },
    '../../../src/features/profile/ProfileDevicePermissions': { ProfileDevicePermissions: 'DevicePermissions' },
    '../../../src/features/profile/TaskReminderPermission': { TaskReminderPermission: 'TaskReminderPermission' },
    '../../../src/features/profile/SpecialistSharingPermission': { SpecialistSharingPermission: 'SpecialistSharingPermission' },
    '../../../src/features/v21/useProfileCoins': { useProfileCoins: () => { calls.coinReads++; return coinSummary; } },
    '../../../src/features/v21/HealthCoinIcon': { HealthCoinIcon: 'HealthCoinIcon' },
    '../../../src/features/care-circle/components/QrCameraPermissionRow': { QrCameraPermissionRow: 'CameraPermissionRow' },
    '../../../src/lib/native-permissions': { runNativePermission: operation => operation() },
    '../../../src/styles': theme,
    '../../../src/hooks/useThemeColors': { useThemeColors: () => ({ isDark }) },
    '../../../src/stores/health-feed-preference': { getHealthFeedPreference: async () => true, setHealthFeedPreference: async enabled => enabled },
  };
  imports['../../../src/hooks/useDropdownHeight'] = evaluate(read('src/hooks/useDropdownHeight.ts'), imports);
  const { default: ProfileScreen } = evaluate(read('src/features/profile/ProfileScreen.tsx'), imports);
  const preferenceImports = {
    'react-native': { ...imports['react-native'], Text: 'NativeText', useWindowDimensions: () => ({ fontScale: 1 }) },
    '@expo/vector-icons': imports['@expo/vector-icons'],
    'react-i18next': imports['react-i18next'],
    'react-native-safe-area-context': imports['react-native-safe-area-context'],
    '../../components/ScaledText': { ScaledText: 'Text' },
    '../../hooks/useThemeColors': { useThemeColors: () => ({ isDark, colors: isDark ? theme.darkColors : theme.lightColors }) },
  };
  const preference = evaluate(read('src/features/profile/ProfilePreferenceModal.tsx'), preferenceImports);
  const pickerImports = { ...preferenceImports, './ProfilePreferenceModal': preference, react: imports.react };
  const { FontSizePickerModal } = evaluate(read('src/features/profile/FontSizePickerModal.tsx'), pickerImports);
  const { LanguagePickerModal } = evaluate(read('src/features/profile/LanguagePickerModal.tsx'), pickerImports);
  const { AppearancePickerModal } = evaluate(read('src/features/profile/AppearancePickerModal.tsx'), pickerImports);
  const render = () => {
    let tree;
    let renders = 0;
    do {
      needsRender = false;
      cursor = 0;
      focusEffects = [];
      tree = ProfileScreen({ personalInformation, standalone });
      const effects = pendingEffects;
      pendingEffects = [];
      for (const effect of effects) effect();
      assert.ok(++renders <= 10, 'Profile effects must settle');
    } while (needsRender);
    for (const input of nodes(tree).filter(node => node.type === 'TextInput')) {
      if (input.props.ref) input.props.ref.current = { focus: () => { calls.focus++; } };
    }
    return tree;
  };
  const modal = () => nodes(render()).find(node => node.type === 'ProfileFieldSheet');
  const fontModal = () => preference.ProfilePreferenceModal(FontSizePickerModal(nodes(render()).find(node => node.type === 'FontSizePickerModal').props).props);
  const languageModal = () => preference.ProfilePreferenceModal(LanguagePickerModal(nodes(render()).find(node => node.type === 'LanguagePickerModal').props).props);
  const appearanceModal = () => preference.ProfilePreferenceModal(AppearancePickerModal(nodes(render()).find(node => node.type === 'AppearancePickerModal').props).props);
  const showPersonalInformation = () => { personalInformation = true; return render(); };
  const open = () => {
    const page = showPersonalInformation();
    const row = nodes(page).find(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === translate('profile')('fullName'));
    row.props.onPress(); assert.ok(modal());
  };
  const toggleSection = title => {
    const header = nodes(render()).find(node => node.props.accessibilityRole === 'button'
      && node.props.accessibilityLabel === title && 'expanded' in (node.props.accessibilityState || {}));
    assert.ok(header, 'Expandable section must exist'); header.props.onPress(); return render();
  };
  const focus = () => {
    render();
    const cleanup = focusEffects.map(effect => effect());
    return () => cleanup.forEach(dispose => dispose?.());
  };
  return { render, showPersonalInformation, modal, fontModal, languageModal, appearanceModal, open, toggleSection, focus, calls,
    enableChristmasOnServer: (enabled) => { flags.christmas_theme = { enabled }; },
    setPublicChristmasAppearance: async (enabled) => {
      publicChristmasSetting = enabled;
      await christmas.refreshChristmasAppearance();
    },
    updateProfile: patch => { auth.profile = { ...auth.profile, ...patch }; },
    t:translate('profile'),tc:translate('common'),ts:translate('settings') };

}

let checks = 0;
async function test(label, run) { await run(); checks++; console.log(`PASS ${label}`); }
await test('Christmas is available by default and pauses when the server explicitly disables it', async () => {
  const h = harness({ standalone: true, christmasAvailable: null });
  const entry = () => nodes(h.render()).find(node => node.props.accessibilityLabel === h.ts('appearance'));
  const options = () => nodes(h.appearanceModal()).filter(node => node.props.accessibilityRole === 'radio');
  const selected = () => options().find(node => node.props.accessibilityState.checked).props.accessibilityLabel;
  const [normal, noel] = ['appearanceDefault', 'christmasTheme'].map(h.ts);
  const menu = nodes(h.toggleSection(h.t('sectionPreferences'))).find(node => node.props.testID === 'profile-group-preferences');
  assert.ok(!nodes(menu).some(node => node.props.accessibilityLabel === h.ts('appearance')));
  entry().props.onPress();
  assert.equal(h.appearanceModal().props.visible, true);
  assert.deepEqual(options().map(option => option.props.accessibilityLabel), [normal, noel]);
  assert.equal(selected(), noel);
  assert.equal(options()[1].props.disabled, false);
  await h.setPublicChristmasAppearance(undefined);
  assert.equal(selected(), noel);
  options()[0].props.onPress();
  assert.equal(h.appearanceModal().props.visible, false);
  assert.equal(entry().props.accessibilityValue.text, normal);
  entry().props.onPress();
  options()[1].props.onPress();
  assert.equal(entry().props.accessibilityValue.text, noel);
  h.enableChristmasOnServer(false);
  assert.equal(options()[1].props.disabled, true);
  assert.equal(selected(), normal);
  assert.equal(nodes(h.render()).find(node => node.type === 'Screen').props.christmas, false);
  h.enableChristmasOnServer(true);
  assert.equal(selected(), noel);
  await h.setPublicChristmasAppearance(false);
  assert.equal(selected(), normal);
  assert.equal(options()[1].props.disabled, true);
  await h.setPublicChristmasAppearance(undefined);
  assert.equal(selected(), normal);
  await h.setPublicChristmasAppearance(true);
  assert.equal(selected(), noel);
});
await test('personal settings open as a standalone page with a back button above the avatar', () => {
  const h = harness({ standalone: true });
  const page = h.render(), all = nodes(page);
  assert.ok(all.findIndex(n => n.type === 'ScreenBackButton') < all.findIndex(n => n.props.testID === 'profile-identity'));
  all.find(n => n.type === 'ScreenBackButton').props.onPress();
  assert.deepEqual(h.calls.routes, ['back']);
  const direct = harness({ standalone: true, canGoBack: false });
  nodes(direct.render()).find(n => n.type === 'ScreenBackButton').props.onPress();
  assert.deepEqual(direct.calls.routes, ['/(tabs)/home']);
});

await test('Profile opens the official app review listing and reports a failed link', async () => {
  for (const [platform, url] of [
    ['ios', 'https://apps.apple.com/app/id6758967197?action=write-review'],
    ['android', 'https://play.google.com/store/apps/details?id=com.asinu.lite'],
  ]) {
    const h = harness({ platform });
    const review = nodes(h.render()).find(node => node.props.accessibilityLabel === h.t('rateApp'));
    assert.equal(review.props.accessibilityRole, 'link');
    await review.props.onPress();
    assert.deepEqual(h.calls.links, [url]);
  }
  const unavailable = harness({ linkError: true });
  await nodes(unavailable.render()).find(node => node.props.accessibilityLabel === unavailable.t('rateApp')).props.onPress();
  assert.deepEqual(unavailable.calls.toasts, [[unavailable.t('rateAppLinkError'), 'error']]);
});

for (const language of ['vi', 'en']) {
  await test(`${language}: Profile shows the requested order and opens the support hotline in Zalo`, async () => {
    const h = harness({ language, doctorEnabled: true });
    const menu = nodes(h.render()).find(node => node.type === 'ScrollView');
    const entries = nodes(menu).filter(node => ['button', 'link'].includes(node.props.accessibilityRole));
    assert.deepEqual(entries.map(node => node.props.accessibilityLabel), [
      h.t('personalInfo'), h.t('sectionPreferences'), h.ts('appearance'), h.ts('notificationReminders.title'),
      h.t('supportHotline'),
      h.t('rateApp'), h.t('sectionPolicies'), h.ts('privacyCenterTitle'), h.ts('deleteAccount'), h.t('logout'),
    ]);
    const hotline = entries.find(node => node.props.accessibilityLabel === h.t('supportHotline'));
    assert.equal(hotline.props.accessibilityRole, 'link');
    await hotline.props.onPress();
    assert.deepEqual(h.calls.links, ['https://zalo.me/0898888917']);
    entries.find(node => node.props.accessibilityLabel === h.ts('notificationReminders.title')).props.onPress();
    assert.deepEqual(h.calls.routes, ['/notification-settings']);
    h.toggleSection(h.t('sectionPreferences'));
    const expanded = h.toggleSection(h.t('sectionPolicies'));
    for (const hidden of [h.t('sectionAccount'), h.t('subscription'), h.t('shareApp'), h.t('sectionSettings'), h.tc('appUpdate.check')]) {
      assert.ok(!nodes(expanded).some(node => node.type === 'Text' && node.props.children === hidden));
    }
    const expandedMenu = nodes(expanded).find(node => node.type === 'ScrollView');
    for (const entry of nodes(expandedMenu).filter(node => ['button', 'link'].includes(node.props.accessibilityRole))) {
      const hasChevron = nodes(entry).some(node => node.props.name?.startsWith('chevron-'));
      assert.equal(hasChevron, entry.props.accessibilityState?.expanded !== undefined, entry.props.accessibilityLabel);
    }
  });
  await test(`${language}: the active An Tâm plan appears on Profile and opens its benefits`, async () => {
    const expiresAt = '2099-12-31T23:59:59.000Z';
    let status = { ok: true, isAnTam: true, planCode: 'antam_8', expiresAt };
    const h = harness({ language, readSubscription: () => status });
    const card = () => nodes(h.render()).find(node => node.props.testID === 'profile-current-plan');
    assert.equal(card(), undefined);
    const blur = h.focus();
    await new Promise(setImmediate);
    assert.equal(h.calls.subscriptionReads, 1);
    assert.ok(text(card()).includes(language === 'vi' ? 'An Tâm 8' : 'An Tam 8'));
    const artwork = nodes(card()).find(node => node.type === 'PlanImage');
    assert.match(artwork.props.source, /\/subscription\/plan_antam_8\.png$/);
    assert.ok(!nodes(card()).some(node => node.props.name?.startsWith('chevron-')));
    card().props.onPress();
    const details = nodes(h.render()).find(node => node.type === 'PlanDetailsModal');
    assert.equal(details.props.currentPlanCode, 'antam_8');
    assert.equal(details.props.expiresAt, expiresAt);
    assert.equal(details.props.premium, true);

    status = { ok: true, isAnTam: false, planCode: 'free' };
    await nodes(h.render()).find(node => node.type === 'ScrollView').props.onRefresh();
    assert.equal(h.calls.subscriptionReads, 2);
    assert.equal(card(), undefined);
    assert.ok(!nodes(h.render()).some(node => node.type === 'PlanDetailsModal'));

    blur();
    h.showPersonalInformation();
    const blurDetails = h.focus();
    assert.equal(h.calls.subscriptionReads, 2);
    assert.equal(card(), undefined);
    blurDetails();
  });
  await test(`${language}: Policies and terms groups the existing legal destinations`, () => {
    const h = harness({ language });
    const group = tree => nodes(tree).find(node => node.props.testID === 'profile-group-policies');
    const keys = ['termsOfService', 'privacyPolicy', 'healthSources', 'requestDataDeletion'];
    assert.ok(keys.every(key => !nodes(h.render()).some(node => node.props.accessibilityLabel === h.ts(key))));
    const entries = nodes(group(h.toggleSection(h.t('sectionPolicies'))));
    for (const key of keys) entries.find(node => node.props.accessibilityLabel === h.ts(key)).props.onPress();
    assert.deepEqual(h.calls.routes, [
      { pathname: '/legal/content', params: { type: 'terms' } },
      { pathname: '/legal/content', params: { type: 'privacy' } },
      '/legal/sources',
      { pathname: '/legal/content', params: { type: 'dataDeletion' } },
    ]);
  });
  await test(`${language}: opening Profile never reads coins or shows a duplicate coin entry`, () => {
    for (const coins of [{ enabled: true, balance: 80, earnedToday: 0 }, { enabled: false, balance: null, earnedToday: null }]) {
      const h = harness({ language, coins });
      const tree = h.render();
      assert.ok(!nodes(tree, true).some(node => node.props?.testID === 'profile-health-coins'));
      assert.equal(h.calls.coinReads, 0, 'A removed shortcut must not keep fetching its balance');
    }
  });
  await test(`${language}: all quick-action destinations stay out of expanded Profile menus`, () => {
    const h = harness({ language, doctorEnabled: true });
    for (const section of ['sectionPreferences', 'sectionPolicies']) h.toggleSection(h.t(section));
    const quickActions = read('src/components/HomeFeatureGrid.tsx');
    const quickRoutes = [...quickActions.matchAll(/route:\s*['"]([^'"]+)['"]/g)].map(match => match[1]);
    for (const required of [
      '/doctor-consultation-history', '/doctor-care', '/logs',
      '/doctor-consultation', '/checkin-call/settings', '/coins', '/coins/redeem',
      '/(tabs)/missions', '/checkin-rewards/history',
    ]) assert.ok(quickRoutes.includes(required), required);
    assert.ok(!quickRoutes.includes('/checkin-rewards'));
    assert.ok(!quickRoutes.includes('/privacy-center'));
    const tree = h.render();
    const profileRoutes = nodes(tree, true).flatMap(node => [...String(node.props?.onPress || '').matchAll(/router\.push\(['"]([^'"]+)['"]/g)].map(match => match[1]));
    assert.deepEqual(profileRoutes.filter(route => quickRoutes.includes(route)), [], 'Features are opened through Quick actions');
    assert.ok(!nodes(tree, true).some(node => node.type === 'DevicePermissions'));
    assert.ok(!nodes(tree).some(node => node.type === 'PermissionModal'));
    assert.ok(!nodes(tree).some(node => node.props.accessibilityLabel === h.t('sectionRewards')));
  });
  await test(`${language}: consultation data opens from Profile when consultations are available`, () => {
    const h = harness({ language, standalone: true });
    const row = nodes(h.render()).find(node => node.props.accessibilityLabel === h.ts('privacyCenterTitle'));
    assert.equal(row.props.accessibilityRole, 'button');
    row.props.onPress();
    assert.deepEqual(h.calls.routes, ['/privacy-center']);
    const disabled = harness({ language, expertEnabled: false });
    assert.ok(!nodes(disabled.render()).some(node => node.props.accessibilityLabel === disabled.ts('privacyCenterTitle')));
  });
  await test(`${language}: an unavailable specialist feature leaves no empty Health dropdown`, () => {
    const h = harness({ language, doctorEnabled: false });
    assert.ok(!nodes(h.render()).some(node => node.props.accessibilityLabel === h.t('sectionHealth')));
  });
  await test(`${language}: healthcare backdrop stays behind content without blocking profile controls`, () => {
    const tree = harness({ language }).render();
    const screen = nodes(tree).find(node => node.type === 'Screen');
    const backdrop = screen.props.children[0];
    const background = backdrop.type();
    assert.equal(background.props.pointerEvents, 'none');
    assert.equal(background.props.accessibilityElementsHidden, true);
    assert.equal(background.props.importantForAccessibility, 'no-hide-descendants');
    const scroll = nodes(tree).find(node => node.type === 'ScrollView');
    assert.ok(!nodes(scroll).some(node => node.type === backdrop.type));
    assert.ok(nodes(tree).some(node => node.props.testID === 'profile-identity'));
    assert.ok(!nodes(scroll).some(node => node.props.testID === 'profile-identity'), 'The identity stays fixed above the scrolling menu');
    assert.equal(nodes(tree).filter(node => node.type === 'MascotGreeting').length, 0, 'The profile footer has no Asinu greeting');
  });
  await test(`${language}: the gear sits to the right of the Profile title and opens permissions`, () => {
    const h = harness({ language, standalone: true });
    const page = h.render();
    const header = nodes(page).find(node => Array.isArray(node.props.children) &&
      node.props.children.some(child => child?.props?.accessibilityRole === 'header' && child.props.children === h.t('headerTitle')));
    const gear = header.props.children.at(-1);
    assert.equal(gear.props.accessibilityRole, 'button');
    assert.equal(gear.props.accessibilityLabel, h.t('settings'));
    assert.equal(gear.props.accessibilityHint, h.ts('appPermissions'));
    assert.equal(gear.props.children.props.name, 'settings-outline');
    assert.equal(gear.props.style.width, 44);
    assert.equal(gear.props.style.height, 44);
    assert.ok(!nodes(page).some(node => node.props.accessibilityLabel === h.ts('appPermissions')));
    assert.equal(nodes(page).find(node => node.type === 'PermissionModal'), undefined);
    gear.props.onPress();
    const dialog = nodes(h.render()).find(node => node.type === 'PermissionModal');
    assert.equal(dialog.props.visible, true);
    dialog.props.onClose();
    assert.equal(nodes(h.render()).find(node => node.type === 'PermissionModal').props.visible, false);
    assert.ok(!nodes(h.showPersonalInformation()).some(node => node.props.testID === 'profile-header-settings'));
  });
  await test(`${language}: an Assistant permissions link opens the existing modal once`, () => {
    const h = harness({ language, standalone: true, assistantPermissions: '1' });
    const dialog = nodes(h.render()).find(node => node.type === 'PermissionModal');
    assert.equal(dialog.props.visible, true);
    dialog.props.onClose();
    assert.equal(nodes(h.render()).find(node => node.type === 'PermissionModal').props.visible, false);
  });
  await test(`${language}: Delete account is above Sign out and opens its confirmation on first press`, () => {
    const h = harness({ language });
    const buttons = nodes(h.render()).filter(node => node.props.accessibilityRole === 'button');
    const index = buttons.findIndex(node => node.props.accessibilityLabel === h.ts('deleteAccount'));
    assert.ok(index > 0);
    assert.equal(buttons[index - 1].props.accessibilityLabel, h.ts('privacyCenterTitle'));
    assert.equal(buttons[index + 1].props.accessibilityLabel, h.t('logout'));
    const button = buttons[index];
    button.props.onPress();
    const modal = nodes(h.render()).find(node => node.type === 'DeleteAccountModal');
    assert.ok(modal, 'First press must show the confirmation without loading a lazy module');
    assert.equal(modal.props.visible, true);
    assert.equal(typeof modal.props.onConfirm, 'function');
    modal.props.onClose();
    assert.ok(!nodes(h.render()).some(node => node.type === 'DeleteAccountModal'));
    assert.deepEqual(h.calls.saves, []);
  });
  for (const isDark of [false, true]) {
    await test(`${language}/${isDark ? 'dark' : 'light'}: profile menus expand independently and consultation data stays directly accessible`, () => {
      const h=harness({language,isDark,doctorEnabled:true,profile:{hasPassword:true}});
      const initial=h.render();
      const headings=nodes(initial).filter(node=>node.props.accessibilityRole==='button'&&'expanded' in(node.props.accessibilityState||{})).map(node=>node.props.accessibilityLabel);
      assert.deepEqual(headings,[h.t('sectionPreferences'),h.t('sectionPolicies')]);
      const dropdown = (tree, section) => {
        const group = nodes(tree).find(node => node.props.testID === `profile-group-${section}`);
        return nodes(group, true).find(node => node.type === 'AnimatedView').props;
      };
      for (const [section, height] of [['preferences', 120], ['policies', 232]]) {
        const body = dropdown(initial, section);
        assert.equal(body.style[1].height, 0);
        assert.equal(body.pointerEvents, 'none');
        body.children.props.onLayout({ nativeEvent: { layout: { height } } });
      }
      const preferences=h.toggleSection(h.t('sectionPreferences'));
      assert.equal(dropdown(preferences, 'preferences').style[1].height, 120);
      assert.ok(text(preferences).includes(h.ts('language')));
      assert.ok(!text(preferences).includes(h.t('wallet')));
      const all=h.toggleSection(h.t('sectionPolicies'));
      assert.equal(dropdown(all, 'policies').style[1].height, 232);
      assert.ok(text(all).includes(h.ts('privacyPolicy')));
      assert.ok(!nodes(all).some(node=>node.props.accessibilityLabel===h.t('sectionHealth')));
      assert.ok(!text(all).includes(h.ts('doctorConsultationHistory')));
      assert.ok(text(all).includes(h.ts('privacyCenterTitle')));
      const closed=h.toggleSection(h.t('sectionPreferences'));
      assert.equal(dropdown(closed, 'preferences').style[1].height, 0);
      assert.equal(dropdown(closed, 'policies').style[1].height, 232);
      assert.ok(!nodes(closed).some(node=>node.props.accessibilityLabel===h.ts('language')));
      assert.ok(text(closed).includes(h.ts('privacyPolicy')));
      h.open();assert.equal(h.modal().props.field,'name');
    });
    await test(`${language}/${isDark ? 'dark' : 'light'}: data and reminder switches stay inside the permissions modal`, () => {
      const h = harness({ language, isDark, doctorEnabled: true });
      for (const section of ['sectionPreferences', 'sectionPolicies']) h.toggleSection(h.t(section));
      const all = nodes(h.render(), true);
      assert.ok(!all.some(node => node.props.testID === 'profile-data-controls'));
      assert.ok(!all.some(node => node.props.accessibilityLabel === h.t('sectionData')));
      for (const type of ['TaskReminderPermission', 'SpecialistSharingPermission', 'ReminderSettingsEntry', 'AiDataConsentModal'])
        assert.ok(!all.some(node => node.type === type));
      assert.ok(!all.some(node => node.type === 'Switch'));
    });
    await test(`${language}/${isDark ? 'dark' : 'light'}: expanding preferences shows both controls and preserves their selections`, () => {
      const h = harness({ language, isDark });
      const group = () => nodes(h.render()).find(node => node.props.testID === 'profile-group-preferences');
      const control = key => nodes(group()).find(node => node.props.accessibilityRole === 'button'
        && node.props.accessibilityLabel === h.ts(key));
      const groups = () => nodes(nodes(h.render()).find(node => node.type === 'ScrollView'))
        .filter(node => node.props.accessibilityRole === 'radiogroup');
      const slider = () => nodes(h.fontModal()).find(node => node.props.accessibilityRole === 'adjustable');
      const activeStep = () => nodes(slider(), true).find(node => node.type === 'Text' &&
        Object.assign({}, ...node.props.style).fontWeight === '700').props.children;
      const touchAt = (locationX) => ({ nativeEvent: { locationX } });
      const languageOptions = () => nodes(h.languageModal()).filter(node => node.props.accessibilityRole === 'radio');
      assert.equal(control('fontSize'), undefined);
      assert.equal(control('language'), undefined);
      h.toggleSection(h.t('sectionPreferences'));
      assert.equal(control('fontSize').props.accessibilityState?.expanded, undefined, 'Font size opens a modal rather than a dropdown');
      assert.equal(control('language').props.accessibilityState?.expanded, undefined, 'Language opens a modal rather than a dropdown');
      control('fontSize').props.onPress();
      assert.equal(groups().length, 0, 'Font choices must not expand inside the profile page');
      assert.equal(h.fontModal().type, 'Modal');
      assert.equal(h.fontModal().props.visible, true);
      assert.ok(!text(h.fontModal()).includes(h.ts('fontPreview')));
      assert.deepEqual(slider().props.accessibilityValue, { min: 1, max: 4, now: 2, text: h.ts('fontNormal') });
      assert.equal(slider().props.onStartShouldSetResponder(), false);
      slider().props.onLayout({ nativeEvent: { layout: { width: 320 } } });
      assert.equal(slider().props.onStartShouldSetResponder(), true);
      slider().props.onResponderGrant(touchAt(120));
      for (const [position, labelKey] of [[40, 'fontSmall'], [120, 'fontNormal'], [200, 'fontLarge'], [280, 'fontXLarge']]) {
        slider().props.onResponderMove(touchAt(position));
        assert.equal(activeStep(), h.ts(labelKey));
      }
      assert.deepEqual(h.calls.fontSizes, [], 'Dragging only moves the slider until release');
      slider().props.onResponderTerminate();
      assert.equal(activeStep(), h.ts('fontNormal'));
      assert.equal(nodes(h.render()).filter(node => node.type === 'Modal' && node.props.visible).length, 0);
      slider().props.onResponderGrant(touchAt(120));
      slider().props.onResponderRelease(touchAt(205));
      assert.deepEqual(h.calls.fontSizes, ['large']);
      assert.equal(h.fontModal().props.visible, true);
      assert.equal(control('fontSize').props.accessibilityValue.text, h.ts('fontLarge'));
      assert.equal(slider().props.accessibilityValue.text, h.ts('fontLarge'));
      const adjust = (actionName) => slider().props.onAccessibilityAction({ nativeEvent: { actionName } });
      adjust('increment');
      adjust('increment');
      adjust('decrement');
      assert.deepEqual(h.calls.fontSizes, ['large', 'xlarge', 'large']);
      h.fontModal().props.onRequestClose();
      control('fontSize').props.onPress();
      assert.equal(slider().props.accessibilityValue.text, h.ts('fontLarge'));
      h.fontModal().props.onRequestClose();
      assert.equal(h.fontModal().props.visible, false);
      assert.deepEqual(h.calls.fontSizes, ['large', 'xlarge', 'large'], 'Dismissing the modal must not change the preference');
      control('language').props.onPress();
      assert.equal(groups().length, 0);
      assert.equal(h.languageModal().props.visible, true);
      assert.equal(h.languageModal().type, 'Modal');
      assert.deepEqual(nodes(h.languageModal()).filter(node => node.type === 'NativeText').map(node => node.props.children), ['🇻🇳', '🇬🇧']);
      assert.equal(h.fontModal().props.visible, false, 'Opening language does not stack another preference modal');
      assert.equal(languageOptions().length, 2);
      const next = language === 'vi' ? 'en' : 'vi';
      const nextLabel = h.ts(next === 'vi' ? 'languageVi' : 'languageEn');
      languageOptions().find(node => node.props.accessibilityLabel === nextLabel).props.onPress();
      assert.deepEqual(h.calls.languages, [next]);
      assert.equal(h.languageModal().props.visible, false);
      assert.equal(control('language').props.accessibilityValue.text, nextLabel);
      control('language').props.onPress();
      assert.equal(languageOptions().find(node => node.props.accessibilityState.checked).props.accessibilityLabel, nextLabel);
      h.languageModal().props.onRequestClose();
      assert.equal(h.languageModal().props.visible, false);
      assert.deepEqual(h.calls.languages, [next]);
      assert.equal(groups().length, 0);
      h.toggleSection(h.t('sectionPreferences'));
      assert.equal(control('fontSize'), undefined);
      assert.equal(control('language'), undefined);
    });
  }
  await test(`${language}: Personal information and the name both open the profile editor directly`, () => {
    const h = harness({ language });
    const findEntry = tree => nodes(tree).find(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === h.t('personalInfo'));
    const main = h.render();
    const entry = findEntry(main);
    assert.equal(entry.props.accessibilityState?.expanded, undefined);
    entry.props.onPress();
    const identity = nodes(main).find(node => node.props.testID === 'profile-identity');
    const nameButton = nodes(identity).find(node => node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === 'Demo');
    nameButton.props.onPress();
    assert.deepEqual(h.calls.routes, ['/personal-information', '/personal-information']);
    assert.equal(h.modal(), undefined);
    assert.equal(h.calls.saves.length, 0);
    const menu = nodes(main).find(node => node.type === 'ScrollView');
    assert.ok(!nodes(menu).some(node => node.type === 'Text' && node.props.children === h.t('bloodType')));
  });
  await test(`${language}: password accounts can change their password from Personal information`, () => {
    const h = harness({ language, profile: { hasPassword: true } });
    const getEntry = tree => nodes(tree).find(node => node.props.accessibilityLabel === h.t('changePassword'));
    assert.equal(getEntry(h.render()), undefined);
    getEntry(h.showPersonalInformation()).props.onPress();
    assert.equal(nodes(h.render()).find(node => node.type === 'LazyModal').props.visible, true);
  });
  await test(`${language}: the information page shows saved rows, opens the existing editor and goes back`, () => {
    const h = harness({ language, profile: { nationalIdentifierLast4: '4237' } });
    const page = h.showPersonalInformation();
    assert.ok(!nodes(page).some(node => /^profile-group-/.test(node.props.testID || '')));
    assert.ok(!nodes(page).some(node => node.props.testID === 'profile-identity'));
    const rows = nodes(page).filter(node => node.props.accessibilityRole === 'button' && node.props.accessibilityHint === h.t('editProfile'));
    assert.equal(rows.length, 9);
    const row = key => rows.find(node => node.props.accessibilityLabel === h.t(key));
    assert.ok(text(row('fullName')).includes('Demo'));
    assert.ok(text(row('nationalIdentifier')).includes('•••• •••• 4237'));
    assert.ok(text(row('bloodType')).includes('A+'));
    const phone = nodes(page).find(node=>node.props.accessibilityLabel===h.t('phone'));
    assert.ok(text(phone).includes(h.tc('notUpdated')));assert.equal(phone.props.disabled,true);assert.equal(phone.props.onPress,undefined);assert.ok(!nodes(phone).some(node=>node.type==='Icon'));
    row('fullName').props.onPress(); assert.ok(h.modal());
    assert.equal(h.modal().props.field, 'name');
    h.modal().props.onClose();
    nodes(h.render()).find(node => node.props.accessibilityLabel === h.tc('back')).props.onPress();
    assert.deepEqual(h.calls.routes, ['back']);
    assert.equal(h.calls.saves.length, 0);
  });
  await test(`${language}: a directly opened information page can return to Profile`, () => {
    const h = harness({ language, personalInformation: true, canGoBack: false });
    nodes(h.render()).find(node => node.props.accessibilityLabel === h.tc('back')).props.onPress();
    assert.deepEqual(h.calls.routes, ['/account']);
  });
}
await test('the header camera uploads once, updates the avatar and leaves the editor closed', async () => {
  let resolveUpload;
  const h = harness({ uploadAvatar: () => new Promise(resolve => { resolveUpload = resolve; }) });
  const identity = () => nodes(h.render()).find(node => node.props.testID === 'profile-identity');
  const camera = () => nodes(identity()).find(node => node.props.accessibilityLabel === h.t('uploadPhoto'));
  const upload = camera().props.onPress();
  const duplicate = camera().props.onPress();
  await Promise.resolve(); await Promise.resolve();
  assert.equal(h.calls.uploads.length, 1);
  assert.equal(camera().props.disabled, true);
  assert.equal(camera().props.accessibilityState.busy, true);
  assert.equal(h.modal(), undefined);
  resolveUpload({ id: 'profile-fixture', name: 'Demo', avatarUrl: 'header-avatar' });
  await Promise.all([upload, duplicate]);
  assert.ok(nodes(identity()).some(node => node.type === 'Image' && node.props.source.uri === 'header-avatar'));
  assert.equal(camera().props.disabled, false);
  assert.equal(h.calls.saves.length, 0, 'Changing the avatar cannot submit the profile form');
});

function toastHarness() {
  const cleanups = new Map();
  let scope;
  const create = init => {
    let state;
    const set = update => { state = { ...state, ...(typeof update === 'function' ? update(state) : update) }; };
    const get = () => state;
    state = init(set, get);
    const store = selector => selector ? selector(state) : state;
    store.getState = get; store.setState = set;
    return store;
  };
  const toast = evaluate(read('src/stores/toast.store.ts'), { zustand: { create },
    '../lib/checkin-presentation': { checkinPresentation: { defer: () => false, subscribe: () => () => {} } },
    '../lib/tokenStore': { tokenStore: { subscribeSession: () => () => {} } },
  });
  const host = evaluate(read('src/components/GlobalToastHost.tsx'), {
    react: {
      useCallback: fn => fn, useId: () => scope,
      useLayoutEffect: effect => { if (!cleanups.has(scope)) cleanups.set(scope, effect()); },
    },
    zustand: { create }, '../stores/toast.store': toast, './Toast': { Toast: 'Toast' },
    '../hooks/useCheckinPresentation': { useCheckinPresentationBlocked: () => false },
  });
  const resolve = element => typeof element?.type === 'function' ? resolve(element.type(element.props)) : element;
  const root = () => resolve(host.GlobalToastHost());
  const modal = id => { scope = id; return resolve(host.ModalToastHost()); };
  const mount = id => { modal(id); return modal(id); };
  const unmount = id => { cleanups.get(id)?.(); cleanups.delete(id); };
  return { ...toast, root, modal, mount, unmount };
}
await test('a native modal owns the global toast while the root host stays silent', async () => {
  const h = toastHarness(); h.showToast('fixture-validation', 'error', 5000);
  assert.equal(h.root().props.message, 'fixture-validation');
  h.mount('profile-modal'); assert.equal(h.root(), null);
  assert.equal(h.modal('profile-modal').props.message, 'fixture-validation');
  h.unmount('profile-modal'); assert.equal(h.root().props.message, 'fixture-validation');
});
await test('nested toast hosts render only in the top modal and clean up in any order', async () => {
  const h = toastHarness(); h.showToast('fixture-validation', 'error');
  h.mount('outer'); h.mount('inner');
  assert.equal(h.root(), null); assert.equal(h.modal('outer'), null);
  assert.equal(h.modal('inner').type, 'Toast');
  h.unmount('outer'); assert.equal(h.root(), null); assert.equal(h.modal('inner').type, 'Toast');
  h.unmount('inner'); assert.equal(h.root().type, 'Toast');
});
await test('closing the top modal restores the underlying modal toast owner', async () => {
  const h = toastHarness(); h.mount('outer'); h.mount('inner'); h.unmount('inner');
  assert.equal(h.root(), null); assert.equal(h.modal('outer').type, 'Toast');
  h.unmount('outer'); assert.equal(h.root().type, 'Toast');
});
await test('Strict Mode effect cleanup and remount cannot strand the root toast', async () => {
  const h = toastHarness(); h.mount('profile'); h.unmount('profile'); h.unmount('profile');
  assert.equal(h.root().type, 'Toast');
  h.mount('profile'); assert.equal(h.root(), null); h.unmount('profile');
  assert.equal(h.root().type, 'Toast');
});
await test('toast handoff preserves the event identity and does not restart its full duration', async () => {
  const h = toastHarness(); h.showToast('fixture-validation', 'error', 5000);
  const original = h.root();
  h.useToastStore.setState({ lastShownAt: Date.now() - 1000 }); h.mount('profile');
  const moved = h.modal('profile');
  assert.equal(moved.props.key, original.props.key); assert.equal(h.useToastStore.getState().toastId, 1);
  assert.ok(moved.props.duration <= 4000 && moved.props.duration > 3500);
  h.unmount('profile'); assert.ok(h.root().props.duration <= 4000);
});
await test('an old modal toast timeout cannot hide a newer toast', async () => {
  const h = toastHarness(); h.mount('profile'); h.showToast('old-validation', 'error');
  const stale = h.modal('profile').props.onHide;
  h.showToast('new-validation', 'error'); stale();
  assert.equal(h.useToastStore.getState().visible, true);
  assert.equal(h.modal('profile').props.message, 'new-validation');
  h.unmount('profile');
});
// Run the actual profile logout callback against the persistent toast host.
const profileAst = ts.createSourceFile('profile.tsx', read('src/features/profile/ProfileScreen.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let logoutCallback;
function findLogout(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(profileAst) === 'handleLogout') logoutCallback = node.initializer.arguments[0].getText(profileAst);
  ts.forEachChild(node, findLogout);
}
findLogout(profileAst);
assert.ok(logoutCallback);
const { createLogoutHandler } = evaluate(`export function createLogoutHandler(deps) {
  const { logout, setShowLogoutModal, showToast, setPendingToast, t, router } = deps;
  return ${logoutCallback};
}`);
const loginAst = ts.createSourceFile('login.tsx', read('app/login/email.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let loginMount;
function findLoginMount(node) {
  if (ts.isCallExpression(node) && node.expression.getText(loginAst) === 'React.useEffect' && node.arguments[0]?.getText(loginAst).includes('flushPending()')) loginMount = node.arguments[0].getText(loginAst);
  ts.forEachChild(node, findLoginMount);
}
findLoginMount(loginAst);
assert.ok(loginMount);
const { mountLogin } = evaluate(`export function mountLogin(deps) {
  const { flushPending, useAuthStore } = deps;
  return (${loginMount})();
}`);
for (const language of ['vi', 'en']) {
  for (const loginFirst of [true, false]) {
    await test(`${language}: logout success remains visible when Login mounts ${loginFirst ? 'before' : 'after'} logout completes`, async () => {
      const h = toastHarness(); const expected = JSON.parse(read(`src/i18n/locales/${language}/profile.json`)).logoutSuccess;
      let finish; const pending = new Promise(resolve => { finish = resolve; });
      const routes = []; const visibility = [];
      const confirm = createLogoutHandler({
        logout: () => pending, setShowLogoutModal: value => visibility.push(value),
        showToast: h.showToast, setPendingToast: h.setPendingToast, t: key => { assert.equal(key, 'logoutSuccess'); return expected; },
        router: { replace: path => routes.push(path) },
      });
      const enterLogin = () => mountLogin({ flushPending: h.useToastStore.getState().flushPending, useAuthStore: { setState() {} } });
      const work = confirm();
      assert.deepEqual(visibility, [false]); assert.equal(h.root().props.visible, false);
      assert.equal(h.useToastStore.getState().pending, null, 'success must not be queued before logout completes');
      if (loginFirst) enterLogin();
      finish(); await work;
      assert.equal(h.root().props.visible, true); assert.equal(h.root().props.message, expected);
      assert.equal(h.root().props.type, 'success'); assert.deepEqual(routes, ['/login']);
      if (!loginFirst) enterLogin();
      assert.equal(h.useToastStore.getState().toastId, 1, 'navigation must not duplicate the success message');
      assert.equal(h.useToastStore.getState().pending, null, 'logout feedback must not leak into the next login');
    });
  }
}
await test('an incomplete logout cannot show success or navigate to Login', async () => {
  const h = toastHarness(); const routes = [];
  const confirm = createLogoutHandler({
    logout: async () => { throw new Error('local logout cleanup failed'); }, setShowLogoutModal() {},
    showToast: h.showToast, setPendingToast: h.setPendingToast, t: () => 'Logged out successfully',
    router: { replace: path => routes.push(path) },
  });
  await assert.rejects(confirm(), /local logout cleanup failed/);
  assert.equal(h.root().props.visible, false); assert.equal(h.useToastStore.getState().pending, null);
  assert.deepEqual(routes, []);
});

await test('the Other gender choice is retained on the personal information page',()=>{const h=harness({personalInformation:true,profile:{gender:'Khác'}});assert.ok(text(h.render()).includes(h.t('genderOther')));});
await test('saved measurements hide decimal zeroes and retain meaningful decimal values',()=>{const h=harness({personalInformation:true,profile:{heightCm:'176.00',weightKg:'75.00'}});const page=h.render();assert.ok(text(page).includes('176 cm'));assert.ok(text(page).includes('75 kg'));assert.ok(!text(page).includes('176.00'));h.updateProfile({weightKg:'75.50'});assert.ok(text(h.render()).includes('75.5 kg'));});
console.log(`Profile editing: ${checks} runtime regressions passed.`);
