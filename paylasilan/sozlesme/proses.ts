import { z } from 'zod';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { ondalikMetinSemasi } from '../ondalik.ts';
import type { PfmeaOnceligi } from '../pfmea.ts';
import { surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// Parça proses dosyası (3277-5 a, 3290): parçanın proses zinciri tek ekranda; düzenleme sahibi modüldedir.
// Halkaların durumu sahibin okumasından türer; NC program, takım ve bağlama halkası Proses'in kendi NC/CAM kaydındandır (3800).

const kimlik = z.coerce.number<number>().int().positive().max(2147483647);
// rev: gösterilecek teknik resim revizyon kodu; verilmezse yürürlükteki parça revizyonu, o da yoksa en son yayındaki çizim revizyonu.
export const prosesParcaSorgusu = z.object({ malzemeNo: kimlik, rev: z.string().trim().min(1).max(20).optional() });

export const PROSES_HALKALARI = ['cizim', 'rota', 'nc', 'takim', 'baglama', 'kurulum', 'kontrol', 'ilk-parca'] as const;
// tamam: sahibinde onaylı ya da yürürlükte; eksik: var ama bir parçası eksik ya da eski; yok: hiç kayıt yok;
// gerekmez: bu parça için henüz istenmiyor (ör. açık emir yok); kaynak-yok: CORE MES'te bu halkanın parça düzeyinde okunacağı yer yok.
export const PROSES_HALKA_DURUMLARI = ['tamam', 'eksik', 'yok', 'gerekmez', 'kaynak-yok'] as const;

export const prosesHalkasi = z.object({
  anahtar: z.enum(PROSES_HALKALARI),
  durum: z.enum(PROSES_HALKA_DURUMLARI),
  ozet: z.string().nullable(),
  sahip: z.string(),
  // Düzenlemenin açıldığı sahip sayfası; kaynağı olmayanda null.
  yol: z.string().nullable(),
});

export const prosesOperasyonu = z.object({
  opNo: z.number().int(),
  // Operasyonun kalıcı kimliği: OP numarası revizyonda yeniden dizilir, kimlik değişmez. Okunamazsa null.
  operasyonId: z.number().int().nullable(),
  ad: z.string(),
  fason: z.boolean(),
  // Adımın kaynağı (makine, istasyon ya da kişi) kodu, yoksa adı; fason ve kaynaksız adımda null.
  tezgah: z.string().nullable(),
  ayarSuresiDk: z.string().nullable(),
  birimSureDk: z.string().nullable(),
  // Rotanın kabul bekleyen işlem ölçümlerinin ortancası (rota Süreler ekranıyla aynı pencere); ölçüm yoksa null.
  gercek: z.object({ ortancaDk: z.string(), n: z.number().int() }).nullable(),
  // Operasyonun numune planının kapsadığı balon sayısı; planı olmayan op'ta null.
  karakteristik: z.number().int().nullable(),
  talimat: z.boolean(),
  numunePlani: z.boolean(),
  // 3848-6 akış şeması: parçanın güncel resimlerinde bu operasyonun oluşturduğu (karakteristik matrisi) ve kontrol ettiği
  // (balon grubu ataması) karakteristik sayısı; operasyon kimliği okunamazsa null.
  olusan: z.number().int().nullable(),
  kontrolEdilen: z.number().int().nullable(),
});

/* ---------------- NC/CAM program kaydı (3800) ---------------- */

export const NC_KONTROLLERI = ['heidenhain', 'iso'] as const;
// taslak: yazılıyor; dogrulandi: ilk parçada denendi; onayli: üretimde kullanılır; eski: artık kullanılmaz (silinmez).
export const NC_DURUMLARI = ['taslak', 'dogrulandi', 'onayli', 'eski'] as const;
// 4996: rotada, rotadan kalkmış ya da (eski kayıtta) hangi operasyona ait olduğu bilinmiyor.
export const NC_OPERASYON_DURUMLARI = ['rotada', 'kalkan', 'belirsiz'] as const;

const kayitKimligi = z.number().int().positive().max(2147483647);
const istegeBagliMetin = (azami: number) => z.string().trim().max(azami).nullable().transform((x) => (x === '' ? null : x));
const revizyonKodu = z.string().trim().max(20).nullable().transform((x) => (x === '' ? null : x));

const ncTakimGirdisi = z.object({
  tNo: z.string().trim().toUpperCase().regex(/^T?[0-9]{1,4}$/, 'Takım numarası T ve en çok dört rakamdır (T12).')
    .transform((x) => (x.startsWith('T') ? x : `T${x}`)),
  malzemeId: kayitKimligi,
  tutucu: istegeBagliMetin(80),
  cikintiMm: z.number().positive('Çıkıntı sıfırdan büyük olmalı.').max(999_999).nullable(),
  islem: istegeBagliMetin(40),
});
const ncAparatGirdisi = z.object({ malzemeId: kayitKimligi, aciklama: istegeBagliMetin(200) });

const ncProgramAlanlari = {
  // 4077 a: tezgâhtaki numara ya da dosya adı; bütün programlarda tekil. Eski kayıtta boş olabilir, yazılırken istenir (eski yapma hariç).
  programKimligi: z.string().trim().max(60, 'Program kimliği en çok 60 karakterdir.').nullable().transform((x) => (x === '' ? null : x)),
  revizyonKodu,
  ad: z.string().trim().min(1, 'Program adı boş olamaz.').max(120),
  kontrol: z.enum(NC_KONTROLLERI).nullable(),
  makineId: kayitKimligi.nullable(),
  camYazilimi: istegeBagliMetin(80),
  camDosyasi: istegeBagliMetin(255),
  sifirNoktasi: istegeBagliMetin(200),
  cevrimSuresiDk: z.number().positive('Çevrim süresi sıfırdan büyük olmalı.').max(99_999).nullable(),
  durum: z.enum(NC_DURUMLARI),
  aciklama: istegeBagliMetin(500),
  takimlar: z.array(ncTakimGirdisi).max(200),
  aparatlar: z.array(ncAparatGirdisi).max(50),
};

// Ön rota (eBOM) operasyonu bağı (4077 a): program ön rotanın serbest operasyon dizisindeki bir OP'ye bağlanır.
const onRotaBagi = z.object({ onRotaId: kayitKimligi, opNo: z.number().int().min(1).max(9999) });
// Parça kartı ya da ön rota bağından biri gerekir; rota operasyonu parça kartıyla verilir.
export const ncProgramEkleGovdesi = z.object({
  // Rota operasyonu kimliğiyle gelir (4996); alanın hiç gelmemesi eski sayfadır ve reddedilir.
  malzemeNo: kayitKimligi.nullable(), operasyonId: kayitKimligi.nullable(), onRota: onRotaBagi.nullable(), ...ncProgramAlanlari,
});
export const ncProgramKaydetGovdesi = z.object({ surum: surumSemasi, ...ncProgramAlanlari });
export const ncProgramParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const ncProgramYazmaCevabi = z.object({ id: z.number().int(), surum: z.number().int() });
// Onay (3923-5): okunan sürümle; yalnız doğrulanmış program.
// emirsizOnay: değişiklik emri olmayan sürüm uyarısını gören kişi sürdürdü (4952); öteki yürürlük komutlarında da aynı.
export const ncProgramOnaylaGovdesi = z.object({ surum: surumSemasi, emirsizOnay: z.boolean().optional() });
// Ön rota operasyonuna bağla ya da bağı kaldır (null); programın içeriği ve onayı değişmez.
export const ncProgramOnRotaBaglaGovdesi = z.object({ surum: surumSemasi, onRota: onRotaBagi.nullable() });

// Operasyonu belirsiz, rotadan kalkmış ya da seçilmemiş programı yürürlükteki rotanın operasyonuna bağlar; onay düşer.
export const ncProgramOperasyonGovdesi = z.object({ surum: surumSemasi, operasyonId: kayitKimligi });

const kartOzeti = z.object({ id: z.number().int(), kod: z.string(), ad: z.string().nullable() });

export const prosesNcProgrami = z.object({
  id: z.number().int(),
  // Belirsizse null; opNo o zaman kayıtta kalan eski numaradır.
  operasyonId: z.number().int().nullable(),
  operasyonDurumu: z.enum(NC_OPERASYON_DURUMLARI),
  // Yalnız rotadan kalkmış operasyonda: en son geçtiği revizyondaki adı.
  kalkanAdi: z.string().nullable(),
  opNo: z.number().int(),
  programKimligi: z.string().nullable(),
  // null: tüm revizyonlar.
  revizyonKodu: z.string().nullable(),
  ad: z.string(),
  kontrol: z.enum(NC_KONTROLLERI).nullable(),
  makine: z.object({ id: z.number().int(), kod: z.string() }).nullable(),
  camYazilimi: z.string().nullable(),
  camDosyasi: z.string().nullable(),
  sifirNoktasi: z.string().nullable(),
  cevrimSuresiDk: ondalikMetinSemasi.nullable(),
  durum: z.enum(NC_DURUMLARI),
  aciklama: z.string().nullable(),
  surum: z.number().int(),
  guncelleme: zamanSemasi,
  // Onaylayan ve onay zamanı (3923-5); onaylı değilse ya da onay 3923-5'ten önceyse null.
  onay: zamanSemasi.nullable(),
  onaylayan: z.string().nullable(),
  takimlar: z.array(z.object({
    tNo: z.string(), kart: kartOzeti, tutucu: z.string().nullable(), cikintiMm: ondalikMetinSemasi.nullable(), islem: z.string().nullable(),
  })),
  aparatlar: z.array(z.object({ kart: kartOzeti, aciklama: z.string().nullable() })),
  // Seçili revizyona özel kayıt olmadığı için gösterilen tüm revizyonlar kaydı.
  genelYerine: z.boolean(),
});
// Tek program (4077 a): ön rota görünümünde düzenleme için; parçası ya da rota operasyonu olmayabilir.
export const ncProgramCevabi = z.object({
  program: prosesNcProgrami.omit({ genelYerine: true, opNo: true, operasyonDurumu: true, kalkanAdi: true }).extend({
    opNo: z.number().int().nullable(), operasyonDurumu: z.enum(NC_OPERASYON_DURUMLARI).nullable(),
    malzemeNo: z.number().int().nullable(),
    onRota: onRotaBagi.nullable(),
  }),
});
export type NcProgramCevabi = z.output<typeof ncProgramCevabi>;
// NC/CAM program kütüphanesi (3923-5): bütün parçaların programları, takımsız özet.
export const ncKutuphaneCevabi = z.object({
  programlar: z.array(z.object({
    id: z.number().int(), programKimligi: z.string().nullable(),
    // Kartı olmayan eBOM parçasının programında null (parça ön rotadan bilinir).
    malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string().nullable() }).nullable(),
    // Rota operasyonu bağı yoksa null.
    opNo: z.number().int().nullable(), operasyonDurumu: z.enum(NC_OPERASYON_DURUMLARI).nullable(),
    onRota: z.object({ id: z.number().int(), tanim: z.string(), opNo: z.number().int() }).nullable(),
    revizyonKodu: z.string().nullable(), ad: z.string(), kontrol: z.enum(NC_KONTROLLERI).nullable(),
    makine: z.object({ id: z.number().int(), kod: z.string() }).nullable(), durum: z.enum(NC_DURUMLARI), guncelleme: zamanSemasi,
    onay: zamanSemasi.nullable(), onaylayan: z.string().nullable(), iz: kayitIziSemasi.optional(),
  })),
});
export type NcKutuphaneCevabi = z.output<typeof ncKutuphaneCevabi>;
export type NcProgramOnRotaBaglaGovdesi = z.input<typeof ncProgramOnRotaBaglaGovdesi>;
export type NcProgramOperasyonGovdesi = z.input<typeof ncProgramOperasyonGovdesi>;
export type NcProgramOnaylaGovdesi = z.input<typeof ncProgramOnaylaGovdesi>;


