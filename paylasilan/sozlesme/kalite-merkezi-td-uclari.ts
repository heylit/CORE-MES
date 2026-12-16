import { z } from 'zod';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { dosyaOzeti } from './dosya.ts';
import { TD_DURUMLARI, TD_KAYNAKLARI, TD_MUAFIYET_TURLERI, TD_UYARILARI } from './kalite-merkezi-tedarikci-degerlendirmesi.ts';

// 4513: tedarikçi değerlendirme uçlarının şemaları. Puan yoksa null; sıfır yazılmaz. Durumu olmayan firma "Değerlendirme yok" (null).
export const tdListeSatiri = z.object({
  id: z.number().int().positive(),
  kod: z.string().nullable(),
  ad: z.string(),
  durum: z.enum(TD_DURUMLARI).nullable(),
  kaynak: z.enum(TD_KAYNAKLARI).nullable(),
  ilkPuan: z.number().nullable(),
  anlikPuan: z.number().nullable(),
  sonrakiDegerlendirme: tarihSemasi.nullable(),
  // D5: şartlı onayda DF bitişi, son onaylı değerlendirmedeki en erken belge bitişi ve uyarılar; yoksa null / boş.
  dfBitis: tarihSemasi.nullable(),
  belgeBitis: tarihSemasi.nullable(),
  uyarilar: z.array(z.enum(TD_UYARILARI)),
});
export type TdListeSatiri = z.output<typeof tdListeSatiri>;
export const tdListeCevabi = z.object({ firmalar: z.array(tdListeSatiri) });
export type TdListeCevabi = z.output<typeof tdListeCevabi>;

// 4513 D2: firmanın sicil kartı ve ilk değerlendirme formu (TL.002 FR.003).
const yolSayisi = z.coerce.number<number>().int().positive().max(2147483647);
export const tdFirmaParametresi = z.object({ firmaId: yolSayisi });
export const tdDegerlendirmeParametresi = z.object({ id: yolSayisi });
export const tdBelgeParametresi = z.object({ id: yolSayisi, ozet: dosyaOzeti });

const soruNo = z.string().regex(/^(10|[1-9])\.(1[0-3]|[1-9])$/);
export const tdCevap = z.object({
  soruNo,
  cevap: z.enum(['evet', 'hayir', 'ud']),
  gerekce: z.string().trim().min(1).max(300).nullable(),
  belgeKimligi: dosyaOzeti.nullable(),
  gecerlilikBitis: tarihSemasi.nullable(),
});
export type TdCevap = z.output<typeof tdCevap>;
// Yalnız değişen cevaplar gelir; boş bırakılan soru gönderilmez (cevap silinmez, taslakta değiştirilir).
export const tdCevapGovdesi = z.object({ surum: z.number().int().positive(), cevaplar: z.array(tdCevap).min(1).max(56) });
export type TdCevapGovdesi = z.output<typeof tdCevapGovdesi>;
export const tdCevapCevabi = z.object({ surum: z.number().int().positive(), puan: z.number().nullable() });
export const tdAcCevabi = z.object({ id: z.number().int().positive(), surum: z.number().int().positive() });
export const tdBelgeGovdesi = z.object({ ozet: dosyaOzeti, ad: z.string().trim().min(1).max(200) });
export const tdBelgeCevabi = z.object({ ozet: z.string(), ad: z.string(), boyut: z.number().int().nonnegative(), tur: z.string() });
export type TdBelgeCevabi = z.output<typeof tdBelgeCevabi>;

