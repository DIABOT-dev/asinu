import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';

const flush = async () => {
  for (let index = 0; index < 16; index++) await Promise.resolve();
};
const evaluate = (source, imports = {}, globals = {}) => {
  const module = { exports: {} };
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      jsx: ts.JsxEmit.React,
    },
  }).outputText;
  // Evaluate the actual screen handlers with deterministic native adapters.
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', 'require', ...Object.keys(globals), output)(
    module,
    module.exports,
    (id) => {
      assert.ok(id in imports, `Missing voice settings adapter: ${id}`);
      return imports[id];
    },
    ...Object.values(globals)
  );
  return module.exports;
};
const preferences = evaluate(
  fs.readFileSync('src/features/checkin-call/voice-preferences.ts', 'utf8')
);
const source = fs.readFileSync('app/checkin-call/voice-settings.tsx', 'utf8');
let checks = 0;
const test = async (label, run) => {
  await run();
  checks++;
  console.log(`PASS ${label}`);
};
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
};

function harness({
  language = 'vi',
  value = preferences.VOICE_DEFAULTS,
  load,
  save,
  permission = 'granted',
  locate,
  resolveArea,
  token = 'test-session',
  hydrated = true,
  id = '7',
  localNarrators = new Map(),
  loadSample = async (uri) => [{ localUri: uri }],
} = {}) {
  const slots = [];
  let cursor = 0,
    pending = [],
    live = true;
  const session = { token, hydrated, profile: { id } };
  const calls = {
    loads: 0,
    saves: [],
    back: 0,
    permissions: 0,
    locations: 0,
    areas: [],
    toasts: [],
    playback: [],
  };
  const memo = (fn, deps) => {
    const index = cursor++;
    if (
      !slots[index] ||
      deps.some((v, i) => !Object.is(v, slots[index].deps[i]))
    )
      slots[index] = { deps, value: fn() };
    return slots[index].value;
  };
  const hooks = {
    createElement: React.createElement,
    Fragment: React.Fragment,
    useState: (initial) => {
      const index = cursor++;
      if (!slots[index])
        slots[index] = {
          value: typeof initial === 'function' ? initial() : initial,
        };
      return [
        slots[index].value,
        (next) => {
          assert.ok(live, 'Never update a dismissed or unmounted screen');
          slots[index].value =
            typeof next === 'function' ? next(slots[index].value) : next;
        },
      ];
    },
    useRef: (initial) => {
      const index = cursor++;
      return (slots[index] ||= { value: { current: initial } }).value;
    },
    useCallback: (fn, deps) => memo(() => fn, deps),
    useEffect: (fn, deps) => {
      const index = cursor++;
      if (
        !slots[index] ||
        deps.some((v, i) => !Object.is(v, slots[index].deps[i]))
      ) {
        const previous = slots[index];
        slots[index] = { deps };
        pending.push(() => {
          previous?.cleanup?.();
          slots[index].cleanup = fn();
        });
      }
    },
  };
  const translations = Object.fromEntries(
    ['checkinCall', 'common'].map((namespace) => {
      const catalog = JSON.parse(
        fs.readFileSync(
          `src/i18n/locales/${language}/${namespace}.json`,
          'utf8'
        )
      );
      return [
        namespace,
        (key) => {
          const result = key
            .split('.')
            .reduce((part, name) => part?.[name], catalog);
          assert.equal(
            typeof result,
            'string',
            `${language}:${namespace}:${key}`
          );
          return result;
        },
      ];
    })
  );
  const useAuthStore = (selector) => selector(session);
  useAuthStore.getState = () => session;
  const appStateListeners = new Set();
  const imports = {
    react: { __esModule: true, default: hooks, ...hooks },
    '@/components/LoadingIndicator': { LoadingIndicator: 'Spinner' },
    'react-native': {
      ActivityIndicator: 'Spinner',
      AppState: { addEventListener: (event, callback) => {
        assert.equal(event, 'change'); appStateListeners.add(callback);
        return { remove: () => appStateListeners.delete(callback) };
      } },
      Pressable: 'Button',
      ScrollView: 'ScrollView',
      Switch: 'Switch',
      View: 'View',
      StyleSheet: { create: (v) => v },
    },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'expo-image': { Image: 'Image' },
    ...Object.fromEntries(fs.readdirSync('assets/images/checkin-call/weather').map(name => [
      '../../assets/images/checkin-call/weather/' + name, name,
    ])),
    '@/hooks/useGuardedRouter': { useGuardedRouter: () => ({ back: () => calls.back++ }) },
    'expo-router': {
      Redirect: 'Redirect',
      useRouter: () => ({ back: () => calls.back++ }),
      useFocusEffect: (fn) => hooks.useEffect(fn, [fn]),
    },
    'react-native-safe-area-context': {
      useSafeAreaInsets: () => ({ top: 59, bottom: 34 }),
    },
    'react-i18next': {
      useTranslation: (namespace) => ({ t: translations[namespace], i18n: { resolvedLanguage: language } }),
    },
    'expo-location': {
      Accuracy: { Low: 'low' },
      requestForegroundPermissionsAsync: async () => {
        calls.permissions++;
        return { status: permission };
      },
      getCurrentPositionAsync: async (options) => {
        calls.locations++;
        assert.deepEqual(options, { accuracy: 'low' });
        return locate
          ? locate()
          : { coords: { latitude: 10.762622, longitude: 106.660172 } };
      },
    },
    '../../src/components/ScaledText': { ScaledText: 'Text' },
    '../../src/components/AppAlertModal': { AppAlertModal: 'AppModal' },
    '../../src/stores/toast.store': { showToast: (...args) => calls.toasts.push(args) },
    '../../src/features/auth/auth.store': { useAuthStore },
    '../../src/features/checkin-call/voice-preferences': preferences,
    '../../src/features/checkin-call/narrator-preview': evaluate(
      fs.readFileSync('src/features/checkin-call/narrator-preview.ts', 'utf8'),
      {
        'expo-asset': { Asset: { loadAsync: loadSample } },
        './checkin-call.audio': evaluate(fs.readFileSync('src/features/checkin-call/checkin-call.audio.ts', 'utf8')),
        '../../lib/audio': { Audio: {
          setAudioModeAsync: async () => {},
          Sound: { createAsync: async ({ uri }) => ({ sound: {
            setOnPlaybackStatusUpdate(fn) { this.notify = fn; },
            play() { calls.playback.push('play:' + uri); this.notify({ playing: true }); },
            async pauseAsync() { calls.playback.push('pause:' + uri); },
            async unloadAsync() {},
          } }) },
        } },
        ...Object.fromEntries(fs.readdirSync('assets/sounds/narrator-preview').map(name => ['../../../assets/sounds/narrator-preview/' + name, name])),
      }
    ),
    '../../src/features/checkin-call/narrator-preference': evaluate(
      fs.readFileSync('src/features/checkin-call/narrator-preference.ts', 'utf8'),
      { '@react-native-async-storage/async-storage': {
        default: {
          getItem: async (key) => localNarrators.get(key) ?? null,
          setItem: async (key, voice) => { localNarrators.set(key, voice); },
        },
        __esModule: true,
      } },
    ),
    '../../src/features/checkin-call/weather-area': { resolveWeatherArea: async (point, accountId) => {
      calls.areas.push({ point, accountId });
      const result = resolveArea ? await resolveArea(point, accountId) : 'Bình Thạnh, Thành phố Hồ Chí Minh';
      return result && typeof result === 'object' ? result : { label: result, issue: result ? null : 'unavailable' };
    } },
    '../../src/features/checkin-call/checkin-call.api': {
      checkinCallApi: {
        voicePreferences: async () => {
          calls.loads++;
          return load ? load() : { ok: true, preferences: { ...value } };
        },
        saveVoicePreferences: async (draft) => {
          calls.saves.push(structuredClone(draft));
          return save ? save(draft) : { ok: true, preferences: draft };
        },
      },
    },
    '../../src/lib/apiClient': { getApiErrorMessage: (error) => error.message },
    '../../src/lib/native-permissions': { runNativePermission: operation => operation() },
    '../../src/styles': { colors: {} },
    '../../src/hooks/useThemeColors': { useThemeColors: () => ({}) },
  };
  const module = evaluate(source, imports);
  const render = (route = false) => {
    cursor = 0;
    const tree = route
      ? module.default()
      : module.VoiceSettings({ userId: '7' });
    const nodes = [];
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(visit);
      nodes.push(node);
      visit(node.props?.children);
    };
    visit(tree);
    return nodes;
  };
  const effects = () => {
    const next = pending;
    pending = [];
    next.forEach((fn) => fn());
  };
  const h = {
    render,
    calls,
    session,
    appState: state => appStateListeners.forEach(listener => listener(state)),
    appStateListeners,
    t: translations.checkinCall,
    sectionCard: section => {
      const id = section === 'narrator' ? 'voice-narrator-list' : `voice-action-${section}`;
      return render().find(node => node.props.testID === id);
    },
    openSection: section => {
      const card = h.sectionCard(section);
      if (card && !card.props.accessibilityState.expanded && !card.props.disabled) {
        card.props.onPress();
      }
    },
    button: key => {
      const find = () => render().find(node => node.type === 'Button' && node.props.accessibilityLabel === translations.checkinCall(key));
      if (key.startsWith('personalization.address.')) h.openSection('address');
      if (key.startsWith('personalization.regions.') || key === 'personalization.useLocation') {
        if (h.sectionCard('weather')) h.openSection('weather');
        else if (!find()) h.toggle('weather_enabled').props.onValueChange(true);
      }
      return find();
    },
    toggle: field => {
      const find = () => render().find(node => node.type === 'Switch' && node.props.accessibilityLabel === translations.checkinCall(`personalization.${field}`));
      if (!find()) h.openSection('permissions');
      return find();
    },
    modal: () => render().find((node) => node.type === 'AppModal'),
    text: () =>
      render()
        .filter((node) => node.type === 'Text')
        .map((node) => node.props.children)
        .join(' '),
    settle: async () => {
      render();
      effects();
      await flush();
      return render();
    },
    retry: () => render().find(node => node.type === 'Button' && node.props.accessibilityLabel === translations.common('retry')),
    acceptConsent: async (agree = true) => {
      const modal = h.modal();
      assert.equal(modal.props.visible, true);
      modal.props.onDismiss();
      if (agree) await modal.props.buttons[1].onPress();
    },
    consent: async (field, agree = true) => {
      h.toggle(field).props.onValueChange(true);
      await h.acceptConsent(agree);
    },
    chooseRegion: async (region, agree = true) => {
      const work = h.button(`personalization.regions.${region}`).props.onPress();
      if (h.modal().props.visible) await h.acceptConsent(agree);
      else await work;
    },
    useLocation: async () => {
      const work = h.button('personalization.useLocation').props.onPress();
      if (h.modal().props.visible) await h.acceptConsent();
      else await work;
    },
    unmount: () => {
      slots.forEach((slot) => slot.cleanup?.());
      live = false;
    },
  };
  return h;
}

