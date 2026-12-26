/**
 * AppAlertModal — drop-in replacement for Alert.alert()
 * Renders a styled modal instead of native alert.
 */
import { useMemo, useRef, useState, type ComponentProps } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { AppModal as Modal } from './AppModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScaledText as Text } from './ScaledText';
import { useScaledTypography } from '../hooks/useScaledTypography';
import { colors, iconColors, radius, spacing } from '../styles';
import { useThemeColors } from '../hooks/useThemeColors';
import { useTranslation } from 'react-i18next';
import { QueuedModal } from './QueuedModal';
import { useCheckinPresentationBlocked } from '../hooks/useCheckinPresentation';

const SafeImage = (Image || View) as any;
const destructiveFill = '#b43a3a';

export type AlertButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  variant?: 'primary' | 'outline' | 'text' | 'destructive';
  icon?: ComponentProps<typeof MaterialCommunityIcons>['name'];
  disabled?: boolean;
  accessibilityHint?: string;
  onPress?: () => void | Promise<void>;
};

export type AlertIcon = {
  name: ComponentProps<typeof MaterialCommunityIcons>['name'];
  color?: string;
  background?: 'circle' | 'none';
};

type AlertLayout = 'alert' | 'actions' | 'checklist';
type AlertAppearance = 'default' | 'access' | 'destructive';
type AlertOptions = {
  layout?: AlertLayout;
  appearance?: AlertAppearance;
  heroImage?: ComponentProps<typeof Image>['source'];
  primaryButtonBackground?: React.ReactNode;
};

type Props = {
  visible: boolean;
  title: string;
  message?: string;
  buttons?: AlertButton[];
  icon?: AlertIcon;
  onDismiss: () => void;
  queued?: boolean;
  /** Explicit user actions owned by the current check-in only. */
  allowDuringCheckin?: boolean;
  onShow?: () => void;
  stackButtons?: boolean;
  scrollable?: boolean;
  headerImage?: any;
  showCloseButton?: boolean;
  titleAlign?: 'center' | 'left';
  messageAlign?: 'center' | 'left';
  children?: React.ReactNode;
  backdrop?: React.ReactNode;
  layout?: AlertLayout;
  primaryButtonColors?: { background: string; foreground: string };
} & AlertOptions;