const tdAsama = z.enum(['taslak', 'onay_bekliyor', 'onaylandi', 'geri_gonderildi']);
export const tdAyrintiCevabi = z.object({
  firma: z.object({ id: z.number().int().positive(), kod: z.string().nullable(), ad: z.string() }),
  durum: z.enum(TD_DURUMLARI).nullable(),
  kaynak: z.enum(TD_KAYNAKLARI).nullable(),
  ilkPuan: z.number().nullable(),
  anlikPuan: z.number().nullable(),
  sonrakiDegerlendirme: tarihSemasi.nullable(),
  // D4: elle durum değişikliğinin beklediği sürüm (durum satırı yoksa null) ve onaylı muafiyetin türü.
  durumSurumu: z.number().int().positive().nullable(),
  muafiyetTuru: z.enum(TD_MUAFIYET_TURLERI).nullable(),
  muafiyetler: z.array(z.object({
    id: z.number().int().positive(),
    tur: z.enum(TD_MUAFIYET_TURLERI),
    kanit: z.object({ ozet: z.string(), ad: z.string().nullable() }),
    bitis: tarihSemasi.nullable(),
    asama: z.enum(['oneri', 'onaylandi', 'reddedildi']),
    oneren: z.string().nullable(),
    oneri: zamanSemasi,
    kararVeren: z.string().nullable(),
    karar: zamanSemasi.nullable(),
    surum: z.number().int().positive(),
    // İsteyen kişi öneriyi yaptı: karar veremez (dört göz; sunucu ayrıca denetler).
    onerenMi: z.boolean(),
  })),
  // Açık (onaylanmamış) değerlendirme; yoksa son onaylanan; hiç yoksa null.
  degerlendirme: z.object({
    id: z.number().int().positive(),
    tur: z.enum(['ilk', 'yeniden']),
    asama: tdAsama,
    surum: z.number().int().positive(),
    cevaplar: z.array(tdCevap.extend({ belgeAdi: z.string().nullable() })),
    degerlendirenler: z.array(z.string()),
    gonderen: z.string().nullable(),
    gonderim: zamanSemasi.nullable(),
    // Geri gönderme gerekçesi; yoksa null.
    aciklama: z.string().nullable(),
    // İsteyen kişi bu değerlendirmede cevap yazdı ya da onaya gönderdi: onaylayamaz (dört göz; sunucu ayrıca denetler).
    degerlendirenMi: z.boolean(),
  }).nullable(),
  durumGecmisi: z.array(z.object({
    id: z.number().int().positive(),
    oncekiDurum: z.enum(TD_DURUMLARI).nullable(),
    durum: z.enum(TD_DURUMLARI),
    gerekce: z.string().nullable(),
    kisi: z.string().nullable(),
    zaman: zamanSemasi,
  })),
  gecmis: z.array(z.object({
    id: z.number().int().positive(),
    tur: z.enum(['ilk', 'yeniden']),
    asama: tdAsama,
    puan: z.number().nullable(),
    sonuc: z.enum(['onayli', 'sartli_onayli', 'uygun_degil']).nullable(),
    olusturma: zamanSemasi,
    olusturan: z.string().nullable(),
    onaylayan: z.string().nullable(),
    onay: zamanSemasi.nullable(),
  })),
});
export type TdAyrintiCevabi = z.output<typeof tdAyrintiCevabi>;

export const tdSurumGovdesi = z.object({ surum: z.number().int().positive() });
export const tdGeriGonderGovdesi = z.object({ surum: z.number().int().positive(), gerekce: z.string().trim().min(1).max(1000) });
export const tdSurumCevabi = z.object({ surum: z.number().int().positive() });

// D4: muafiyet (kurum, EYDEP >= 70, müşteri yönlendirmeli). Kanıt önce firma muafiyet belgesi olarak yüklenir; EYDEP bitişsiz olmaz.
export const tdMuafiyetGovdesi = z.object({ tur: z.enum(TD_MUAFIYET_TURLERI), kanitOzeti: dosyaOzeti, bitis: tarihSemasi.nullable() });
export type TdMuafiyetGovdesi = z.output<typeof tdMuafiyetGovdesi>;
export const tdMuafiyetParametresi = z.object({ id: yolSayisi });
export const tdMuafiyetKarariGovdesi = z.object({ surum: z.number().int().positive(), karar: z.enum(['onayla', 'reddet']) });
export const tdFirmaBelgeParametresi = z.object({ firmaId: yolSayisi, ozet: dosyaOzeti });
// Askıya alma, listeden çıkarma ve yeniden açma gerekçesiz olmaz; sürüm firma durum satırınındır (satır yoksa null).
export const tdElleDurumGovdesi = z.object({ surum: z.number().int().positive().nullable(), gerekce: z.string().trim().min(1).max(1000) });
export type TdElleDurumGovdesi = z.output<typeof tdElleDurumGovdesi>;
