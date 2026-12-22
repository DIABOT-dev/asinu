import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import ts from 'typescript';

const read = file => fs.readFileSync(file, 'utf8');
function evaluate(source, imports = {}) {
  const module = { exports: {} };
  const output = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React,
  } }).outputText;
  // Execute the real screens, their fields and their submission handlers.
  // eslint-disable-next-line no-new-func
  new Function('module', 'exports', 'require', output)(module, module.exports, id => {
    if (/\.(png|webp)$/.test(id)) return id;
    if (id === '@/lib/display-date') return evaluate(read('src/lib/display-date.ts'));
    assert.ok(id in imports, `Missing edit adapter: ${id}`);
    return imports[id];
  });
  return module.exports;
}
const theme = evaluate(read('src/styles/theme.ts'));
const connectionEdit = evaluate(read('src/features/care-circle/connection-edit.ts'));
const familyRoles = evaluate(read('src/features/care-circle/family-roles.ts'));
const familyRelationships = evaluate(read('src/features/care-circle/family-relationships.ts'), {
  '../../i18n/locales/vi/careCircle.json': { __esModule: true, default: JSON.parse(read('src/i18n/locales/vi/careCircle.json')) },
  '../../i18n/locales/en/careCircle.json': { __esModule: true, default: JSON.parse(read('src/i18n/locales/en/careCircle.json')) },
});
const healthAccess = evaluate(read('src/features/care-circle/health-access.ts'));
const nodes = tree => !tree || typeof tree !== 'object' ? [] : Array.isArray(tree)
  ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];
const flatten = value => Array.isArray(value) ? Object.assign({}, ...value.map(flatten)) : value || {};
const translate = (language, namespace) => {
  const catalog = JSON.parse(read(`src/i18n/locales/${language}/${namespace}.json`));
  return (key, values = {}) => {
    const text = catalog[key];
    assert.equal(typeof text, 'string', `${language}:${namespace}:${key}`);
    return text.replace(/\{\{(\w+)\}\}/g, (_, part) => String(values[part] ?? ''));
  };
};
function hooks() {
  let cursor = 0;
  const slots = [];
  const effects = [];
  const useMemo = (work, deps) => {
    const index = cursor++;
    if (!slots[index] || deps.some((value, offset) => !Object.is(value, slots[index].deps[offset]))) {
      slots[index] = { value: work(), deps };
    }
    return slots[index].value;
  };
  return {
    react: { __esModule: true, default: React, ...React,
      useState: initial => {
        const index = cursor++;
        slots[index] ??= { value: typeof initial === 'function' ? initial() : initial };
        return [slots[index].value, value => {
          slots[index].value = typeof value === 'function' ? value(slots[index].value) : value;
        }];
      },
      useRef: value => slots[cursor++] ??= { current: value },
      useMemo, useCallback: (work, deps) => useMemo(() => work, deps),
      useEffect: (work, deps) => useMemo(() => { effects.push(work); }, deps),
    },
    render: (component, props) => { cursor = 0; return component(props); },
    effects: () => effects.splice(0).forEach(work => work()),
  };
}
const native = {
  ...Object.fromEntries(['ActivityIndicator', 'View', 'Modal', 'Image', 'Switch', 'ScrollView', 'KeyboardAvoidingView'].map(name => [name, name])),
  TouchableOpacity: 'Button', Pressable: 'Button',
  Platform: { OS: 'ios', select: values => values.ios ?? values.default },
  StyleSheet: { create: value => value, absoluteFill: {} },
};
const icons = { Ionicons: 'Icon', MaterialCommunityIcons: 'Icon' };
let checks = 0;
async function test(label, work) { await work(); checks++; console.log(`PASS ${label}`); }

