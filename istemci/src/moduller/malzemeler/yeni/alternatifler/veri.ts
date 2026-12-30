import { useRef } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AlternatifSetiKaydetGovdesi, AlternatifSetiKopyalaCevabi, AlternatifSetiKopyalaGovdesi, AlternatifSirasiGovdesi, OnerilmesinGovdesi, SeciliAlternatifKaydetGovdesi, SetNiteligiYazimi, SetOnizlemeCevabi,
  AlternatifKuraliKaydetGovdesi, AlternatifTanimlariCevabi, GrupSinirlariCevabi, KabulSiniriKaydetGovdesi, KartAlternatifleriCevabi, KartZarfiCevabi, MuadilTuru,
  OrtakKartBaglaCevabi, OrtakKartBaglaGovdesi, OrtakKartKaydetCevabi, OrtakKartKaydetGovdesi, OrtakKartlarCevabi,
  AlternatifOnayiEkleGovdesi, KosulSecenekleriCevabi,
} from '#paylasilan/sozlesme/malzeme-alternatifleri.ts';
import { ApiHatasi, api, eskiSurumHatasiMi, hataIletisi } from '../../../../ortak/veri/api.ts';
import { yenidenDenenebilirMi } from '../../../../ortak/veri/istek-kimligi.ts';
import { MALZEMELER_YENI } from '../veri.ts';

// 3437: ikame ve alternatif tanımları sunucudadır; zarfı sunucunun motoru hesaplar, ekran yalnız gösterir.
const ANAHTAR = [...MALZEMELER_YENI, 'alternatifler'] as const;
export const alternatifAnahtari = {
  tanimlar: [...ANAHTAR, 'tanimlar'] as const, zarf: (no: number) => [...ANAHTAR, 'zarf', no] as const, kart: (no: number) => [...ANAHTAR, 'kart', no] as const,
  grupSinirlari: [...ANAHTAR, 'grup-sinirlari'] as const, kosulSecenekleri: (ara: string) => [...ANAHTAR, 'kosul-secenekleri', ara] as const,
};

export function useAlternatifTanimlari() {
  return useQuery({ queryKey: alternatifAnahtari.tanimlar, queryFn: () => api.get<AlternatifTanimlariCevabi>('/malzeme-alternatifleri') });
}

export function useKartZarfi(no: number | null) {
  return useQuery({
    queryKey: alternatifAnahtari.zarf(no ?? 0), enabled: no !== null,
    queryFn: () => api.get<KartZarfiCevabi>(`/malzeme-alternatifleri/zarf/${no ?? 0}`),
  });
}

// Her tanım değişikliği bütün zarfları etkiler: tanımlar ve zarflar birlikte tazelenir.
export function useAlternatifTazele() {
  const istemci = useQueryClient();
  return () => istemci.invalidateQueries({ queryKey: ANAHTAR });
}

export const kuralKaydet = (g: AlternatifKuraliKaydetGovdesi) => api.post('/malzeme-alternatifleri/kurallar/kaydet', g);

export function useKuralKaldir() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: (g: { id: number; surum: number }) => api.post(`/malzeme-alternatifleri/kurallar/${g.id}/kaldir`, { surum: g.surum }),
    onSettled: tazele,
  });
}

export type MuadilTablosu = 'kalite' | 'durum';
const MUADIL_YOLU: Record<MuadilTablosu, string> = { kalite: 'kalite-muadilleri', durum: 'durum-muadilleri' };
export interface MuadilYazimi { deger: string; muadil: string; tur: MuadilTuru; notu: string | null; surum?: number }

export const muadilKaydet = (t: MuadilTablosu, { deger, ...g }: MuadilYazimi) =>
  api.post(`/malzeme-alternatifleri/${MUADIL_YOLU[t]}/kaydet`, { [t]: deger, ...g });

export function useMuadilKaldir() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: ({ t, deger, muadil, surum }: { t: MuadilTablosu; deger: string; muadil: string; surum: number }) =>
      api.post(`/malzeme-alternatifleri/${MUADIL_YOLU[t]}/kaldir`, { [t]: deger, muadil, surum }),
    onSettled: tazele,
  });
}

