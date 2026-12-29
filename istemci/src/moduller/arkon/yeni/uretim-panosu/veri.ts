import { useEffect, useSyncExternalStore } from 'react';
import { useQueries, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { GunlukHedefCevabi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import type { UretimPanosuCevabi } from '#paylasilan/sozlesme/uretim-panosu.ts';
import type { IsAdimlari, MakineCizelgesi } from '#paylasilan/sozlesme/uretim-panosu-ayrinti.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { useArkon } from '../veri/baglam.ts';

export const URETIM_PANOSU = ['arkon', 'uretim-panosu'] as const;
// Sayım, durum, çağrı, bakım, duruş ve paket iletileri tabloyu beklemeden tazeler. İleti yalnız yeniden okutur; içeriği kullanılmaz.
const ILETI = /^(progress|results?|call|pkgs?|pkg-removed|maint|downs)/;
// Sayım her makineden art arda gelir ve okuma pahalıdır: iletiler biriktirilir, iki okumanın arası en az bu kadardır.
const BIRIKTIRME_MS = 1000;
const EN_SIK_MS = 10_000;

export function useUretimPanosu(): UseQueryResult<UretimPanosuCevabi> {
  const { depo } = useArkon();
  const onbellek = useQueryClient();
  useEffect(() => {
    let bekleyen: number | null = null;
    const birak = depo.Bus.on((m) => {
      if (![m.type, m['store']].some((x) => typeof x === 'string' && ILETI.test(x))) return;
      const sonOkuma = onbellek.getQueryState(URETIM_PANOSU)?.dataUpdatedAt ?? 0;
      // Görünmeyen sekme okumaz; görünür olunca bayat veri yeniden okunur.
      bekleyen ??= window.setTimeout(() => {
        bekleyen = null;
        void onbellek.invalidateQueries({ queryKey: URETIM_PANOSU, refetchType: document.hidden ? 'none' : 'active' });
      }, Math.max(BIRIKTIRME_MS, sonOkuma + EN_SIK_MS - Date.now()));
    });
    return () => { birak(); if (bekleyen !== null) window.clearTimeout(bekleyen); };
  }, [depo, onbellek]);
  return useQuery({ queryKey: URETIM_PANOSU, queryFn: () => api.get<UretimPanosuCevabi>('/arkon/uretim-panosu'), refetchInterval: 30_000, refetchOnWindowFocus: true, refetchOnMount: 'always' });
}

// Açılan kartın çizelgeleri ve adımları (5338). Anahtarları panonunkinin altındadır: aynı ileti ikisini birlikte tazeler.
const YENILEME = { refetchInterval: 30_000, refetchOnWindowFocus: true } as const;
export const useMakineCizelgeleri = (makineIdleri: readonly number[]): UseQueryResult<MakineCizelgesi>[] =>
  useQueries({ queries: makineIdleri.map((id) => ({ queryKey: [...URETIM_PANOSU, 'makine', id], queryFn: () => api.get<MakineCizelgesi>(`/arkon/uretim-panosu/makineler/${String(id)}`), ...YENILEME })) });
export const useIsAdimlari = (isEmriId: number): UseQueryResult<IsAdimlari> =>
  useQuery({ queryKey: [...URETIM_PANOSU, 'is', isEmriId], queryFn: () => api.get<IsAdimlari>(`/arkon/uretim-panosu/isler/${String(isEmriId)}`), ...YENILEME });

// Yarının hedefi yalnız seçilince okunur; gün tesis saatiyledir. Hesap Günlük hedef ucununkidir.
export function useYarininHedefi(acik: boolean, bugun: string): UseQueryResult<GunlukHedefCevabi> {
  const yarin = tesisGunu(tesisGunBasi(bugun) + 86_400_000);
  return useQuery({ queryKey: [...URETIM_PANOSU, 'yarin', yarin], queryFn: () => api.get<GunlukHedefCevabi>(`/arkon/gunluk-hedefler?tarih=${yarin}`), enabled: acik, refetchInterval: 60_000 });
}

// Telefon düzeni: tablo karta, iki seçim tek düğmeye iner. Ekran dönünce yeniden çizilir.
const DAR = '(max-width: 767px)';
const darSorgusu = (): MediaQueryList | null => (typeof window.matchMedia === 'function' ? window.matchMedia(DAR) : null);
const darDinle = (degisti: () => void): (() => void) => { const m = darSorgusu(); m?.addEventListener('change', degisti); return () => { m?.removeEventListener('change', degisti); }; };
export const useDar = (): boolean => useSyncExternalStore(darDinle, () => darSorgusu()?.matches ?? false);
