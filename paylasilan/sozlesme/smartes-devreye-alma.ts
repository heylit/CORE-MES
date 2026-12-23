import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { zamanSemasi } from '../zaman.ts';

// 4760: SmartES'te ilerlemiş emrin CORE'a eşitlenmesi. Önizleme hiçbir şey yazmaz. engel dolu satır seçilemez, nedeni metindedir.
// Miktarlar stok biriminde ondalıklı metin, adetler parçadır.

const tam = z.number().int();

export const devreyeListeSorgusu = z.object({ ...sayfaSorguAlanlari, ara: z.string().trim().max(60).optional() });
export type DevreyeListeSorgusu = z.input<typeof devreyeListeSorgusu>;
export const devreyeListeSatiri = z.object({
  uretimEmriId: tam, emirNo: z.string(), smartesNo: z.string().nullable(), urunKod: z.string().nullable(), urunAd: z.string().nullable(),
  // Yazılabilir sayım farklarının toplamı; okuma sürüyorsa engelde neden durur, adet sayılmaz.
  fark: tam,
  // Girdisi düşülmemiş geçmiş adet (adımların en büyüğü).
  gecmis: tam,
  engel: z.string().nullable(),
});
export type DevreyeListeSatiri = z.output<typeof devreyeListeSatiri>;
export const devreyeListeCevabi = listeCevapSemasi(devreyeListeSatiri);
export type DevreyeListeCevabi = z.output<typeof devreyeListeCevabi>;

export const devreyeParametresi = z.object({ uretimEmriId: z.coerce.number<number>().int().positive() });
// farklar: hesaba katılacak sayım farkları, "iş emri:adet" (virgülle). Verilmezse yazılabilir farkların tamamı katılır; boş metin hiçbiri.
export const devreyeSorgusu = z.object({ farklar: z.string().regex(/^(\d{1,9}:\d{1,9}(,\d{1,9}:\d{1,9}){0,99})?$/, 'Fark seçimi okunamadı.').optional() });

const kaynak = z.object({ konumId: tam, konum: z.string(), partiId: tam.nullable(), lotNo: z.string().nullable(), miktar: z.string(), eldeki: z.string() });
export type DevreyeKaynagi = z.output<typeof kaynak>;

export const devreyeAdimi = z.object({
  isEmriId: tam, opNo: tam, ad: z.string(),
  // SmartES satırı olmayan adımda (fason, CORE'da sayılan) smartes ve fark null'dır.
  smartes: tam.nullable(), core: tam, bekleyen: tam, fark: tam.nullable(),
  // SmartES'ten gelip CORE'da reddedilmiş adet; farkın içindedir, kişi görerek karar verir.
  reddedilen: tam,
  // Hesaba katılan fark (0: katılmadı).
  secilen: tam, engel: z.string().nullable(),
});
export type DevreyeAdimi = z.output<typeof devreyeAdimi>;

export const devreyeGirdisi = z.object({
  isEmriId: tam, opNo: tam, adimAd: z.string(), malzemeId: tam, kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(),
  // adet: girdisi düşülmemiş geçmiş parça; ihtiyac: reçete miktarı; verilen: emre elle verilmiş olandan düşülen; miktar: düşülecek.
  adet: tam, ihtiyac: z.string(), verilen: z.string(), miktar: z.string(),
  kaynaklar: z.array(kaynak), eksik: z.string().nullable(),
  sonSayim: zamanSemasi.nullable(), acilisGirisi: zamanSemasi.nullable(), engel: z.string().nullable(),
});
export type DevreyeGirdisi = z.output<typeof devreyeGirdisi>;

export const devreyeAraParca = z.object({
  isEmriId: tam, opNo: tam, adimAd: z.string(), oncekiOpNo: tam, fason: z.boolean(),
  malzemeId: tam.nullable(), kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(), statuAd: z.string().nullable(),
  // eksik: stoğa girecek; fazla: sonraki adımda sayıldığı hâlde önünde duran, düşülecek parça.
  yon: z.enum(['eksik', 'fazla']), adet: tam.nullable(), miktar: z.string().nullable(),
  olmali: tam.nullable(), var: tam.nullable(),
  konum: z.string().nullable(), kaynaklar: z.array(kaynak), yetmeyen: z.string().nullable(), uyarilar: z.array(z.string()), engel: z.string().nullable(),
});
export type DevreyeAraParca = z.output<typeof devreyeAraParca>;

export const devreyeBitmisParca = z.object({
  isEmriId: tam, opNo: tam, adimAd: z.string(), adet: tam, malzemeId: tam, kod: z.string().nullable(), ad: z.string().nullable(), birim: z.string().nullable(),
});
export type DevreyeBitmisParca = z.output<typeof devreyeBitmisParca>;

export const devreyeOnizlemesi = z.object({
  uretimEmriId: tam, emirNo: z.string(), smartesNo: z.string().nullable(), urunKod: z.string().nullable(), urunAd: z.string().nullable(), adet: tam,
  // Emrin tamamı hesaplanamıyorsa nedeni; o zaman stok bölümleri boştur.
  engel: z.string().nullable(),
  adimlar: z.array(devreyeAdimi), girdiler: z.array(devreyeGirdisi), araParcalar: z.array(devreyeAraParca), bitmis: devreyeBitmisParca.nullable(),
});
export type DevreyeOnizlemesi = z.output<typeof devreyeOnizlemesi>;
