import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import type { SorunSuzgeci } from '#paylasilan/sorun-degerleri.ts';
import type { SorunAyrintisi, SorunlarCevabi, sorunDurumGovdesi, sorunNotGovdesi } from '#paylasilan/sozlesme/sorun.ts';
import { eskiSurumMu } from '#paylasilan/hata.ts';
import { useBildirim } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';

type DurumGovdesi = z.input<typeof sorunDurumGovdesi>;
type NotGovdesi = z.input<typeof sorunNotGovdesi>;
type Surumsuz<G> = G extends unknown ? Omit<G, 'surum'> : never;
export type SorunKomutu = Surumsuz<DurumGovdesi>;

export interface SorunListesiSorgusu { suzgec: SorunSuzgeci; ara: string; sayfa: number }
// Sekmenin sayacı da bu ilk sayfadan okunur: açılışta ikinci istek gitmez.
export const ILK_LISTE: SorunListesiSorgusu = { suzgec: 'acik', ara: '', sayfa: 1 };

const LISTE = ['sistem', 'sorunlar'] as const;
const sorunAnahtari = (id: number) => ['sistem', 'sorun', id] as const;

export function useSorunlar(s: SorunListesiSorgusu) {
  const gorur = useYetki().var('saglik.ayrinti-oku');
  return useQuery({
    queryKey: [...LISTE, s] as const,
    queryFn: () => api.get<SorunlarCevabi>(`/saglik/sorunlar?${new URLSearchParams({ suzgec: s.suzgec, ara: s.ara, sayfa: String(s.sayfa) }).toString()}`),
    enabled: gorur, retry: false, staleTime: 30_000, placeholderData: keepPreviousData,
  });
}

export function useSorun(id: number) {
  const gorur = useYetki().var('saglik.ayrinti-oku');
  return useQuery({ queryKey: sorunAnahtari(id), queryFn: () => api.get<SorunAyrintisi>(`/saglik/sorunlar/${String(id)}`), enabled: gorur, retry: false, staleTime: 30_000 });
}

function useSorunYazma<G>(id: number, yol: 'durum' | 'not', tamamIletisi: string, hataMetni: string) {
  const istemci = useQueryClient();
  const { bildir } = useBildirim();
  return useMutation({
    mutationFn: (govde: G) => api.post<SorunAyrintisi>(`/saglik/sorunlar/${String(id)}/${yol}`, govde),
    onSuccess: async (yeni) => {
      istemci.setQueryData(sorunAnahtari(id), yeni);
      bildir('tamam', tamamIletisi);
      await istemci.invalidateQueries({ queryKey: LISTE });
    },
    // Başkası değiştirdiyse güncel hâl gösterilir; kişi kararını onu görerek yeniden verir.
    onError: async (hata) => {
      if (hata instanceof ApiHatasi && eskiSurumMu(hata.govde)) bildir('bilgi', 'Sorun bu arada değişti; güncel hâli gösteriliyor.');
      else bildir('hata', hataIletisi(hata, hataMetni));
      await Promise.all([istemci.invalidateQueries({ queryKey: sorunAnahtari(id) }), istemci.invalidateQueries({ queryKey: LISTE })]);
    },
  });
}

export const useSorunEylemi = (id: number) => useSorunYazma<DurumGovdesi>(id, 'durum', 'Sorunun durumu değişti.', 'Sorunun durumu değiştirilemedi.');
export const useSorunNotu = (id: number) => useSorunYazma<NotGovdesi>(id, 'not', 'Not kaydedildi.', 'Not kaydedilemedi.');
