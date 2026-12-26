import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import { surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';
import {
  AZAMI_ON_ROTA_MADDESI, AZAMI_ON_ROTA_OPERASYONU, AZAMI_OPERASYON_MAKINESI, ON_ROTA_APARATLARI, ON_ROTA_DIS_TURLERI, ON_ROTA_DURUMLARI, ON_ROTA_OLCUM_ALETLERI,
  ON_ROTA_SERTIFIKALARI, ON_ROTA_SINIFLARI, ON_ROTA_TAKIMLARI, ON_ROTA_TEMIN_TIPLERI,
} from './proses-on-rota-sabitleri.ts';
import { OPERASYON_GRUP_KODLARI } from './istasyonlar.ts';

export * from './proses-on-rota-sabitleri.ts';

// Ön rota (3958; kararlar 1 c, 2 a, 3 a, 4 a): parçanın nasıl yapılacağının rota tablolarına yazılmayan taslağı. Detay operasyon
// satırında bir kez girilir; parça satırının sayıları (matris) sunucuda hesaplanır. "Bilinmiyor" ayrı değerdir, null "girilmedi" demektir.

const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
const kayitKimligi = z.number().int().positive().max(2147483647);
const metin = (azami: number) => z.string().trim().max(azami).nullable().transform((x) => (x === '' ? null : x));


export const onRotaOperasyonGirdisi = z.object({
  opNo: z.number().int().min(1).max(9999),
  sinif: z.enum(ON_ROTA_SINIFLARI),
  operasyonTipiId: kayitKimligi.nullable(),
  tanim: metin(120),
  disIslem: metin(120),
  disTur: z.enum(ON_ROTA_DIS_TURLERI).nullable(),
  standart: metin(120),
  istasyonId: kayitKimligi.nullable(),
  makineIdleri: z.array(kayitKimligi).max(AZAMI_OPERASYON_MAKINESI),
  aparat: z.enum(ON_ROTA_APARATLARI).nullable(),
  takim: z.enum(ON_ROTA_TAKIMLARI).nullable(),
  takimNotu: metin(200),
  olcumAleti: z.enum(ON_ROTA_OLCUM_ALETLERI).nullable(),
  ayarDk: z.number().min(0, 'Ayar süresi eksi olamaz.').max(99_999).nullable(),
  birimDk: z.number().positive('Birim süre sıfırdan büyük olmalı.').max(99_999).nullable(),
  // Süre önerisinden (4407) uygulanan değer, istemci beyanı; alanı göndermeyen eski gövde null yazar. Kayıt iki haneye yuvarlar:
  // 0,005'ten küçük birim önerisi yok sayılır (sütun sıfırdan büyük ister).
  onerilenAyarDk: z.number().min(0).max(99_999).nullable().default(null),
  onerilenBirimDk: z.number().positive().max(99_999).nullable().default(null).transform((x) => (x !== null && x < 0.005 ? null : x)),
});

const onRotaAlanlari = {
  tanim: z.string().trim().min(1, 'Parça tanımı boş olamaz.').max(200),
  malzemeNo: kayitKimligi.nullable(),
  hamMalzeme: metin(120),
  hamOlcu: metin(120),
  sartnameNotu: metin(500),
  // Üst parça (ağaç); kökte null. Alt düğüm üst başına miktar taşır, balon isteğe bağlıdır.
  ustId: kayitKimligi.nullable(),
  balonNo: z.number().int().min(1).max(9999).nullable(),
  miktar: z.number().positive('Miktar sıfırdan büyük olmalı.').max(1_000_000).nullable(),
  teminTipi: z.enum(ON_ROTA_TEMIN_TIPLERI),
  sertifikalar: z.array(z.enum(ON_ROTA_SERTIFIKALARI)).max(ON_ROTA_SERTIFIKALARI.length),
  notlar: metin(1000),
  operasyonlar: z.array(onRotaOperasyonGirdisi).max(AZAMI_ON_ROTA_OPERASYONU),
};

export const onRotaEkleGovdesi = z.object(onRotaAlanlari);
export const onRotaKaydetGovdesi = z.object({ surum: surumSemasi, ...onRotaAlanlari });
export const onRotaOnaylaGovdesi = z.object({ surum: surumSemasi });
export const onRotaParametresi = z.object({ id: kimlik });
export const onRotaYazmaCevabi = z.object({ id: z.number().int(), surum: z.number().int() });

const kunye = z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() });