await test('narrator starts at Tuấn Anh and saves the selected voice for the current account', async () => {
  const saved = new Map();
  const settings = harness({ localNarrators: saved });
  await settings.settle();
  settings.openSection('narrator');
  const radio = (label) => settings.render().find(node => node.props?.accessibilityRole === 'radio' && node.props.accessibilityLabel === label);
  assert.equal(radio('Tuấn Anh').props.accessibilityState.checked, true);
  radio('Anh Khôi').props.onPress();
  await flush();
  assert.equal(radio('Anh Khôi').props.accessibilityState.checked, true);
  assert.deepEqual([...saved.entries()], [['@asinu/narrator.7', 'anh-khoi']]);
  assert.deepEqual(settings.calls.saves, []);
  settings.unmount();
  const reopened = harness({ localNarrators: saved });
  await reopened.settle();
  assert.ok(reopened.text().includes('Anh Khôi'));
  reopened.unmount();
});

await test('each named weather region has its own local landmark beside its selection control', async () => {
  const h = harness({ value: { ...preferences.VOICE_DEFAULTS, weather_enabled: true, region: 'hanoi' } });
  await h.settle();
  h.openSection('weather');
  for (const region of preferences.REGION_OPTIONS) {
    const choice = h.button(`personalization.regions.${region}`);
    const [landmark, , radio] = choice.props.children;
    assert.equal(landmark.type, 'Image');
    assert.equal(landmark.props.source, `${region}.webp`);
    assert.equal(landmark.props.accessible, false);
    assert.equal(radio.props.name, region === 'hanoi' ? 'radio-button-on' : 'radio-button-off');
  }
  assert.deepEqual(h.calls.saves, []);
  h.unmount();
});

