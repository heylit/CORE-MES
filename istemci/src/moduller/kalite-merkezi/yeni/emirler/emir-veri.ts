import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmEmirKalitesi, KmEmirKaliteListesi, KmEmirPlani, KmEmirPlaniGovdesi, KmEmirSuzgeci, KmParcaOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { sayfaDegisirkenTut, sorguMetni, type ListeDurumuSorgusu } from '../../../../ortak/veri/liste-durumu.ts';
import { studyoAnahtari } from '../../studyo/veri.ts';

export type EmirListesiSorgusu = ListeDurumuSorgusu<{ goster: KmEmirSuzgeci; ara: string }>;
const YOL = '/kalite-merkezi/uretim-emirleri';
// Üretim ve terminal bu sayfaya haber vermeden ilerler: her açılışta yeniden okunur.
const TAZE = 0;

export function useEmirKaliteListesi(sorgu: EmirListesiSorgusu) {
  const anahtar = [...studyoAnahtari.emirKalitesi, 'liste', sorgu] as const;
  return useQuery({ queryKey: anahtar, queryFn: () => api.get<KmEmirKaliteListesi>(`${YOL}${sorguMetni(sorgu)}`), placeholderData: sayfaDegisirkenTut(anahtar), staleTime: TAZE });
}

export function useEmirKalitesi(uretimEmriId: number) {
  return useQuery({ queryKey: [...studyoAnahtari.emirKalitesi, 'emir', uretimEmriId], queryFn: () => api.get<KmEmirKalitesi>(`${YOL}/${String(uretimEmriId)}`), staleTime: TAZE });
}

export interface ParcaYeri { uretimEmriId: number; isEmriId: number; parti: number | null; sira: number }
export function useParcaOlcumleri(y: ParcaYeri) {
  return useQuery({
    queryKey: [...studyoAnahtari.emirKalitesi, 'parca', y],
    queryFn: () => api.get<{ olcumler: KmParcaOlcumu[] }>(`${YOL}/${String(y.uretimEmriId)}/adimlar/${String(y.isEmriId)}/olcumler${sorguMetni({ sira: y.sira, parti: y.parti ?? undefined })}`),
    staleTime: TAZE,
  });
}

const planYolu = (uretimEmriId: number, isEmriId: number): string => `${YOL}/${String(uretimEmriId)}/adimlar/${String(isEmriId)}/numune-plani`;
export function useEmirPlani(uretimEmriId: number, isEmriId: number) {
  return useQuery({ queryKey: [...studyoAnahtari.emirKalitesi, 'plan', isEmriId], queryFn: () => api.get<KmEmirPlani>(planYolu(uretimEmriId, isEmriId)), staleTime: TAZE });
}
export function useEmirPlaniYaz({ id, malzemeNo }: Pick<KmEmirKalitesi, 'id' | 'malzemeNo'>, isEmriId: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: KmEmirPlaniGovdesi) => tekrarKorumaliGonder((d) => api.post<KmEmirPlani>(planYolu(id, isEmriId), govde,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSettled: () => {
      void istemci.invalidateQueries({ queryKey: studyoAnahtari.emirKalitesi });
      if (malzemeNo === null) return;
      for (const queryKey of [studyoAnahtari.parca(malzemeNo), studyoAnahtari.ilkParca(malzemeNo), ['kalite-merkezi', 'studyo', 'plan-gecmisi', malzemeNo]]) void istemci.invalidateQueries({ queryKey });
    },
  });
}
