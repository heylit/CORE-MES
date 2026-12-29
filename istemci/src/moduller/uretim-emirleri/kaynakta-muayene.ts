import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  EmrinMuayeneleriCevabi, MuayeneAyrintisi, MuayeneKararBelgesiGovdesi, MuayeneKarariCevabi, MuayeneKarariGovdesi, MuayeneRandevuGovdesi, MuayeneYapilanSatiri,
} from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { api } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

const kok = (isEmriId: number): string => `/kaynakta-muayeneler/${String(isEmriId)}`;
export const kararBelgesiAdresi = (isEmriId: number, kararNo: number, ozet: string): string =>
  `/api${kok(isEmriId)}/kararlar/${String(kararNo)}/belgeler/${encodeURIComponent(ozet)}/dosya`;

export const useKaynaktaMuayene = (isEmriId: number) => useQuery({
  queryKey: anahtarlar.kaynaktaMuayene(isEmriId), queryFn: () => api.get<MuayeneAyrintisi>(kok(isEmriId)),
});
const emirKoku = (emirId: number): string => `/adimli-emirler/${String(emirId)}/kaynakta-muayeneler`;
export const emirBelgesiAdresi = (emirId: number, isEmriId: number, kararNo: number, ozet: string): string =>
  `/api${emirKoku(emirId)}/${String(isEmriId)}/${String(kararNo)}/${encodeURIComponent(ozet)}/dosya`;
export const useEmrinMuayeneleri = (emirId: number, etkin = true) => useQuery({
  queryKey: anahtarlar.emrinMuayeneleri(emirId), queryFn: () => api.get<EmrinMuayeneleriCevabi>(emirKoku(emirId)), enabled: etkin && emirId > 0,
});
export const useYapilanMuayeneler = (baslangic: string, bitis: string, etkin: boolean) => useQuery({
  queryKey: anahtarlar.yapilanMuayeneler(baslangic, bitis), enabled: etkin,
  queryFn: () => api.get<{ satirlar: MuayeneYapilanSatiri[] }>(`/kaynakta-muayeneler/yapilan?baslangic=${baslangic}&bitis=${bitis}`),
});

type Komut =
  | { tur: 'karar'; govde: MuayeneKarariGovdesi }
  | { tur: 'geri-al'; kararNo: number; govde: { neden: string } }
  | { tur: 'randevu'; govde: MuayeneRandevuGovdesi }
  | { tur: 'randevu-iptal'; govde: { sonSira: number; neden: string } }
  | { tur: 'belge'; kararNo: number; govde: MuayeneKararBelgesiGovdesi }
  | { tur: 'belge-kaldir'; kararNo: number; ozet: string };
const YOLLAR: { readonly [T in Komut['tur']]: (k: Extract<Komut, { tur: T }>) => string } = {
  karar: () => '/karar', 'geri-al': (k) => `/kararlar/${String(k.kararNo)}/geri-al`, randevu: () => '/randevu', 'randevu-iptal': () => '/randevu/iptal',
  belge: (k) => `/kararlar/${String(k.kararNo)}/belgeler`, 'belge-kaldir': (k) => `/kararlar/${String(k.kararNo)}/belgeler/${encodeURIComponent(k.ozet)}/kaldir`,
};
const yolu = <T extends Komut['tur']>(k: Extract<Komut, { tur: T }>): string => YOLLAR[k.tur as T](k);

// Bütün komutlar muayenenin güncel hâlini döner; açık pencere ondan yenilenir. Reddedilen komutta hâl yeniden okunur, yazılan durur.
export function useMuayeneKomutu(isEmriId: number) {
  const istemci = useQueryClient();
  const [kimlik, kimlikYaz] = useState(yeniIstekKimligi);
  const anahtar = anahtarlar.kaynaktaMuayene(isEmriId);
  return useMutation({
    mutationFn: async (k: Komut): Promise<{ ayrinti: MuayeneAyrintisi; uyari: string | null }> => {
      const c = await tekrarKorumaliGonder((d) => api.post<MuayeneAyrintisi | MuayeneKarariCevabi>(`${kok(isEmriId)}${yolu(k)}`, 'govde' in k ? k.govde : {}, d), { istekKimligi: kimlik });
      return 'ayrinti' in c ? c : { ayrinti: c, uyari: null };
    },
    onSuccess: async (c, k) => {
      kimlikYaz(yeniIstekKimligi());
      await istemci.cancelQueries({ queryKey: anahtar });
      istemci.setQueryData(anahtar, c.ayrinti);
      if (k.tur === 'karar' || k.tur === 'geri-al') {
        void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi, predicate: (q) => q.queryKey[1] !== 'kaynakta-muayene' || q.queryKey[2] === 'yapilan' });
      }
    },
    onError: () => { void istemci.invalidateQueries({ queryKey: anahtar }); },
  });
}