// 3463: kartın Alternatifler bölümü (sınırlar ve eşdeğerler); her yazım bütün zarfları tazeler.
export function useKartAlternatifleri(no: number) {
  return useQuery({ queryKey: alternatifAnahtari.kart(no), queryFn: () => api.get<KartAlternatifleriCevabi>(`/malzeme-alternatifleri/kart/${no}`) });
}

// 3463-1b: grup şablonu (aile, sınıf, kalite kapsamındaki sınırlar).
export function useGrupSinirlari() {
  return useQuery({ queryKey: alternatifAnahtari.grupSinirlari, queryFn: () => api.get<GrupSinirlariCevabi>('/malzeme-alternatifleri/siniri') });
}

export const sinirKaydet = (g: KabulSiniriKaydetGovdesi) => api.post('/malzeme-alternatifleri/siniri/kaydet', g);

export function useSinirKaydet() {
  const tazele = useAlternatifTazele();
  return useMutation({ mutationFn: sinirKaydet, onSettled: tazele });
}

// Formun kaydı: her sonuçta bütün okumalar tazelenir. Cevabı gelmeyen deneme yazılmış olabilir; ardından gelen "zaten var" reddi tek
// başına kişiyi yanıltır, o yüzden ikisi de iletide söylenir.
export function useTanimKaydi() {
  const tazele = useAlternatifTazele();
  const cevapsiz = useRef(false);
  return async <C>(gonder: () => Promise<C>): Promise<C> => {
    try {
      return await gonder();
    } catch (e) {
      const bilinmiyor = yenidenDenenebilirMi(e), onceki = cevapsiz.current;
      if (bilinmiyor) cevapsiz.current = true;
      if (!(bilinmiyor || onceki) || eskiSurumHatasiMi(e)) throw e;
      const govde = e instanceof ApiHatasi ? e.govde : { kod: 'SUNUCU' as const };
      const ileti = e instanceof ApiHatasi ? hataIletisi(e, 'Kaydedilemedi.') : 'Cevap gelmedi.';
      throw new ApiHatasi(e instanceof ApiHatasi ? e.durum : 0, {
        ...govde, mesaj: bilinmiyor
          ? `${ileti} Kayıt yazılmış olabilir: listeye bakın, yoksa yeniden kaydedin.`
          : `${ileti} Önceki denemenin cevabı gelmemişti; kayıt yazılmış olabilir, listeye bakın.`,
      });
    } finally { await tazele(); }
  };
}

export function useSinirKaldir() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: (g: { id: number; surum: number }) => api.post(`/malzeme-alternatifleri/siniri/${g.id}/kaldir`, { surum: g.surum }),
    onSettled: tazele,
  });
}

export function useEsdegerIslemi() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: (g: { islem: 'bagla'; kartNo: number; esdegerNo: number } | { islem: 'kaldir'; kartNo: number }) =>
      g.islem === 'bagla'
        ? api.post('/malzeme-alternatifleri/esdeger/bagla', { kartNo: g.kartNo, esdegerNo: g.esdegerNo })
        : api.post('/malzeme-alternatifleri/esdeger/kaldir', { kartNo: g.kartNo }),
    onSettled: tazele,
  });
}

// 3572 a: alternatif setleri ve tek tek seçilen kartlar. Her yazım bütün alternatif okumalarını tazeler.
export function useSetOnizleme(anaNo: number, nitelikler: readonly SetNiteligiYazimi[], acik: boolean) {
  const metin = JSON.stringify(nitelikler);
  return useQuery({
    queryKey: [...ANAHTAR, 'set-onizleme', anaNo, metin] as const, enabled: acik && nitelikler.length > 0, placeholderData: keepPreviousData,
    queryFn: () => api.get<SetOnizlemeCevabi>(`/malzeme-alternatifleri/kart/${String(anaNo)}/set-onizleme?nitelikler=${encodeURIComponent(metin)}`),
  });
}

export function useSetKaydet() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: (g: AlternatifSetiKaydetGovdesi) => api.post<{ id: number; tur: string; uyanSayisi: number }>('/malzeme-alternatifleri/setler/kaydet', g),
    onSettled: tazele,
  });
}