export const prosesRevizyonu = z.object({
  kod: z.string(),
  // yururlukte: Değişiklik Yönetimi'nin yürürlükteki parça revizyonu; yayinda / eski: Belge Merkezi'ndeki çizim revizyonunun durumu.
  durum: z.enum(['yururlukte', 'yayinda', 'eski']),
});

export const prosesParcaCevabi = z.object({
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string().nullable() }),
  parcaRevizyonu: z.string().nullable(),
  rota: z.object({ revizyon: z.string(), acikTaslak: z.boolean() }).nullable(),
  halkalar: z.array(prosesHalkasi),
  operasyonlar: z.array(prosesOperasyonu),
  // Parçanın teknik resim revizyonları (yeniden eskiye); çizimi olmayan parçada boş.
  revizyonlar: z.array(prosesRevizyonu),
  // Gösterilen revizyon; revizyonu olmayan parçada null (yalnız tüm revizyonlar kayıtları).
  seciliRevizyon: z.string().nullable(),
  // Seçili revizyonda geçerli NC programları (eski olanlar dahil, sonda); operasyon sırasıyla.
  ncProgramlari: z.array(prosesNcProgrami),
});

/* ---------------- Proses panosu (3923-1) ---------------- */

// Proses kaydı (PFMEA ya da NC programı) ya da açık emri olan her parça bir satırdır; açık emri olup kaydı olmayan parça boşluğu gösterir.
export const prosesPanoSatiri = z.object({
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string().nullable() }),
  // Yürürlükteki rota revizyonunun harfi; yürürlükte rota yoksa null.
  rotaRevizyonu: z.string().nullable(),
  acikEmir: z.number().int(),
  // PFMEA başlatılmamışsa null. yuksekAcik: önceliği Yüksek olup aksiyonu yazılmamış ya da kapanmamış zincir; oncelikYok: puanı eksik
  // ya da AP tablosunda kuralı olmayan zincir. gecikenAksiyon: son günü bugünden önce olan açık aksiyon.
  pfmea: z.object({
    zincir: z.number().int(), yuksek: z.number().int(), orta: z.number().int(), dusuk: z.number().int(), yuksekAcik: z.number().int(),
    oncelikYok: z.number().int(), acikAksiyon: z.number().int(), gecikenAksiyon: z.number().int(),
  }).nullable(),
  // Kullanımdaki (eski olmayan) programlar; hiç programı yoksa null. onaysiz: taslak ya da yalnız doğrulanmış.
  nc: z.object({ program: z.number().int(), onaysiz: z.number().int() }).nullable(),
  // PFMEA'yı başlatan ve son kaydeden; PFMEA başlatılmamışsa yoktur.
  pfmeaIzi: kayitIziSemasi.optional(),
});
export const prosesPanoCevabi = z.object({
  satirlar: z.array(prosesPanoSatiri),
  // Yöneticinin AP tablosu boş: öncelikler el kitabı varsayılanıyla hesaplanır (3923 a); ekran bunu söyler.
  apVarsayilan: z.boolean(),
});

