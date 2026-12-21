import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '@/src/api';
import type { Birthday, BirthdayInput, SurpriseInput } from '@/src/api/types';
import { useAuthStore } from '@/src/auth/authStore';

export const birthdayKeys = { all: ['birthdays'] as const };

/** Friends' birthdays, soonest first. Cached, so the list shows offline too. */
export function useBirthdays() {
  const signedIn = useAuthStore((state) => Boolean(state.user?.id));
  return useQuery({
    queryKey: birthdayKeys.all,
    queryFn: () => apiClient.listBirthdays(),
    enabled: signedIn,
  });
}

/** The birthday to show on Today: today's or tomorrow's, if any. */
export function soonestBirthday(birthdays: Birthday[] | undefined): Birthday | null {
  return birthdays?.find((birthday) => birthday.days_until <= 1) ?? null;
}

export function useAddBirthday() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: BirthdayInput) => apiClient.addBirthday(input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: birthdayKeys.all }),
  });
}

export function useDeleteBirthday() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.deleteBirthday(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: birthdayKeys.all }),
  });
}

export function useCreateSurprise(birthdayId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SurpriseInput) => apiClient.createSurprise(birthdayId, input),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: birthdayKeys.all }),
  });
}

/** Days in a month; February has 29 so leap-day birthdays can be saved. */
export function daysInMonth(month: number): number {
  return new Date(Date.UTC(2024, month, 0)).getUTCDate();
}
