import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState } from "react-native";
import { apiClient } from "../../lib/apiClient";
import { isExpertConsultationEnabled } from "../../lib/appEnv";
import { subscribeRealtimeRefresh } from "../../lib/realtimeSync";

type Checkout = { taskId: string; tenantId: string };

export function useConsultationPaymentStatus(checkout: Checkout | null, callbacks: {
  onConfirmed: (isFocused: () => boolean, tenantId: string) => Promise<void>;
  onPending: () => void;
  onError: (error: unknown) => void;
}) {
  const [checking, setChecking] = useState(false);
  const [waitingCheckout, setWaitingCheckout] = useState<Checkout | null>(null);
  const checkNow = useRef<() => void>(() => {});
  const latest = useRef(callbacks);
  latest.current = callbacks;

  useFocusEffect(useCallback(() => {
    if (!checkout || !isExpertConsultationEnabled) return;
    const { taskId, tenantId } = checkout;
    const url = `/api/doctor/tasks/${encodeURIComponent(taskId)}/payment?tenant_id=${encodeURIComponent(tenantId)}`;
    let focused = true;
    let foreground = !AppState.currentState || AppState.currentState === "active";
    let request: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let manual = false;
    let confirmed = false;
    let delay = 4000;

    const schedule = () => {
      if (!focused || !foreground || confirmed) return;
      clearTimeout(timer);
      timer = setTimeout(() => void verify(), delay);
      delay = Math.min(delay + 2000, 15000);
    };

    async function verify(userInitiated = false) {
      if (!isExpertConsultationEnabled) return;
      if (!focused || !foreground || (confirmed && !userInitiated)) return;
      clearTimeout(timer);
      if (userInitiated) {
        manual = true;
        setChecking(true);
      }
      if (request) return;

      const controller = new AbortController();
      request = controller;
      try {
        const reply = await apiClient<{
          ok: boolean; data?: { confirmed: boolean; waiting_for_doctor?: boolean; tenant_id?: string | null };
        }>(url, {
          signal: controller.signal,
          timeoutMs: 6000,
        });
        if (!focused || controller.signal.aborted) return;
        if (reply.ok && reply.data?.confirmed === true) {
          confirmed = true;
          await latest.current.onConfirmed(() => focused, reply.data.tenant_id ?? tenantId);
        } else if (reply.ok && reply.data?.waiting_for_doctor === true) {
          setWaitingCheckout(checkout);
        } else if (manual) {
          latest.current.onPending();
        }
      } catch (error) {
        if (focused && manual && !controller.signal.aborted) latest.current.onError(error);
      } finally {
        request = null;
        manual = false;
        if (focused) {
          setChecking(false);
          if (foreground && controller.signal.aborted) void verify();
          else schedule();
        }
      }
    }

    setChecking(false);
    checkNow.current = () => void verify(true);
    const unsubscribe = subscribeRealtimeRefresh("consultationPayment", () => void verify());
    const appState = AppState.addEventListener("change", (state) => {
      foreground = state === "active";
      if (foreground) {
        delay = 4000;
        void verify();
      }
      else {
        clearTimeout(timer);
        if (!confirmed) request?.abort();
      }
    });
    schedule();
    return () => {
      focused = false;
      clearTimeout(timer);
      request?.abort();
      unsubscribe();
      appState.remove();
      checkNow.current = () => {};
    };
  }, [checkout]));

  return { checking, waitingForDoctor: Boolean(checkout && waitingCheckout === checkout), check: () => checkNow.current() };
}