const inviteAst = ts.createSourceFile('invite.tsx', read('app/care-circle/invite.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const inviteComponent = inviteAst.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'InviteScreen');
const permissionMeta = inviteAst.statements.flatMap(node => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : [])
  .find(node => node.name.getText(inviteAst) === 'PERM_META').initializer.getText(inviteAst);
function invitationHarness(language, qr = false) {
  const h = hooks(); const t = translate(language, 'careCircle'); const tc = translate(language, 'common');
  const calls = { writes: [], alerts: [], routes: [], toasts: [] };
  const care = { invitations: [], connections: [], loading: false, fetchInvitations() {}, fetchConnections() {},
    createInvitation: async payload => calls.writes.push({ kind: 'phone', payload }),
    createInvitationFromQr: async payload => calls.writes.push({ kind: 'qr', payload }),
  };
  const deps = {
    useState: h.react.useState, useRef: h.react.useRef, useMemo: h.react.useMemo, useEffect: h.react.useEffect,
    ...native, ...icons, Keyboard: { dismiss() {} }, Text: 'Text', TextInput: 'TextInput', Dropdown: 'Dropdown', AppAlertModal: 'AlertModal',
    LoadingIndicator: native.ActivityIndicator,
    Stack: { Screen: 'StackScreen' }, Animated: { View: 'AnimatedView' },
    GuideScrollScope: 'GuideScrollScope', GuideTarget: 'GuideTarget',
    FadeIn: { duration() { return this; } },
    useRouter: () => ({ back: () => calls.routes.push('back'), push: route => calls.routes.push(route), replace() {} }),
    useLocalSearchParams: () => qr ? { qrToken: 'test-qr-code' } : {},
    useSafeAreaInsets: () => ({ top: 59, bottom: 34 }), useTranslation: ns => ({ t: ns === 'common' ? tc : t }),
    useScaledTypography: () => theme.typography, useThemeColors: () => ({ isDark: false }), createStyles: () => ({}),
    useAppAlert: () => ({ alertState: {}, showAlert: (...args) => calls.alerts.push(args), dismissAlert() {} }),
    useAuthStore: select => select({ profile: { id: 'me', phone: '0900000000' } }), useCareCircle: () => care,
    normalizeVietnamesePhone: value => /^0\d{9}$/.test(value) ? value : null,
    careCircleApi: { searchUsers: async () => [{ id: 'relative', name: 'Relative', phone: '0900000001' }],
      previewQrToken: async () => ({ name: 'Relative', avatarUrl: null }) },
    getFamilyRelationshipOptions: familyRelationships.getFamilyRelationshipOptions,
    DEFAULT_FAMILY_ROLE: familyRoles.DEFAULT_FAMILY_ROLE, colors: theme.colors, iconColors: theme.iconColors, spacing: theme.spacing,
    getApiErrorMessage: (_error, _t, fallback) => t(fallback), showToast: (...args) => calls.toasts.push(args), setTimeout() {},
  };
  const { makeScreen } = evaluate(`
    import React from 'react';
    export function makeScreen(deps) {
      const { ${Object.keys(deps).join(', ')} } = deps;
      const PERM_META = ${permissionMeta};
      ${inviteComponent.getText(inviteAst).replace('export default ', '')}
      return InviteScreen;
    }
  `, { react: h.react });
  const component = makeScreen(deps); const render = () => h.render(component);
  const flush = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  const button = label => nodes(render()).find(node => node.type === 'Button' && node.props.accessibilityLabel === label);
  const control = label => button(t(label));
  return { calls, render, t,
    async selectRecipient() {
      render(); h.effects(); await flush();
      if (!qr) {
        nodes(render()).find(node => node.type === 'TextInput').props.onChangeText('0900000001');
        await button(tc('continue')).props.onPress();
        assert.equal(nodes(render()).filter(node => node.type === 'Switch').length, 0);
        control('selectThisUser').props.onPress();
      }
    },
    choose: id => {
      const field = nodes(render()).find(node => node.type === 'Dropdown');
      field.props.onChange(field.props.options.find(option => option.id === id));
    },
    send: () => control('sendInvite').props.onPress(),
    shareNotifications: value => nodes(render()).find(node => node.type === 'Switch' &&
      node.props.accessibilityLabel === t('familyShareMyNotifications')).props.onValueChange(value),
  };
}
for (const language of ['vi', 'en']) for (const qr of [false, true]) {
  await test(`${language}/${qr ? 'QR' : 'phone'}: invitations hide role and send all family choices with a fixed family role`, async () => {
    const h = invitationHarness(language, qr);
    const initial = nodes(h.render());
    assert.ok(!initial.some(node => node.type === 'Text' && node.props.children === h.t('role')));
    assert.ok(!initial.some(node => node.type === 'Dropdown' || node.type === 'Switch'));
    await h.selectRecipient();
    const details = nodes(h.render());
    const fields = details.filter(node => node.type === 'Dropdown');
    assert.equal(fields.length, 1); assert.equal(fields[0].props.searchable, true);
    assert.equal(fields[0].props.options.length, 54);
    assert.deepEqual(details.filter(node => node.type === 'Switch').map(node => node.props.accessibilityLabel),
      ['permViewLogs', 'permReceiveAlerts', 'permAckEscalation', 'familyShareMyNotifications'].map(key => h.t(key)));
    for (const option of familyRelationships.FAMILY_RELATIONSHIPS) {
      h.choose(option.id); await h.send();
      const write = h.calls.writes.at(-1);
      assert.equal(write.kind, qr ? 'qr' : 'phone');
      assert.equal(write.payload.relationship_type, option.id);
      assert.equal(write.payload.role, 'than-nhan');
      assert.deepEqual(write.payload.permissions, { can_view_logs: true, can_receive_alerts: true, can_ack_escalation: true });
      assert.equal(write.payload.share_notifications, undefined);
    }
    assert.equal(h.calls.writes.length, 54);
    h.shareNotifications(true); await h.send();
    assert.equal(h.calls.writes.at(-1).payload.share_notifications, true);
  });
}
for (const language of ['vi', 'en']) {
  await test(`${language}: all relationship labels and legacy labels round-trip through the shared catalog`, () => {
    const t = translate(language, 'careCircle');
    for (const option of familyRelationships.FAMILY_RELATIONSHIPS) {
      assert.equal(familyRelationships.findFamilyRelationship(t(option.labelKey)).id, option.id);
      assert.equal(familyRelationships.getFamilyRelationshipLabel(option.id, t), t(option.labelKey));
      for (const gender of [undefined, 'Nam', 'Nữ']) {
        const label = familyRelationships.getReverseFamilyRelationshipLabel(option.id, gender, t);
        assert.equal(typeof label, 'string'); assert.ok(label.length);
      }
    }
    assert.equal(familyRoles.getFamilyRoleLabel('nguoi-cham-soc', t), t('roleRelative'));
    assert.equal(familyRoles.getFamilyRoleLabel(undefined, t), t('roleRelative'));
  });
}

await test('family dropdown searches accents and unaccented text using the actual filter', () => {
  const ast = ts.createSourceFile('Dropdown.tsx', read('src/components/Dropdown.tsx'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const normalize = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'normalizeSearchTerm');
  let filter;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'filteredOptions') filter = node.initializer.getText(ast);
    ts.forEachChild(node, visit);
  };
  visit(ast); assert.ok(normalize && filter);
  const { filterOptions } = evaluate(`${normalize.getText(ast)}
    export function filterOptions(options, searchQuery) {
      const searchable = true;
      return ${filter};
    }`);
  const options = familyRelationships.getFamilyRelationshipOptions(translate('vi', 'careCircle'));
  for (const [query, id] of [['chu', 'chu'], ['  CHÚ  ', 'chu'], ['ong noi', 'ong-noi'], ['di', 'di'],
    ['chau trai', 'chau-trai'], ['con dau', 'con-dau'], ['chong', 'chong']]) {
    assert.ok(filterOptions(options, query).some(option => option.id === id), `${query} must find ${id}`);
  }
  assert.equal(filterOptions(options, 'relationship that does not exist').length, 0);
  assert.equal(filterOptions(options, '').length, 54);
});

function connectionHarness({ language = 'vi', isDark = false, role = 'than-nhan', relationship = 'bo', permissions, update, canViewTheirs = false, canManageMedication = false, coins = false, isRequester = true, sharesNotifications, peerSharesNotifications } = {}) {
  theme.applyTheme(isDark ? 'dark' : 'light');
  const h = hooks();
  const t = translate(language, 'careCircle');
  const tc = translate(language, 'common');
  const calls = { alerts: [], writes: [], toasts: [], routes: [], calendars: [] };
  const auth = { profile: { id: 'me' }, token: 'access-token' };
  let apiToken = auth.token;
  const useAuthStore = Object.assign(select => select(auth), { getState: () => auth });
  const connection = {
    id: 'connection', requester_id: isRequester ? 'me' : 'relative', addressee_id: isRequester ? 'relative' : 'me', status: 'accepted',
    requester_name: 'Requester Display',
    addressee_name: 'Family Display', addressee_full_name: 'Family Member', addressee_avatar_url: 'https://example.invalid/avatar.jpg',
    addressee_email: 'relative@example.invalid', addressee_phone: '0900000000', addressee_can_view_logs: canViewTheirs,
    requester_shares_notifications: isRequester ? sharesNotifications : peerSharesNotifications,
    addressee_shares_notifications: isRequester ? peerSharesNotifications : sharesNotifications,
    relationship_type: relationship, role,
    permissions: permissions ?? { can_view_logs: true, can_receive_alerts: true, can_ack_escalation: true },
  };
  const write = async (kind, id, values) => {
    calls.writes.push({ kind, id, values: { ...values } });
    if (update) await update(kind, values);
    Object.assign(connection, kind === 'permissions' ? { permissions: { ...values } } : values);
    return { ...connection };
  };
  const care = { connections: [connection], invitations: [], loading: false, refreshing: false,
    fetchInvitations: async () => {}, fetchConnections: async () => {}, refresh: async () => {},
    updateConnection: (id, values) => write('metadata', id, values),
    updatePermissions: (id, values) => write('permissions', id, values),
    updateHealthAccess: (id, share) => write('healthAccess', id, { addressee_can_view_logs: share }),
    updateNotificationAccess: async (id, share) => {
      calls.writes.push({ kind: 'notificationAccess', id, share });
      const token = auth.token;
      if (update) await update('notificationAccess', share);
      if (auth.token !== token) return;
      const permission = isRequester ? 'requester_shares_notifications' : 'addressee_shares_notifications';
      connection[permission] = share;
    },
  };
  const { default: Screen } = evaluate(read('app/care-circle/index.tsx'), {
    react: h.react, 'react-native': native, '@expo/vector-icons': icons,
    'expo-linear-gradient': { LinearGradient: 'Gradient' }, 'expo-router': { Stack: { Screen: 'StackScreen' }, useFocusEffect: work => h.react.useEffect(work, []) },
    'react-i18next': { useTranslation: namespace => ({ t: namespace === 'common' ? tc : t }) },
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView', useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    'react-native-svg': { __esModule: true, default: 'Svg', Path: 'Path' },
    '@/hooks/useGuardedRouter': { useGuardedRouter: () => ({ push: route => calls.routes.push(route) }) },
    '@/components/LoadingIndicator': { LoadingIndicator: native.ActivityIndicator },
    '../../src/components/RippleRefresh': { RippleRefreshScrollView: 'ScrollView' },
    '../../src/components/Button': { Button: 'Button' }, '../../src/components/Dropdown': { Dropdown: 'Dropdown' },
    '../../src/components/AppAlertModal': { AppAlertModal: 'AlertModal', useAppAlert: () => ({ alertState: {}, dismissAlert() {}, showAlert: (...args) => calls.alerts.push(args) }) },
    '../../src/components/GlobalToastHost': { ModalToastHost: 'ModalToastHost' },
    '../../src/components/Avatar': { Avatar: 'Avatar' },
    '../../src/components/ScaledText': { ScaledText: 'Text' }, '../../src/components/Screen': { Screen: 'Screen' },
    '../../src/components/state/MainScreenSkeletons': { CareCircleTabSkeleton: 'Skeleton' },
    '../../src/hooks/useInitialLoadingGate': { useInitialLoadingGate: () => false },
    '../../src/features/auth/auth.store': { useAuthStore },
    '../../src/stores/language.store': { useLanguageStore: () => ({ language }) },
    '../../src/stores/toast.store': { showToast: (...args) => calls.toasts.push(args) },
    '../../src/features/care-circle': { useCareCircle: () => care, careCircleApi: { getMemberHealthCalendar: async (id, month) => { calls.calendars.push({ id, month }); return {}; } } },
    '../../src/hooks/useScaledTypography': { useScaledTypography: () => theme.typography },
    '../../src/styles': theme, '../../src/hooks/useThemeColors': {
      useThemeColors: () => ({ isDark, colors: isDark ? theme.darkColors : theme.lightColors }),
    },
    '../../src/lib/apiClient': { getApiErrorMessage: (_error, t, fallback) => t(fallback) },
    '../../src/lib/tokenStore': { tokenStore: { getToken: () => apiToken } },
    '../../src/features/care-circle/health-access': healthAccess,
    '../../src/features/care-circle/family-roles': familyRoles,
    '../../src/features/care-circle/family-relationships': familyRelationships,
    '../../src/features/care-circle/connection-edit': connectionEdit,
    '../../src/features/care-circle/components/CareCircleQrActions': { CareCircleQrActions: 'QrActions' },
    '../../src/features/care-circle/components/CareCircleScanSpeech': { CareCircleScanSpeech: 'ScanSpeech' },
    '../../src/features/care-circle/components/CareCircleMemberStrip': { CareCircleMemberStrip: 'MemberStrip' },
    '../../src/components/HomeProfileAvatar': { HomeProfileAvatar: 'HomeProfileAvatar' },
    '../../src/features/care-circle/useMemberOverview': {
      useFamilyFeatures: active => active ? {
        medication: canManageMedication, coins,
        patients: care.connections.map(member => ({ id: member.addressee_id })),
      } : undefined,
    },
    '../../src/components/HealthJournalCalendar': { HealthJournalCalendar: 'HealthJournalCalendar' },
    '../../src/features/care-circle/components/CareCircleInviteBanner': { CareCircleInviteBanner: 'InviteBanner' },
    '../../src/features/care-circle/components/CareCircleHeroBanner': { CareCircleHeroBanner: 'HeroBanner' },
    '../../src/features/care-circle/components/CareCircleEmptyState': { CareCircleEmptyState: 'EmptyState' },
    '../../src/features/guidance/GuidanceProvider': { GuideScrollScope: 'GuideScrollScope', GuideTarget: 'GuideTarget' },
  });
  const render = () => h.render(Screen);
  const modal = () => nodes(render()).find(node => node.type === 'Modal' && node.props.visible);
  const avatarMenu = () => {
    nodes(render()).find(node => node.type === 'MemberStrip').props.onSelect(connection.id);
    return calls.alerts.at(-1)[2];
  };
  const menu = () => {
    avatarMenu().find(action => action.text === t('connectionActionsTitle')).onPress();
    return calls.alerts.at(-1)[2];
  };
  return { calls, connection, care, modal, render, menu, avatarMenu, focus: () => { render(); h.effects(); return render(); },
    open: () => {
      menu().find(button => button.text === t('editConnection')).onPress();
    },
    save: () => nodes(modal()).find(node => node.type === 'Button' && node.props.accessibilityLabel === tc('save')),
    choose: (field, id) => {
      const dropdown = nodes(modal()).find(node => node.type === 'Dropdown' && node.props.label === t(field));
      dropdown.props.onChange(dropdown.props.options.find(option => option.id === id));
    },
    permission: (index, value) => nodes(modal()).filter(node => node.type === 'Switch')[index].props.onValueChange(value),
    notificationSwitch: () => nodes(modal()).find(node => node.type === 'Switch' &&
      node.props.accessibilityLabel === t('familyShareMyNotifications')),
    switchAccount: () => { auth.profile = { id: 'other-account' }; auth.token = apiToken = 'other-token'; },
    switchCredentials: () => { apiToken = 'other-token'; },
  };
}
await test('top avatars open the chosen relative’s actions without showing a health report on Connections', () => {
  const t = translate('vi', 'careCircle');
  const h = connectionHarness({ canViewTheirs: true }); h.focus();
  const list = () => nodes(h.render()).find(node => node.type === 'MemberStrip');
  const calendar = () => nodes(h.render()).find(node => node.type === 'HealthJournalCalendar');
  const all = nodes(h.render());
  assert.ok(all.findIndex(node => node.type === 'MemberStrip') < all.findIndex(node => node.type === 'QrActions'));
  assert.equal(h.calls.alerts.length, 0);
  assert.ok(!all.some(node => node.type === 'Text' &&
    ['familyHealthTitle', 'familyNotifications', 'familyTaskSetup', 'familyHealthReport'].some(key => node.props.children === t(key))));
  assert.equal(list().props.selectedId, h.connection.id);
  assert.equal(calendar(), undefined);
  h.care.connections.push({ ...h.connection, id: 'second', addressee_id: 'second-relative', addressee_name: 'Another relative', addressee_can_view_logs: false });
  list().props.onSelect('second'); assert.equal(list().props.selectedId, 'second'); assert.equal(calendar(), undefined);
  assert.equal(h.calls.alerts.at(-1)[0], 'Another relative');
  assert.equal(h.calls.alerts.at(-1)[2].find(action => action.text === t('familyHealthTitle')).disabled, true);
  assert.deepEqual(h.calls.routes, []);
  list().props.onSelect(h.connection.id);
  const choices = h.calls.alerts.at(-1)[2];
  assert.deepEqual(choices.slice(0, 3).map(action => action.text),
    ['familyHealthTitle', 'familyNotifications', 'familyTaskSetup'].map(key => t(key)));
  choices[2].onPress();
  assert.equal(h.calls.alerts.at(-1)[1], t('familyMedicationUnavailable'));
  const open = choices[0];
  h.connection.addressee_can_view_logs = false; h.render();
  open.onPress(); assert.deepEqual(h.calls.routes, []); assert.equal(calendar(), undefined);
  h.care.connections = []; assert.equal(list().props.members.length, 0); assert.equal(calendar(), undefined);
  list().props.onAdd(); assert.deepEqual(h.calls.routes, ['/care-circle/invite']);
  assert.deepEqual(h.calls.calendars, []);
  assert.deepEqual(h.calls.writes, []);
});
await test('avatar choices open health, notifications and medication through the selected relative', () => {
  const t = translate('vi', 'careCircle');
  const h = connectionHarness({ canViewTheirs: true, canManageMedication: true, coins: true });
  h.focus();
  h.care.connections.push({ ...h.connection, id: 'second', addressee_id: 'second-relative', addressee_name: 'Another relative' });
  const tapAvatar = () => nodes(h.render()).find(node => node.type === 'MemberStrip').props.onSelect('second');
  const press = key => h.calls.alerts.at(-1)[2].find(action => action.text === t(key)).onPress();
  tapAvatar(); press('familyHealthTitle');
  tapAvatar();
  const menuCount = h.calls.alerts.length;
  press('familyNotifications');
  assert.equal(h.calls.alerts.length, menuCount);
  tapAvatar(); press('familyTaskSetup'); press('familyMedicationSetup');
  assert.deepEqual(h.calls.routes, [
    { pathname: '/care-circle/member/[id]', params: { id: 'second-relative', name: 'Another relative' } },
    { pathname: '/care-circle/notifications/[id]', params: { id: 'second-relative' } },
    { pathname: '/medication', params: { patientId: 'second-relative' } },
  ]);
  tapAvatar(); press('familyTaskSetup');
  h.care.connections.pop(); h.render();
  press('familyMedicationSetup');
  assert.equal(h.calls.routes.length, 3);
});
await test('the notifications option opens the member’s inbox without a submenu', () => {
  const h = connectionHarness();
  const t = translate('vi', 'careCircle');
  h.avatarMenu().find(action => action.text === t('familyNotifications')).onPress();
  assert.equal(h.calls.alerts.length, 1);
  assert.deepEqual(h.calls.routes, [{ pathname: '/care-circle/notifications/[id]', params: { id: 'relative' } }]);
});
await test('the edit permission defaults off, only writes on Save, and restores the saved value', async () => {
  const h = connectionHarness({ peerSharesNotifications: true });
  const t = translate('vi', 'careCircle');
  h.open();
  assert.equal(h.notificationSwitch().props.value, false);
  assert.equal(h.save().props.disabled, true);
  h.notificationSwitch().props.onValueChange(true);
  assert.equal(h.save().props.disabled, false);
  h.notificationSwitch().props.onValueChange(false);
  assert.equal(h.save().props.disabled, true);
  h.notificationSwitch().props.onValueChange(true);
  assert.deepEqual(h.calls.writes, []);
  await h.save().props.onPress();
  assert.equal(h.modal(), undefined);
  h.open();
  assert.equal(h.notificationSwitch().props.value, true);
  h.notificationSwitch().props.onValueChange(false);
  await h.save().props.onPress();
  assert.deepEqual(h.calls.writes, [
    { kind: 'notificationAccess', id: h.connection.id, share: true },
    { kind: 'notificationAccess', id: h.connection.id, share: false },
  ]);
  assert.deepEqual(h.calls.toasts, [[t('familyNotificationsShared'), 'success'], [t('familyNotificationsUnshared'), 'success']]);
  assert.equal(h.connection.addressee_shares_notifications, true);
});
await test('the member inbox shows only that member and clears visible entries when a later page loses access', async () => {
  const h = hooks();
  const state = { token: 'viewer-token' };
  const auth = Object.assign(select => select(state), { getState: () => state });
  const calls = [];
  class ApiError extends Error {
    statusCode = 403;
  }
  const entry = { id: 31, type: 'general', title: 'Shared message', message: 'Member text', created_at: '2026-11-18T02:00:00Z' };
  const { default: Screen } = evaluate("import React from 'react';\n" + read('app/care-circle/notifications/[id].tsx'), {
    react: h.react,
    'expo-router': { Stack: { Screen: 'StackScreen' }, useLocalSearchParams: () => ({ id: '7' }),
      useFocusEffect: work => h.react.useEffect(work, []) },
    'react-native': { ...native, FlatList: 'FlatList' },
    'react-i18next': { useTranslation: namespace => ({ t: translate('vi', namespace), i18n: { language: 'vi' } }) },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 59, bottom: 34 }) },
    '@/components/LoadingIndicator': { LoadingIndicator: native.ActivityIndicator },
    '../../../src/components/LabeledRefreshControl': { LabeledRefreshControl: 'Refresh' },
    '../../../src/components/NotificationIcon': { NotificationIcon: 'NotificationIcon' },
    '../../../src/components/ScaledText': { ScaledText: 'Text' },
    '../../../src/components/Screen': { Screen: 'Screen' },
    '../../../src/components/ScreenHeaderButton': { ScreenBackButton: 'BackButton' },
    '../../../src/features/auth/auth.store': { useAuthStore: auth },
    '../../../src/features/care-circle/care-circle.api': { careCircleApi: {
      getMemberNotifications: async (id, before) => {
        calls.push([id, before]);
        if (before !== null) throw new ApiError();
        return { memberName: 'Minh Anh', notifications: [entry], nextBefore: 31 };
      },
    } },
    '../../../src/hooks/useGuardedRouter': { useGuardedRouter: () => ({ back() {} }) },
    '../../../src/hooks/useThemeColors': { useThemeColors: () => ({ colors: theme.lightColors }) },
    '../../../src/lib/apiClient': { ApiError },
    '../../../src/lib/appEnv': { isDoctorCareEnabled: false },
    '../../../src/styles': theme,
  });
  h.render(Screen); h.effects();
  await Promise.resolve();
  const render = () => nodes(h.render(Screen));
  const list = () => render().find(node => node.type === 'FlatList');
  assert.ok(render().some(node => node.props.children === 'Thông báo của Minh Anh'));
  assert.deepEqual(list().props.data, [entry]);
  list().props.ListFooterComponent.props.onPress();
  await Promise.resolve();
  assert.deepEqual(calls, [['7', null], ['7', 31]]);
  assert.deepEqual(list().props.data, []);
  const message = translate('vi', 'careCircle')('familyNotificationsAccessRequired');
  assert.ok(nodes(list().props.ListEmptyComponent).some(node => node.props.children === message));
});
for (const language of ['vi', 'en']) {
  await test(`${language}: the header opens QR scanning and the lower actions are absent`, () => {
    const h = connectionHarness({ language });
    const t = translate(language, 'careCircle');
    const initial = nodes(h.render());
    const qrIndex = initial.findIndex(node => node.type === 'QrActions');
    assert.ok(qrIndex > initial.findIndex(node => node.type === 'MemberStrip'));
    assert.ok(flatten(initial.find(node => node.type === 'Screen').props.style).paddingTop >= 59);
    assert.ok(!initial.some(node => ['care-circle-actions-section', 'care-circle-member-list'].includes(node.props?.testID)));
    const scan = initial.find(node => node.type === 'Button' && node.props.accessibilityLabel === t('scanQr'));
    assert.ok(initial.indexOf(scan) < qrIndex);
    scan.props.onPress();
    assert.deepEqual(h.calls.routes, ['/care-circle/scan']);
    assert.deepEqual(h.calls.writes, []); assert.deepEqual(h.calls.toasts, []);
  });
}
for (const language of ['vi', 'en']) {
  await test(`${language}: connection options offer editing and removal only`, () => {
    const h = connectionHarness({ language });
    const t = translate(language, 'careCircle');
    const { members } = nodes(h.render()).find(node => node.type === 'MemberStrip').props;
    assert.equal(members[0].name, h.connection.addressee_name);
    assert.equal(members[0].avatarUrl, h.connection.addressee_avatar_url);
    const options = h.menu();
    assert.deepEqual(options.map(action => action.text), [t('editConnection'), t('deleteConnection'), translate(language, 'common')('cancel')]);
    options[0].onPress();
    const editor = nodes(h.modal());
    assert.ok(editor.some(node => node.props.children === h.connection.addressee_name));
    assert.ok(editor.some(node => node.props.children === t('familyShareNotificationsDescription')));
    assert.deepEqual(h.calls.routes, []);
  });
  await test(`${language}: health profile stays locked without consent and opens only while the current consent permits it`, () => {
    const label = translate(language, 'careCircle')('familyHealthTitle');
    const locked = connectionHarness({ language });
    const lockedAction = locked.avatarMenu().find(action => action.text === label);
    assert.equal(lockedAction.disabled, true); assert.equal(lockedAction.icon, 'lock-outline');
    lockedAction.onPress(); assert.deepEqual(locked.calls.routes, []);
    const allowed = connectionHarness({ language, canViewTheirs: true });
    const allowedAction = allowed.avatarMenu().find(action => action.text === label);
    assert.equal(allowedAction.disabled, false); allowedAction.onPress();
    assert.deepEqual(allowed.calls.routes, [{ pathname: '/care-circle/member/[id]', params: { id: 'relative', name: allowed.connection.addressee_name } }]);
    allowed.connection.addressee_can_view_logs = false; allowed.render();
    allowedAction.onPress(); assert.equal(allowed.calls.routes.length, 1, 'An open menu cannot reuse revoked health consent');
  });
}
for (const language of ['vi', 'en']) for (const isDark of [false, true]) {
  await test(`${language}/${isDark ? 'dark' : 'light'}: unchanged connection is muted and submits nothing`, async () => {
    const h = connectionHarness({ language, isDark, role: 'Thân nhân', relationship: language === 'vi' ? 'Bố' : 'Father' });
    h.open(); const button = h.save();
    assert.equal(button.props.disabled, true);
    assert.deepEqual(button.props.accessibilityState, { disabled: true, busy: false });
    assert.equal(flatten(button.props.style).backgroundColor, theme.colors.border);
    await button.props.onPress(); assert.equal(h.calls.writes.length, 0); assert.equal(h.calls.toasts.length, 0);
    assert.ok(!nodes(h.modal()).some(node => node.type === 'Dropdown' && node.props.label === translate(language, 'careCircle')('role')));
    assert.equal(nodes(h.modal()).filter(node => node.type === 'Dropdown').length, 1);
    h.choose('relationship', 'me'); assert.equal(h.save().props.disabled, false);
    h.choose('relationship', 'bo'); assert.equal(h.save().props.disabled, true);
    for (let index = 0; index < 3; index++) {
      h.permission(index, false); assert.equal(h.save().props.disabled, false);
      h.permission(index, true); assert.equal(h.save().props.disabled, true);
    }
  });
}
await test('permission-only edits submit only permissions, including a connection with no metadata', async () => {
  const h = connectionHarness({ role: '', relationship: '', permissions: { can_view_logs: false, can_receive_alerts: false, can_ack_escalation: true } });
  h.open(); assert.equal(h.save().props.disabled, true);
  h.permission(0, true); await h.save().props.onPress();
  assert.deepEqual(h.calls.writes.map(call => call.kind), ['permissions']);
  assert.deepEqual(h.calls.writes[0].values, { can_view_logs: true, can_receive_alerts: false, can_ack_escalation: true });
  assert.equal(h.modal(), undefined); h.open(); assert.equal(h.save().props.disabled, true);
});
await test('metadata-only edits omit unchanged fields and permission writes', async () => {
  const h = connectionHarness(); h.open(); h.choose('relationship', 'di');
  await h.save().props.onPress();
  assert.deepEqual(h.calls.writes, [{ kind: 'metadata', id: 'connection', values: { relationship_type: 'di' } }]);
});
for (const language of ['vi', 'en']) {
  await test(`${language}: all family relationships can be selected and saved without changing permissions or role`, async () => {
    for (const option of familyRelationships.FAMILY_RELATIONSHIPS) {
      const h = connectionHarness({ language, relationship: '' }); h.open();
      const dropdown = nodes(h.modal()).find(node => node.type === 'Dropdown');
      assert.equal(dropdown.props.searchable, true);
      assert.equal(dropdown.props.options.length, 54);
      h.choose('relationship', option.id); await h.save().props.onPress();
      assert.deepEqual(h.calls.writes, [{ kind: 'metadata', id: 'connection', values: { relationship_type: option.id } }]);
      h.open(); assert.equal(h.save().props.disabled, true);
    }
  });
}
await test('legacy caregiver and custom relationship are preserved when only viewing consent changes', async () => {
  const h = connectionHarness({ role: 'nguoi-cham-soc', relationship: 'Người trong gia đình lớn' });
  h.open(); assert.equal(h.save().props.disabled, true);
  h.permission(0, false); await h.save().props.onPress();
  assert.deepEqual(h.calls.writes.map(call => call.kind), ['permissions']);
  assert.equal(h.connection.role, 'nguoi-cham-soc');
  assert.equal(h.connection.relationship_type, 'Người trong gia đình lớn');
});
await test('saving locks the form immediately and suppresses a second tap from the same render', async () => {
  let finish;
  const waiting = new Promise(resolve => { finish = resolve; });
  const h = connectionHarness({ update: () => waiting }); h.open(); h.choose('relationship', 'me');
  const button = h.save(); const pending = button.props.onPress(); await button.props.onPress();
  assert.equal(h.calls.writes.length, 1);
  assert.deepEqual(h.save().props.accessibilityState, { disabled: true, busy: true });
  assert.ok(nodes(h.modal()).filter(node => node.type === 'Switch').every(node => node.props.disabled));
  finish(); await pending; assert.equal(h.modal(), undefined);
});
await test('a failed permission write remains retryable without resending successful metadata', async () => {
  let permissionWrites = 0;
  const h = connectionHarness({ update: kind => {
    if (kind === 'permissions' && ++permissionWrites === 1) throw new Error('offline');
  } });
  h.open(); h.choose('relationship', 'me'); h.permission(1, false);
  await h.save().props.onPress(); assert.ok(h.modal()); assert.equal(h.save().props.disabled, false);
  assert.equal(h.calls.toasts.at(-1)[1], 'error');
  await h.save().props.onPress(); assert.equal(h.modal(), undefined);
  assert.deepEqual(h.calls.writes.map(call => call.kind), ['metadata', 'permissions', 'permissions']);
  h.open(); assert.equal(h.save().props.disabled, true);
});
await test('the addressee edits their own inbox permission from its saved state', async () => {
  const h = connectionHarness({ isRequester: false, sharesNotifications: true, peerSharesNotifications: true });
  h.open();
  assert.ok(!nodes(h.modal()).some(node => node.type === 'Dropdown'));
  assert.equal(nodes(h.modal()).filter(node => node.type === 'Switch').length, 2);
  assert.ok(h.notificationSwitch());
  assert.equal(h.notificationSwitch().props.value, true);
  h.notificationSwitch().props.onValueChange(false);
  await h.save().props.onPress();
  assert.deepEqual(h.calls.writes, [{ kind: 'notificationAccess', id: h.connection.id, share: false }]);
  assert.equal(h.connection.requester_shares_notifications, true);
  assert.equal(h.connection.addressee_shares_notifications, false);
  h.open();
  assert.equal(h.notificationSwitch().props.value, false);
});
await test('the addressee grants and revokes their own profile access without changing the requester grant', async () => {
  const h = connectionHarness({ isRequester: false });
  const t = translate('vi', 'careCircle');
  for (const share of [true, false]) {
    h.open();
    const toggle = nodes(h.modal()).find(node => node.type === 'Switch' &&
      node.props.accessibilityLabel === t('shareMyHealthProfile', { name: 'Requester Display' }));
    assert.equal(toggle.props.value, !share);
    assert.equal(h.save().props.disabled, true);
    toggle.props.onValueChange(share);
    await h.save().props.onPress();
    assert.equal(h.modal(), undefined);
    assert.equal(h.connection.permissions.can_view_logs, true);
    assert.equal(h.connection.addressee_can_view_logs, share);
    assert.deepEqual(h.calls.toasts.at(-1), [t(share ? 'healthAccessGranted' : 'healthAccessRevoked'), 'success']);
  }
  assert.deepEqual(h.calls.writes.map(call => call.kind), ['healthAccess', 'healthAccess']);
});
await test('an inbox permission failure leaves the edit open and retries only the unsaved change', async () => {
  let writes = 0;
  const h = connectionHarness({ update: kind => {
    if (kind === 'notificationAccess' && ++writes === 1) throw new Error('offline');
  } });
  const t = translate('vi', 'careCircle');
  h.open(); h.choose('relationship', 'me'); h.permission(1, false);
  h.notificationSwitch().props.onValueChange(true);
  await h.save().props.onPress();
  assert.ok(h.modal()); assert.equal(h.save().props.disabled, false);
  assert.ok(nodes(h.modal()).some(node => node.type === 'ModalToastHost'));
  assert.deepEqual(h.calls.toasts, [[t('familyNotificationShareError'), 'error']]);
  await h.save().props.onPress();
  assert.equal(h.modal(), undefined);
  assert.deepEqual(h.calls.writes.map(call => call.kind), ['metadata', 'permissions', 'notificationAccess', 'notificationAccess']);
  assert.deepEqual(h.calls.toasts.at(-1), [t('familyNotificationsShared'), 'success']);
});
await test('switching accounts closes a pending edit and stops further writes or feedback', async () => {
  let resolve;
  const pause = new Promise(done => { resolve = done; });
  const h = connectionHarness({ update: kind => kind === 'metadata' ? pause : undefined });
  h.open(); h.choose('relationship', 'me'); h.notificationSwitch().props.onValueChange(true);
  const save = h.save().props.onPress;
  const pending = save();
  assert.deepEqual(h.calls.writes.map(call => call.kind), ['metadata']);
  h.switchAccount();
  assert.equal(h.modal(), undefined);
  resolve(); await pending; await save();
  assert.deepEqual(h.calls.writes.map(call => call.kind), ['metadata']);
  assert.deepEqual(h.calls.toasts, []);
});
await test('rotated API credentials cannot submit an edit drafted by a previous login', async () => {
  const h = connectionHarness();
  h.open();
  h.notificationSwitch().props.onValueChange(true);
  const save = h.save().props.onPress;
  h.switchCredentials();
  await save();
  assert.deepEqual(h.calls.writes, []);
  assert.deepEqual(h.calls.toasts, []);
});

