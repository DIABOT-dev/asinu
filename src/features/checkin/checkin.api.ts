import { apiClient } from '../../lib/apiClient';
import { withManualCheckinCallCompletion } from '../checkin-call/checkin-call.completion';
import type { MeasurementInput } from './triage-measurement';
import { waitForTriage, type CheckinQuestionStage } from './wait-for-triage';

export type CheckinStatus = 'fine' | 'specific_concern' | 'tired' | 'very_tired';
export type FlowState = 'monitoring' | 'follow_up' | 'high_alert' | 'resolved';
export type TriageSeverity = 'low' | 'medium' | 'high' | 'emergency';

export type TriageAnswer = {
  step?: string;
  question: string;
  answer: string;
};

export interface CheckinSession {
  gift?: import('../checkin-rewards/checkin-gifts.api').CheckinGift | null;
  id: number;
  user_id: number;
  session_date: string;
  initial_status: CheckinStatus;
  current_status: CheckinStatus;
  flow_state: FlowState;
  triage_messages: Array<TriageAnswer & { options?: string[] }>;
  triage_summary: string | null;
  body_location?: string | null;
  body_locations?: string[] | null;
  body_location_other?: string | null;
  triage_severity: TriageSeverity | null;
  triage_completed_at: string | null;
  triage_state?: { phase?: 'initial' | 'followup'; phase_id?: string; revision?: string; completed?: { finalized?: boolean } };
  next_checkin_at: string | null;
  no_response_count: number;
  family_alerted: boolean;
  emergency_triggered: boolean;
  resolved_at: string | null;
  created_at: string;
  occurrence_started_at?: string | null;
  last_response_at?: string | null;
}

export interface TriageOptionGroup {
  key: string;
  label: string;
  icon: string;        // backend trả emoji, FE map sang vector icon nếu cần
  items: string[];
  regionLabel?: string;
}

export interface TriageResult {
  ok: boolean;
  isDone: boolean;
  // when not done
  question?: string;
  step?: string;
  options?: string[];
  optionsGrouped?: TriageOptionGroup[] | null; // T3 group theo body location
  questionProgress?: { current: number; total: number };
  questionGroup?: { key: string; label: string; index: number; total: number; kind?: 'topic' } | null;
  assessmentVersion?: 3;
  questionSource?: 'ai' | 'fallback' | 'system';
  answerInput?: 'measurement';
  exclusiveOptions?: string[];
  exclusiveOptionGroups?: string[][];
  requiredOptionGroups?: string[][];
  measurementInputs?: MeasurementInput[];
  multiSelect?: boolean;
  // when done
  summary?: string;
  recordedSymptoms?: string[];
  severity?: TriageSeverity;
  recommendation?: string;
  conclusionVersion?: 2;
  conclusionFormat?: 'structured' | 'narrative';
  narrative?: string;
  conclusionPromptVersion?: string;
  conclusionRenderVersion?: number;
  conclusionSource?: 'ai' | 'partial_fallback' | 'fallback';
  personalMessage?: string;
  explanation?: string;
  todo?: string[];
  seeDoctorWhen?: string[];
  disclaimer?: string;
  aiNotice?: string;
  closeMessage?: string;
  followUpHours?: number;
  speechText?: string;
  needsDoctor?: boolean;
  needsFamilyAlert?: boolean;
  // Server actually attempted to alert family (severity=high). Used by FE
  // to render banner: notified vs no-caregiver.
  familyAlertResult?: {
    attempted: boolean;
    caregiversNotified: number;
    alreadyAlerted?: boolean;
  };
  // Backend FIX #4 — surfaces care-circle status alongside the verdict.
  caregiver_status?: 'connected' | 'no_caregiver_connected';
  needs_caregiver_cta?: boolean;
  show_urgent_caregiver_warning?: boolean;
  allowFreeText?: boolean;
  freeTextOption?: string;
  skipAnswerLabel?: string;
  // set when AI was unavailable and fallback questions were used
  _fallback?: boolean;
  // Illusion Layer fields (Phase 3+4)
  _empathy?: { text: string; templateId: string };
  _continuity?: { text: string; templateId: string };
  _progress?: { text: string; templateId: string };
  _greeting?: { displayText: string; templateId: string };
}

/**
 * UI-side type cho summary view sau khi triage hoàn tất (isDone=true).
 * Các field core (summary, severity, recommendation, needsDoctor) được BE
 * đảm bảo có khi isDone=true → required ở UI để TS không cần optional check.
 * Dùng ở app/checkin/index.tsx (state + props).
 */
export type TriageSummaryView = {
  summary: string;
  recordedSymptoms?: string[];
  severity: 'low' | 'medium' | 'high' | string;
  recommendation: string;
  needsDoctor: boolean;
  conclusionVersion?: 2;
  conclusionFormat?: 'structured' | 'narrative';
  narrative?: string;
  conclusionPromptVersion?: string;
  conclusionRenderVersion?: number;
  conclusionSource?: 'ai' | 'partial_fallback' | 'fallback';
  personalMessage?: string;
  explanation?: string;
  todo?: string[];
  seeDoctorWhen?: string[];
  disclaimer?: string;
  aiNotice?: string;
  closeMessage?: string;
  followUpHours?: number;
  speechText?: string;
  _progress?: { text: string; templateId: string };
  familyAlertResult?: TriageResult['familyAlertResult'];
  // Pass-through of the backend FIX #4 caregiver fields so the done screen
  // can decide whether to render the "invite a caregiver" CTA/banner.
  caregiver_status?: 'connected' | 'no_caregiver_connected';
  needs_caregiver_cta?: boolean;
  show_urgent_caregiver_warning?: boolean;
};

