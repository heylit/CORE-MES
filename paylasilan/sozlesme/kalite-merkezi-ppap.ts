import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';

// PPAP dosyası (3975; 1 b Klasör, 2 a parça ve revizyon başına Kalite Merkezi'nde). Dosya bir resmin (parça revizyonunun) sunumudur.
// Okuma `kalite-merkezi.oku`; dosya açma, seviye ve öğe işareti `kalite-merkezi.yaz`; PSW durumu `kalite-merkezi.onayla`.

export const PPAP_OGE_SAYISI = 18;
export const PPAP_SEVIYE_VARSAYILAN = 3;
export const PPAP_NEDENLERI = ['yeni-parca', 'muhendislik-degisikligi', 'proses-degisikligi', 'malzeme-tedarikci', 'tezgah-tasima', 'diger'] as const;
export const PPAP_PSW_DURUMLARI = ['hazirlaniyor', 'gonderildi', 'onaylandi', 'sartli', 'ret'] as const;
// Elle işaret: kaynağı olmayan öğe bununla kapanır; "gerekmez" her öğede geçerlidir.
export const PPAP_ELLE_DURUMLARI = ['bekliyor', 'tamam', 'gerekmez'] as const;
// Okunan durum: kaynaktan ya da elle; bilinmiyorsa null.
export const PPAP_OGE_DURUMLARI = ['tamam', 'eksik', 'bekliyor', 'gerekmez'] as const;
// Seviyenin öğe başına gereği: gönder (müşteriye sunulur), sakla (atölyede tutulur, istenince gösterilir). Seviye 4'te müşteri belirler;
// belirlenmemiş öğe `musteri` döner.
export const PPAP_GEREKLERI = ['gonder', 'sakla', 'musteri'] as const;
export const PPAP_MUSTERI_GEREKLERI = ['gonder', 'sakla'] as const;
export const PPAP_KAYNAKLARI = ['resim', 'proses', 'pfmea', 'msa', 'psw', 'elle'] as const;

const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
const istegeMetin = (azami: number) =>
  z.string().max(azami, `En çok ${String(azami)} karakter.`).nullish().transform((m) => {
    const kirpik = m?.trim();
    return kirpik ? kirpik : null;
  });

export const ppapSeviyeSemasi = z.number().int().min(1, 'Seviye 1-5 arasıdır.').max(5, 'Seviye 1-5 arasıdır.');
export const ppapDosyaParametresi = z.object({ id: kimlik });
export const ppapOgeParametresi = ppapDosyaParametresi.extend({ oge: z.coerce.number<number>().int().min(1).max(PPAP_OGE_SAYISI) });
export const ppapListeSorgusu = z.object({ malzemeNo: kimlik.optional() });

export const ppapAcGovdesi = z.object({
  resimId: z.number().int().positive().max(2147483647),
  seviye: ppapSeviyeSemasi.default(PPAP_SEVIYE_VARSAYILAN),
  neden: z.enum(PPAP_NEDENLERI),
  aciklama: istegeMetin(500),
});
export const ppapSeviyeGovdesi = z.object({ seviye: ppapSeviyeSemasi, ...beklenenSurum });
export const ppapPswGovdesi = z.object({ durum: z.enum(PPAP_PSW_DURUMLARI), ...beklenenSurum });
// Elle işaret ve seviye 4 gereği birlikte yazılır; null işareti kaldırır.
export const ppapOgeGovdesi = z.object({
  durum: z.enum(PPAP_ELLE_DURUMLARI).nullable(),
  musteriGeregi: z.enum(PPAP_MUSTERI_GEREKLERI).nullable(),
  aciklama: istegeMetin(500),
  ...beklenenSurum,
});

export const ppapOgeSemasi = z.object({
  oge: z.number().int(),
  ad: z.string(),
  gerek: z.enum(PPAP_GEREKLERI),
  kaynak: z.enum(PPAP_KAYNAKLARI),
  durum: z.enum(PPAP_OGE_DURUMLARI).nullable(),
  // Kaynağın kısa özeti ("Rev B, 42 balon"); bilinmiyorsa null.
  ozet: z.string().nullable(),
  // Kaynak sayfası; elle öğede null.
  yol: z.string().nullable(),
  elleDurum: z.enum(PPAP_ELLE_DURUMLARI).nullable(),
  musteriGeregi: z.enum(PPAP_MUSTERI_GEREKLERI).nullable(),
  aciklama: z.string().nullable(),
  guncelleyenAd: z.string().nullable(),
  guncelleme: zamanSemasi.nullable(),
});

const dosyaOzetiAlanlari = {
  id: z.number().int(),
  resimId: z.number().int(),
  malzemeNo: z.number().int(),
  parcaKodu: z.string().nullable(),
  parcaAdi: z.string().nullable(),
  revizyon: z.string().nullable(),
  seviye: z.number().int(),
  neden: z.enum(PPAP_NEDENLERI),
  pswDurumu: z.enum(PPAP_PSW_DURUMLARI),
  acilis: zamanSemasi,
};
export const ppapDosyaOzetiSemasi = z.object(dosyaOzetiAlanlari);
export const ppapListeCevabi = z.object({ dosyalar: z.array(ppapDosyaOzetiSemasi) });

export const ppapDosyaCevabi = z.object({
  dosya: z.object({
    ...dosyaOzetiAlanlari,
    aciklama: z.string().nullable(),
    acanAd: z.string().nullable(),
    surum: surumSemasi,
    // Onaylanan ya da reddedilen dosya kapalıdır: seviye ve öğe yazılmaz.
    kapali: z.boolean(),
    // Gönderilecek öğelerden (gerekmez dışında) hazır olanlar; seviye 4'te belirlenmemiş öğe sayılmaz.
    gonderilecek: z.number().int(),
    hazir: z.number().int(),
  }),
  ogeler: z.array(ppapOgeSemasi),
});

// Dosya açılacak resimler: etkin, eski olmayan teknik resimler ve açık dosyası (varsa).
export const ppapAdayCevabi = z.object({
  resimler: z.array(z.object({
    resimId: z.number().int(),
    malzemeNo: z.number().int(),
    parcaKodu: z.string().nullable(),
    parcaAdi: z.string().nullable(),
    revizyon: z.string().nullable(),
    acikDosyaId: z.number().int().nullable(),
  })),
});

export type PpapNedeni = (typeof PPAP_NEDENLERI)[number];
export type PpapPswDurumu = (typeof PPAP_PSW_DURUMLARI)[number];
export type PpapElleDurumu = (typeof PPAP_ELLE_DURUMLARI)[number];
export type PpapOgeDurumu = (typeof PPAP_OGE_DURUMLARI)[number];
export type PpapGeregi = (typeof PPAP_GEREKLERI)[number];
export type PpapMusteriGeregi = (typeof PPAP_MUSTERI_GEREKLERI)[number];
export type PpapKaynagi = (typeof PPAP_KAYNAKLARI)[number];
export type PpapOgesi = z.output<typeof ppapOgeSemasi>;
export type PpapDosyaOzeti = z.output<typeof ppapDosyaOzetiSemasi>;
export type PpapListeCevabi = z.output<typeof ppapListeCevabi>;
export type PpapDosyaCevabi = z.output<typeof ppapDosyaCevabi>;
export type PpapAdayCevabi = z.output<typeof ppapAdayCevabi>;
export type PpapAcGovdesi = z.input<typeof ppapAcGovdesi>;
export type PpapOgeGovdesi = z.input<typeof ppapOgeGovdesi>;
