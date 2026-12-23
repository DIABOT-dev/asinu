import { FeatureLoadingScreen, useFeatureLoading } from "@/components/state/FeatureLoadingScreen";
import { formatDisplayDateTime } from '@/lib/display-date';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LoadingIndicator } from '@/components/LoadingIndicator';
import {
  Image,
  type LayoutChangeEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { AppModal as Modal } from '../../src/components/AppModal';
import Svg, { Circle, Defs, G, Path, Rect, Stop, LinearGradient as SvgGradient } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useGuardedRouter as useRouter } from '@/hooks/useGuardedRouter';
import { RippleRefreshScrollView } from '../../src/components/RippleRefresh';
import { ScaledText } from '../../src/components/ScaledText';
import { ScaledTextInput as TextInput } from '../../src/components/ScaledTextInput';
import { Screen } from '../../src/components/Screen';
import { ScreenBackButton } from '../../src/components/ScreenHeaderButton';
import { useScaledTypography } from '../../src/hooks/useScaledTypography';
import { useThemeColors } from '../../src/hooks/useThemeColors';
import { apiClient } from '../../src/lib/apiClient';
import { showToast } from '../../src/stores/toast.store';
import { colors, spacing } from '../../src/styles';

// ---- types ----
type QRData = { order_code: string; qr_url: string; amount: number; description: string; expires_at: string };
type Payment = {
  id: number;
  order_code: string;
  amount: string;
  status: 'pending' | 'completed' | 'failed';
  qr_url: string;
  description: string;
  expires_at: string;
  created_at: string;
  completed_at: string | null;
};
type BalanceRes = { ok: boolean; balance: string };
type QRRes = { ok: boolean; order_code: string; qr_url: string; amount: number; description: string; expires_at: string };
type HistoryRes = { ok: boolean; payments: Payment[]; total: number };
type PaymentDisplayStatus = Payment['status'] | 'expired';

const HISTORY_PREVIEW_COUNT = 3;
const HISTORY_PAGE_SIZE = 50;
const QR_VALIDITY_MS = 5 * 60 * 1000;

function formatVND(val: number | string, language = 'vi'): string {
  const n = typeof val === 'string' ? parseFloat(val) : val;
  if (isNaN(n)) return '0';
  return n.toLocaleString(language === 'en' ? 'en-US' : 'vi-VN');
}
function formatStatus(status: PaymentDisplayStatus, t: (k: string) => string): string {
  if (status === 'completed') return t('completed');
  if (status === 'failed') return t('failed');
  if (status === 'expired') return t('expired');
  return t('pending');
}
function statusColor(status: PaymentDisplayStatus): string {
  if (status === 'completed') return colors.success;
  if (status === 'failed' || status === 'expired') return colors.danger;
  return colors.warning;
}
function statusIcon(status: PaymentDisplayStatus): string {
  if (status === 'completed') return 'checkmark-circle';
  if (status === 'failed') return 'close-circle';
  if (status === 'expired') return 'time-outline';
  return 'time';
}

