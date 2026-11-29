import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IsAkislariCevabi, IsAkislariGovdesi } from '#paylasilan/sozlesme/ayarlar.ts';
import { akislariKur, type IsAkisi } from '../rota/is-akislari.ts';
import { api } from './api.ts';
import { anahtarlar } from './anahtarlar.ts';

// Kabuk ve Akış haritası aynı anahtarı okur: yönetici kaydedince harita hemen değişir (3874 a).
// Tanım gelmeden ya da alınamazsa koddaki akışlar çizilir: harita boş kalmaz.
export function useIsAkislari(acik = true): readonly IsAkisi[] {
  const sorgu = useQuery({ queryKey: anahtarlar.isAkislari, queryFn: () => api.get<IsAkislariCevabi>('/is-akislari'), enabled: acik, staleTime: Infinity });
  return useMemo(() => akislariKur(sorgu.data?.akislar), [sorgu.data]);
}

// Düzenleme her açılışta tazeler: beklenen, sunucudaki son tanımdır (başka yöneticinin kaydı ezilmez).
export function useIsAkislariDurumu() {
  const sorgu = useQuery({
    queryKey: anahtarlar.isAkislari, queryFn: () => api.get<IsAkislariCevabi>('/is-akislari'), staleTime: Infinity, refetchOnMount: 'always',
  });
  return { tanim: sorgu.data?.akislar ?? null, hazir: sorgu.isSuccess && !sorgu.isFetching, hata: sorgu.isError };
}

export function useIsAkislariDegistir() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: IsAkislariGovdesi) => api.post<IsAkislariCevabi>('/is-akislari/degistir', govde),
    onSuccess: (cevap) => { istemci.setQueryData(anahtarlar.isAkislari, cevap); },
  });
}