export interface HealthReportData {
  period: 'week' | 'month';
  month?: string;
  totalDays: number;
  checkinDays: number;
  sessions: Array<{
    id?: number;
    occurrenceId?: string | null;
    phaseId?: string | null;
    date: string;
    status: string;
    currentStatus?: string;
    severity: TriageSeverity | null;
    summary: string | null;
    flowState: string;
    resolved: boolean;
    resolvedAt?: string | null;
    createdAt?: string | null;
    lastResponseAt?: string | null;
    triageCompletedAt?: string | null;
    bodyLocations?: string[];
    bodyLocationOther?: string | null;
    messages?: Array<{
      question?: string;
      answer?: string | string[];
      timestamp?: string;
    }>;
  }>;
  severityDistribution: { low: number; medium: number; high: number; emergency: number };
  statusDistribution: { fine: number; tired: number; very_tired: number; specific_concern: number };
  commonSymptoms: Array<{ symptom: string; count: number }>;
  alerts: { familyAlerted: number; emergencyTriggered: number };
  trend: 'improving' | 'stable' | 'worsening';
  highlights: Array<{ type: string; value: string | number }>;
  responseRate?: number;
  avgCheckinHour?: number;
}

export interface HealthScoreData {
  level: 'ok' | 'monitor' | 'danger';
  factors: string[];
  checkinDone: boolean;
}

export interface PendingCaregiverAlert {
  alertId: number;
  alertType: 'caregiver_alert' | 'emergency';
  patientName: string;
  currentStatus: string;
  flowState: string;
  sentAt: string;
  state?: 'active' | 'missed';
}

export const checkinApi = {
  cancel: (checkinId: number, phaseId: string) => apiClient<{ ok: boolean; cancelled: boolean }>('/api/mobile/checkin/cancel', {
    method: 'POST', body: { checkin_id: checkinId, phase_id: phaseId },
  }),
  getToday: () =>
    apiClient<{ ok: boolean; session: CheckinSession | null }>('/api/mobile/checkin/today'),
  resetToday: (checkinId: number | null, phaseId?: string) =>
    apiClient<{ ok: boolean; reset: boolean }>('/api/mobile/checkin/reset-today', {
      method: 'POST', body: { checkin_id: checkinId, ...(phaseId ? { phase_id: phaseId } : {}) },
    }),

  start: (
    status: CheckinStatus,
    bodyLocations?: string[] | null,
    bodyLocationOther?: string | null,
    restart = false,
  ) =>
    withManualCheckinCallCompletion(() => apiClient<{ ok: boolean; session: CheckinSession; gift?: CheckinSession['gift'] }>('/api/mobile/checkin/start', {
      method: 'POST',
      body: {
        status,
        body_locations: bodyLocations && bodyLocations.length > 0 ? bodyLocations : null,
        body_location_other: bodyLocationOther || null,
        restart,
        source: restart ? 'instant' : 'scheduled',
      },
    })).then(result => {
      if (result.gift !== undefined && result.session) result.session.gift = result.gift;
      return result;
    }),

  followUp: (checkin_id: number, status: CheckinStatus) =>
    withManualCheckinCallCompletion(() => apiClient<{ ok: boolean; session: CheckinSession }>('/api/mobile/checkin/followup', {
      method: 'POST',
      body: { checkin_id, status },
    })),

  triage: (checkin_id: number, previous_answers: TriageAnswer[], phaseId?: string, signal?: AbortSignal,
    onStage?: (stage: CheckinQuestionStage) => void) =>
    waitForTriage<TriageResult>(() => apiClient('/api/mobile/checkin/triage', {
      method: 'POST',
      body: { checkin_id, previous_answers, conclusion_format: 'narrative', assessment_version: 3, interview_layout: 'eight_groups', adaptive_questions: true, wait_for_ai: true, ...(phaseId ? { phase_id: phaseId } : {}) },
      timeoutMs: 30000,
      signal,
    }), signal, onStage),

  emergency: (location?: { lat: number; lng: number; accuracy?: number }) =>
    apiClient<{
      ok: boolean;
      caregiversAlerted: number;
      message: string;
      caregiver_status?: 'connected' | 'no_caregiver_connected';
      needs_caregiver_cta?: boolean;
      show_urgent_caregiver_warning?: boolean;
    }>(
      '/api/mobile/checkin/emergency',
      { method: 'POST', body: { location } }
    ),

  confirmAlert: (alert_id: number, action: 'seen' | 'on_my_way' | 'called') =>
    apiClient<{ ok: boolean }>('/api/mobile/checkin/confirm-alert', {
      method: 'POST',
      body: { alert_id, action },
    }),

  getPendingAlerts: () =>
    apiClient<{ ok: boolean; alerts: PendingCaregiverAlert[] }>(
      '/api/mobile/checkin/pending-alerts'
    ),

  getReport: (period: 'week' | 'month' = 'week', month?: string, includeOccurrences = false) => {
    const monthQuery = period === 'month' && month ? `&month=${encodeURIComponent(month)}` : '';
    return apiClient<{ ok: boolean } & HealthReportData>(
      `/api/mobile/checkin/report?period=${period}${monthQuery}${includeOccurrences ? '&include_occurrences=1' : ''}`
    );
  },

  getHealthScore: () =>
    apiClient<{ ok: boolean } & HealthScoreData>('/api/mobile/health-score'),

};
