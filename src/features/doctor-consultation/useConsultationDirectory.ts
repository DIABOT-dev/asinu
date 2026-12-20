import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '../../lib/apiClient';
import { isExpertConsultationEnabled } from '../../lib/appEnv';
import type { DoctorProfessionalProfile } from './ProfessionalProfileModal';

export type DoctorSpecialty = { code: string; name: string; routingTenantId?: string };
export type DoctorRecommendation = {
  doctorId: string;
  fullName: string;
  avatarUrl?: string | null;
  specialties: string[];
  averageRating?: number | null;
  ratingCount?: number;
  score?: number;
  estimatedWaitMinutes: number;
  preferred: boolean;
  routingSpecialty: string;
  routingTenantId?: string;
  availability?: 'online' | 'busy' | 'offline';
  professionalProfile?: DoctorProfessionalProfile | null;
};

type SpecialtyAvailability = { routingTenantId?: string; estimatedWaitMinutes: number | null };

const initial = {
  specialties: [] as DoctorSpecialty[],
  recommendations: [] as DoctorRecommendation[],
  selectedSpecialties: [] as string[],
  preferredDoctorId: null as string | null,
  availabilityBySpecialty: {} as Record<string, SpecialtyAvailability>,
  loading: true,
  error: false,
};

export function useConsultationDirectory(tenantId?: string) {
  const [state, setState] = useState(initial);
  const latest = useRef(state);
  latest.current = state;
  const version = useRef(0);
  const specialtyVersion = useRef(0);

  const publish = useCallback((change: Partial<typeof initial>) => {
    latest.current = { ...latest.current, ...change };
    setState(latest.current);
  }, []);

  const loadSpecialists = useCallback(
    async (specialties: string[], request: number) => {
      if (!specialties.length) return;
      const responses = await Promise.allSettled(specialties.map(async (specialty) => {
        if (!isExpertConsultationEnabled) return null;
        const response = await apiClient<{
          data?: {
            items: Omit<DoctorRecommendation, 'routingSpecialty'>[];
            estimatedWaitMinutes: number | null;
          };
        }>('/api/doctor/specialists', {
          method: 'POST',
          body: { specialty, service_flow: 'clinical', priority: 'normal', limit: 6 },
        });
        const items = (response.data?.items ?? []).filter((doctor) => !tenantId || doctor.routingTenantId === tenantId);
        return {
          specialty,
          items,
          availability: {
            routingTenantId: items[0]?.routingTenantId,
            estimatedWaitMinutes: tenantId
              ? (items.length ? Math.min(...items.map((doctor) => doctor.estimatedWaitMinutes)) : null)
              : response.data?.estimatedWaitMinutes ?? null,
          },
        };
      }));
      if (request !== version.current) {
        return;
      }
      const groups = responses.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : []);
      if (!groups.length) {
        publish({ error: true });
        return;
      }
      const ranked = groups.flatMap(({ specialty, items }) =>
        items.map((doctor) => ({ ...doctor, routingSpecialty: specialty }))
      ).sort((left, right) =>
        (right.score ?? 0) - (left.score ?? 0) ||
          left.estimatedWaitMinutes - right.estimatedWaitMinutes
      );
      const byDoctor = new Map<string, DoctorRecommendation>();
      for (const doctor of ranked) {
        if (!byDoctor.has(doctor.doctorId)) byDoctor.set(doctor.doctorId, doctor);
      }
      publish({
        recommendations: [...byDoctor.values()],
        availabilityBySpecialty: Object.fromEntries(groups.map(({ specialty, availability }) => [specialty, availability])),
        preferredDoctorId: byDoctor.has(latest.current.preferredDoctorId ?? '') ? latest.current.preferredDoctorId : null,
        error: groups.length !== specialties.length,
      });
    },
    [publish, tenantId],
  );

  const refresh = useCallback(async () => {
    if (!isExpertConsultationEnabled) {
      publish({ loading: false });
      return;
    }
    const specialtyRequest = ++specialtyVersion.current;
    const request = ++version.current;
    publish({ loading: true, error: false });
    try {
      const response = await apiClient<{ data?: { items: DoctorSpecialty[] } }>(
        '/api/doctor/specialty-options',
      );
      if (specialtyRequest !== specialtyVersion.current) {
        return;
      }
      const items = response.data?.items ?? [];
      if (request !== version.current) {
        // The specialty list can still be used when a newer choice is loading.
        publish({ specialties: items });
        return;
      }
      const selectedSpecialties = latest.current.selectedSpecialties.filter(
        (code) => items.some((item) => item.code === code),
      );
      const changed = selectedSpecialties.length !== latest.current.selectedSpecialties.length;
      publish({
        specialties: items,
        selectedSpecialties,
        ...(changed || !selectedSpecialties.length
          ? {
              recommendations: [],
              preferredDoctorId: null,
              availabilityBySpecialty: {},
            }
          : {}),
      });
      await loadSpecialists(selectedSpecialties, request);
    } catch {
      if (request === version.current) {
        publish({ error: true });
      }
    } finally {
      if (request === version.current) {
        publish({ loading: false });
      }
    }
  }, [loadSpecialists, publish]);

  const selectSpecialties = useCallback(
    (specialties: string[]) => {
      if (!isExpertConsultationEnabled) return;
      const selected = latest.current.selectedSpecialties;
      if (specialties.length === selected.length && specialties.every((code, index) => code === selected[index])) {
        return;
      }
      const request = ++version.current;
      publish({
        selectedSpecialties: specialties,
        recommendations: [],
        preferredDoctorId: null,
        availabilityBySpecialty: {},
        loading: specialties.length > 0,
        error: false,
      });
      loadSpecialists(specialties, request)
        .catch(() => {
          if (request === version.current) {
            publish({ error: true });
          }
        })
        .finally(() => {
          if (request === version.current) {
            publish({ loading: false });
          }
        });
    },
    [loadSpecialists, publish],
  );

  const toggleSpecialty = useCallback((specialty: string) => {
    const selected = latest.current.selectedSpecialties;
    selectSpecialties(selected.includes(specialty)
      ? selected.filter((code) => code !== specialty)
      : [...selected, specialty]);
  }, [selectSpecialties]);

  const selectDoctor = useCallback(
    (doctorId: string | null) => {
      publish({ preferredDoctorId: doctorId });
    },
    [publish],
  );

  const cancelRequests = useCallback(() => {
    version.current++;
    specialtyVersion.current++;
  }, []);
  useEffect(() => {
    refresh();
    return cancelRequests;
  }, [refresh, cancelRequests]);

  return { ...state, refresh, selectSpecialties, toggleSpecialty, selectDoctor };
}