export function AppAlertModal({
  visible,
  title,
  message,
  buttons,
  icon,
  onDismiss,
  queued = false,
  allowDuringCheckin = false,
  onShow,
  stackButtons = false,
  scrollable = false,
  headerImage,
  showCloseButton = false,
  titleAlign = 'center',
  messageAlign = 'center',
  children,
  backdrop,
  layout = 'alert',
  primaryButtonColors,
  appearance = 'default',
  heroImage,
  primaryButtonBackground,
}: Props) {
  const checkinBlocked = useCheckinPresentationBlocked();
  const { t } = useTranslation('common');
  const scaledTypography = useScaledTypography();
  const { isDark } = useThemeColors();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(scaledTypography, isDark), [scaledTypography, isDark]);
  const afterDismissRef = useRef<AlertButton['onPress']>(undefined);
  const closingRef = useRef(false);
  const ModalComponent = queued ? QueuedModal : Modal;

  const resolvedButtons: AlertButton[] =
    buttons && buttons.length > 0 ? buttons : [{ text: t('ok'), style: 'default' }];
  const actionList = layout === 'actions';
  const checklist = layout === 'checklist';
  const scrollActions = actionList || checklist;
  const accessAppearance = appearance === 'access';
  const destructiveAppearance = appearance === 'destructive';
  const boundedContent = scrollable || scrollActions || accessAppearance || destructiveAppearance;
  const verticalButtons = scrollActions || stackButtons || resolvedButtons.length > 2;
  const titleNode = (
    <Text
      accessibilityRole="header"
      style={[
        styles.title,
        titleAlign === 'left' && styles.titleLeft,
        headerImage && styles.titleWithHeader,
        actionList && styles.actionTitle,
        accessAppearance && styles.accessTitle,
        destructiveAppearance && styles.destructiveTitle,
        checklist && styles.checklistTitle,
      ]}
    >
      {title}
    </Text>
  );
  const content = (
    <View style={headerImage ? styles.contentWithHeader : undefined}>
      {accessAppearance && heroImage ? (
        <SafeImage source={heroImage} resizeMode="contain" style={styles.accessHero}
          accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
      ) : null}
      {destructiveAppearance ? (
        <View style={styles.destructiveHeader}>
          {icon ? (
            <MaterialCommunityIcons name={icon.name} size={28} color={icon.color ?? colors.danger} accessible={false} />
          ) : null}
          {titleNode}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('close')}
            hitSlop={6}
            style={styles.destructiveClose}
            onPress={onDismiss}
          >
            <MaterialCommunityIcons name="close" size={21} color={colors.textSecondary} accessible={false} />
          </Pressable>
        </View>
      ) : checklist && icon ? (
        <View style={styles.checklistHeader}>
          <MaterialCommunityIcons name={icon.name} size={40} color={icon.color ?? colors.primaryText} accessible={false} />
          {titleNode}
        </View>
      ) : titleNode}
      {message ? (
        <Text
          style={[
            styles.message,
            messageAlign === 'left' && styles.messageLeft,
            headerImage && styles.messageWithHeader,
            actionList && styles.actionMessage,
            accessAppearance && styles.accessMessage,
            destructiveAppearance && styles.destructiveMessage,
            checklist && styles.checklistMessage,
          ]}
        >
          {message}
        </Text>
      ) : null}
      {children}
    </View>
  );

  const handlePress = (btn: AlertButton) => {
    if (btn.disabled) return;
    if (queued) {
      if (closingRef.current) return;
      closingRef.current = true;
      afterDismissRef.current = btn.onPress;
    }
    onDismiss();
    if (!queued) btn.onPress?.();
  };

  const handleModalDismiss = () => {
    closingRef.current = false;
    const action = afterDismissRef.current;
    afterDismissRef.current = undefined;
    return action?.();
  };

  const buttonList = (
    <View style={[
      styles.buttonRow,
      verticalButtons && { flexDirection: 'column' },
      headerImage && styles.buttonRowWithHeader,
      actionList && styles.actionList,
      accessAppearance && styles.accessButtonRow,
    ]}>
      {resolvedButtons.map((btn, i) => {
        const isCancel = btn.style === 'cancel';
        const isDestructive = btn.variant === 'destructive' || (!btn.variant && btn.style === 'destructive');
        const tint = btn.disabled ? colors.textSecondary : destructiveAppearance && isDestructive ? '#ffffff' : actionList
          ? isDestructive ? colors.danger : isCancel ? colors.textSecondary : colors.primaryText
          : btn.variant === 'primary' ? primaryButtonColors?.foreground ?? '#ffffff'
          : btn.variant === 'outline' ? checklist ? colors.primaryText : '#466d82'
          : isDestructive ? iconColors.danger
          : isCancel ? colors.textSecondary : colors.primary;
        return (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={btn.text}
            accessibilityHint={btn.accessibilityHint}
            accessibilityState={{ disabled: !!btn.disabled }}
            disabled={btn.disabled}
            style={({ pressed }) => [
              styles.button,
              verticalButtons ? { width: '100%', minHeight: 48, justifyContent: 'center' } : { flex: 1 },
              btn.variant === 'primary' && styles.buttonTealPrimary,
              btn.variant === 'primary' && primaryButtonColors && { backgroundColor: primaryButtonColors.background },
              btn.variant === 'outline' && styles.buttonOutlineSecondary,
              btn.variant === 'text' && styles.buttonTextOnly,
              !btn.variant && isCancel && styles.buttonCancel,
              isDestructive && styles.buttonDestructive,
              !btn.variant && !isCancel && !isDestructive && styles.buttonDefault,
              actionList && styles.actionButton,
              accessAppearance && styles.accessButton,
              accessAppearance && isCancel && styles.accessCancel,
              checklist && styles.checklistButton,
              checklist && btn.variant === 'outline' && styles.checklistOutline,
              destructiveAppearance && styles.destructiveAction,
              destructiveAppearance && isCancel && styles.destructiveCancel,
              destructiveAppearance && isDestructive && styles.destructiveConfirm,
              btn.disabled && { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
              pressed && !btn.disabled && { opacity: 0.8 },
            ]}
            onPress={() => handlePress(btn)}
          >
            {accessAppearance && btn.variant === 'primary' ? primaryButtonBackground : null}
            {destructiveAppearance && btn.icon ? (
              <MaterialCommunityIcons name={btn.icon} size={20} color={tint} accessible={false} />
            ) : scrollActions && btn.icon ? (
              <View style={styles.actionIcon} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <MaterialCommunityIcons name={btn.icon} size={25} color={tint} />
              </View>
            ) : null}
            <Text style={[
              styles.buttonText,
              btn.variant === 'primary' && styles.buttonTextTealPrimary,
              btn.variant === 'primary' && primaryButtonColors && { color: primaryButtonColors.foreground },
              btn.variant === 'outline' && styles.buttonTextOutlineSecondary,
              btn.variant === 'text' && styles.buttonTextOnlyText,
              !btn.variant && isCancel && styles.buttonTextCancel,
              isDestructive && styles.buttonTextDestructive,
              actionList && styles.actionButtonText,
              actionList && { color: tint },
              accessAppearance && styles.accessButtonText,
              checklist && styles.checklistButtonText,
              checklist && btn.variant === 'outline' && styles.checklistOutlineText,
              checklist && btn.variant === 'text' && styles.checklistCancelText,
              destructiveAppearance && styles.destructiveButtonText,
              destructiveAppearance && { color: isDestructive ? tint : colors.textPrimary },
              btn.disabled && { color: colors.textSecondary },
            ]}>
              {!scrollActions && !destructiveAppearance && btn.icon ? (
                <><MaterialCommunityIcons name={btn.icon} size={18} color={tint} />{'  '}</>
              ) : null}
              {btn.text}
            </Text>
            {actionList && !isCancel && !btn.disabled ? (
              <MaterialCommunityIcons name="chevron-right" size={23} color={tint} />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <ModalComponent visible={visible && (!checkinBlocked || allowDuringCheckin)} transparent animationType="fade" onRequestClose={onDismiss} onShow={onShow} onDismiss={handleModalDismiss}>
      <Pressable style={[styles.overlay, boundedContent && {
        paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.xl,
      }, checklist && styles.checklistOverlay, destructiveAppearance && styles.destructiveOverlay,
      backdrop != null && styles.transparentOverlay]} accessible={destructiveAppearance ? false : undefined} onPress={onDismiss}>
        {backdrop != null ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {backdrop}
            <View style={[StyleSheet.absoluteFill, destructiveAppearance ? styles.destructiveScrim : styles.scrim]} />
          </View>
        ) : null}
        <Pressable
          accessibilityViewIsModal
          style={[
            styles.card,
            boundedContent && { maxHeight: '85%' },
            headerImage && styles.cardWithHeader,
            actionList && styles.actionCard,
            accessAppearance && styles.accessCard,
            checklist && styles.checklistCard,
            destructiveAppearance && styles.destructiveCard,
          ]}
          onPress={(e) => e.stopPropagation()}
        >
          {accessAppearance ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={styles.accessWashLeft} />
              <View style={styles.accessWashRight} />
            </View>
          ) : null}
          {actionList ? <View style={styles.actionHandle} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : null}
          {headerImage ? (
            <View style={styles.headerImageWrap}>
              <SafeImage source={headerImage} style={styles.headerImage} resizeMode="cover" />
              {showCloseButton ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('close')}
                  hitSlop={12}
                  style={styles.closeButton}
                  onPress={onDismiss}
                >
                  <MaterialCommunityIcons name="close" size={22} color="#5d7280" />
                </Pressable>
              ) : null}
            </View>
          ) : showCloseButton ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('close')}
              hitSlop={12}
              style={styles.closeButtonAbsolute}
              onPress={onDismiss}
            >
              <MaterialCommunityIcons name="close" size={22} color="#5d7280" />
            </Pressable>
          ) : null}

          {icon && !destructiveAppearance && !checklist && !headerImage && !(accessAppearance && heroImage) ? (
            <View style={icon.background === 'none' ? styles.iconStandalone : styles.iconWrap}>
              <MaterialCommunityIcons name={icon.name} size={30} color={icon.color ?? colors.primary} />
            </View>
          ) : null}
          {boundedContent ? (
            <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
              {content}
              {scrollActions ? buttonList : null}
            </ScrollView>
          ) : content}
          {!scrollActions ? buttonList : null}
        </Pressable>
      </Pressable>
    </ModalComponent>
  );
}