// Panodaki parçaların proses zinciri halkaları (3923-1 b): parça dosyasıyla aynı hesap; ağır olduğu için pano listesinden ayrı okunur.
export const prosesPanoHalkalariCevabi = z.object({
  parcalar: z.array(z.object({
    malzemeNo: z.number().int(),
    halkalar: z.array(z.object({ anahtar: z.enum(PROSES_HALKALARI), durum: z.enum(PROSES_HALKA_DURUMLARI), ozet: z.string().nullable() })),
  })),
});

/* ---------------- PFMEA (3848-2) ---------------- */

// Parça başına tek PFMEA; zorunlu değildir (3277-3 a), biri başlatınca açılır. Satırlar bütün liste olarak yazılır, sürüm kaydındır.
// Eylem önceliği (AP) sunucuda ayar tablosundan hesaplanır: S, O ve D'nin üçü de girilmiş ve bir kural uymuşsa değer, yoksa null.
export const PFMEA_ONCELIKLERI = ['yuksek', 'orta', 'dusuk'] as const satisfies readonly PfmeaOnceligi[];
const puan = z.number().int().min(1).max(10);
const metin = (azami: number) => z.string().trim().max(azami).nullable().transform((x) => (x === '' ? null : x));

export const PFMEA_AKSIYON_TURLERI = ['onleme', 'tespit'] as const;
export const PFMEA_AKSIYON_DURUMLARI = ['acik', 'tamam', 'iptal'] as const;
export const pfmeaAksiyonu = z.object({
  tur: z.enum(PFMEA_AKSIYON_TURLERI),
  metin: z.string().trim().min(1, 'Aksiyon yazılmalı.').max(300),
  // sorumlu: kişi seçiliyse adını sunucu yazar; kişisiz (eski) aksiyonda yazılmış metin kalır.
  sorumlu: metin(80),
  // 4967: varsayılan yok, alanı göndermeyen eski istemci sorumluyu ve görev bağını sessizce silmesin (400 alır).
  sorumluKisiId: kimlik.nullable(),
  // Aksiyonun açtığı görev; yeni aksiyonda null (sunucu verir), var olanda okunan değer geri gönderilir.
  gorevId: kimlik.nullable(),
  sonGun: tarihSemasi.nullable(),
  durum: z.enum(PFMEA_AKSIYON_DURUMLARI),
  // Yalnız tamamlanmış aksiyonda; kanıt yapılan işin kaydıdır (belge no, ölçüm, talimat revizyonu).
  tamamlanma: tarihSemasi.nullable(),
  kanit: metin(300),
});

