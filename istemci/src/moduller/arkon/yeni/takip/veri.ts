import { useEffect } from 'react';
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { IsTakibiCevabi } from '#paylasilan/sozlesme/is-takibi.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useArkon } from '../veri/baglam.ts';

export const IS_TAKIBI = ['arkon', 'is-takibi'] as const;
// Terminalin sayım, durum ve paket iletileri: pano beklemeden tazelenir.
const ILETILER: readonly string[] = ['progress', 'result', 'results', 'pkg', 'pkgs', 'pkg-removed'];
// Sayım art arda gelir ve her makineden gelir; okuma pahalıdır. İletiler biriktirilir, iki okumanın arası da en az bu kadardır.
const BIRIKTIRME_MS = 1000;
const EN_SIK_MS = 10_000;

// istasyon: cihazın istasyonu (kod); atamasında olmayan kişide de "İstasyon" kapsamına girer.
export function useIsTakibi(istasyon: string | null): UseQueryResult<IsTakibiCevabi> {
  const { depo } = useArkon();
  const onbellek = useQueryClient();
  useEffect(() => {
    let bekleyen: number | null = null;
    const birak = depo.Bus.on((m) => {
      if (![m.type, m['store']].some((x) => typeof x === 'string' && ILETILER.includes(x))) return;
      const sonOkuma = Math.max(0, ...onbellek.getQueryCache().findAll({ queryKey: IS_TAKIBI }).map((q) => q.state.dataUpdatedAt));
      // Görünmeyen sekme okumaz; görünür olunca bayat veri yeniden okunur.
      bekleyen ??= window.setTimeout(() => {
        bekleyen = null;
        void onbellek.invalidateQueries({ queryKey: IS_TAKIBI, refetchType: document.hidden ? 'none' : 'active' });
      }, Math.max(BIRIKTIRME_MS, sonOkuma + EN_SIK_MS - Date.now()));
    });
    return () => { birak(); if (bekleyen !== null) window.clearTimeout(bekleyen); };
  }, [depo, onbellek]);
  return useQuery({
    queryKey: [...IS_TAKIBI, istasyon],
    queryFn: () => api.get<IsTakibiCevabi>(`/arkon/is-takibi${istasyon === null ? '' : `?istasyon=${encodeURIComponent(istasyon)}`}`),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}