function parseTimestamp(value: string): number | null {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function getEffectiveQrExpiry(expiresAt: string, createdAt: string | number): number {
  const backendExpiry = parseTimestamp(expiresAt);
  const createdTimestamp = typeof createdAt === 'number' ? createdAt : parseTimestamp(createdAt);
  const fiveMinuteExpiry = createdTimestamp === null ? null : createdTimestamp + QR_VALIDITY_MS;

  if (backendExpiry === null) return fiveMinuteExpiry ?? 0;
  if (fiveMinuteExpiry === null) return backendExpiry;
  return Math.min(backendExpiry, fiveMinuteExpiry);
}

function getPaymentDisplayStatus(payment: Payment, nowMs: number): PaymentDisplayStatus {
  if (
    payment.status === 'pending'
    && nowMs >= getEffectiveQrExpiry(payment.expires_at, payment.created_at)
  ) {
    return 'expired';
  }
  return payment.status;
}

// ── Exact SVG Icons for 4 Quick Amount Cards ─────────────
function Icon50K() {
  return (
    <Svg width="36" height="26" viewBox="0 0 36 26" fill="none">
      <Rect x="2" y="5" width="2.5" height="4" rx="1" fill="#059669" />
      <Rect x="2" y="11" width="2.5" height="4" rx="1" fill="#059669" />
      <Rect x="2" y="17" width="2.5" height="4" rx="1" fill="#059669" />
      <Rect x="8" y="3" width="25" height="20" rx="4" stroke="#059669" strokeWidth="2" fill="none" />
      <Circle cx="20.5" cy="13" r="4.5" stroke="#059669" strokeWidth="2" fill="none" />
    </Svg>
  );
}

function Icon100K() {
  return (
    <Svg width="36" height="26" viewBox="0 0 36 26" fill="none">
      <Rect x="2" y="5" width="2.5" height="4" rx="1" fill="#0284C7" />
      <Rect x="2" y="11" width="2.5" height="4" rx="1" fill="#0284C7" />
      <Rect x="2" y="17" width="2.5" height="4" rx="1" fill="#0284C7" />
      <Rect x="8" y="3" width="25" height="20" rx="4" stroke="#0284C7" strokeWidth="2" fill="none" />
      <Circle cx="20.5" cy="13" r="4.5" stroke="#0284C7" strokeWidth="2" fill="none" />
    </Svg>
  );
}

function Icon200K() {
  return (
    <Svg width="36" height="26" viewBox="0 0 36 26" fill="none">
      <Rect x="2" y="8" width="2.5" height="4" rx="1" fill="#8B5CF6" />
      <Rect x="2" y="14" width="2.5" height="4" rx="1" fill="#8B5CF6" />
      <Rect x="8" y="3" width="25" height="20" rx="4" stroke="#8B5CF6" strokeWidth="2" fill="none" />
      <Rect x="13" y="8" width="8" height="10" rx="2" stroke="#8B5CF6" strokeWidth="1.5" fill="none" />
      <Circle cx="26" cy="13" r="2.5" fill="#8B5CF6" />
    </Svg>
  );
}

function Icon500K() {
  return (
    <Svg width="32" height="26" viewBox="0 0 32 26" fill="none">
      <Path
        d="M16 2 L28 9 L16 24 L4 9 Z"
        stroke="#F97316"
        strokeWidth="2"
        strokeLinejoin="round"
        fill="none"
      />
      <Path
        d="M4 9 L28 9 M11 9 L16 24 M21 9 L16 24 M16 2 L11 9 M16 2 L21 9"
        stroke="#F97316"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// ── Static Wallet SVG Graphic for Header Card ───────────
function WalletCardGraphic() {
  return (
    <View style={{ width: 120, height: 100, position: 'absolute', right: 8, top: 10 }}>
      <Svg width="120" height="100" viewBox="0 0 130 110" fill="none">
        {/* Wave lines background */}
        <Path d="M10 30 Q 60 8, 125 40 T 140 95" stroke="#A7F3D0" strokeWidth="2.5" opacity="0.65" fill="none" />
        <Path d="M30 12 Q 80 30, 130 20" stroke="#6EE7B7" strokeWidth="2" opacity="0.45" fill="none" />
        <Path d="M0 50 Q 50 40, 115 75" stroke="#34D399" strokeWidth="1.5" opacity="0.35" fill="none" />

        {/* 3D Wallet Body */}
        <G transform="translate(22, 20) rotate(-5)">
          {/* Soft Shadow */}
          <Rect x="6" y="26" width="80" height="54" rx="16" fill="#047857" opacity="0.12" />

          {/* Cards preview in back slot */}
          <Rect x="15" y="8" width="62" height="34" rx="8" fill="#6EE7B7" opacity="0.9" />
          <Rect x="20" y="4" width="52" height="28" rx="7" fill="#A7F3D0" />

          {/* Main Wallet Base */}
          <Rect x="4" y="18" width="82" height="56" rx="16" fill="url(#walletGrad)" />

          {/* Wallet Flap */}
          <Path d="M4 30 C 4 30, 26 40, 47 40 C 68 40, 82 30, 82 30 L 82 60 C 82 67.1766, 76.1766 73, 69 73 L 17 73 C 9.82335 73, 4 67.1766, 4 60 Z" fill="url(#flapGrad)" />

          {/* Snap Button */}
          <Circle cx="68" cy="51" r="6.5" fill="#E6F7F0" />
          <Circle cx="68" cy="51" r="3.8" fill="#059669" />
        </G>

        <Defs>
          <SvgGradient id="walletGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#B4F4D6" />
            <Stop offset="50%" stopColor="#6EE7B7" />
            <Stop offset="100%" stopColor="#34D399" />
          </SvgGradient>
          <SvgGradient id="flapGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#D1FAE5" />
            <Stop offset="100%" stopColor="#A7F3D0" />
          </SvgGradient>
        </Defs>
      </Svg>
    </View>
  );
}

// ── Static Wallet SVG Graphic for Empty History ──────────
function EmptyHistoryGraphic() {
  return (
    <View style={{ width: 150, height: 115, alignItems: 'center', justifyContent: 'center', marginVertical: 10 }}>
      <Svg width="150" height="115" viewBox="0 0 150 115" fill="none">
        {/* Glow circle background */}
        <Circle cx="75" cy="62" r="42" fill="#E6F7F0" />

        {/* Plant leaf sprouts left */}
        <Path d="M40 50 C 32 42, 26 44, 29 54 C 32 64, 42 62, 40 50 Z" fill="#6EE7B7" />
        <Path d="M46 58 C 36 58, 34 68, 42 72 C 50 76, 52 64, 46 58 Z" fill="#34D399" />

        {/* Flying money note right */}
        <G transform="translate(96, 38) rotate(18)">
          <Rect x="0" y="0" width="24" height="13" rx="3" fill="#A7F3D0" opacity="0.9" />
          <Circle cx="12" cy="6.5" r="3" fill="#34D399" />
          <Path d="M-4 3 Q -1 1, 0 5" stroke="#6EE7B7" strokeWidth="1.5" fill="none" />
        </G>
        <G transform="translate(104, 58) rotate(-10)">
          <Rect x="0" y="0" width="18" height="10" rx="2" fill="#6EE7B7" opacity="0.75" />
        </G>

        {/* Mint Wallet Center */}
        <G transform="translate(48, 44)">
          {/* Shadow */}
          <Rect x="4" y="20" width="60" height="40" rx="12" fill="#047857" opacity="0.1" />

          {/* Wallet Base */}
          <Rect x="0" y="8" width="60" height="40" rx="12" fill="url(#emptyGrad)" />

          {/* Wallet Flap */}
          <Path d="M0 17 C 0 17, 18 24, 32 24 C 46 24, 60 17, 60 17 L 60 40 C 60 44.4183, 56.4183 48, 52 48 L 8 48 C 3.58172 48, 0 44.4183, 0 40 Z" fill="#A7F3D0" />

          {/* Button */}
          <Circle cx="47" cy="33" r="5" fill="#E6F7F0" />
          <Circle cx="47" cy="33" r="2.8" fill="#059669" />
        </G>

        <Defs>
          <SvgGradient id="emptyGrad" x1="0%" y1="0%" x2="100%" y2="100%">
            <Stop offset="0%" stopColor="#A7F3D0" />
            <Stop offset="100%" stopColor="#34D399" />
          </SvgGradient>
        </Defs>
      </Svg>
    </View>
  );
}

export default function WalletScreen() {
  const { assistant_amount } = useLocalSearchParams<{ assistant_amount?: string }>();
  const { t, i18n } = useTranslation('wallet');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scaledTypography = useScaledTypography();
  const { isDark } = useThemeColors();
  const styles = useMemo(() => createStyles(scaledTypography, insets.top), [scaledTypography, insets.top, isDark]);

  const mountedRef = useRef(true);
  const [balance, setBalance] = useState<string | null>(null);
  const [amount, setAmount] = useState('50000');
  useEffect(() => {
    if (typeof assistant_amount === 'string' && /^\d+$/.test(assistant_amount) && Number(assistant_amount) >= 10000 && Number(assistant_amount) <= 10000000) {
      setAmount(assistant_amount);
    }
  }, [assistant_amount]);
  const [qr, setQr] = useState<QRData | null>(null);
  const [initialRequestsPending, setInitialRequestsPending] = useState(true);
  const showLoading = useFeatureLoading(initialRequestsPending);
  const [creatingQR, setCreatingQR] = useState(false);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyExpanded, setHistoryExpanded] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState(0);
  const [pollStatus, setPollStatus] = useState<'idle' | 'polling' | 'success'>('idle');
  const [historyNowMs, setHistoryNowMs] = useState(() => Date.now());
  const [selectedPayment, setSelectedPayment] = useState<Payment | null>(null);
  const hasPendingPayments = payments.some((payment) => payment.status === 'pending');

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const modalPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const handledOrderCodesRef = useRef(new Set<string>());
  const scrollViewRef = useRef<ScrollView>(null);
  const qrSectionOffsetRef = useRef<number | null>(null);
  const revealQrWhenReadyRef = useRef(false);
  const creatingQrRef = useRef(false);
  const qrRequestRef = useRef<{ amount: number; key: string } | null>(null);

  const clearTimers = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    if (pollRef.current) clearInterval(pollRef.current);
    if (modalPollRef.current) clearInterval(modalPollRef.current);
  }, []);

  const scrollToQrSection = useCallback(() => {
    const offset = qrSectionOffsetRef.current;
    if (offset === null) {
      revealQrWhenReadyRef.current = true;
      return;
    }
    revealQrWhenReadyRef.current = false;
    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollTo({ y: Math.max(0, offset - spacing.md), animated: true });
    });
  }, []);

  const handleQrSectionLayout = useCallback((event: LayoutChangeEvent) => {
    qrSectionOffsetRef.current = event.nativeEvent.layout.y;
    if (revealQrWhenReadyRef.current) scrollToQrSection();
  }, [scrollToQrSection]);

  const fetchBalance = useCallback(async () => {
    try {
      const res = await apiClient<BalanceRes>('/api/payments/balance');
      if (res.ok) setBalance(res.balance);
    } catch {}
  }, []);

  const fetchHistory = useCallback(async (loadAll = false) => {
    setLoadingHistory(true);
    try {
      const first = await apiClient<HistoryRes>(
        `/api/payments/history?limit=${loadAll ? HISTORY_PAGE_SIZE : 10}`,
      );
      if (!first.ok) return false;

      const allPayments = [...first.payments];
      if (loadAll) {
        for (let page = 2; allPayments.length < first.total; page += 1) {
          const next = await apiClient<HistoryRes>(
            `/api/payments/history?page=${page}&limit=${HISTORY_PAGE_SIZE}`,
          );
          if (!next.ok || next.payments.length === 0) break;
          allPayments.push(...next.payments);
        }
      }

      if (mountedRef.current) {
        setPayments(allPayments);
        setHistoryTotal(first.total);
      }
      return true;
    } catch {
      return false;
    } finally {
      if (mountedRef.current) setLoadingHistory(false);
    }
  }, []);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([fetchBalance(), fetchHistory(historyExpanded)]);
    setRefreshing(false);
  }, [fetchBalance, fetchHistory, historyExpanded]);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    void Promise.allSettled([fetchBalance(), fetchHistory()]).then(() => {
      if (active) setInitialRequestsPending(false);
    });
    return () => {
      active = false;
      clearTimers();
      mountedRef.current = false;
    };
  }, [clearTimers, fetchBalance, fetchHistory]);

  useEffect(() => {
    if (!hasPendingPayments) return undefined;
    setHistoryNowMs(Date.now());
    const historyClock = setInterval(() => setHistoryNowMs(Date.now()), 1000);
    return () => clearInterval(historyClock);
  }, [hasPendingPayments]);

  const startCountdown = useCallback((expiresAt: string) => {
    if (timerRef.current) clearInterval(timerRef.current);
    const tick = () => {
      const remaining = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
      setCountdown(remaining);
      if (remaining <= 0) {
        if (timerRef.current) clearInterval(timerRef.current);
        if (pollRef.current) clearInterval(pollRef.current);
      }
      return remaining;
    };
    if (tick() > 0) timerRef.current = setInterval(tick, 1000);
  }, []);

  const startPolling = useCallback((orderCode: string) => {
    if (pollRef.current) clearInterval(pollRef.current);
    setPollStatus('polling');
    pollRef.current = setInterval(async () => {
      if (!mountedRef.current) { if (pollRef.current) clearInterval(pollRef.current); return; }
      try {
        const res = await apiClient<HistoryRes>('/api/payments/history?limit=10');
        if (!mountedRef.current) return;
        if (res.ok) {
          setPayments(res.payments);
          const found = res.payments.find((p) => p.order_code === orderCode);
          if (found?.status === 'completed') {
            if (handledOrderCodesRef.current.has(orderCode)) return;
            handledOrderCodesRef.current.add(orderCode);
            setPollStatus('success');
            if (pollRef.current) clearInterval(pollRef.current);
            fetchBalance();
            showToast(t('paymentSuccess'), 'success');
          }
        }
      } catch {}
    }, 5000);
  }, [fetchBalance, t]);

  const startModalPolling = useCallback((orderCode: string) => {
    if (modalPollRef.current) clearInterval(modalPollRef.current);

    const poll = async () => {
      try {
        const res = await apiClient<HistoryRes>(`/api/payments/history?limit=${HISTORY_PAGE_SIZE}`);
        if (!mountedRef.current || !res.ok) return;
        setPayments(res.payments);
        setHistoryTotal(res.total);

        const found = res.payments.find((payment) => payment.order_code === orderCode);
        if (found) {
          setSelectedPayment((current) => (
            current?.order_code === orderCode ? found : current
          ));
        }
        if (found?.status === 'completed') {
          if (!handledOrderCodesRef.current.has(orderCode)) {
            handledOrderCodesRef.current.add(orderCode);
            fetchBalance();
            showToast(t('paymentSuccess'), 'success');
          }
          if (modalPollRef.current) clearInterval(modalPollRef.current);
        } else if (found?.status === 'failed') {
          if (modalPollRef.current) clearInterval(modalPollRef.current);
        }
      } catch {}
    };

    modalPollRef.current = setInterval(poll, 5000);
    poll().catch(() => {});
  }, [fetchBalance, t]);

  const handleOpenPendingPayment = useCallback((payment: Payment) => {
    const now = Date.now();
    if (getPaymentDisplayStatus(payment, now) !== 'pending') return;
    setHistoryNowMs(now);
    setSelectedPayment(payment);
    // The main QR already updates this payment and the modal reads the same history.
    if (modalPollRef.current) clearInterval(modalPollRef.current);
    if (qr?.order_code !== payment.order_code || pollStatus !== 'polling') {
      startModalPolling(payment.order_code);
    }
  }, [qr?.order_code, pollStatus, startModalPolling]);

  const handleCloseQrModal = useCallback(() => {
    setSelectedPayment(null);
    if (modalPollRef.current) clearInterval(modalPollRef.current);
  }, []);

  const handleToggleHistory = useCallback(async () => {
    if (historyExpanded) {
      setHistoryExpanded(false);
      return;
    }
    if (payments.length < historyTotal) {
      const loaded = await fetchHistory(true);
      if (!loaded) {
        showToast(t('loadError'), 'error');
        return;
      }
    }
    setHistoryExpanded(true);
  }, [fetchHistory, historyExpanded, historyTotal, payments.length, t]);

  const handleGenerateQR = useCallback(async () => {
    if (creatingQrRef.current) return;
    const num = parseInt(amount.replace(/[^0-9]/g, ''), 10);
    if (!num || num < 1000) { setError(t('amountMin')); return; }
    if (qrRequestRef.current?.amount !== num) qrRequestRef.current = { amount: num, key: randomUUID() };
    const request = qrRequestRef.current;
    creatingQrRef.current = true;
    setError('');
    setCreatingQR(true);
    clearTimers();
    setQr(null);
    setPollStatus('idle');
    try {
      const res = await apiClient<QRRes>('/api/payments/qr', {
        method: 'POST', body: { amount: request.amount }, headers: { 'Idempotency-Key': request.key },
      });
      if (res.ok) {
        qrRequestRef.current = null;
        const effectiveExpiry = getEffectiveQrExpiry(res.expires_at, Date.now());
        const effectiveExpiresAt = new Date(effectiveExpiry).toISOString();
        revealQrWhenReadyRef.current = true;
        setQr({ order_code: res.order_code, qr_url: res.qr_url, amount: res.amount, description: res.description, expires_at: effectiveExpiresAt });
        startCountdown(effectiveExpiresAt);
        if (effectiveExpiry > Date.now()) startPolling(res.order_code);
        showToast(t('qrCreated'), 'success');
      } else {
        setError(t('createQRError'));
      }
    } catch {
      setError(t('createQRError'));
    } finally {
      creatingQrRef.current = false;
      setCreatingQR(false);
    }
  }, [amount, t, clearTimers, startCountdown, startPolling]);

  const handleCopyTransferNote = useCallback(async () => {
    if (!qr?.description) return;

    try {
      await Clipboard.setStringAsync(qr.description);
      showToast(t('transferNoteCopied'), 'success');
    } catch {
      showToast(t('transferNoteCopyFailed'), 'error');
    }
  }, [qr?.description, t]);

  const isExpired = qr ? countdown <= 0 : false;
  const minuteStr = Math.floor(countdown / 60).toString().padStart(2, '0');
  const secondStr = (countdown % 60).toString().padStart(2, '0');
  const visiblePayments = historyExpanded ? payments : payments.slice(0, HISTORY_PREVIEW_COUNT);
  const modalPayment = selectedPayment
    ? payments.find((payment) => payment.order_code === selectedPayment.order_code) ?? selectedPayment
    : null;
  const modalStatus = modalPayment ? getPaymentDisplayStatus(modalPayment, historyNowMs) : null;
  const modalRemaining = modalPayment
    ? Math.max(0, Math.ceil((getEffectiveQrExpiry(modalPayment.expires_at, modalPayment.created_at) - historyNowMs) / 1000))
    : 0;
  const modalMinuteStr = Math.floor(modalRemaining / 60).toString().padStart(2, '0');
  const modalSecondStr = (modalRemaining % 60).toString().padStart(2, '0');

  useEffect(() => {
    if (modalStatus !== 'expired') return;
    if (modalPollRef.current) clearInterval(modalPollRef.current);
  }, [modalStatus]);

  return (
    <Screen style={styles.screenBg}>
      <RippleRefreshScrollView
        nativeScrollRef={scrollViewRef}
        refreshing={refreshing}
        onRefresh={onRefresh}
        contentContainerStyle={[styles.scroll, showLoading && { flexGrow: 1 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ══ Header ══ */}
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <ScreenBackButton
              onPress={() => router.canGoBack() ? router.back() : router.replace('/(tabs)/profile')}
            />
            <ScaledText style={styles.headerTitle}>{t('title')}</ScaledText>
            <Pressable onPress={onRefresh} hitSlop={12} style={styles.headerAction}>
              <Ionicons name="refresh" size={18} color="#047857" />
            </Pressable>
          </View>
        </View>

        {showLoading ? <FeatureLoadingScreen /> : (
        <>
        {/* Balance Card */}
        <View style={styles.balanceCardWrapper}>
          <LinearGradient
            colors={['#EFF9F5', '#E3F5ED', '#D7F1E7']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.balanceCard}
          >
            <WalletCardGraphic />

            <View style={styles.balanceCardContent}>
              <ScaledText style={styles.balanceLabel}>{t('currentBalance')}</ScaledText>
              {balance === null ? (
                <ScaledText style={styles.balanceLabel}>{t('loadError')}</ScaledText>
              ) : (
                <View style={styles.balanceRow}>
                  <ScaledText style={styles.balanceValue}>{formatVND(balance, i18n.language)}</ScaledText>
                  <ScaledText style={styles.balanceUnit}>{t('balanceUnit')}</ScaledText>
                </View>
              )}

              <View style={styles.badgePill}>
                <Ionicons name="shield-checkmark" size={13} color="#059669" />
                <ScaledText style={styles.badgeText}>{t('secureWallet')}</ScaledText>
              </View>
            </View>
          </LinearGradient>
        </View>

        {/* ══ Top-up Section ══ */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeaderLeft}>
              <MaterialCommunityIcons name="wallet-plus-outline" size={22} color="#059669" />
              <ScaledText style={styles.sectionTitle}>{t('topUp')}</ScaledText>
            </View>
            <View style={styles.securityRight}>
              <Ionicons name="shield-checkmark-outline" size={14} color="#059669" />
              <ScaledText style={styles.securityText}>{t('secureTopUp')}</ScaledText>
            </View>
          </View>

          {/* Quick Amounts Grid (2x2) */}
          <View style={styles.quickGridWrapper}>
            <View style={styles.quickGrid}>
              {/* Card 1: 50.000 đ */}
              <View style={styles.quickCardCol}>
                <Pressable
                  style={[styles.quickCard, amount === '50000' ? styles.quickCardActive : styles.quickCardInactive]}
                  onPress={() => setAmount('50000')}
                >
                  <View style={[styles.radioCircle, amount === '50000' && styles.radioCircleActive]}>
                    {amount === '50000' ? (
                      <Ionicons name="checkmark" size={12} color="#fff" />
                    ) : (
                      <View style={styles.radioInnerEmpty} />
                    )}
                  </View>
                  <View style={{ marginBottom: 6 }}><Icon50K /></View>
                  <ScaledText style={[styles.quickCardAmount, amount === '50000' && styles.quickCardAmountActive]}>
                    {formatVND(50000, i18n.language)} {t('balanceUnit')}
                  </ScaledText>
                  <ScaledText style={styles.quickCardLabel}>{t('quick50')}</ScaledText>
                </Pressable>
              </View>

              {/* Card 2: 100.000 đ */}
              <View style={styles.quickCardCol}>
                <Pressable
                  style={[styles.quickCard, amount === '100000' ? styles.quickCardActive : styles.quickCardInactive]}
                  onPress={() => setAmount('100000')}
                >
                  <View style={[styles.radioCircle, amount === '100000' && styles.radioCircleActive]}>
                    {amount === '100000' ? (
                      <Ionicons name="checkmark" size={12} color="#fff" />
                    ) : (
                      <View style={styles.radioInnerEmpty} />
                    )}
                  </View>
                  <View style={{ marginBottom: 6 }}><Icon100K /></View>
                  <ScaledText style={[styles.quickCardAmount, amount === '100000' && styles.quickCardAmountActive]}>
                    {formatVND(100000, i18n.language)} {t('balanceUnit')}
                  </ScaledText>
                  <ScaledText style={styles.quickCardLabel}>{t('quick100')}</ScaledText>
                </Pressable>
              </View>

              {/* Card 3: 200.000 đ */}
              <View style={styles.quickCardCol}>
                <Pressable
                  style={[styles.quickCard, amount === '200000' ? styles.quickCardActive : styles.quickCardInactive]}
                  onPress={() => setAmount('200000')}
                >
                  <View style={[styles.radioCircle, amount === '200000' && styles.radioCircleActive]}>
                    {amount === '200000' ? (
                      <Ionicons name="checkmark" size={12} color="#fff" />
                    ) : (
                      <View style={styles.radioInnerEmpty} />
                    )}
                  </View>
                  <View style={{ marginBottom: 6 }}><Icon200K /></View>
                  <ScaledText style={[styles.quickCardAmount, amount === '200000' && styles.quickCardAmountActive]}>
                    {formatVND(200000, i18n.language)} {t('balanceUnit')}
                  </ScaledText>
                  <ScaledText style={styles.quickCardLabel}>{t('quick200')}</ScaledText>
                </Pressable>
              </View>

              {/* Card 4: 500.000 đ */}
              <View style={styles.quickCardCol}>
                <Pressable
                  style={[styles.quickCard, amount === '500000' ? styles.quickCardActive : styles.quickCardInactive]}
                  onPress={() => setAmount('500000')}
                >
                  <View style={[styles.radioCircle, amount === '500000' && styles.radioCircleActive]}>
                    {amount === '500000' ? (
                      <Ionicons name="checkmark" size={12} color="#fff" />
                    ) : (
                      <View style={styles.radioInnerEmpty} />
                    )}
                  </View>
                  <View style={{ marginBottom: 6 }}><Icon500K /></View>
                  <ScaledText style={[styles.quickCardAmount, amount === '500000' && styles.quickCardAmountActive]}>
                    {formatVND(500000, i18n.language)} {t('balanceUnit')}
                  </ScaledText>
                  <ScaledText style={styles.quickCardLabel}>{t('quick500')}</ScaledText>
                </Pressable>
              </View>
            </View>

          </View>

          {/* Divider with text */}
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <ScaledText style={styles.dividerText}>{t('orEnterAmount')}</ScaledText>
            <View style={styles.dividerLine} />
          </View>

          {/* Custom amount input */}
          <View style={styles.inputWrap}>
            <View style={styles.inputCurrencyBadge}>
              <ScaledText style={styles.inputCurrencyText}>đ</ScaledText>
            </View>
            <TextInput
              style={[styles.input, { fontSize: 15 }]}
              placeholder={t('enterAmount')}
              placeholderTextColor="#9CA3AF"
              keyboardType="numeric"
              value={amount ? formatVND(parseInt(amount)) : ''}
              onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))}
            />
            {amount.length > 0 && (
              <Pressable onPress={() => setAmount('')} style={{ paddingRight: 12 }}>
                <Ionicons name="close-circle" size={18} color="#D1D5DB" />
              </Pressable>
            )}
          </View>

          {!!error && (
            <View style={styles.errorBox}>
              <Ionicons name="alert-circle-outline" size={15} color={colors.danger} />
              <ScaledText style={styles.errorText}>{error}</ScaledText>
            </View>
          )}

          {/* Generate QR Action Banner */}
          <Pressable
            onPress={handleGenerateQR}
            disabled={creatingQR}
          >
            <LinearGradient
              colors={['#D1FAE5', '#E6F7F0']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={styles.generateBanner}
            >
              <View style={styles.generateLeftIconWrap}>
                <MaterialCommunityIcons name="view-grid-plus-outline" size={26} color="#059669" />
              </View>
              <ScaledText style={styles.generateTitle}>{t('generateQR')}</ScaledText>
              {creatingQR ? (
                <LoadingIndicator size="small" color="#059669" />
              ) : (
                <Ionicons name="chevron-forward" size={20} color="#059669" />
              )}
            </LinearGradient>
          </Pressable>
        </View>

        {/* ══ QR Display Section ══ */}
        {qr && (
          <View style={styles.sectionCard} onLayout={handleQrSectionLayout}>
            {pollStatus === 'success' ? (
              <View style={styles.successBox}>
                <Ionicons name="checkmark-circle" size={68} color="#10B981" />
                <ScaledText style={styles.successTitle}>{t('paymentSuccess')}</ScaledText>
                <ScaledText style={styles.successSub}>+{formatVND(qr.amount, i18n.language)} {t('balanceUnit')}</ScaledText>
              </View>
            ) : (
              <>
                <View style={styles.sectionHeader}>
                  <View style={styles.sectionHeaderLeft}>
                    <Ionicons name="scan-outline" size={20} color="#059669" />
                    <ScaledText style={styles.sectionTitle}>{t('scanQR')}</ScaledText>
                  </View>
                </View>

                {isExpired ? (
                  <View style={styles.expiredBox}>
                    <Ionicons name="time-outline" size={38} color={colors.danger} />
                    <ScaledText style={styles.expiredText}>{t('expired')}</ScaledText>
                    <Pressable style={styles.refreshBtn} onPress={handleGenerateQR}>
                      <Ionicons name="refresh" size={16} color="#fff" />
                      <ScaledText style={styles.refreshBtnText}>{t('refreshQR')}</ScaledText>
                    </Pressable>
                  </View>
                ) : (
                  <>
                    {/* QR image */}
                    <View style={styles.qrWrapper}>
                      <View style={styles.qrContainer}>
                        <Image source={{ uri: qr.qr_url }} style={styles.qrImage} resizeMode="contain" />
                      </View>
                      <View style={styles.qrAmountBadge}>
                      <ScaledText style={styles.qrAmountText}>{formatVND(qr.amount, i18n.language)} {t('balanceUnit')}</ScaledText>
                      </View>
                    </View>

                    {/* Countdown */}
                    <View style={styles.countdownRow}>
                      <Ionicons name="time-outline" size={14} color={countdown < 60 ? colors.danger : '#D97706'} />
                      <ScaledText style={[styles.countdownText, countdown < 60 && { color: colors.danger }]}>
                        {t('expiresIn', { minutes: minuteStr, seconds: secondStr })}
                      </ScaledText>
                    </View>

                    {/* Transfer note */}
                    <View style={styles.noteBox}>
                      <ScaledText style={styles.noteLabel}>{t('transferNote')}</ScaledText>
                      <View style={styles.noteValueRow}>
                        <ScaledText style={styles.noteValue}>{qr.description}</ScaledText>
                        <Pressable
                          accessibilityLabel={t('copyTransferNote')}
                          accessibilityRole="button"
                          hitSlop={8}
                          onPress={() => void handleCopyTransferNote()}
                        >
                          <Ionicons name="copy-outline" size={16} color="#059669" />
                        </Pressable>
                      </View>
                    </View>

                    {/* Polling */}
                    <View style={styles.pendingRow}>
                      <LoadingIndicator color="#059669" label={t('paymentPending')} labelStyle={styles.pendingText} />
                    </View>
                  </>
                )}
              </>
            )}
          </View>
        )}

        {/* ══ Transaction History ══ */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionHeaderLeft}>
              <MaterialCommunityIcons name="file-document-outline" size={22} color="#059669" />
              <ScaledText style={styles.sectionTitle}>{t('history')}</ScaledText>
            </View>
            {historyTotal > HISTORY_PREVIEW_COUNT && (
              <Pressable
                onPress={handleToggleHistory}
                disabled={loadingHistory}
                hitSlop={8}
                accessibilityRole="button"
                style={styles.historyToggle}
              >
                {loadingHistory && !refreshing ? (
                  <LoadingIndicator size="small" color="#059669" />
                ) : (
                  <>
                    <ScaledText style={styles.seeAllText}>
                      {t(historyExpanded ? 'showLess' : 'seeAll')}
                    </ScaledText>
                    <Ionicons
                      name={historyExpanded ? 'chevron-up' : 'chevron-forward'}
                      size={15}
                      color="#059669"
                    />
                  </>
                )}
              </Pressable>
            )}
          </View>

          {loadingHistory ? (
            <View style={styles.shimmerWrap}>
              {[1, 2, 3].map((i) => (
                <View key={i} style={styles.shimmerRow}>
                  <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: '#E2E8F0' }} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <View style={{ width: '60%', height: 14, backgroundColor: '#E2E8F0', borderRadius: 4 }} />
                    <View style={{ width: '40%', height: 10, backgroundColor: '#E2E8F0', borderRadius: 4 }} />
                  </View>
                </View>
              ))}
            </View>
          ) : payments.length === 0 ? (
            <View style={styles.emptyWrap}>
              <EmptyHistoryGraphic />
              <ScaledText style={styles.emptyTitle}>{t('noHistory')}</ScaledText>
            </View>
          ) : (
            visiblePayments.map((p, idx) => {
              const displayStatus = getPaymentDisplayStatus(p, historyNowMs);
              const canOpenQr = displayStatus === 'pending';
              const displayColor = statusColor(displayStatus);
              return (
                <Pressable
                  key={p.id}
                  disabled={!canOpenQr}
                  onPress={() => handleOpenPendingPayment(p)}
                  accessibilityRole={canOpenQr ? 'button' : undefined}
                  accessibilityLabel={canOpenQr ? t('openPendingQR') : undefined}
                  style={({ pressed }) => [
                    styles.paymentRow,
                    pressed && canOpenQr && styles.paymentRowPressed,
                    idx === visiblePayments.length - 1 && { borderBottomWidth: 0 },
                  ]}
                >
                  <Ionicons name={statusIcon(displayStatus) as any} size={20} color={displayColor} />
                  <View style={styles.paymentInfo}>
                    <ScaledText style={styles.paymentAmount}>+{formatVND(p.amount, i18n.language)} {t('balanceUnit')}</ScaledText>
                    <ScaledText style={styles.paymentDate}>
                      {formatDisplayDateTime(p.created_at, i18n.language === 'en' ? 'en-US' : 'vi-VN')}
                    </ScaledText>
                    {canOpenQr && (
                      <ScaledText style={styles.pendingOpenHint}>{t('openPendingQR')}</ScaledText>
                    )}
                  </View>
                  <View style={[styles.statusBadge, { backgroundColor: displayColor + '15' }]}>
                    <View style={[styles.statusDot, { backgroundColor: displayColor }]} />
                    <ScaledText style={[styles.statusText, { color: displayColor }]}>{formatStatus(displayStatus, t)}</ScaledText>
                  </View>
                  {canOpenQr && (
                    <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                  )}
                </Pressable>
              );
            })
          )}
        </View>
        </>
        )}
      </RippleRefreshScrollView>

      <Modal
        visible={modalPayment !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={handleCloseQrModal}
      >
        <View
          style={[
            styles.modalRoot,
            { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.md },
          ]}
        >
          <Pressable
            style={styles.modalBackdrop}
            onPress={handleCloseQrModal}
            accessibilityRole="button"
            accessibilityLabel={t('closeQR')}
          />
          <View style={styles.qrModalCard}>
            <View style={styles.qrModalHeader}>
              <View style={[styles.sectionHeaderLeft, styles.qrModalTitleWrap]}>
                <Ionicons name="scan-outline" size={20} color="#059669" />
                <ScaledText style={[styles.sectionTitle, styles.qrModalTitle]}>{t('scanQR')}</ScaledText>
              </View>
              <Pressable
                style={styles.qrModalCloseIcon}
                onPress={handleCloseQrModal}
                accessibilityRole="button"
                accessibilityLabel={t('closeQR')}
                hitSlop={8}
              >
                <Ionicons name="close" size={24} color="#475569" />
              </Pressable>
            </View>

            <ScrollView
              style={styles.qrModalScroll}
              bounces={false}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.qrModalContent}
            >
              {modalPayment && modalStatus === 'completed' ? (
                <View style={styles.successBox}>
                  <Ionicons name="checkmark-circle" size={68} color={colors.success} />
                  <ScaledText style={styles.successTitle}>{t('paymentSuccess')}</ScaledText>
                  <ScaledText style={styles.successSub}>
                    +{formatVND(modalPayment.amount, i18n.language)} {t('balanceUnit')}
                  </ScaledText>
                </View>
              ) : modalPayment && (modalStatus === 'expired' || modalStatus === 'failed') ? (
                <View style={styles.expiredBox}>
                  <Ionicons
                    name={modalStatus === 'expired' ? 'time-outline' : 'close-circle-outline'}
                    size={42}
                    color={colors.danger}
                  />
                  <ScaledText style={styles.expiredText}>
                    {t(modalStatus === 'expired' ? 'expired' : 'failed')}
                  </ScaledText>
                </View>
              ) : modalPayment ? (
                <>
                  <View style={styles.qrWrapper}>
                    <View style={styles.qrContainer}>
                      <Image source={{ uri: modalPayment.qr_url }} style={styles.qrImage} resizeMode="contain" />
                    </View>
                    <View style={styles.qrAmountBadge}>
                      <ScaledText style={styles.qrAmountText}>
                        {formatVND(modalPayment.amount, i18n.language)} {t('balanceUnit')}
                      </ScaledText>
                    </View>
                  </View>

                  <View style={styles.countdownRow}>
                    <Ionicons name="time-outline" size={14} color={modalRemaining < 60 ? colors.danger : '#D97706'} />
                    <ScaledText style={[styles.countdownText, modalRemaining < 60 && { color: colors.danger }]}>
                      {t('expiresIn', { minutes: modalMinuteStr, seconds: modalSecondStr })}
                    </ScaledText>
                  </View>

                  <View style={styles.noteBox}>
                    <ScaledText style={styles.noteLabel}>{t('transferNote')}</ScaledText>
                    <ScaledText style={styles.noteValue}>{modalPayment.description}</ScaledText>
                  </View>

                  <View style={styles.pendingRow}>
                    <LoadingIndicator color="#059669" label={t('paymentPending')} labelStyle={styles.pendingText} />
                  </View>
                </>
              ) : null}
            </ScrollView>

            <Pressable
              style={styles.closeQrButton}
              onPress={handleCloseQrModal}
              accessibilityRole="button"
            >
              <ScaledText style={styles.closeQrButtonText}>{t('closeQR')}</ScaledText>
            </Pressable>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function createStyles(scaledTypography: { size: { xs: number; sm: number; md: number; lg: number; xl: number } }, topInset: number) {
  return StyleSheet.create({
    screenBg: {
      backgroundColor: '#F5FAF7',
    },
    scroll: {
      paddingBottom: spacing.xxl + 24,
    },

    // ── Header ──────────────────────────────────────────
    header: {
      paddingTop: topInset + spacing.xs,
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    headerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    headerTitle: {
      color: '#064E3B',
      fontSize: scaledTypography.size.md + 2,
      fontWeight: '700',
    },
    headerAction: {
      width: 36,
      height: 36,
      borderRadius: 18,
      alignItems: 'center',
      justifyContent: 'center',
    },

    // ── Balance Card ────────────────────────────────────
    balanceCardWrapper: {
      marginHorizontal: 16,
      marginTop: 8,
      marginBottom: 16,
      borderRadius: 24,
      shadowColor: '#059669',
      shadowOpacity: 0.08,
      shadowRadius: 16,
      shadowOffset: { width: 0, height: 6 },
      elevation: 3,
    },
    balanceCard: {
      borderRadius: 24,
      padding: 20,
      paddingVertical: 22,
      borderWidth: 1,
      borderColor: '#DCF0E9',
      position: 'relative',
      overflow: 'hidden',
    },
    balanceCardContent: {
      zIndex: 2,
    },
    balanceLabel: {
      color: '#4B5563',
      fontSize: scaledTypography.size.xs + 1,
      fontWeight: '500',
      marginBottom: 4,
    },
    balanceRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: 4,
      marginBottom: 10,
    },
    balanceValue: {
      color: '#007A5E',
      fontSize: scaledTypography.size.xl + 12,
      fontWeight: '800',
      lineHeight: Math.round((scaledTypography.size.xl + 12) * 1.15),
    },
    balanceUnit: {
      color: '#007A5E',
      fontSize: scaledTypography.size.lg,
      fontWeight: '600',
    },
    badgePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: '#DDF4EC',
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 20,
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderColor: '#C3ECE0',
    },
    badgeText: {
      color: '#059669',
      fontSize: scaledTypography.size.xs,
      fontWeight: '600',
    },

    // ── Main Section Cards ──────────────────────────────
    sectionCard: {
      marginHorizontal: 16,
      marginBottom: 16,
      paddingVertical: spacing.md,
    },
    sectionHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 16,
    },
    sectionHeaderLeft: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    sectionTitle: {
      fontSize: scaledTypography.size.md + 1,
      fontWeight: '700',
      color: '#111827',
    },
    securityRight: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
    },
    securityText: {
      fontSize: scaledTypography.size.xs,
      color: '#059669',
      fontWeight: '500',
    },
    seeAllText: {
      fontSize: scaledTypography.size.xs + 1,
      color: '#059669',
      fontWeight: '600',
    },
    historyToggle: {
      minHeight: 32,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 2,
    },

    // ── Quick Amounts Grid (2x2) ────────────────────────
    quickGridWrapper: {
      position: 'relative',
      marginBottom: 16,
    },
    quickGrid: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 12,
    },
    quickCardCol: {
      width: '48.2%',
    },
    quickCard: {
      borderRadius: 18,
      padding: 16,
      paddingVertical: 18,
      alignItems: 'center',
      justifyContent: 'center',
      position: 'relative',
    },
    quickCardActive: {
      backgroundColor: '#EBF8F4',
      borderWidth: 1.5,
      borderColor: '#059669',
    },
    quickCardInactive: {
      borderWidth: 1,
      borderColor: '#E5E7EB',
    },
    radioCircle: {
      position: 'absolute',
      top: 10,
      right: 10,
      width: 20,
      height: 20,
      borderRadius: 10,
      borderWidth: 1.5,
      borderColor: '#D1D5DB',
      alignItems: 'center',
      justifyContent: 'center',
    },
    radioCircleActive: {
      backgroundColor: '#059669',
      borderColor: '#059669',
    },
    radioInnerEmpty: {
      width: 0,
      height: 0,
    },
    quickCardAmount: {
      fontSize: scaledTypography.size.sm + 1,
      fontWeight: '700',
      color: '#111827',
    },
    quickCardAmountActive: {
      color: '#059669',
    },
    quickCardLabel: {
      fontSize: scaledTypography.size.xs,
      color: '#6B7280',
      marginTop: 2,
    },

    // ── Divider ─────────────────────────────────────────
    dividerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: 18,
      marginBottom: 14,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: '#E5E7EB',
    },
    dividerText: {
      fontSize: scaledTypography.size.xs,
      color: '#6B7280',
      marginHorizontal: 12,
    },

    // ── Input ────────────────────────────────────────────
    inputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: '#E5E7EB',
      borderRadius: 14,
      backgroundColor: '#F9FAFB',
      height: 50,
      overflow: 'hidden',
      marginBottom: 14,
    },
    inputCurrencyBadge: {
      width: 46,
      height: '100%',
      justifyContent: 'center',
      alignItems: 'center',
      borderRightWidth: 1,
      borderRightColor: '#E5E7EB',
    },
    inputCurrencyText: {
      fontSize: scaledTypography.size.sm,
      fontWeight: '600',
      color: '#374151',
    },
    input: {
      flex: 1,
      paddingHorizontal: 14,
      fontSize: scaledTypography.size.sm,
      color: '#111827',
    },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: '#FEF2F2',
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      marginBottom: 10,
    },
    errorText: {
      color: colors.danger,
      fontSize: scaledTypography.size.xs,
      flex: 1,
    },

    // ── Generate QR Banner ──────────────────────────────
    generateBanner: {
      borderRadius: 16,
      paddingHorizontal: 16,
      paddingVertical: 14,
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1,
      borderColor: '#A7F3D0',
    },
    generateLeftIconWrap: {
      marginRight: 12,
    },
    generateTitle: {
      flex: 1,
      color: '#064E3B',
      fontSize: scaledTypography.size.sm + 1,
      fontWeight: '700',
    },

    // ── QR Section ───────────────────────────────────────
    qrWrapper: {
      alignItems: 'center',
      marginBottom: 14,
    },
    qrContainer: {
      // Preserve the QR quiet zone without a decorative card or shadow.
      backgroundColor: '#fff',
      padding: 14,
    },
    qrImage: {
      width: 200,
      height: 200,
    },
    qrAmountBadge: {
      marginTop: 12,
      backgroundColor: '#E6F7F0',
      paddingHorizontal: 20,
      paddingVertical: 6,
      borderRadius: 20,
    },
    qrAmountText: {
      fontSize: scaledTypography.size.md + 2,
      fontWeight: '800',
      color: '#059669',
    },
    countdownRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      marginBottom: 12,
    },
    countdownText: {
      color: '#D97706',
      fontSize: scaledTypography.size.xs,
      fontWeight: '600',
    },
    noteBox: {
      backgroundColor: '#F9FAFB',
      borderRadius: 14,
      padding: 12,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: '#E5E7EB',
    },
    noteLabel: {
      fontSize: scaledTypography.size.xs,
      color: '#6B7280',
      marginBottom: 4,
    },
    noteValueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    noteValue: {
      fontSize: scaledTypography.size.sm,
      color: '#111827',
      fontWeight: '700',
      flex: 1,
    },
    pendingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: '#EFF9F5',
      borderRadius: 12,
      paddingVertical: 10,
    },
    pendingText: {
      color: '#4B5563',
      fontSize: scaledTypography.size.xs,
    },
    expiredBox: {
      alignItems: 'center',
      paddingVertical: 20,
      gap: 12,
    },
    expiredText: {
      color: colors.danger,
      fontSize: scaledTypography.size.sm,
      fontWeight: '600',
    },
    refreshBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      backgroundColor: '#059669',
      paddingVertical: 8,
      paddingHorizontal: 20,
      borderRadius: 12,
    },
    refreshBtnText: {
      color: '#fff',
      fontSize: scaledTypography.size.xs,
      fontWeight: '600',
    },
    successBox: {
      alignItems: 'center',
      paddingVertical: 24,
      gap: 8,
    },
    successTitle: {
      color: colors.success,
      fontSize: scaledTypography.size.lg,
      fontWeight: '700',
    },
    successSub: {
      color: '#6B7280',
      fontSize: scaledTypography.size.sm,
    },

    // ── Pending QR Modal ─────────────────────────────────
    modalRoot: {
      flex: 1,
      justifyContent: 'center',
      paddingHorizontal: spacing.lg,
    },
    modalBackdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(15, 23, 42, 0.52)',
    },
    qrModalCard: {
      width: '100%',
      maxHeight: '100%',
      backgroundColor: '#FFFFFF',
      borderRadius: 24,
      padding: spacing.lg,
      shadowColor: '#0F172A',
      shadowOpacity: 0.18,
      shadowRadius: 24,
      shadowOffset: { width: 0, height: 10 },
      elevation: 10,
    },
    qrModalHeader: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.sm,
    },
    qrModalCloseIcon: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
    },
    qrModalTitleWrap: {
      flex: 1,
      minWidth: 0,
      paddingRight: spacing.sm,
    },
    qrModalTitle: {
      flexShrink: 1,
    },
    qrModalScroll: {
      flexShrink: 1,
    },
    qrModalContent: {
      paddingTop: spacing.xs,
    },
    closeQrButton: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: spacing.md,
      paddingHorizontal: spacing.lg,
      borderRadius: 14,
      backgroundColor: '#059669',
    },
    closeQrButtonText: {
      color: '#FFFFFF',
      fontSize: scaledTypography.size.sm,
      fontWeight: '700',
      textAlign: 'center',
    },

    // ── History Section ──────────────────────────────────
    emptyWrap: {
      alignItems: 'center',
      paddingVertical: 16,
    },
    emptyTitle: {
      color: '#374151',
      fontSize: scaledTypography.size.sm + 1,
      fontWeight: '600',
      marginTop: 8,
    },
    shimmerWrap: {
      gap: 12,
      paddingVertical: 4,
    },
    shimmerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
    },
    paymentRow: {
      flexDirection: 'row',
      alignItems: 'center',
      minWidth: 0,
      gap: 12,
      paddingVertical: 12,
      borderBottomWidth: 1,
      borderBottomColor: '#F3F4F6',
    },
    paymentRowPressed: {
      opacity: 0.65,
    },
    paymentInfo: {
      flex: 1,
      minWidth: 0,
    },
    paymentAmount: {
      flexShrink: 1,
      fontSize: scaledTypography.size.sm,
      fontWeight: '700',
      color: '#111827',
      lineHeight: scaledTypography.size.sm + 5,
    },
    paymentDate: {
      flexShrink: 1,
      fontSize: scaledTypography.size.xs,
      color: '#6B7280',
      marginTop: 2,
      lineHeight: scaledTypography.size.xs + 5,
    },
    pendingOpenHint: {
      marginTop: 3,
      color: '#047857',
      fontSize: scaledTypography.size.xs,
      fontWeight: '600',
    },
    statusBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      flexShrink: 0,
      flexWrap: 'wrap',
      justifyContent: 'flex-end',
      maxWidth: '42%',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 20,
    },
    statusDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    statusText: {
      flexShrink: 1,
      fontSize: scaledTypography.size.xs,
      fontWeight: '600',
      lineHeight: scaledTypography.size.xs + 5,
      textAlign: 'right',
    },
  });
}
