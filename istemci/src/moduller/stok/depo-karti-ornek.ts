import type { FasonIsi, OkutCozCevabi, RefakatKartSatiri, RefakatPartisi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import type { DepoKartiCevabi } from './depo-karti-kurallar.ts';
import { ornekTeslim } from './test-ortak.tsx';

// 5417 denemelerinin ortak kartı: biçimi `sunucu/moduller/stok/depo-karti.test.ts` düzeninde sunucunun verdiği cevaptır (ORN-). Rota OP 10 istasyon,
// OP 20 fason, OP 30 istasyon.
export type Siradaki = NonNullable<RefakatKartSatiri['siradaki']>;
const adim = (opNo: number, istasyon: { id: number; kod: string; ad: string } | null, fason = false) => ({ opNo, ad: `Adım ${String(opNo / 10)}`, istasyon, fason });
export const SIRADAKI = {
  op10: { adimlar: [adim(10, { id: 1, kod: 'SFS5', ad: 'ORN torna' })], neden: null },
  op20: { adimlar: [adim(20, null, true)], neden: null },
  op20Isli: { adimlar: [{ ...adim(20, null, true), isEmriId: 202 }], neden: null },
  op30: { adimlar: [adim(30, { id: 2, kod: 'SFS6', ad: 'ORN taşlama' })], neden: null },
  yersiz: { adimlar: [adim(30, null)], neden: null },
  dalli: { adimlar: [adim(30, { id: 2, kod: 'SFS6', ad: 'ORN taşlama' }), adim(40, { id: 3, kod: 'SFS7', ad: 'ORN freze' })], neden: null },
  bitti: { adimlar: [], neden: 'bitti' },
  belirsiz: { adimlar: [], neden: 'bilinmiyor' },
  artan: { adimlar: [], neden: 'artan' },
} satisfies Record<string, Siradaki>;

export const REFAKAT: RefakatPartisi = {
  id: 1, qr: 'RP:1', etiket: 'ORN-UL-1', uretimEmriId: 71, emirNo: 'ORN-UE-71', sira: 1, malzemeId: 3, malzemeKod: 'ORN-HM-3', malzemeAd: 'ORN hammadde', birim: 'adet', partiId: 2, lotNo: 'ORN-LOT-1',
  tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, lotaBaglanmaZamani: null, verilen: '0', adet: 7, durum: 'acik', surum: 1, kayitZamani: '2026-12-28T11:39:34+03:00', ust: null, birlestigi: null, birlesmeZamani: null,
};
const YERLER = { raf: [6, 'ORN-R-1', 'oda', null], raf2: [7, 'ORN-R-2', 'oda', null], kabul: [8, 'KABUL', 'kabul', null], karantina: [9, 'KRN', 'karantina', null], torna: [4, 'SFS5', 'istasyon', 1], taslama: [5, 'SFS6', 'istasyon', 2], firma: [10, 'ORN-F', 'fason', null], alan: [11, 'ORN-S-1', 'sevkiyat', null] } as const;
export interface Satir { yer: keyof typeof YERLER; miktar: string; statuId?: number | null; siradaki: Siradaki; yolda?: string; hedefler?: string[]; kalite?: RefakatKartSatiri['kaliteDurumu']; elde?: boolean; hatali?: string; birAdet?: number }

export function kartCevabi(satirlar: readonly Satir[], ek: Partial<Extract<OkutCozCevabi, { tur: 'malzeme' }>> = {}): DepoKartiCevabi {
  const ortak = (s: Satir) => ({ partiId: 2, statuId: s.statuId ?? null, kaliteDurumu: s.kalite ?? 'serbest' as const, siradaki: s.siradaki });
  const kalan = (s: Satir): number => Number(s.miktar) - Number(s.yolda ?? 0) - Number(s.hatali ?? 0);
  return {
    tur: 'malzeme', malzeme: { id: 3, kod: 'ORN-HM-3', ad: 'ORN hammadde', birim: 'adet', tur: 'hammadde' }, parti: { id: 2, etiket: 'ORN-UL-1', uretimEmriId: null }, digerIstasyonlar: [],
    // Sunucu gönderilebilen yerleri verir: yoldaki ve hatalı düşülmüş, karantina ve firma yok.
    yerler: satirlar.filter((s) => s.elde ?? (kalan(s) > 0 && s.yer !== 'karantina' && s.yer !== 'firma')).map((s) => {
      const [konumId, kod, tur, istasyonId] = YERLER[s.yer];
      return { konumId, kod, ad: null, tur, istasyonId, partiEtiketi: 'ORN-LOT-1', miktar: String(kalan(s)), ...(s.birAdet === undefined ? {} : { birAdet: s.birAdet }), ...ortak(s) };
    }),
    refakat: REFAKAT, gelenler: [], anaEylem: 'teslim-et', depoKarti: { atanmis: false, emirDurumu: 'planli', engel: null },
    kartSatirlari: satirlar.map((s) => {
      const [konumId, konumKod, konumTur, istasyonId] = YERLER[s.yer];
      return {
        konumId, konumKod, konumAd: null, konumTur, istasyonId, malzemeId: 3, malzemeKod: 'ORN-HM-3', malzemeAd: 'ORN hammadde', birim: 'adet', partiEtiketi: 'ORN-LOT-1',
        miktar: s.miktar, yolda: s.yolda ?? '0', alinabilir: '0', ...(s.hatali ? { hatali: s.hatali } : {}), ...(s.hedefler ? { yoldaHedefler: s.hedefler } : {}), ...(s.birAdet === undefined ? {} : { birAdet: s.birAdet }), ...ortak(s),
      };
    }),
    ...ek,
  } as DepoKartiCevabi;
}
// Depo işlerindeki gidiş satırı: OP 20, sevkiyat alanı dışında 5 adet.
export const fasonIsi = (ek: Partial<FasonIsi> = {}): FasonIsi => ({
  anahtar: 'fasona:202', isEmriId: 202, tur: 'fason', no: 'ORN-UE-71', ozet: 'Fasona gidecek', malzeme: 'ORN parça', miktar: '5', birim: 'adet', nereden: 'ORN-R-1', nereye: 'ORN Kaplama', aciklama: '', durum: 'Gidecek', ton: 'bilgi', zaman: null,
  eylemler: [{ anahtar: 'fasona-gonder', kayitId: null }, { anahtar: 'alana-al', kayitId: 202 }], birak: 'fason:202', emir: { id: 71, no: 'ORN-UE-71', urun: 'ORN parça', opNo: 20 }, ...ek,
});
export const gelen = (ek: Partial<Teslim> = {}): Teslim => ornekTeslim({
  id: 55, no: 'TS-55', malzemeId: 3, malzemeAd: 'ORN hammadde', miktar: '3', partiId: 2, statuId: 21, kaynak: { konumId: 4, kod: 'SFS5', ad: 'ORN torna', istasyonId: 1 },
  hedef: { konumId: 6, kod: 'ORN-R-1', ad: 'ORN raf', istasyonId: null }, uretimEmriId: 71, ...ek,
});
