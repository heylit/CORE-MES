import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import { AZAMI_KONTROL_ARALIGI_AY, DIS_KAYNAK_TURLERI, guvenliBaglanti } from './dis-kaynak-sabitleri.ts';

// 4886 D4b: mevzuat ve standart. Tam metin tutulmaz; kayıt resmî sayfanın adresini ve kimin ne zaman baktığını taşır.
const metin = (azami: number) => z.string().trim().min(1, 'Bu alan boş olamaz.').max(azami, `En çok ${String(azami)} karakter.`);
const istege = (azami: number) => z.string().max(azami, `En çok ${String(azami)} karakter.`).nullish().transform((m) => {
  const kirpik = m?.trim();
  return kirpik ? kirpik : null;
});
const kimlik = z.number().int().positive();

export const disKaynakIdParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const disKaynakBilgisi = z.object({
  tur: z.enum(DIS_KAYNAK_TURLERI),
  numara: istege(60),
  ad: metin(200),
  yayimlayan: istege(120),
  baglanti: istege(500).transform((m, ctx) => {
    if (m === null) return null;
    const adres = guvenliBaglanti(m);
    if (adres === null) ctx.addIssue({ code: 'custom', message: 'Bağlantı http:// ya da https:// ile başlayan bir adres olmalı.' });
    return adres;
  }),
  yayin: istege(160),
  // Boş liste bütün şirkettir.
  bolumler: z.array(kimlik).max(60).transform((l) => [...new Set(l)]),
  aralikAy: z.number().int().min(1).max(AZAMI_KONTROL_ARALIGI_AY).nullable(),
});
export type DisKaynakBilgisi = z.output<typeof disKaynakBilgisi>;

export const disKaynakEkleGovdesi = z.object({ bilgi: disKaynakBilgisi });
export const disKaynakBilgiGovdesi = z.object({ bilgi: disKaynakBilgisi, ...beklenenSurum });
export const disKaynakKontrolGovdesi = z.object({ sonuc: z.enum(['ayni', 'degismis']), tarih: z.iso.date(), aciklama: istege(1000), ...beklenenSurum });
export const disKaynakEtkiGovdesi = z.object({ aciklama: metin(1000), ...beklenenSurum });
export const disKaynakKaldirGovdesi = z.object({ neden: metin(500), ...beklenenSurum });

export const disKaynakSatiri = z.object({
  id: z.number().int(), tur: z.enum(DIS_KAYNAK_TURLERI), numara: z.string().nullable(), ad: z.string(), yayin: z.string().nullable(), bolumler: z.array(z.number().int()),
  durum: z.enum(['yururlukte', 'kaldirildi']), aralikAy: z.number().int().nullable(), sonKontrol: z.iso.date().nullable(),
  // Aralığı olmayan ve kaldırılan kayıtta yoktur; hiç bakılmamışsa süre kayıt gününden sayılır.
  sonrakiKontrol: z.iso.date().nullable(), gecti: z.boolean(), etkiBekliyor: z.boolean(), surum: surumSemasi,
});
export type DisKaynakSatiri = z.output<typeof disKaynakSatiri>;
export const disKaynaklarCevabi = z.object({ kaynaklar: z.array(disKaynakSatiri), hazirlar: z.boolean() });
export type DisKaynaklarCevabi = z.output<typeof disKaynaklarCevabi>;

export const disKaynakKontrolu = z.object({
  id: z.number().int(), sonuc: z.enum(['ayni', 'degismis', 'etki']), tarih: z.iso.date(), aciklama: z.string().nullable(), kisi: z.string().nullable(), zaman: zamanSemasi,
});
export type DisKaynakKontrolu = z.output<typeof disKaynakKontrolu>;
export const disKaynakAyrintisi = z.object({
  kaynak: disKaynakSatiri,
  yayimlayan: z.string().nullable(),
  baglanti: z.string().nullable(),
  bolumAdlari: z.array(z.string()),
  kaldirma: z.object({ neden: z.string(), kaldiran: z.string().nullable(), zaman: zamanSemasi }).nullable(),
  // Yeni önce.
  kontroller: z.array(disKaynakKontrolu),
  hazirlar: z.boolean(),
});
export type DisKaynakAyrintisi = z.output<typeof disKaynakAyrintisi>;