/** Helper hook to manage alert modal state */
export function useAppAlert() {
  const [state, setState] = useState({
    visible: false,
    title: '',
    message: '',
    buttons: [] as AlertButton[],
    icon: undefined as AlertIcon | undefined,
    layout: 'alert' as AlertLayout,
    appearance: 'default' as AlertAppearance,
    heroImage: undefined as AlertOptions['heroImage'],
    primaryButtonBackground: undefined as React.ReactNode,
  });

  const showAlert = (title: string, message?: string, buttons?: AlertButton[], icon?: AlertIcon, options?: AlertOptions) => {
    setState({ visible: true, title, message: message ?? '', buttons: buttons ?? [], icon,
      layout: options?.layout ?? 'alert', appearance: options?.appearance ?? 'default',
      heroImage: options?.heroImage, primaryButtonBackground: options?.primaryButtonBackground });
  };

  const dismissAlert = () => setState(prev => ({ ...prev, visible: false }));

  return { alertState: state, showAlert, dismissAlert };
}

function createStyles(typography: ReturnType<typeof useScaledTypography>, isDark: boolean) {
  return StyleSheet.create({
    overlay: {
      flex: 1,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.xl,
    },
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.xl,
      width: '100%',
      maxWidth: 340,
    },
    accessCard: { maxWidth: 420, borderRadius: radius.xxl + spacing.sm, overflow: 'hidden', padding: spacing.xl, borderColor: colors.primaryLight },
    accessWashLeft: { position: 'absolute', top: -160, left: -140, width: 260, height: 280, borderRadius: radius.full, backgroundColor: colors.primaryLight, opacity: 0.5 },
    accessWashRight: { position: 'absolute', top: -140, right: -170, width: 260, height: 280, borderRadius: radius.full, backgroundColor: colors.primaryLight, opacity: 0.5 },
    accessHero: { width: 180, height: 136, alignSelf: 'center', marginBottom: spacing.lg },
    accessTitle: { fontSize: typography.size.lg, fontWeight: '700', lineHeight: 32, marginBottom: spacing.lg },
    accessMessage: { fontSize: typography.size.sm + 2, lineHeight: 26, marginBottom: spacing.xl },
    accessButtonRow: { gap: spacing.sm, marginTop: spacing.sm },
    accessButton: { minHeight: 56, minWidth: 0, paddingHorizontal: spacing.sm, borderRadius: radius.xl, overflow: 'hidden' },
    accessCancel: { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
    accessButtonText: { fontSize: typography.size.sm + 1, lineHeight: 24, fontWeight: '700', zIndex: 1 },
    destructiveOverlay: {
      paddingHorizontal: spacing.lg,
      backgroundColor: isDark ? colors.overlay : 'rgba(40, 73, 79, 0.36)',
    },
    transparentOverlay: { backgroundColor: 'transparent' },
    scrim: { backgroundColor: colors.overlay },
    destructiveScrim: { backgroundColor: isDark ? 'rgba(0, 0, 0, 0.4)' : 'rgba(40, 73, 79, 0.32)' },
    destructiveCard: {
      maxWidth: 380,
      borderRadius: radius.xl,
      borderWidth: 0,
      padding: spacing.xl,
      shadowColor: '#182e33',
      shadowOpacity: 0.2,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 8 },
      elevation: 8,
    },
    destructiveHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    destructiveTitle: { flex: 1, textAlign: 'left', fontSize: 20, marginBottom: 0 },
    destructiveClose: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
    destructiveMessage: {
      textAlign: 'left',
      fontSize: 16,
      marginTop: spacing.sm,
      marginBottom: spacing.md,
    },
    destructiveAction: { borderRadius: radius.md, paddingHorizontal: spacing.sm, flexDirection: 'row', gap: spacing.sm },
    destructiveCancel: { backgroundColor: colors.surface, borderColor: isDark ? colors.border : '#d4d9de' },
    destructiveConfirm: { backgroundColor: destructiveFill, borderColor: destructiveFill, flex: 1.08 },
    destructiveButtonText: { fontSize: 16, fontWeight: '700' },
    actionCard: {
      maxWidth: 380,
      borderRadius: radius.xxl,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xl,
    },
    actionHandle: {
      alignSelf: 'center',
      width: 48,
      height: 4,
      borderRadius: radius.full,
      backgroundColor: colors.textSecondary + '45',
      marginBottom: spacing.xl,
    },
    actionTitle: {
      fontSize: typography.size.md + 2,
      fontWeight: '700',
      lineHeight: 28,
    },
    actionMessage: {
      lineHeight: 22,
      marginBottom: spacing.lg,
    },
    actionList: {
      gap: spacing.md,
      marginTop: spacing.xs,
    },
    actionButton: {
      flexDirection: 'row',
      gap: spacing.md,
      minHeight: 56,
      borderRadius: radius.lg,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.lg,
    },
    actionIcon: {
      width: 28,
      flexShrink: 0,
      alignItems: 'center',
      justifyContent: 'center',
    },
    actionButtonText: {
      flex: 1,
      minWidth: 0,
      textAlign: 'left',
      fontSize: typography.size.sm + 1,
      fontWeight: '700',
      lineHeight: 24,
    },
    checklistOverlay: { paddingHorizontal: 10 },
    checklistCard: { maxWidth: 400, borderRadius: 24, padding: spacing.lg },
    checklistHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.md },
    checklistTitle: { flex: 1, minWidth: 0, textAlign: 'left', fontSize: typography.size.md + 2, marginBottom: 0 },
    checklistMessage: { textAlign: 'left', fontSize: typography.size.sm - 1, marginBottom: spacing.md },
    checklistButton: { flexDirection: 'row', gap: spacing.sm, borderRadius: 12 },
    checklistButtonText: { fontWeight: '700', fontSize: typography.size.sm + 1 },
    checklistOutline: { borderWidth: 1, borderColor: colors.primaryText, backgroundColor: colors.surface },
    checklistOutlineText: { color: colors.textPrimary },
    checklistCancelText: { color: colors.textSecondary },
    title: {
      fontSize: typography.size.md,
      fontWeight: '700',
      color: colors.textPrimary,
      textAlign: 'center',
      marginBottom: spacing.sm,
    },
    iconWrap: {
      alignItems: 'center',
      alignSelf: 'center',
      borderRadius: 32,
      height: 64,
      justifyContent: 'center',
      marginBottom: spacing.md,
      width: 64,
    },
    iconStandalone: {
      alignItems: 'center',
      alignSelf: 'center',
      height: 48,
      justifyContent: 'center',
      marginBottom: spacing.md,
      width: 48,
    },
    message: {
      fontSize: typography.size.sm,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 20,
      marginBottom: spacing.lg,
    },
    buttonRow: {
      flexDirection: 'row',
      gap: spacing.sm,
      marginTop: spacing.sm,
    },
    button: {
      minHeight: 48,
      paddingVertical: spacing.md,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonDefault: {
      backgroundColor: colors.primaryLight,
      borderWidth: 1,
      borderColor: colors.primary + '25',
    },
    buttonCancel: {
      backgroundColor: colors.surfaceMuted,
      borderWidth: 1,
      borderColor: colors.border,
    },
    buttonDestructive: {
      backgroundColor: colors.danger + (isDark ? '20' : '12'),
      borderWidth: 1,
      borderColor: colors.danger + '35',
    },
    buttonText: {
      fontSize: typography.size.sm,
      fontWeight: '600',
      color: colors.primary,
      textAlign: 'center',
      flexShrink: 1,
    },
    buttonTextCancel: {
      color: colors.textSecondary,
    },
    buttonTextDestructive: {
      color: iconColors.danger,
    },
    cardWithHeader: {
      padding: 0,
      maxWidth: 360,
      borderRadius: 24,
      overflow: 'hidden',
    },
    headerImageWrap: {
      width: '100%',
      height: 105,
      position: 'relative',
      backgroundColor: '#f1f8fa',
    },
    headerImage: {
      width: '100%',
      height: '100%',
    },
    closeButton: {
      position: 'absolute',
      top: 10,
      right: 12,
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 10,
    },
    closeButtonAbsolute: {
      position: 'absolute',
      top: spacing.md,
      right: spacing.md,
      zIndex: 10,
    },
    contentWithHeader: {
      paddingHorizontal: spacing.xl,
      paddingTop: spacing.xs,
    },
    buttonRowWithHeader: {
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.lg,
      marginTop: spacing.xs,
    },
    titleLeft: {
      textAlign: 'left',
    },
    messageLeft: {
      textAlign: 'left',
    },
    titleWithHeader: {
      fontSize: 22,
      fontWeight: '700',
      color: '#132c4a',
      marginBottom: spacing.xs,
    },
    messageWithHeader: {
      fontSize: 14,
      lineHeight: 21,
      color: '#5a6e8c',
      marginBottom: spacing.md,
    },
    buttonTealPrimary: {
      backgroundColor: '#209f97',
      borderWidth: 0,
      borderRadius: 16,
      minHeight: 50,
    },
    buttonOutlineSecondary: {
      backgroundColor: '#ffffff',
      borderWidth: 1.5,
      borderColor: '#c1cee4',
      borderRadius: 16,
      minHeight: 50,
    },
    buttonTextOnly: {
      backgroundColor: 'transparent',
      borderWidth: 0,
      minHeight: 48,
    },
    buttonTextTealPrimary: {
      color: '#ffffff',
      fontWeight: '700',
      fontSize: 16,
    },
    buttonTextOutlineSecondary: {
      color: '#2e4d86',
      fontWeight: '600',
      fontSize: 15,
    },
    buttonTextOnlyText: {
      color: '#2e4d86',
      fontWeight: '600',
      fontSize: 16,
    },
  });
}