// Okunan aksiyonda görevin bugünkü durumu; görevi olmayanda ve yayında donmuş içerikte null. geri-cevrildi: sorumlu görevi geri çevirdi.
export const PFMEA_GOREV_DURUMLARI = ['yapilacak', 'suruyor', 'bekliyor', 'kontrolde', 'bitti', 'iptal', 'geri-cevrildi'] as const;
export const pfmeaAksiyonKaydi = pfmeaAksiyonu.extend({ gorevDurumu: z.enum(PFMEA_GOREV_DURUMLARI).nullable() });

// 4991: kayıt operasyona kimlikle bağlıdır. Okumada opNo operasyonun bugünkü numarasıdır (rotada yoksa defterdeki numara). Yazmada kimlik
// geçerlidir; opNo yalnız operasyonu belirsiz (kimliği doldurulamamış) kaydı olduğu gibi geri yazmak için okunur. Varsayılan yok: kimliği
// göndermeyen eski istemci bağları sessizce koparmasın (400 alır).
const opNumarasi = z.number().int().positive().max(2147483647);

export const pfmeaSatirGirdisi = z.object({
  // 3966: kararlı zincir kimliği; yeni zincirde null (sunucu verir), var olanda okunan değer geri gönderilir. Varsayılan yok: alanı
  // göndermeyen eski istemci zincirleri yeniden numaralayıp kontrol planı bağlarını koparmasın (400 alır).
  zincirNo: z.number().int().positive().max(2147483647).nullable(),
  operasyonId: kimlik.nullable(),
  opNo: opNumarasi.nullable(),
  islev: metin(200),
  hataTuru: z.string().trim().min(1, 'Hata türü yazılmalı.').max(200),
  etki: metin(200),
  siddet: puan.nullable(),
  neden: metin(200),
  olasilik: puan.nullable(),
  onleme: metin(200),
  tespit: metin(200),
  tespitPuani: puan.nullable(),
  balonNo: z.number().int().positive().max(9999).nullable(),
  // 3923-2: nedenin doğduğu iş öğesi (yapı analizi); eski zincirde ve yapısız PFMEA'da null.
  nedenIsOgesiSira: z.number().int().positive().max(9999).nullable(),
  // 3923-3 adım 6: zincir başına birden çok aksiyon ve aksiyon sonrası puanlar (sonraki öncelik sunucuda hesaplanır).
  // Varsayılan yok: liste bütün yazılır, alanı göndermeyen eski istemci aksiyonları ve bağları sessizce silmesin (400 alır).
  aksiyonlar: z.array(pfmeaAksiyonu).max(20),
  sonraSiddet: puan.nullable(),
  sonraOlasilik: puan.nullable(),
  sonraTespit: puan.nullable(),
  // 3923-4: Yüksek AP'li zincir aksiyonsuz kalacaksa gerekçesi (yayın kapısı).
  gerekce: metin(300),
});
export const pfmeaSatiri = pfmeaSatirGirdisi.extend({
  zincirNo: z.number().int(),
  sira: z.number().int(),
  aksiyonlar: z.array(pfmeaAksiyonKaydi),
  oncelik: z.enum(PFMEA_ONCELIKLERI).nullable(),
  sonraOncelik: z.enum(PFMEA_ONCELIKLERI).nullable(),
});
export const pfmeaApKurali = z.object({
  siddet: z.tuple([puan, puan]),
  olasilik: z.tuple([puan, puan]),
  tespit: z.tuple([puan, puan]),
  oncelik: z.enum(PFMEA_ONCELIKLERI),
});

