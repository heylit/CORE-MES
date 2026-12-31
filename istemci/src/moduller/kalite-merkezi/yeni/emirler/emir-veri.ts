import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { KmEmirKalitesi, KmEmirKaliteListesi, KmEmirPlani, KmEmirPlaniGovdesi, KmEmirSuzgeci, KmParcaOlcumu } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KontrolLotlariCevabi, KontrolLotuBolmeGovdesi, KontrolLotuKararCevabi, KontrolLotuKararGovdesi } from '#paylasilan/sozlesme/kontrol-lotu.ts';
import { api } from '../../../../ortak/veri/api.ts';
import { tekrarKorumaliGonder } from '../../../../ortak/veri/istek-kimligi.ts';
import { sayfaDegisirkenTut, sorguMetni, type ListeDurumuSorgusu } from '../../../../ortak/veri/liste-durumu.ts';
import { studyoAnahtari } from '../../studyo/veri.ts';
import { KM_SORGU_ANAHTARI } from '../veri.ts';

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

export interface ParcaYeri { uretimEmriId: number; isEmriId: number; parti: number | null; sira: number; yeniden: boolean }
export function useParcaOlcumleri(y: ParcaYeri) {
  return useQuery({
    queryKey: [...studyoAnahtari.emirKalitesi, 'parca', y],
    queryFn: () => api.get<{ olcumler: KmParcaOlcumu[] }>(`${YOL}/${String(y.uretimEmriId)}/adimlar/${String(y.isEmriId)}/olcumler${sorguMetni({ sira: y.sira, parti: y.parti ?? undefined, yeniden: y.yeniden ? '1' : undefined })}`),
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

const lotYolu = (uretimEmriId: number, isEmriId: number): string => `/arkon/kontrol-lotlari/${String(uretimEmriId)}/${String(isEmriId)}`;
export function useKontrolLotlari(uretimEmriId: number, isEmriId: number, acik = true) {
  return useQuery({ queryKey: [...studyoAnahtari.emirKalitesi, 'lot', isEmriId], queryFn: () => api.get<KontrolLotlariCevabi>(lotYolu(uretimEmriId, isEmriId)), staleTime: TAZE, enabled: acik,
    // Parça gelince karar açılır: bekleyen kişi sayfayı yenilemek zorunda kalmasın.
    refetchInterval: (q) => (q.state.data?.lotlar.some((l) => l.gelmeyen > 0) ? 30_000 : false) });
}
// Gövdesiz: lotlar birleşir, operasyon tek lot olur.
export function useLotlariBelirle(uretimEmriId: number, isEmriId: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: KontrolLotuBolmeGovdesi | null) => tekrarKorumaliGonder((d) => api.post<{ lotSayisi: number }>(`${lotYolu(uretimEmriId, isEmriId)}/${govde === null ? 'birlestir' : 'bol'}`, govde ?? undefined,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSettled: () => istemci.invalidateQueries({ queryKey: studyoAnahtari.emirKalitesi }),
  });
}
// Karar reddedilirse de sayfa tazelenir: ret, ekranın eskidiğini söylüyor olabilir. Kalite Merkezi'nin kayıtları değişiklik akışından gelir.
export function useLotKarariVer(uretimEmriId: number, isEmriId: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (govde: KontrolLotuKararGovdesi) => tekrarKorumaliGonder((d) => api.post<KontrolLotuKararCevabi>(`${lotYolu(uretimEmriId, isEmriId)}/karar`, govde,
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    onSettled: () => istemci.invalidateQueries({ queryKey: studyoAnahtari.emirKalitesi }),
  });
}
export function useLotuYenidenBaslat() {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: (parcaNo: string) => tekrarKorumaliGonder((d) => api.post<{ siddet: string }>('/kalite-merkezi/lotlar/yeniden-baslat', { parcaNo },
      { istekKimligi: d.istekKimligi, zamanAsimiMs: d.zamanAsimiMs, ...(d.sinyal ? { sinyal: d.sinyal } : {}) })),
    // İşler'deki "durduruldu" satırı kayıt akışından gelir; o da yenilenmezse satır bir sonraki okumaya kadar durur.
    onSettled: () => Promise.all([studyoAnahtari.emirKalitesi, KM_SORGU_ANAHTARI].map((queryKey) => istemci.invalidateQueries({ queryKey }))),
  });
}
