import { z } from 'zod';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { SORUN_TURLERI, SORUN_DURUMLARI, SORUN_SUZGECLERI, SORUN_EYLEMLERI, SORUN_GIDISAT_GUN } from '../sorun-degerleri.ts';
import { zamanSemasi } from '../zaman.ts';

// Sorunlar (kart 5110 D1): ekran hatası, sunucu hatası, takılma, kapanma ve düşen iş tek listede, durumuyla.
const sayi = z.number().int().nonnegative();

export const sorunlarSorgusu = z.object({
  ...sayfaSorguAlanlari,
  suzgec: z.enum(SORUN_SUZGECLERI).default('acik'),
  ara: z.string().trim().max(100).default(''),
});

export const sorunSatiriSemasi = z.object({
  id: z.number().int().positive(),
  tur: z.enum(SORUN_TURLERI),
  // Metnin kalıbını seçen neden kodu.
  neden: z.string(),
  baslik: z.string(),
  sayfa: z.string().nullable(),
  uc: z.string().nullable(),
  durum: z.enum(SORUN_DURUMLARI),
  // "Düzeltme bu sürümde mi?" sorusu bekliyor.
  surumSorusu: z.boolean(),
  kez: sayi,
  // Kişiye bağlı değilse 0; `SORUN_KISI_EN_COK`tan büyükse "50+".
  kisiSayisi: sayi,
  ilkAn: zamanSemasi,
  // Bilinmiyorsa null.
  ilkSurum: z.string().nullable(),
  sonAn: zamanSemasi,
  sonSurum: z.string().nullable(),
  // Son 14 günün günlük sayıları, eskiden yeniye; sonuncusu bugün.
  gunler: z.array(sayi).length(SORUN_GIDISAT_GUN),
});

export const sorunlarCevabi = listeCevapSemasi(sorunSatiriSemasi).extend({
  // `bakilacak`: henüz bakılmamış, geri gelmiş ya da cevap bekleyen sorun; "Bakılıyor" olan girmez.
  sayilar: z.object({ acik: sayi, geri: sayi, bekleyen: sayi, bakilacak: sayi }),
  // Son 24 saatte görülen ayrı sorun; yok sayılanlar girmez.
  son24Saat: sayi,
  // Sunucu açıldığından beri kaydedilemeyen görülme sayısı ve listenin yer kalmayacak kadar dolu olup olmadığı.
  kaydedilemeyen: sayi,
  dolu: z.boolean(),
});

// Hatadan önceki istekler: uç kalıbı, durum kodu ve süre; adres, sorgu ve gövde taşımaz.
export const sorunAdimiSemasi = z.object({
  an: zamanSemasi,
  yontem: z.string(),
  uc: z.string().nullable(),
  durum: z.number().int(),
  sureMs: sayi,
  kez: z.number().int().positive(),
});

export const sorunOrnegiSemasi = z.object({
  an: zamanSemasi,
  kisiId: z.number().int().nullable(),
  surum: z.string().nullable(),
  hataKodu: z.string().nullable(),
  ileti: z.string().nullable(),
  yigin: z.string().nullable(),
  // Kişiye bağlı olmayan ya da adımı bilinmeyen örnekte null.
  adimlar: z.array(sorunAdimiSemasi).nullable(),
});

export const sorunAyrintisiSemasi = sorunSatiriSemasi.extend({
  not: z.string().nullable(),
  duzeltmeAn: zamanSemasi.nullable(),
  duzeltmeCommit: z.string().nullable(),
  // Düzeltmeyi içeren sürümle, sorun görülmeden geçen gün.
  izlenenGun: sayi,
  // İzleme başlayalı o ekranın açılması ya da o uca gelen istek; ölçülemeyen sorunda ve izlenmeyende null.
  kullanim: sayi.nullable(),
  yokEsik: z.number().int().positive().nullable(),
  eylemler: z.array(z.enum(SORUN_EYLEMLERI)),
  ornekler: z.array(sorunOrnegiSemasi),
  surum: surumSemasi,
});

export const sorunParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });

export const sorunDurumGovdesi = z.discriminatedUnion('eylem', [
  z.object({ ...beklenenSurum, eylem: z.enum(['bak', 'yeniden-ac', 'coz', 'surum-evet', 'surum-hayir']) }),
  z.object({
    ...beklenenSurum, eylem: z.literal('duzeltildi'),
    // Boş bırakılabilir: o zaman düzeltmenin hangi sürümde olduğu kişiye sorulur.
    commit: z.string().trim().toLowerCase().regex(/^[0-9a-f]{7,40}$/, 'Düzeltme numarası 7 ile 40 arası harf ve rakamdır (0-9, a-f). Bilmiyorsanız boş bırakın.').nullable(),
  }),
  z.object({ ...beklenenSurum, eylem: z.literal('yok-say'), neden: z.string().trim().min(1, 'Neden yok saydığınızı yazın.').max(1000) }),
]);
export const sorunNotGovdesi = z.object({ ...beklenenSurum, not: z.string().trim().min(1, 'Not boş olamaz.').max(1000) });

// Geliştirme paketi: serbest metinler yalnız kişi işaretlerse girer.
const evetMi = z.enum(['0', '1']).default('0').transform((d) => d === '1');
export const sorunPaketiSorgusu = z.object({ ileti: evetMi, not: evetMi });
export const sorunPaketiGovdesi = z.object({ ileti: z.boolean(), not: z.boolean() });
export const sorunPaketiCevabi = z.object({
  dosyaAdi: z.string(),
  metin: z.string(),
  // Eklenebilecek metinlerin pakete girecek hâli; yoksa null.
  ileti: z.string().nullable(),
  not: z.string().nullable(),
});

export const SURUM_LISTESI_EN_COK = 20;
export const surumlerCevabi = z.object({
  // Çalışan sürüm; bilinmiyorsa (elle kurulum) null, o zaman aşağıdaki iki sayı da null.
  calisan: z.string().nullable(),
  // Çalışan sürümün ilk açılışından beri geri gelen ve düzeltmesi kurulup izlenen sorun.
  geriGelen: sayi.nullable(),
  duzelen: sayi.nullable(),
  // En yeni kurulum üstte.
  satirlar: z.array(z.object({
    commit: z.string(),
    yayin: z.string().nullable(),
    ilkAcilis: zamanSemasi,
    // Bu sürümün açılışı ile sonraki sürümün açılışı arasında ilk kez görülen sorun; yok sayılan girmez.
    yeniSorun: sayi,
  })),
});

export type SurumlerCevabi = z.output<typeof surumlerCevabi>;
export type SorunAdimi = z.output<typeof sorunAdimiSemasi>;
export type SorunPaketi = z.output<typeof sorunPaketiCevabi>;
export type SorunPaketiSecimi = z.output<typeof sorunPaketiGovdesi>;
export type SorunlarSorgusu = z.output<typeof sorunlarSorgusu>;
export type SorunSatiri = z.output<typeof sorunSatiriSemasi>;
export type SorunlarCevabi = z.output<typeof sorunlarCevabi>;
export type SorunAyrintisi = z.output<typeof sorunAyrintisiSemasi>;
export type SorunOrnegi = z.output<typeof sorunOrnegiSemasi>;
export type SorunDurumGovdesi = z.output<typeof sorunDurumGovdesi>;