/* PFMEA yedi adım, adım 1-3 (3923-2) */
export const PFMEA_IS_OGESI_TURLERI = ['insan', 'makine', 'malzeme', 'ortam', 'metot', 'olcum'] as const;
const sira = z.number().int().positive().max(9999);
export const pfmeaEkipUyesi = z.object({ ad: z.string().trim().min(1, 'Ad yazılmalı.').max(80), gorev: metin(80) });
export const pfmeaIsOgesi = z.object({
  sira, operasyonId: kimlik.nullable(), opNo: opNumarasi, tur: z.enum(PFMEA_IS_OGESI_TURLERI), ad: z.string().trim().min(1, 'İş öğesi adı yazılmalı.').max(120),
});
export const pfmeaIslev = z.object({
  sira, operasyonId: kimlik.nullable(), opNo: opNumarasi, isOgesiSira: sira.nullable(),
  metin: z.string().trim().min(1, 'İşlev yazılmalı.').max(200), balonNo: z.number().int().positive().max(9999).nullable(),
});
// surum null: PFMEA'yı planlamayla başlatır (kayıt yoksa).
export const pfmeaPlanlamaGovdesi = z.object({
  surum: surumSemasi.nullable(), kapsam: metin(1000), baslangic: tarihSemasi.nullable(), hedefTarih: tarihSemasi.nullable(),
  ekip: z.array(pfmeaEkipUyesi).max(30),
});
export const pfmeaYapiGovdesi = z.object({ surum: surumSemasi, isOgeleri: z.array(pfmeaIsOgesi).max(300), islevler: z.array(pfmeaIslev).max(500) });
// Bir operasyonun (ya da numarası belirsiz kalmış grubun) bütün zincir, iş öğesi ve işlevleri birlikte başka operasyona taşınır: zincir ile
// nedeni olan öğe aynı operasyonda olmak zorundadır, ayrı ayrı taşınamaz.
export const pfmeaOperasyonTasiGovdesi = z.object({
  surum: surumSemasi, kaynak: z.object({ operasyonId: kimlik.nullable(), opNo: opNumarasi }), hedefOperasyonId: kimlik,
});