// Parça satırının sayıları; operasyonlardan hesaplanır. yeniNc: kartı olan parçada onaylı NC programı olmayan iç operasyon sayısı
// (kartsız parçada null). Süre toplamları yalnız girilmiş operasyonlardandır; süresi girilmemiş operasyon sureEksik'te sayılır.
export const onRotaOzeti = z.object({
  operasyon: z.number().int(),
  torna: z.number().int(),
  freze: z.number().int(),
  besEksen: z.number().int(),
  dis: z.object({ sayi: z.number().int(), islemler: z.array(z.string()) }),
  isilIslem: z.array(z.string()),
  yuzeyKaplama: z.array(z.string()),
  yeniAparat: z.number().int(),
  yeniTakim: z.number().int(),
  yeniNc: z.number().int().nullable(),
  olcumAleti: z.number().int(),
  bilinmiyor: z.number().int(),
  ayarDk: ondalikMetinSemasi.nullable(),
  birimDk: ondalikMetinSemasi.nullable(),
  sureEksik: z.number().int(),
  makineler: z.array(z.object({ id: z.number().int(), kod: z.string() })),
  standartlar: z.array(z.string()),
});

const onRotaBasligi = {
  id: z.number().int(),
  tanim: z.string(),
  malzeme: kunye.nullable(),
  hamMalzeme: z.string().nullable(),
  hamOlcu: z.string().nullable(),
  sartnameNotu: z.string().nullable(),
  ustId: z.number().int().nullable(),
  // Kök 0; ağaçtan hesaplanır.
  seviye: z.number().int(),
  balonNo: z.number().int().nullable(),
  miktar: ondalikMetinSemasi.nullable(),
  teminTipi: z.enum(ON_ROTA_TEMIN_TIPLERI),
  sertifikalar: z.array(z.enum(ON_ROTA_SERTIFIKALARI)),
  notlar: z.string().nullable(),
  durum: z.enum(ON_ROTA_DURUMLARI),
  surum: z.number().int(),
  guncelleme: zamanSemasi,
  guncelleyen: z.string().nullable(),
  onay: zamanSemasi.nullable(),
  onaylayan: z.string().nullable(),
  ozet: onRotaOzeti,
};

// Liste ağaç sırasındadır: her kökün ardından alt düğümleri (balon, sonra kimlik sırasıyla).
export const onRotaListeCevabi = z.object({ onRotalar: z.array(z.object({ ...onRotaBasligi, iz: kayitIziSemasi.optional() })) });

export const onRotaOperasyonu = z.object({
  opNo: z.number().int(),
  sinif: z.enum(ON_ROTA_SINIFLARI),
  operasyonTipi: kunye.nullable(),
  tanim: z.string().nullable(),
  disIslem: z.string().nullable(),
  disTur: z.enum(ON_ROTA_DIS_TURLERI).nullable(),
  standart: z.string().nullable(),
  istasyon: kunye.nullable(),
  makineler: z.array(z.object({ id: z.number().int(), kod: z.string() })),
  aparat: z.enum(ON_ROTA_APARATLARI).nullable(),
  takim: z.enum(ON_ROTA_TAKIMLARI).nullable(),
  takimNotu: z.string().nullable(),
  olcumAleti: z.enum(ON_ROTA_OLCUM_ALETLERI).nullable(),
  ayarDk: ondalikMetinSemasi.nullable(),
  birimDk: ondalikMetinSemasi.nullable(),
  // Süre önerisinden uygulanan değer (4407); öneri kullanılmadıysa null.
  onerilenAyarDk: ondalikMetinSemasi.nullable(),
  onerilenBirimDk: ondalikMetinSemasi.nullable(),
  // NC programı yalnız talaşlı imalat operasyonunda olur (4183); dış ve talaşlı olmayan operasyonda false.
  ncGerekir: z.boolean(),
  // Kartı olan parçada bu OP için onaylı NC programı var mı; kartsız parçada ve NC gerekmeyen operasyonda null.
  onayliNc: z.boolean().nullable(),
});

export const onRotaCevabi = z.object({ onRota: z.object({ ...onRotaBasligi, operasyonlar: z.array(onRotaOperasyonu) }) });

// Rotaya aktarım (3958-6 b): önizleme, açılacak rota taslağının kendisidir (Reçete ve Rota aynı eşlemeyle açar). OP numaralarını
// rota verir. Hata varsa aktarılamaz; uyarı aktarımı durdurmaz (kartsız alt parça girdi olmaz).
export const onRotaAktarimCevabi = z.object({
  red: z.string().nullable(),
  hedef: z.object({ rotaId: z.number().int().nullable(), acikTaslakVar: z.boolean(), sonrakiHarf: z.string().nullable() }).nullable(),
  adimlar: z.array(z.object({
    opNo: z.number().int(),
    ad: z.string(),
    // İstasyon kodu, fason için "Fason"; kaynağı yoksa null.
    kaynak: z.string().nullable(),
    ayarDk: z.number().nullable(),
    islemDk: z.number().nullable(),
    makineler: z.array(z.string()),
    bilesenler: z.array(z.object({ kod: z.string(), miktar: z.number() })),
  })),
  hatalar: z.array(z.object({ alan: z.string(), ileti: z.string() })),
  uyarilar: z.array(z.string()),
});
export const onRotaAktarGovdesi = z.object({ surum: surumSemasi });
export const onRotaAktarCevabi = z.object({ id: z.number().int(), surum: z.number().int(), revizyonId: z.number().int(), rotaId: z.number().int() });

