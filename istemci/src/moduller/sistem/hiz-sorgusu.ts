import { useQuery } from '@tanstack/react-query';
import type { AcilmayanSayfalarCevabi, HizSatiri, PerformansAyrintisi, PerformansCevabi, PerformansTuru } from '#paylasilan/sozlesme/performans.ts';
import { api } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';

// Ölçüler sunucuda dakikada bir yazılır; fark dakikalar içinde değişmez.
const TAZELEME_MS = 5 * 60_000;

export function usePerformans(tur: PerformansTuru) {
  const gorur = useYetki().var('saglik.ayrinti-oku');
  return useQuery({
    queryKey: ['sistem', 'performans', tur] as const, queryFn: () => api.get<PerformansCevabi>(`/saglik/performans?tur=${tur}`),
    enabled: gorur, retry: false, staleTime: 60_000, refetchInterval: TAZELEME_MS,
  });
}

export function usePerformansAyrintisi(tur: PerformansTuru, s: Pick<HizSatiri, 'yontem' | 'yol'>) {
  const gorur = useYetki().var('saglik.ayrinti-oku');
  return useQuery({
    queryKey: ['sistem', 'performans-ayrinti', tur, s.yontem, s.yol] as const,
    queryFn: () => api.get<PerformansAyrintisi>(`/saglik/performans/ayrinti?${new URLSearchParams({ tur, ...(s.yontem === null ? {} : { yontem: s.yontem }), yol: s.yol }).toString()}`),
    enabled: gorur, retry: false, staleTime: 60_000,
  });
}

export function useAcilmayanSayfalar() {
  const gorur = useYetki().var('saglik.ayrinti-oku');
  return useQuery({
    queryKey: ['sistem', 'acilmayan-sayfalar'] as const, queryFn: () => api.get<AcilmayanSayfalarCevabi>('/saglik/performans/acilmayan'),
    enabled: gorur, retry: false, staleTime: 60_000,
  });
}