export const pfmeaSorgusu = z.object({ malzemeNo: kimlik });
export const pfmeaParametresi = z.object({ malzemeNo: kimlik });
// surum null: PFMEA'yı başlatır (kayıt yoksa); varsa kaydın okunan sürümü.
export const pfmeaKaydetGovdesi = z.object({ surum: surumSemasi.nullable(), satirlar: z.array(pfmeaSatirGirdisi).max(300) });
export const pfmeaApGovdesi = z.object({ kurallar: z.array(pfmeaApKurali).max(200) });

// PFMEA içeriği: okunan kayıt ve yayında donan revizyon aynı biçimdedir.
export const pfmeaIcerigi = z.object({
  surum: z.number().int(), guncelleme: zamanSemasi, guncelleyen: z.string().nullable(), satirlar: z.array(pfmeaSatiri),
  kapsam: z.string().nullable(), baslangic: tarihSemasi.nullable(), hedefTarih: tarihSemasi.nullable(),
  ekip: z.array(pfmeaEkipUyesi), isOgeleri: z.array(pfmeaIsOgesi), islevler: z.array(pfmeaIslev),
});
// 4967: zinciri olmayan operasyon ancak gerekçesiyle yayınlanır; gerekçe revizyonla donar.
const bosOperasyonGerekcesi = z.object({ operasyonId: kimlik, gerekce: z.string().trim().min(1, 'Gerekçe yazılmalı.').max(300) });
const pfmeaBalonu = z.object({ no: z.number().int(), nominal: z.string(), sinif: z.enum(['CC', 'KK', 'SC', 'IC']).nullable(), kritik: z.boolean() });
export const pfmeaYayinOzeti = z.object({ revizyon: z.number().int(), pfmeaSurum: z.number().int(), yayin: zamanSemasi, yayinlayan: z.string().nullable() });
// Rotada olmayan ama PFMEA'da kaydı kalan operasyon: adı en son geçtiği revizyondandır.
const rotadanKalkan = z.object({ operasyonId: z.number().int(), opNo: z.number().int(), ad: z.string().nullable() });
export const pfmeaCevabi = z.object({
  // Kayıt yoksa null (PFMEA başlatılmamış). Yayınlar yeniden eskiye; bosOperasyonlar son yayının gerekçeleridir, sonraki yayında öneri olur.
  pfmea: pfmeaIcerigi.extend({ yayinlar: z.array(pfmeaYayinOzeti), bosOperasyonlar: z.array(bosOperasyonGerekcesi), rotadanKalkanlar: z.array(rotadanKalkan) }).nullable(),
  // Geçerli AP kuralları: yöneticinin ayar tablosu, boşsa varsayılan (apVarsayilan true).
  apKurallari: z.array(pfmeaApKurali),
  apVarsayilan: z.boolean(),
  // Parçanın etkin resimlerindeki balonlar (Kalite Merkezi): numara, ölçü ve özel karakteristik sınıfı.
  balonlar: z.array(pfmeaBalonu),
});