for (const language of ['vi', 'en']) {
  await test(language + ': preview each narrator independently, stop or leave without changing the saved voice', async () => {
    const saved = new Map();
    const h = harness({ language, localNarrators: saved });
    await h.settle();
    const list = () => h.sectionCard('narrator');
    const button = (action, name) => h.render().find(node => node.props.accessibilityLabel === h.t('personalization.' + action) + ', ' + name);
    h.openSection('narrator');
    await h.settle();
    assert.equal(list().props.accessibilityState.expanded, true);
    assert.deepEqual(h.render().filter(node => node.type === 'Button' && node.props.accessibilityLabel?.startsWith(h.t('personalization.preview') + ', ')).map(node => node.props.accessibilityLabel), ['Tuấn Anh', 'Anh Khôi', 'Ngọc Lan'].map(name => h.t('personalization.preview') + ', ' + name));
    assert.deepEqual(h.calls.playback, []);
    for (const [name, id] of [['Tuấn Anh', 'tuan-anh'], ['Anh Khôi', 'anh-khoi'], ['Ngọc Lan', 'ngoc-lan']]) {
      button('preview', name).props.onPress();
      await flush();
      assert.equal(h.calls.playback.at(-1), 'play:' + language + '-' + id + '.mp3');
      assert.ok(button('stopPreview', name));
    }
    assert.equal(h.calls.playback.filter(event => event.startsWith('pause:')).length, 2);
    button('stopPreview', 'Ngọc Lan').props.onPress();
    await flush();
    assert.ok(button('preview', 'Ngọc Lan'));
    button('preview', 'Anh Khôi').props.onPress();
    await flush();
    list().props.onPress();
    await h.settle();
    assert.equal(h.calls.playback.at(-1), 'pause:' + language + '-anh-khoi.mp3');
    assert.equal(saved.size, 0);
    h.unmount();
  });
  await test(`${language}: four full-width cards start collapsed without writes, permission prompts or a Save button`, async () => {
    const h = harness({ language, value: { ...preferences.VOICE_DEFAULTS, use_name: true, weather_enabled: true, region: 'hanoi' } });
    await h.settle();
    const cards = h.render().filter(node =>
      node.props.testID === 'voice-narrator-list' || node.props.testID?.startsWith('voice-action-')
    );
    assert.deepEqual(cards.map(node => node.props.accessibilityLabel), [
      `${h.t('personalization.narrator')}, Tuấn Anh`,
      ...['permissions', 'address', 'weather'].map(section => h.t(`personalization.sections.${section}`)),
    ]);
    const cardStyle = cards[0].props.style({ pressed: false })[0];
    for (const card of cards) {
      assert.deepEqual(card.props.style({ pressed: false })[0], cardStyle);
      assert.equal(card.props.accessibilityState.expanded, false);
      assert.equal(card.props.accessibilityState.disabled, false);
    }
    assert.ok(cardStyle.minHeight >= 48);
    assert.equal(cardStyle.height, undefined);
    assert.equal(cardStyle.width, undefined);
    assert.equal(h.render().filter(node => node.type === 'Switch').length, 0);
    for (const [field, enabled] of [['use_name', true], ['use_health', false], ['weather_enabled', true]]) {
      assert.equal(h.toggle(field).props.value, enabled);
    }
    assert.equal(h.render().filter(node => node.type === 'Switch').length, 3);
    assert.equal(h.calls.permissions, 0); assert.equal(h.calls.locations, 0);
    assert.deepEqual(h.calls.saves, []); assert.deepEqual(h.calls.toasts, []);
    assert.ok(!h.text().includes(language === 'vi' ? 'Lưu cách cá nhân hóa' : 'Save personalization'));
    h.unmount();
  });
  await test(`${language}: approving personal data use autosaves and announces confirmed success without leaving`, async () => {
    const h = harness({ language }); await h.settle();
    assert.equal(h.sectionCard('address'), undefined);
    assert.equal(h.sectionCard('weather'), undefined);
    h.toggle('use_name').props.onValueChange(true);
    assert.equal(h.sectionCard('address'), undefined);
    assert.deepEqual(h.calls.saves, []); assert.deepEqual(h.calls.toasts, []);
    await h.acceptConsent();
    assert.equal(h.calls.saves.length, 1); assert.equal(h.calls.saves[0].use_name, true);
    assert.equal(h.toggle('use_name').props.value, true); assert.equal(h.calls.back, 0);
    assert.ok(h.sectionCard('address'));
    assert.equal(h.sectionCard('weather'), undefined);
    assert.deepEqual(h.calls.toasts, [[h.t('personalization.saved'), 'success']]);
    h.unmount();
  });
}
await test('a sample that finishes loading in the background never starts playing', async () => {
  const pending = deferred();
  const h = harness({ loadSample: () => pending.promise });
  await h.settle();
  h.openSection('narrator');
  await h.settle();
  h.render().find(node => node.props.accessibilityLabel === 'Nghe thử, Anh Khôi').props.onPress();
  await flush();
  h.appState('background');
  pending.resolve([{ localUri: 'vi-anh-khoi.mp3' }]);
  await flush();
  assert.deepEqual(h.calls.playback, []);
  h.unmount();
});
await test('hydration and login guards precede any preference request', () => {
  const cold = harness({ hydrated: false }); assert.equal(cold.render(true)[0].type, 'Spinner');
  const guest = harness({ token: null }); assert.equal(guest.render(true)[0].type, 'Redirect');
  assert.equal(guest.render(true)[0].props.href, '/login'); assert.equal(guest.calls.loads, 0);
});
await test('cancelled consent changes neither saved flags nor success notifications', async () => {
  const h = harness(); await h.settle(); await h.consent('use_name', false);
  assert.equal(h.toggle('use_name').props.value, false); assert.deepEqual(h.calls.saves, []);
  assert.deepEqual(h.calls.toasts, []); h.unmount();
});
await test('choosing an address autosaves immediately and reselecting it makes no duplicate request', async () => {
  const h = harness({ value: { ...preferences.VOICE_DEFAULTS, use_name: true } }); await h.settle();
  await h.button('personalization.address.co').props.onPress();
  assert.equal(h.calls.saves[0].address, 'co');
  assert.equal(h.button('personalization.address.co').props.accessibilityState.checked, true);
  assert.deepEqual(h.calls.toasts, [[h.t('personalization.saved'), 'success']]);
  await h.button('personalization.address.co').props.onPress();
  assert.equal(h.calls.saves.length, 1); assert.equal(h.calls.toasts.length, 1); h.unmount();
});
await test('enabling weather without an area opens area choices without saving an invalid preference or requesting GPS', async () => {
  const h = harness(); await h.settle();
  h.toggle('weather_enabled').props.onValueChange(true);
  assert.equal(h.sectionCard('weather'), undefined);
  assert.equal(h.sectionCard('permissions').props.accessibilityState.expanded, true);
  assert.equal(h.toggle('weather_enabled').props.value, false);
  assert.ok(h.text().includes(h.t('personalization.chooseRegion')));
  assert.deepEqual(h.calls.saves, []); assert.deepEqual(h.calls.toasts, []); assert.equal(h.calls.permissions, 0);
  await h.chooseRegion('hanoi');
  assert.equal(h.calls.saves.length, 1); assert.equal(h.calls.saves[0].weather_enabled, true);
  assert.equal(h.calls.saves[0].region, 'hanoi'); assert.equal(h.calls.saves[0].location, null);
  assert.equal(h.sectionCard('weather').props.accessibilityState.expanded, true);
  assert.equal(h.sectionCard('permissions').props.accessibilityState.expanded, false);
  assert.equal(h.calls.permissions, 0); assert.equal(h.calls.locations, 0); h.unmount();
});
await test('declining weather consent does not save the chosen area', async () => {
  const h = harness(); await h.settle(); await h.chooseRegion('hanoi', false);
  assert.deepEqual(h.calls.saves, []); assert.equal(h.toggle('weather_enabled').props.value, false);
  assert.equal(h.sectionCard('weather'), undefined);
  assert.deepEqual(h.calls.toasts, []); h.unmount();
});
await test('changing an already enabled weather area autosaves without asking for consent or GPS again', async () => {
  const h = harness({ value: { ...preferences.VOICE_DEFAULTS, weather_enabled: true, region: 'hanoi' } });
  await h.settle(); await h.chooseRegion('hcm');
  assert.equal(h.calls.saves[0].region, 'hcm'); assert.equal(h.modal().props.visible, false);
  assert.equal(h.calls.permissions, 0); assert.equal(h.calls.toasts.at(-1)[1], 'success'); h.unmount();
});
await test('location is requested only after explicit consent, rounded once and then autosaved', async () => {
  const h = harness(); await h.settle();
  h.button('personalization.useLocation').props.onPress();
  assert.equal(h.calls.permissions, 0); assert.equal(h.calls.locations, 0); assert.deepEqual(h.calls.saves, []);
  await h.acceptConsent();
  assert.equal(h.calls.permissions, 1); assert.equal(h.calls.locations, 1);
  assert.equal(h.calls.saves[0].weather_enabled, true); assert.equal(h.calls.saves[0].region, 'device');
  assert.deepEqual(h.calls.saves[0].location, { latitude: 10.8, longitude: 106.7 });
  assert.deepEqual(h.calls.toasts, [[h.t('personalization.saved'), 'success']]); h.unmount();
});
await test('denied location keeps weather off and a manual area can still autosave', async () => {
  const h = harness({ permission: 'denied' }); await h.settle(); await h.useLocation();
  assert.equal(h.calls.locations, 0); assert.deepEqual(h.calls.saves, []);
  assert.ok(h.text().includes(h.t('personalization.locationDenied'))); assert.deepEqual(h.calls.toasts, []);
  await h.chooseRegion('hcm');
  assert.equal(h.calls.saves[0].region, 'hcm'); assert.equal(h.calls.saves[0].weather_enabled, true); h.unmount();
});
await test('revoking weather immediately saves the cleared area without a new permission', async () => {
  const h = harness({ value: { ...preferences.VOICE_DEFAULTS, weather_enabled: true, region: 'device', location: { latitude: 10.8, longitude: 106.7 } } });
  await h.settle(); await h.toggle('weather_enabled').props.onValueChange(false);
  assert.deepEqual(h.calls.saves[0], preferences.VOICE_DEFAULTS); assert.equal(h.calls.permissions, 0);
  assert.equal(h.sectionCard('weather'), undefined);
  assert.equal(h.toggle('weather_enabled').props.value, false); assert.equal(h.calls.toasts.at(-1)[1], 'success'); h.unmount();
});
await test('duplicate actions coalesce and success appears only after the server confirms', async () => {
  const pending = deferred(); const h = harness({ save: () => pending.promise }); await h.settle();
  h.toggle('use_health').props.onValueChange(true);
  const modal = h.modal(); modal.props.onDismiss();
  const first = modal.props.buttons[1].onPress(), second = modal.props.buttons[1].onPress();
  assert.equal(h.calls.saves.length, 1); assert.equal(h.toggle('use_health').props.disabled, true);
  assert.equal(h.toggle('use_health').props.value, false); assert.deepEqual(h.calls.toasts, []);
  pending.resolve({ ok: true, preferences: h.calls.saves[0] }); await Promise.all([first, second]);
  assert.equal(h.toggle('use_health').props.value, true); assert.equal(h.calls.toasts.length, 1); h.unmount();
});
await test('failed autosave retains confirmed values, reports failure and retries the selected choice', async () => {
  let attempts = 0;
  const h = harness({ save: async next => { if (!attempts++) throw new Error('Offline'); return { preferences: next }; } });
  await h.settle(); await h.consent('use_health');
  assert.equal(h.toggle('use_health').props.value, false); assert.equal(h.calls.back, 0);
  assert.deepEqual(h.calls.toasts, [['Offline', 'error']]); assert.ok(h.retry());
  await h.retry().props.onPress();
  assert.equal(h.calls.saves.length, 2); assert.equal(h.toggle('use_health').props.value, true);
  assert.deepEqual(h.calls.toasts.at(-1), [h.t('personalization.saved'), 'success']); assert.equal(h.retry(), undefined); h.unmount();
});
await test('a new successful choice replaces a failed retry instead of replaying an older setting', async () => {
  let attempts = 0;
  const h = harness({ value: { ...preferences.VOICE_DEFAULTS, use_name: true }, save: async next => { if (!attempts++) throw new Error('Offline'); return { preferences: next }; } });
  await h.settle(); await h.button('personalization.address.co').props.onPress(); assert.ok(h.retry());
  await h.button('personalization.address.chi').props.onPress();
  assert.equal(h.calls.saves[1].address, 'chi'); assert.equal(h.retry(), undefined);
  assert.equal(h.button('personalization.address.chi').props.accessibilityState.checked, true); h.unmount();
});
await test('consent revocation remains available and each autosave preserves the other confirmed flags', async () => {
  const h = harness({ value: { ...preferences.VOICE_DEFAULTS, use_name: true, use_health: true } }); await h.settle();
  await h.toggle('use_name').props.onValueChange(false); await h.toggle('use_health').props.onValueChange(false);
  assert.equal(h.sectionCard('address'), undefined);
  assert.equal(h.calls.saves.length, 2); assert.equal(h.calls.saves[0].use_health, true);
  assert.deepEqual(h.calls.saves[1], preferences.VOICE_DEFAULTS); h.unmount();
});
await test('failed loading exposes retry without fake preferences, writes or success notifications', async () => {
  let failures = 1;
  const h = harness({ load: async () => { if (failures--) throw new Error('Offline'); return { preferences: preferences.VOICE_DEFAULTS }; } });
  await h.settle();
  assert.equal(h.sectionCard('permissions').props.disabled, true);
  assert.equal(h.sectionCard('address'), undefined);
  assert.equal(h.sectionCard('weather'), undefined);
  assert.equal(h.sectionCard('narrator').props.disabled, false);
  assert.ok(h.retry()); assert.deepEqual(h.calls.saves, []); assert.deepEqual(h.calls.toasts, []);
  h.retry().props.onPress(); await h.settle(); assert.ok(h.toggle('use_name')); h.unmount();
});
await test('a late location lookup cannot save or notify after the screen unmounts', async () => {
  const gps = deferred(); const h = harness({ locate: () => gps.promise }); await h.settle();
  const reading = h.useLocation(); await flush(); h.unmount();
  gps.resolve({ coords: { latitude: 10.76, longitude: 106.66 } }); await reading;
  assert.deepEqual(h.calls.saves, []); assert.deepEqual(h.calls.toasts, []);
});
for (const mode of ['unmount', 'account']) {
  await test(`${mode}: late autosave cannot update or announce success in another screen or account`, async () => {
    const pending = deferred(); const h = harness({ value: { ...preferences.VOICE_DEFAULTS, use_name: true }, save: () => pending.promise }); await h.settle();
    const saving = h.button('personalization.address.co').props.onPress();
    if (mode === 'unmount') h.unmount(); else h.session.profile.id = '8';
    pending.resolve({ preferences: h.calls.saves[0] }); await saving;
    assert.equal(h.calls.back, 0); assert.deepEqual(h.calls.toasts, []);
    if (mode !== 'unmount') h.unmount();
  });
}
await test('access-token renewal for the same account does not disable autosave', async () => {
  const h = harness(); await h.settle(); h.session.token = 'renewed-session'; await h.consent('use_name');
  assert.equal(h.calls.saves.length, 1); assert.equal(h.calls.toasts.at(-1)[1], 'success'); h.unmount();
});
await test('long text wraps and consent remains scrollable with vertically stacked buttons', async () => {
  const h = harness({ value: { ...preferences.VOICE_DEFAULTS, use_name: true } });
  await h.settle(); h.toggle('use_health').props.onValueChange(true);
  assert.equal(h.modal().props.scrollable, true); assert.equal(h.modal().props.stackButtons, true);
  for (const node of h.render().filter(node => node.type === 'Text')) assert.equal(node.props.numberOfLines, undefined);
  h.openSection('address');
  for (const node of h.render().filter(node => node.type === 'Button' && node.props.accessibilityRole === 'radio')) {
    assert.ok(node.props.style[0].minHeight >= 48); assert.equal(node.props.style[0].height, undefined);
  }
  assert.ok(h.render().some(node => node.type === 'ScrollView')); h.unmount();
});
await test('switching action groups retains autosaved values without another load or implicit writes', async () => {
  const h = harness(); await h.settle(); await h.consent('use_name');
  await h.button('personalization.address.co').props.onPress(); await h.chooseRegion('hanoi');
  h.openSection('permissions'); assert.equal(h.toggle('use_name').props.value, true);
  h.openSection('address'); assert.equal(h.button('personalization.address.co').props.accessibilityState.checked, true);
  h.sectionCard('address').props.onPress();
  assert.ok(['narrator', 'permissions', 'address', 'weather'].every(section => !h.sectionCard(section).props.accessibilityState.expanded));
  assert.equal(h.calls.loads, 1); assert.equal(h.calls.saves.length, 3);
  assert.equal(h.calls.saves[2].address, 'co'); assert.equal(h.calls.saves[2].use_name, true);
  assert.equal(h.calls.saves[2].weather_enabled, true); h.unmount();
});
const savedDeviceRegion = { ...preferences.VOICE_DEFAULTS, weather_enabled: true, region: 'device', location: { latitude: 10.8, longitude: 106.7 } };
await test('a saved device area appears as the selected named option without a generic approximate-area paragraph', async () => {
  const h = harness({ value: savedDeviceRegion }); await h.settle();
  assert.deepEqual(h.calls.areas, []);
  h.openSection('weather'); await h.settle();
  assert.ok(h.text().includes('Bình Thạnh, Thành phố Hồ Chí Minh'));
  const row = h.render().find(node => node.props.testID === 'weather-device-selected');
  assert.ok(row);
  assert.ok(h.render().some(node => node.props.accessibilityRole === 'radio' && node.props.accessibilityState?.checked && node.props.accessibilityLabel === 'Bình Thạnh, Thành phố Hồ Chí Minh'));
  assert.equal(h.button('personalization.regions.hcm').props.accessibilityState.checked, false);
  assert.ok(!h.text().includes('Đã chọn khu vực gần đúng'));
  assert.deepEqual(h.calls.areas, [{ point: savedDeviceRegion.location, accountId: '7' }]);
  assert.equal(h.calls.locations, 0); assert.equal(h.calls.permissions, 0); assert.deepEqual(h.calls.saves, []);
  h.unmount();
});
await test('a failed area-name lookup can retry without changing the selected forecast point or starting GPS', async () => {
  let attempt = 0;
  const h = harness({ value: savedDeviceRegion, resolveArea: async () => attempt++ ? 'Bình Thạnh, TP. Hồ Chí Minh' : null });
  await h.settle(); h.openSection('weather'); await h.settle();
  assert.ok(h.text().includes(h.t('personalization.areaNameIssues.unavailable')));
  h.button('personalization.retryAreaName').props.onPress(); await h.settle();
  assert.ok(h.text().includes('Bình Thạnh, TP. Hồ Chí Minh'));
  assert.equal(h.calls.areas.length, 2); assert.equal(h.calls.locations, 0); assert.deepEqual(h.calls.saves, []); h.unmount();
});
await test('a late area name cannot replace a manually selected region', async () => {
  const pending = deferred();
  const h = harness({ value: savedDeviceRegion, resolveArea: () => pending.promise });
  await h.settle(); h.openSection('weather'); await h.settle();
  await h.chooseRegion('hanoi'); await h.settle();
  pending.resolve('Bình Thạnh, TP. Hồ Chí Minh'); await flush();
  assert.equal(h.render().some(node => node.props.testID === 'weather-device-selected'), false);
  assert.equal(h.button('personalization.regions.hanoi').props.accessibilityState.checked, true);
  assert.ok(!h.text().includes('Bình Thạnh')); h.unmount();
});
await test('an area-name lookup completed after unmount cannot update the old screen', async () => {
  const pending = deferred();
  const h = harness({ value: savedDeviceRegion, resolveArea: () => pending.promise });
  await h.settle(); h.openSection('weather'); await h.settle(); h.unmount();
  pending.resolve('Bình Thạnh, TP. Hồ Chí Minh'); await flush();
  assert.deepEqual(h.calls.saves, []);
});
for (const language of ['vi', 'en']) {
  for (const issue of ['permission', 'inactive', 'timeout', 'noAddress', 'unavailable']) {
    await test(`${language}: area ${issue} explains that the forecast location is saved`, async () => {
      const h = harness({ language, value: savedDeviceRegion, resolveArea: async () => ({ label: null, issue }) });
      await h.settle(); h.openSection('weather'); await h.settle();
      assert.ok(h.text().includes(h.t(`personalization.areaNameIssues.${issue}`)));
      assert.deepEqual(h.calls.saves, []); assert.equal(h.calls.locations, 0);
      assert.equal(h.button('personalization.regions.hcm').props.accessibilityState.checked, false);
      h.unmount(); assert.equal(h.appStateListeners.size, 0);
    });
  }
}
await test('returning from a system sheet retries area metadata without GPS, permission prompts or a save', async () => {
  let attempt = 0;
  const h = harness({ value: savedDeviceRegion, resolveArea: async () => attempt++ ? { label: 'Hồ Chí Minh', issue: null } : { label: null, issue: 'inactive' } });
  await h.settle(); h.openSection('weather'); await h.settle();
  h.appState('inactive'); await h.settle(); assert.equal(h.calls.areas.length, 1);
  h.appState('active'); await h.settle(); assert.equal(h.calls.areas.length, 2);
  assert.ok(h.text().includes('Hồ Chí Minh'));
  assert.equal(h.calls.locations, 0); assert.equal(h.calls.permissions, 0); assert.deepEqual(h.calls.saves, []);
  h.unmount(); h.appState('active');
});
await test('a permission error only opens the native permission request after the user presses its action', async () => {
  const h = harness({ value: savedDeviceRegion, resolveArea: async () => ({ label: null, issue: 'permission' }) });
  await h.settle(); h.openSection('weather'); await h.settle();
  assert.equal(h.calls.permissions, 0);
  await h.render().find(node => node.props.testID === 'weather-area-retry').props.onPress(); await h.settle();
  assert.equal(h.calls.permissions, 1); assert.equal(h.calls.locations, 1); assert.equal(h.calls.saves.length, 1); h.unmount();
});
await test('an active event cannot start metadata work for a signed-out screen', async () => {
  const h = harness({ value: savedDeviceRegion }); await h.settle(); h.openSection('weather'); await h.settle();
  h.session.token = null; h.appState('active'); await h.settle();
  assert.equal(h.calls.areas.length, 1); h.unmount();
});