export function useSetKaldir() {
  const tazele = useAlternatifTazele();
  return useMutation({ mutationFn: (g: { id: number; surum: number }) => api.post(`/malzeme-alternatifleri/setler/${String(g.id)}/kaldir`, { surum: g.surum }), onSettled: tazele });
}

// 4280: Koşullar adımının müşteri ve üretim adımı seçenekleri; yalnız tanım yazanda sorulur (uç tanım yetkisi ister).
export function useKosulSecenekleri(ara: string, acik: boolean) {
  return useQuery({
    queryKey: alternatifAnahtari.kosulSecenekleri(ara), enabled: acik, placeholderData: keepPreviousData, staleTime: 60_000,
    queryFn: () => api.get<KosulSecenekleriCevabi>(`/malzeme-alternatifleri/kosul-secenekleri?ara=${encodeURIComponent(ara)}`),
  });
}

// 4280 (M2 b): müşteri onayı var olan alternatife tanım yetkisiyle girilir ve iptal edilir.
export function useOnayEkle() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: ({ setId, ...g }: AlternatifOnayiEkleGovdesi & { setId: number }) => api.post<{ id: number }>(`/malzeme-alternatifleri/setler/${String(setId)}/onay-ekle`, g),
    onSettled: tazele,
  });
}
export function useOnayIptal() {
  const tazele = useAlternatifTazele();
  return useMutation({ mutationFn: (g: { id: number; surum: number }) => api.post(`/malzeme-alternatifleri/onaylar/${String(g.id)}/iptal`, { surum: g.surum }), onSettled: tazele });
}

export type SeciliIslemi =
  | ({ islem: 'kaydet' } & SeciliAlternatifKaydetGovdesi)
  | ({ islem: 'onerilmesin' } & OnerilmesinGovdesi)
  | { islem: 'kaldir'; anaNo: number; alternatifNo: number; surum: number };

export function useSeciliIslemi() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: ({ islem, ...g }: SeciliIslemi) => api.post(`/malzeme-alternatifleri/secili/${islem}`, g),
    onSettled: tazele,
  });
}

export function useSiraKaydet() {
  const tazele = useAlternatifTazele();
  return useMutation({ mutationFn: (g: AlternatifSirasiGovdesi) => api.post('/malzeme-alternatifleri/sira', g), onSettled: tazele });
}

// 3593: alternatif kartını aynı form ve ailedeki kartlara kopyala.
export function useSetKopyala() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: ({ id, ...g }: AlternatifSetiKopyalaGovdesi & { id: number }) => api.post<AlternatifSetiKopyalaCevabi>(`/malzeme-alternatifleri/setler/${String(id)}/kopyala`, g),
    onSettled: tazele,
  });
}

// 4089 a: ortak alternatif kartları. Ortak kart değişince bağlı malzemelerin kartları da değişir: her yazım bütün alternatifleri tazeler.
export function useOrtakKartlar() {
  return useQuery({ queryKey: [...ANAHTAR, 'ortak-kartlar'] as const, queryFn: () => api.get<OrtakKartlarCevabi>('/malzeme-alternatifleri/ortak-kartlar') });
}
export function useOrtakKartKaydet() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: (g: OrtakKartKaydetGovdesi) => api.post<OrtakKartKaydetCevabi>('/malzeme-alternatifleri/ortak-kartlar/kaydet', g),
    onSettled: tazele,
  });
}
export function useOrtakKartKaldir() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: (g: { id: number; surum: number }) => api.post(`/malzeme-alternatifleri/ortak-kartlar/${String(g.id)}/kaldir`, { surum: g.surum }),
    onSettled: tazele,
  });
}
export function useOrtakKartBagla() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: ({ id, ...g }: OrtakKartBaglaGovdesi & { id: number }) => api.post<OrtakKartBaglaCevabi>(`/malzeme-alternatifleri/ortak-kartlar/${String(id)}/bagla`, g),
    onSettled: tazele,
  });
}
export function useSetAyir() {
  const tazele = useAlternatifTazele();
  return useMutation({
    mutationFn: (g: { id: number; surum: number }) => api.post(`/malzeme-alternatifleri/setler/${String(g.id)}/ayir`, { surum: g.surum }),
    onSettled: tazele,
  });
}