/* PFMEA adım 7 (3923-4): yayın; içerik yayın anında donar (yazdırma ve denetim için). */
export const pfmeaYayinlaGovdesi = z.object({ surum: surumSemasi, bosOperasyonlar: z.array(bosOperasyonGerekcesi).max(200), emirsizOnay: z.boolean().optional() });
export const pfmeaYayinlaCevabi = z.object({ revizyon: z.number().int() });
export const pfmeaYayinSorgusu = z.object({ malzemeNo: kimlik, revizyon: z.coerce.number().int().positive() });
export const pfmeaYayinCevabi = pfmeaYayinOzeti.extend({
  malzeme: z.object({ no: z.number().int(), kod: z.string(), ad: z.string().nullable() }),
  // bicim: donmuş içeriğin biçim sürümü; sözleşme değişince eski revizyonlar sunucuda çevrilerek okunur.
  icerik: z.object({
    bicim: z.literal(1), pfmea: pfmeaIcerigi, balonlar: z.array(pfmeaBalonu), // operasyonId 4991 öncesi revizyonda null: o içerikte kayıtlar numarayla eşlenir. rotada: yayın günü yürürlükteki rotada mıydı.
    operasyonlar: z.array(z.object({ opNo: z.number().int(), ad: z.string(), operasyonId: z.number().int().nullable(), rotada: z.boolean() })),
    bosOperasyonlar: z.array(bosOperasyonGerekcesi.extend({ opNo: z.number().int(), ad: z.string() })),
  }),
});
export const pfmeaYazmaCevabi = z.object({ surum: z.number().int() });
export const pfmeaApCevabi = z.object({ kurallar: z.array(pfmeaApKurali) });

