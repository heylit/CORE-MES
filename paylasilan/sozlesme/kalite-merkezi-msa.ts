import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';

// 3848-4 (APQP alt aracı): ölçüm sistemi analizi, GRR çalışması (ortalama-açıklık yöntemi). Çalışma bir resmin (revizyonun) bir
// balonu (karakteristiği) içindir; parça x operatör x tekrar ölçümü girilir, sonuç sunucuda saf kuralla hesaplanır, kayıtta tutulmaz.
// Sınırlar ortalama-açıklık yönteminin tablo sabitlerinin olduğu aralıktır.
export const KM_MSA_PARCA = { enAz: 2, enCok: 10 } as const;
export const KM_MSA_OPERATOR = { enAz: 2, enCok: 3 } as const;
export const KM_MSA_TEKRAR = { enAz: 2, enCok: 3 } as const;
export const KM_MSA_DURUMLARI = ['yeterli', 'sartli', 'yetersiz'] as const;
export type KmMsaDurumu = (typeof KM_MSA_DURUMLARI)[number];

const tamSayi = z.number().int().positive().max(2147483647);
// Boş hücre girilmemiş ölçümdür; çalışma yarım kaydedilebilir, sonuç yalnız bütün hücreler doluyken hesaplanır.
const olcum = z.number().finite().gte(-1e9).lte(1e9).nullable();
// olcumler[operatör][parça][tekrar]
export const kmMsaOlcumleri = z.array(z.array(z.array(olcum).max(KM_MSA_TEKRAR.enCok)).max(KM_MSA_PARCA.enCok)).max(KM_MSA_OPERATOR.enCok);

export const kmMsaSorgusu = z.object({ resimId: z.coerce.number<number>().int().positive().max(2147483647) });
export const kmMsaParametresi = z.object({ calismaId: z.coerce.number<number>().int().positive().max(2147483647) });

// Yeni çalışmada surum null; değiştirmede okunan sürüm. Operatör etiketi kısa ad ya da harftir (A, B, C).
export const kmMsaGovdesi = z.object({
  resimId: tamSayi,
  balonNo: tamSayi,
  alet: z.string().trim().max(200).nullable().transform((v) => (v === '' ? null : v)),
  parcaSayisi: z.number().int().min(KM_MSA_PARCA.enAz).max(KM_MSA_PARCA.enCok),
  tekrarSayisi: z.number().int().min(KM_MSA_TEKRAR.enAz).max(KM_MSA_TEKRAR.enCok),
  operatorler: z.array(z.string().trim().min(1).max(40)).min(KM_MSA_OPERATOR.enAz).max(KM_MSA_OPERATOR.enCok),
  olcumler: kmMsaOlcumleri,
  surum: surumSemasi.nullable(),
});
export type KmMsaGovdesi = z.input<typeof kmMsaGovdesi>;
export const kmMsaKaldirGovdesi = z.object({ surum: surumSemasi });

export const kmMsaSonucu = z.object({
  ev: z.number(), av: z.number(), grr: z.number(), pv: z.number(), tv: z.number(),
  // Toplam değişkenlik sıfırsa yüzdeler, GRR sıfırsa ndc tanımsızdır (null).
  yuzdeEv: z.number().nullable(), yuzdeAv: z.number().nullable(), yuzdeGrr: z.number().nullable(), yuzdePv: z.number().nullable(),
  // Tolerans balonun alt ve üst sınırından; biri yoksa null.
  tolerans: z.number().nullable(), yuzdeGrrTolerans: z.number().nullable(), ndc: z.number().int().nullable(),
});
export type KmMsaSonucu = z.output<typeof kmMsaSonucu>;

// Eşikler Sistem Ayarları'ndandır; boş eşik "değerlendirilmez" demektir (durum null).
export const kmMsaEsikleri = z.object({ yeterli: z.number().nullable(), sinir: z.number().nullable(), ndcEnAz: z.number().nullable() });
export type KmMsaEsikleri = z.output<typeof kmMsaEsikleri>;

export const kmMsaCalismasi = z.object({
  id: z.number().int(),
  resimId: z.number().int(),
  balonNo: z.number().int(),
  // Balon bu revizyonda kaldırıldıysa null.
  olcu: z.string().nullable(),
  alet: z.string().nullable(),
  parcaSayisi: z.number().int(),
  tekrarSayisi: z.number().int(),
  operatorler: z.array(z.string()),
  olcumler: kmMsaOlcumleri,
  sonuc: kmMsaSonucu.nullable(),
  durum: z.enum(KM_MSA_DURUMLARI).nullable(),
  surum: surumSemasi,
  guncellendi: zamanSemasi,
  // Yalnız listede gelir (5047).
  iz: kayitIziSemasi.optional(),
});
export type KmMsaCalismasi = z.output<typeof kmMsaCalismasi>;

export const kmMsaCevabi = z.object({ calismalar: z.array(kmMsaCalismasi), esikler: kmMsaEsikleri });
export type KmMsaCevabi = z.output<typeof kmMsaCevabi>;
export const kmMsaCalismaCevabi = z.object({ calisma: kmMsaCalismasi });
export const kmMsaKaldirCevabi = z.object({ kaldirildi: z.literal(true) });
