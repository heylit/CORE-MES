import { useQuery } from '@tanstack/react-query';
import type { KmStudyoOzetleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { api } from '../../../ortak/veri/api.ts';

export const studyoOzetiAnahtari = ['kalite-merkezi', 'studyo', 'ozetler'] as const;

// Stüdyonun yazmaları bu anahtarı tazelemez: liste her açılışta yeniden okunur.
export function useStudyoOzetleri() {
  return useQuery({
    queryKey: studyoOzetiAnahtari,
    queryFn: () => api.get<KmStudyoOzetleriCevabi>('/kalite-merkezi/studyo/parcalar'),
    refetchOnMount: 'always',
  });
}