export type { PfmeaOnceligi };
export type PfmeaSatirGirdisi = z.input<typeof pfmeaSatirGirdisi>;
export type PfmeaSatiri = z.output<typeof pfmeaSatiri>;
export type PfmeaApKurali = z.output<typeof pfmeaApKurali>;
export type PfmeaCevabi = z.output<typeof pfmeaCevabi>;
export type PfmeaKaydetGovdesi = z.input<typeof pfmeaKaydetGovdesi>;
export type PfmeaApGovdesi = z.input<typeof pfmeaApGovdesi>;
export type PfmeaIsOgesi = z.output<typeof pfmeaIsOgesi>;
export type PfmeaAksiyonu = z.output<typeof pfmeaAksiyonu>;
export type PfmeaAksiyonKaydi = z.output<typeof pfmeaAksiyonKaydi>;
export type PfmeaGorevDurumu = (typeof PFMEA_GOREV_DURUMLARI)[number];
export type PfmeaYayinCevabi = z.output<typeof pfmeaYayinCevabi>;
export type PfmeaBosOperasyon = z.output<typeof bosOperasyonGerekcesi>;
export type PfmeaYayinlaGovdesi = z.input<typeof pfmeaYayinlaGovdesi>;
export type PfmeaIcerigi = z.output<typeof pfmeaIcerigi>;
export type PfmeaAksiyonDurumu = (typeof PFMEA_AKSIYON_DURUMLARI)[number];
export type PfmeaAksiyonTuru = (typeof PFMEA_AKSIYON_TURLERI)[number];
export type PfmeaIslev = z.output<typeof pfmeaIslev>;
export type PfmeaEkipUyesi = z.output<typeof pfmeaEkipUyesi>;
export type PfmeaIsOgesiTuru = (typeof PFMEA_IS_OGESI_TURLERI)[number];
export type PfmeaPlanlamaGovdesi = z.input<typeof pfmeaPlanlamaGovdesi>;
export type PfmeaYapiGovdesi = z.input<typeof pfmeaYapiGovdesi>;
export type PfmeaOperasyonTasiGovdesi = z.input<typeof pfmeaOperasyonTasiGovdesi>;

export type ProsesPanoSatiri = z.output<typeof prosesPanoSatiri>;
export type ProsesPanoCevabi = z.output<typeof prosesPanoCevabi>;
export type ProsesPanoHalkalariCevabi = z.output<typeof prosesPanoHalkalariCevabi>;
export type ProsesHalkaAnahtari = (typeof PROSES_HALKALARI)[number];
export type ProsesHalkaDurumu = (typeof PROSES_HALKA_DURUMLARI)[number];
export type ProsesHalkasi = z.output<typeof prosesHalkasi>;
export type ProsesOperasyonu = z.output<typeof prosesOperasyonu>;
export type ProsesParcaCevabi = z.output<typeof prosesParcaCevabi>;
export type ProsesNcProgrami = z.output<typeof prosesNcProgrami>;
export type ProsesRevizyonu = z.output<typeof prosesRevizyonu>;
export type NcDurumu = (typeof NC_DURUMLARI)[number];
export type NcOperasyonDurumu = (typeof NC_OPERASYON_DURUMLARI)[number];
export type NcKontrolu = (typeof NC_KONTROLLERI)[number];
export type NcProgramEkleGovdesi = z.input<typeof ncProgramEkleGovdesi>;
export type NcProgramKaydetGovdesi = z.input<typeof ncProgramKaydetGovdesi>;
export type NcProgramYazmaCevabi = z.output<typeof ncProgramYazmaCevabi>;