function areaServiceHarness({ permission = 'granted', lookup, cached = null, foreground = true, clock } = {}) {
  const session = { token: 'session-a', profile: { id: '7' } };
  const calls = { lookups: [], permissionReads: 0, cached: [], cacheReads: 0 };
  let stored = cached;
  const service = evaluate(fs.readFileSync('src/features/checkin-call/weather-area.ts', 'utf8'), {
    'react-native': { AppState: { currentState: foreground ? 'active' : 'background' } },
    'expo-location': {
      getForegroundPermissionsAsync: async () => { calls.permissionReads++; return { status: permission }; },
      reverseGeocodeAsync: async point => { calls.lookups.push(point); return lookup ? lookup(point) : [{ district: 'Cầu Giấy', subregion: 'Cầu Giấy', city: 'Hà Nội', region: 'Thành phố Hà Nội', street: 'Private street', streetNumber: '12' }]; },
    },
    '../../lib/localCache': { localCache: {
      getCached: async (key, version) => { calls.cacheReads++; assert.equal(key, 'weather-area'); assert.equal(version, '1'); return stored; },
      setCached: async (key, version, value) => { assert.equal(key, 'weather-area'); assert.equal(version, '1'); calls.cached.push(value); stored = value; },
    } },
    '../../lib/cacheKeys': { CACHE_KEYS: { CHECKIN_WEATHER_AREA: 'weather-area' } },
    '../auth/auth.store': { useAuthStore: { getState: () => session } },
    './voice-preferences': preferences,
  }, clock || {});
  return { ...service, calls, session };
}
await test('area labels use only administrative names and remove duplicate city/province fields', () => {
  const h = areaServiceHarness();
  assert.equal(h.weatherAreaLabel({ district: '  Cầu Giấy  ', subregion: 'Cầu Giấy', city: 'Hà Nội', region: 'Thành phố Hà Nội', street: 'Private street', streetNumber: '12', name: 'Private house' }), 'Cầu Giấy, Hà Nội');
  assert.equal(h.weatherAreaLabel({ street: 'Private street', country: 'Vietnam' }), null);
  assert.equal(h.weatherAreaLabel({ district: '新宿区', city: '東京都', region: '東京都' }), '新宿区, 東京都');
});
await test('area lookups share pending work, use rounded coordinates and reuse the scoped cache', async () => {
  const h = areaServiceHarness(); const point = { latitude: 21.035, longitude: 105.833 };
  const first = h.resolveWeatherArea(point, '7'), second = h.resolveWeatherArea(point, '7');
  assert.equal(first, second); assert.deepEqual(await first, { label: 'Cầu Giấy, Hà Nội', issue: null });
  assert.deepEqual(h.calls.lookups, [{ latitude: 21, longitude: 105.8 }]);
  assert.deepEqual(h.calls.cached, [{ latitude: 21, longitude: 105.8, label: 'Cầu Giấy, Hà Nội', userId: '7' }]);
  assert.deepEqual(await h.resolveWeatherArea(point, '7'), { label: 'Cầu Giấy, Hà Nội', issue: null });
  assert.equal(h.calls.lookups.length, 1); assert.equal(h.calls.permissionReads, 1);
});
await test('an encrypted cached area is readable offline without asking for permission or GPS', async () => {
  const h = areaServiceHarness({ permission: 'denied', foreground: false, cached: { latitude: 21, longitude: 105.8, label: 'Cầu Giấy, Hà Nội', userId: '7' } });
  assert.deepEqual(await h.resolveWeatherArea({ latitude: 21, longitude: 105.8 }, '7'), { label: 'Cầu Giấy, Hà Nội', issue: null });
  assert.equal(h.calls.permissionReads, 0); assert.deepEqual(h.calls.lookups, []);
});
for (const scenario of [{ permission: 'denied' }, { foreground: false }]) {
  await test(`missing foreground access never starts geocoding (${JSON.stringify(scenario)})`, async () => {
    const h = areaServiceHarness(scenario);
    assert.deepEqual(await h.resolveWeatherArea({ latitude: 21, longitude: 105.8 }, '7'), { label: null, issue: scenario.permission ? 'permission' : 'inactive' });
    assert.deepEqual(h.calls.lookups, []); assert.deepEqual(h.calls.cached, []);
  });
}
await test('a late geocoder response cannot be cached for another account', async () => {
  const pending = deferred(); const h = areaServiceHarness({ lookup: () => pending.promise });
  const work = h.resolveWeatherArea({ latitude: 21, longitude: 105.8 }, '7'); await flush();
  h.session.profile.id = '8'; h.session.token = 'session-b';
  pending.resolve([{ city: 'Hà Nội' }]);
  assert.deepEqual(await work, { label: null, issue: 'unavailable' }); assert.deepEqual(h.calls.cached, []);
});
await test('lookup errors and invalid points never produce a guessed area name', async () => {
  const h = areaServiceHarness({ lookup: async () => { throw new Error('No network'); } });
  assert.deepEqual(await h.resolveWeatherArea({ latitude: 90.03, longitude: 105.8 }, '7'), { label: null, issue: 'unavailable' });
  assert.equal(h.calls.cacheReads, 0);
  assert.deepEqual(await h.resolveWeatherArea({ latitude: 21, longitude: 105.8 }, '7'), { label: null, issue: 'unavailable' });
  assert.deepEqual(h.calls.cached, []);
});
await test('an empty geocoder response is distinguishable from permission or service errors', async () => {
  const h = areaServiceHarness({ lookup: async () => [{ country: 'Vietnam', street: 'Private street' }] });
  assert.deepEqual(await h.resolveWeatherArea({ latitude: 21, longitude: 105.8 }, '7'), { label: null, issue: 'noAddress' });
  assert.deepEqual(h.calls.cached, []);
});
await test('a later geocoder result can supply an administrative name without exposing the first street-only result', async () => {
  const h = areaServiceHarness({ lookup: async () => [{ street: 'Private street' }, { city: 'Hà Nội' }] });
  assert.deepEqual(await h.resolveWeatherArea({ latitude: 21, longitude: 105.8 }, '7'), { label: 'Hà Nội', issue: null });
});
function fakeClock() {
  let now = 0, nextId = 0;
  const timers = new Map();
  return {
    globals: {
      setTimeout: (callback, delay) => { const id = ++nextId; timers.set(id, { callback, at: now + delay }); return id; },
      clearTimeout: id => timers.delete(id),
    },
    advance: async milliseconds => {
      now += milliseconds;
      for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.callback(); }
      await flush();
    },
    timers,
  };
}
await test('a native geocoder taking more than five seconds can still succeed', async () => {
  const pending = deferred(), clock = fakeClock();
  const h = areaServiceHarness({ lookup: () => pending.promise, clock: clock.globals });
  let finished = false;
  const work = h.resolveWeatherArea({ latitude: 21, longitude: 105.8 }, '7').then(result => { finished = true; return result; });
  await flush(); await clock.advance(6000); assert.equal(finished, false);
  pending.resolve([{ city: 'Hà Nội' }]);
  assert.deepEqual(await work, { label: 'Hà Nội', issue: null }); assert.equal(clock.timers.size, 0);
});
await test('a geocoder that never responds stops the spinner at twelve seconds with a specific retryable status', async () => {
  const pending = deferred(), clock = fakeClock();
  const h = areaServiceHarness({ lookup: () => pending.promise, clock: clock.globals });
  let finished = false;
  const work = h.resolveWeatherArea({ latitude: 21, longitude: 105.8 }, '7').then(result => { finished = true; return result; });
  await flush(); await clock.advance(11999); assert.equal(finished, false);
  await clock.advance(1);
  assert.deepEqual(await work, { label: null, issue: 'timeout' });
  pending.resolve([{ city: 'Hà Nội' }]); await flush(); assert.deepEqual(h.calls.cached, []); assert.equal(clock.timers.size, 0);
});

await test('weather validation rejects empty areas, out-of-range GPS and non-finite coordinates', () => {
  assert.equal(preferences.weatherRegionReady(preferences.VOICE_DEFAULTS), true);
  assert.equal(preferences.weatherRegionReady({ ...preferences.VOICE_DEFAULTS, weather_enabled: true }), false);
  assert.equal(preferences.weatherRegionReady({ ...preferences.VOICE_DEFAULTS, weather_enabled: true, region: 'device', location: { latitude: NaN, longitude: 106 } }), false);
  assert.equal(preferences.weatherRegionReady({ ...preferences.VOICE_DEFAULTS, weather_enabled: true, region: 'device', location: { latitude: 91, longitude: 106 } }), false);
});
console.log(`Check-in personalization: ${checks} runtime checks passed.`);