// Seçim listeleri: istasyonlar katalogundan aktif istasyon, makine ve operasyon tipi (ön rota yeni kayıt tanımlamaz).
export const onRotaSecenekleriCevabi = z.object({
  istasyonlar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })),
  makineler: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), istasyonId: z.number().int().nullable() })),
  // Grup formda listeyi böler ve talaşlıya özgü alanları (sınıf, takım, makine) yalnız talaşlı imalatta gösterir (4183).
  // Varsayılan istasyon (4313-8): tip seçilince boş istasyon bununla dolar; tipin varsayılanı yoksa ya da istasyon pasifse null.
  operasyonTipleri: z.array(z.object({
    id: z.number().int(), kod: z.string(), ad: z.string(), grup: z.enum(OPERASYON_GRUP_KODLARI), varsayilanIstasyonId: z.number().int().nullable(),
  })),
});

// eBOM madde listesi (4187 a): sütunlar kullanıcının Excel tablosunun sırasıyla. Operasyon değildir; matris sayılarına girmez.
// Liste bütün yazılır (hücrede düzenleme, yapıştırma ve toplu işlem ekranda birikir, Kaydet tek istekle gönderir).
export const onRotaMaddesi = z.object({
  maddeNo: z.number().int().min(1).max(9999),
  kritiklik: z.number().int().min(1, 'Kritiklik 1-99 arası olmalı.').max(99, 'Kritiklik 1-99 arası olmalı.').nullable(),
  tur: metin(120),
  aciklama: z.string().trim().min(1, 'Açıklama boş olamaz.').max(2000),
  islemTuru: metin(120),
  islem: metin(200),
  adet: z.number().positive('Adet sıfırdan büyük olmalı.').max(1_000_000).nullable(),
  stokOlculeri: metin(120),
  operasyon: metin(200),
  ayarDk: z.number().min(0, 'Ayar süresi eksi olamaz.').max(99_999).nullable(),
  islemDk: z.number().min(0, 'İşlem süresi eksi olamaz.').max(99_999).nullable(),
  notlar: metin(1000),
  tezgah: metin(120),
  standart: metin(500),
  talimat: metin(2000),
});
export const onRotaMaddeleriKaydetGovdesi = z.object({ surum: surumSemasi, maddeler: z.array(onRotaMaddesi).max(AZAMI_ON_ROTA_MADDESI) });
export const onRotaMaddeleriCevabi = z.object({
  id: z.number().int(),
  surum: z.number().int(),
  durum: z.enum(ON_ROTA_DURUMLARI),
  maddeler: z.array(onRotaMaddesi.extend({ adet: ondalikMetinSemasi.nullable(), ayarDk: ondalikMetinSemasi.nullable(), islemDk: ondalikMetinSemasi.nullable() })),
});

export type OnRotaOperasyonGirdisi = z.output<typeof onRotaOperasyonGirdisi>;
export type OnRotaEkleGovdesi = z.input<typeof onRotaEkleGovdesi>;
export type OnRotaKaydetGovdesi = z.input<typeof onRotaKaydetGovdesi>;
export type OnRotaYazmaCevabi = z.output<typeof onRotaYazmaCevabi>;
export type OnRotaOzeti = z.output<typeof onRotaOzeti>;
export type OnRotaListeCevabi = z.output<typeof onRotaListeCevabi>;
export type OnRotaOperasyonu = z.output<typeof onRotaOperasyonu>;
export type OnRotaCevabi = z.output<typeof onRotaCevabi>;
export type OnRotaSecenekleriCevabi = z.output<typeof onRotaSecenekleriCevabi>;
export type OnRotaAktarimCevabi = z.output<typeof onRotaAktarimCevabi>;
export type OnRotaAktarCevabi = z.output<typeof onRotaAktarCevabi>;
export type OnRotaMaddesiGirdisi = z.input<typeof onRotaMaddesi>;
export type OnRotaMaddeleriKaydetGovdesi = z.input<typeof onRotaMaddeleriKaydetGovdesi>;
export type OnRotaMaddeleriCevabi = z.output<typeof onRotaMaddeleriCevabi>;