for (const language of ['vi', 'en']) {
  await test(`${language}: reminder time confirms only changes and cannot reset an already automatic schedule`, () => {
    const h = hooks(); const calls = [];
    const { TimePickerModal } = evaluate(`${read('app/reminder-config/index.tsx')}\nexport { TimePickerModal };`, {
      react: h.react, 'react-native': native, '@expo/vector-icons': icons,
      'expo-router': { Stack: {} }, '@/hooks/useGuardedRouter': {},
      'react-i18next': { useTranslation: () => ({ t: translate(language, 'settings') }) },
      'react-native-reanimated': { __esModule: true, default: {}, FadeIn: {}, FadeInDown: {} },
      'react-native-safe-area-context': {}, '../../src/components/ScaledText': { ScaledText: 'Text' },
      '@/components/LoadingIndicator': { LoadingIndicator: native.ActivityIndicator },
      '../../src/components/state/MainScreenSkeletons': {}, '../../src/features/auth/auth.api': {},
      '../../src/features/profile/useReminderConfigPreferences': {},
      '../../src/features/profile/ReminderAssistant': { ReminderAssistant: 'ReminderAssistant' },
      '../../src/stores/toast.store': {}, '../../src/features/notifications/notifications.api': {},
      '../../src/lib/notifications': {}, '../../src/hooks/useScaledTypography': { useScaledTypography: () => theme.typography },
      '../../src/styles': theme, '../../src/hooks/useThemeColors': {},
    });
    const props = { visible: true, initialTime: '08:00:00', isAuto: true, saving: false, hourRange: [5, 11],
      onConfirm: time => calls.push(time), onResetToAuto: () => calls.push('auto'), onCancel() {} };
    const render = extras => h.render(TimePickerModal, { ...props, ...extras });
    render(); h.effects();
    const actions = tree => nodes(tree).filter(node => node.type === 'Button' && node.props.accessibilityRole === 'button');
    let [auto, confirm] = actions(render());
    assert.equal(auto.props.disabled, true); assert.equal(confirm.props.disabled, true);
    auto.props.onPress(); confirm.props.onPress(); assert.deepEqual(calls, []);
    const hour = nodes(render()).find(node => node.type === 'Button' && nodes(node).some(child => child.type === 'Text' && child.props.children === '09'));
    hour.props.onPress(); [, confirm] = actions(render()); assert.equal(confirm.props.disabled, false);
    confirm.props.onPress(); assert.deepEqual(calls, ['09:00']);
    const original = nodes(render()).find(node => node.type === 'Button' && nodes(node).some(child => child.type === 'Text' && child.props.children === '08'));
    original.props.onPress(); assert.equal(actions(render())[1].props.disabled, true);
    [auto] = actions(render({ isAuto: false })); assert.equal(auto.props.disabled, false);
    assert.ok(actions(render({ saving: true, isAuto: false })).every(button => button.props.disabled));
  });
}
// Isolate the actual message editor expressions and handler from its realtime
// thread so that unrelated sockets/audio do not mask save-state regressions.
const threadSource = read('app/doctor-consultation/[taskId].tsx');
const threadAst = ts.createSourceFile('thread.tsx', threadSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const declarations = new Map();
const messageButtons = [];
function inspectThread(node) {
  if (ts.isVariableDeclaration(node) && ['editedMessage', 'hasMessageEditChanges', 'editMessageSaveDisabled', 'runMessageAction'].includes(node.name.getText(threadAst))) {
    declarations.set(node.name.getText(threadAst), node.getText(threadAst));
  }
  if (ts.isJsxElement(node) && node.openingElement.tagName.getText(threadAst) === 'Pressable' && node.openingElement.attributes.properties.some(attribute =>
    ts.isJsxAttribute(attribute) && attribute.name.getText(threadAst) === 'disabled' && attribute.initializer?.expression?.getText(threadAst) === 'editMessageSaveDisabled')) {
    messageButtons.push(node.getText(threadAst));
  }
  ts.forEachChild(node, inspectThread);
}
inspectThread(threadAst);
assert.equal(declarations.size, 4); assert.equal(messageButtons.length, 2);
const { messageEditor } = evaluate(`
  import React from 'react';
  export function messageEditor(state, deps) {
    const { taskId, activeTenantId, messages, editingMessageId, editingDraft, messageActionBusy, messageActionInFlight } = state;
    const { apiClient, setEditingMessageId, setEditingDraft, setMessageActionBusy, loadThread, showToast } = deps;
    const Pressable = 'Button', Text = 'Text', t = key => key;
    const styles = { editSaveText: {}, editSaveDisabled: { opacity: 0.4 } };
    ${[...declarations.values()].map(declaration => `const ${declaration};`).join('\n')}
    const message = editedMessage;
    return { runMessageAction, buttons: [${messageButtons.join(',')}] };
  }
`, { react: React });
await test('both message Save buttons reject unchanged, whitespace-only and reverted content', async () => {
  const calls = [];
  const state = { taskId: 'task', activeTenantId: 'tenant', messages: [{ id: 'message', content: 'Original text' }],
    editingMessageId: 'message', editingDraft: 'Original text', messageActionBusy: false, messageActionInFlight: { current: false } };
  const deps = { apiClient: async (...args) => calls.push(args), loadThread() {}, showToast() {},
    setEditingMessageId: id => { state.editingMessageId = id; }, setEditingDraft: content => { state.editingDraft = content; },
    setMessageActionBusy: busy => { state.messageActionBusy = busy; } };
  for (const content of ['Original text', ' Original text ', '', '   ']) {
    state.editingDraft = content;
    const editor = messageEditor(state, deps);
    assert.ok(editor.buttons.every(button => button.props.disabled));
    await editor.runMessageAction('message', 'edit', content.trim()); assert.equal(calls.length, 0);
  }
  state.editingDraft = 'Updated text';
  assert.ok(messageEditor(state, deps).buttons.every(button => !button.props.disabled));
  state.editingDraft = 'Original text';
  assert.ok(messageEditor(state, deps).buttons.every(button => button.props.disabled));
  state.editingDraft = 'Updated text';
  const editor = messageEditor(state, deps);
  await editor.runMessageAction('message', 'edit', 'Updated text');
  assert.equal(calls.length, 1); assert.equal(calls[0][1].body.content, 'Updated text');
});
console.log(`Edit save state: ${checks} runtime regressions passed.`);
