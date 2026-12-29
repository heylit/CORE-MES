import { z } from 'zod';
import type { Islem } from '../islemler.ts';
import { TOPLU_EN_COK_SATIR } from '../toplu.ts';
import { gizli } from '../gizli.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { demirbasTuruSemasi } from './idari-isler.ts';

const KIMLIK = z.number().int().positive().max(2147483647);

export const rolSemasi = z.object({
  id: KIMLIK,
  ad: z.string(),
  // null: "bütün işlemler" bayrağını görme yetkisi (kisiler.rol-yonet) yok.
  yonetici: z.boolean().nullable(),
});

export const kisiSemasi = z.object({
  id: KIMLIK,
  ad: z.string(),
  aktif: z.boolean(),
  girisVar: z.boolean(),
  // null: giriş hesabı yok ya da görme yetkisi (kisiler.rol-yonet) yok.
  kullaniciAdi: z.string().nullable(),
  pinVar: z.boolean(),
  sicilNo: z.string().nullable(),
  gorev: z.string().nullable(),
  roller: z.array(rolSemasi),
  surum: surumSemasi,
  // true: ad, sicil no ve görev İK personel kartından gelir, burada salt okunur (1302 a).
  ozlukIk: z.boolean(),
  // İK'daki çıkış tarihi (GGGG-AA-GG); yoksa null (1315).
  ozlukCikisTarihi: tarihSemasi.nullable(),
  // true: kişi tüm yetkileri veren role sahip, okuyan değil; kaydına düzenleme ve durum değişikliği yapamaz (sunucu da reddeder).
  korumali: z.boolean(),
  // Sınırlı hesap (kart 2158): yalnız okur, bitişten (son geçerli gün) sonra giremez; iç hesapta null. Sunucu hep gönderir; Personel
  // ekranı (2158 P4) gelene kadar istemci tarafında isteğe bağlıdır.
  sinirli: z.object({ bitis: tarihSemasi, sorumluId: KIMLIK, taahhut: z.boolean() }).nullable().optional(),
  // Kaydı açan ve son düzenleyen (5047): yalnız liste cevabında gelir.
  iz: kayitIziSemasi.optional(),
});

export const kisilerCevabi = z.object({ kisiler: z.array(kisiSemasi) });
// Ana sayfa kartı: listeyi taşımadan aktif kişilerden sicil no ya da görevi boş olanların sayısı.
export const eksikBilgiOzetiCevabi = z.object({ eksik: z.number().int(), sicilsiz: z.number().int(), gorevsiz: z.number().int() });
export const rollerCevabi = z.object({ roller: z.array(rolSemasi) });

// Yetki matrisi: rolün fiilen verdiği kayıtlı işlemler (bayraklı rol bütün kayıtlı işlemleri verir).
export const rolIslemleriSemasi = rolSemasi.extend({
  islemler: z.array(z.string()),
  // Yerleşik rolün adı değişmez, rol silinmez; yalnız ekrandan açılan rol düzenlenir ve silinir (4692).
  yerlesik: z.boolean(),
  acilisSayfasi: z.string().nullable(),
  // Kopyalandığı rol; boş açılmışsa ya da o rol silinmişse null. Bağ yalnız farkı göstermek içindir, yetki taşımaz.
  baslangicRolId: KIMLIK.nullable(),
  surum: surumSemasi,
});
export const rolIslemleriCevabi = z.object({ islemler: z.array(z.string()), roller: z.array(rolIslemleriSemasi) });

// Kişiye ek işlem (kart #1233): rolden gelenler salt okunur, ek işlemler kişiye ayrıca verilmiştir; ikisinin birleşimi kişinin yetkisidir.
// devredilmez: kişiye ek verilemeyen işlemler (ekran onları kapalı gösterir).
export const kisiEkIslemleriSemasi = z.object({
  id: KIMLIK, ad: z.string(), kullaniciAdi: z.string(), bayrakli: z.boolean(), roldenGelen: z.array(z.string()), ek: z.array(z.string()),
  // Rolden geldiği hâlde bu kişiden alınan işlemler (kart 3166); kişinin yetkisi (roldenGelen + ek) eksi bunlardır.
  alinan: z.array(z.string()),
});
export const kisiEkIslemleriCevabi = z.object({
  islemler: z.array(z.string()), devredilmez: z.array(z.string()), kisiler: z.array(kisiEkIslemleriSemasi),
});

// Pasife alma sorusunda kişinin iade etmediği zimmetler. null: İdari İşler bağı kurulmamış, zimmet bilinmiyor.
export const kisiZimmetleriCevabi = z.object({
  zimmetler: z.array(z.object({ demirbasNo: z.string(), tur: demirbasTuruSemasi, markaModel: z.string().nullable() })).nullable(),
});

export const kisiParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });
export const rolParametresi = z.object({ id: z.coerce.number<number>().pipe(KIMLIK) });

export const ROL_ADI_EN_FAZLA = 60;
const rolAdi = z.string().trim().min(1).max(ROL_ADI_EN_FAZLA);
const rolAcilisSayfasi = z.string().max(100).regex(/^\/[a-z0-9-]+(\/[a-z0-9-]+)*$/).nullable();
// strict: yönetici bayrağı, yerleşiklik, kod ve görünüm gövdeyle verilemez; verilmeye çalışılırsa sessizce atılmaz, 400 döner.
export const rolEkleGovdesi = z.strictObject({ ad: rolAdi, baslangicRolId: KIMLIK.nullable(), acilisSayfasi: rolAcilisSayfasi });
export const rolDuzenleGovdesi = z.strictObject({ ...beklenenSurum, ad: rolAdi, acilisSayfasi: rolAcilisSayfasi });
export const rolEkleCevabi = rolIslemleriCevabi.extend({ rolId: KIMLIK });

// Hedef durumu söyler (ver ya da al): aynı komut ikinci kez gelirse sonuç değişmez, sürüm gerekmez.
export const rolIslemiGovdesi = z.object({ islem: z.string().max(100), verildi: z.boolean() });
// Hedef durumu söyler (al ya da geri ver); rolIslemiGovdesi gibi yinelenebilir.
export const kisiIslemKisitiGovdesi = z.object({ islem: z.string().max(100), alindi: z.boolean() });
// Kişi satırını ya da rollerini değiştiren her komut istemcinin okuduğu sürümü taşır; eskiyse 409.
export const surumGovdesi = z.object(beklenenSurum);
export const rolGovdesi = z.object({ ...beklenenSurum, rolId: KIMLIK });

export const kisiGovdesi = z.object({
  ad: z.string().max(200),
  sicilNo: z.string().max(200).nullish(),
  gorev: z.string().max(200).nullish(),
});

// Kişi ekleme sürüm taşımaz (kayıt yeni açılır); düzenleme taşır. Düzenleme kaydı bütünüyle yeniden yazar: gönderilmeyen alan
// boşaltılırdı, bu yüzden sicil no ve görev açıkça gelir (boşaltmak için null ya da boş metin).
export const kisiDuzenleGovdesi = z.object({
  ...beklenenSurum,
  ad: z.string().max(200),
  sicilNo: z.string().max(200).nullable(),
  gorev: z.string().max(200).nullable(),
});

// Excel ile toplu giriş (2627): satırlar tek işlemde yazılır, biri reddedilirse hiçbiri kalmaz. Ekleme tek kişi ekleme gövdesidir;
// güncellemede gönderilmeyen alan değişmez (boş Excel hücresi "dokunma" demektir), bu yüzden alanlar burada boş metin ya da null almaz.
// Rol, hesap, parola ve PIN toplu girişe girmez (yetki modeli; sayfada tek tek yapılır).
export const KISI_TOPLU_EN_COK = TOPLU_EN_COK_SATIR;
const kisiTopluSatirNo = z.number().int().min(1).max(1_048_576);
const kisiTopluMetin = z.string().trim().min(1).max(200);
export const kisiTopluSatiri = z.discriminatedUnion('islem', [
  z.object({ islem: z.literal('ekle'), satir: kisiTopluSatirNo, ...kisiGovdesi.shape }).strict(),
  z.object({
    islem: z.literal('guncelle'), satir: kisiTopluSatirNo, id: KIMLIK, ...beklenenSurum,
    ad: kisiTopluMetin.optional(), sicilNo: kisiTopluMetin.optional(), gorev: kisiTopluMetin.optional(),
  }).strict(),
]);
export const kisiTopluKaydetGovdesi = z.object({
  satirlar: z.array(kisiTopluSatiri).min(1).max(KISI_TOPLU_EN_COK)
    .refine((s) => { const id = s.flatMap((x) => (x.islem === 'guncelle' ? [x.id] : [])); return new Set(id).size === id.length; }, 'Aynı kişi dosyada iki kez var.')
    .refine((s) => new Set(s.map((x) => x.satir)).size === s.length, 'Satır numarası iki kez var.')
    // Sicil harf farksız tekildir (kisi_sicil_no_tek, lower()); dosyada iki kez gelen sicil veritabanına varmadan reddedilir. Yerel
    // olmayan küçültme: tr-TR 'I'yı 'ı' yapar, veritabanının lower()'ı 'i' yapar.
    .refine((s) => {
      const sicil = s.flatMap((x) => (typeof x.sicilNo === 'string' && x.sicilNo.trim() !== '' ? [x.sicilNo.trim().toLowerCase()] : []));
      return new Set(sicil).size === sicil.length;
    }, 'Aynı sicil numarası dosyada iki kez var.'),
}).strict();
export const kisiTopluKaydetCevabi = z.object({ eklenen: z.number().int().min(0), guncellenen: z.number().int().min(0) });

export const hesapGovdesi = z.object({
  ...beklenenSurum,
  kullaniciAdi: z.string().max(80),
  // Yalnız tüm yetkileri veren rolde (parolayla girer, ADR 0012); öteki rollerde verilmez, geçici PIN sunucuda üretilir.
  parola: gizli(z.string().max(200)).optional(),
  rolId: KIMLIK,
});
// geciciPin: sunucunun ürettiği geçici PIN, yalnız bu cevapta bir kez; parolalı hesapta null.
export const hesapAcCevabi = kisiSemasi.extend({ geciciPin: z.string().nullable() });

// Sınırlı hesap aç ya da uzat: bitiş en çok 90 gün sonrası (2158-5 a), sorumlu aktif iç hesap.
export const sinirliHesapGovdesi = z.object({ ...beklenenSurum, bitis: tarihSemasi, sorumluId: KIMLIK });

export const parolaGovdesi = z.object({ ...beklenenSurum, yeniParola: gizli(z.string().max(200)) });
// Geçici PIN sunucuda üretilir (4245 a) ve yalnız bu cevapla bir kez döner; kişi ilk girişte kendi PIN'ini belirler.
export const pinVerGovdesi = z.object({ ...beklenenSurum }).strict();
export const pinVerCevabi = z.object({ pin: z.string() });
export const tamamCevabi = z.object({ tamam: z.literal(true) });

export type RolOzeti = z.output<typeof rolSemasi>;
export type KisiOzeti = z.output<typeof kisiSemasi>;
export type PersonelCevabi = z.output<typeof kisilerCevabi>;
export type EksikBilgiOzetiCevabi = z.output<typeof eksikBilgiOzetiCevabi>;
// Başka modülün okuduğu görünüm: sürüm yalnız Personel ekranının komutları içindir, okuyan modül onu taşımak zorunda değildir.
export type KisilerCevabi = { kisiler: Omit<KisiOzeti, 'surum'>[] };
export type KisiZimmetleriCevabi = z.output<typeof kisiZimmetleriCevabi>;
export type RollerCevabi = z.output<typeof rollerCevabi>;
export type RolIslemleriCevabi = z.output<typeof rolIslemleriCevabi>;
export type RolEkleGovdesi = z.input<typeof rolEkleGovdesi>;
export type RolEkleCevabi = z.output<typeof rolEkleCevabi>;
export type RolDuzenleGovdesi = z.input<typeof rolDuzenleGovdesi>;
export type RolGovdesi = z.input<typeof rolGovdesi>;
export type RolIslemiGovdesi = z.input<typeof rolIslemiGovdesi>;
export type KisiEkIslemleriCevabi = z.output<typeof kisiEkIslemleriCevabi>;
export type KisiEkIslemleri = z.output<typeof kisiEkIslemleriSemasi>;
export type KisiGovdesi = z.input<typeof kisiGovdesi>;
export type KisiDuzenleGovdesi = z.input<typeof kisiDuzenleGovdesi>;
export type SurumGovdesi = z.input<typeof surumGovdesi>;
export type HesapGovdesi = z.input<typeof hesapGovdesi>;
export type ParolaGovdesi = z.input<typeof parolaGovdesi>;
export type PinVerGovdesi = z.input<typeof pinVerGovdesi>;
export type PinVerCevabi = z.output<typeof pinVerCevabi>;
export type HesapAcCevabi = z.output<typeof hesapAcCevabi>;
export type SinirliHesapGovdesi = z.input<typeof sinirliHesapGovdesi>;
export type KisiTopluSatiri = z.input<typeof kisiTopluSatiri>;
export type KisiTopluKaydetGirdisi = z.output<typeof kisiTopluKaydetGovdesi>;
export type KisiTopluKaydetCevabi = z.output<typeof kisiTopluKaydetCevabi>;

// Ortak seçicinin (KisiSecici) arama ucu (kart #1320): adda ya da sicil no'da arar; sayfa başına KISI_SECIM_SAYFA_BOYU kişi.
// Cevap ortak seçici biçimindedir: `kod` sicil no'dur (yoksa boş), `ust` yok. Varsayılan yalnız aktif kişiler.
export const KISI_SECIM_SAYFA_BOYU = 30;
export const kisiSecimSorgusu = z.object({
  q: z.string().trim().max(80).prefault(''),
  pasifler: z.enum(['true', 'false']).optional().transform((d) => d === 'true'),
  sayfa: z.coerce.number<number>().int().min(1).max(1000).prefault(1),
});
export const kisiSecimCevabi = z.object({
  sonuclar: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), aktif: z.boolean(), ust: z.null() })),
  dahaVar: z.boolean(),
});
export type KisiSecimSorgusu = z.input<typeof kisiSecimSorgusu>;
export type KisiSecimCevabi = z.output<typeof kisiSecimCevabi>;

// Sorumluluk matrisi (RACI, 3974 b). Bilgi amaçlıdır, yetki vermez. Kapsam: tesis (ikisi boş), iş merkezi ya da istasyon.
// Kapsamdaki hücre tesisten farklıysa yazılır; '-' o kapsamda boş demektir, kapsamda yazılmamış hücre tesisten gelir.
export const RACI_SURECLERI = ['uretim', 'plan', 'kalite', 'tedarik', 'finans', 'bakim', 'diger'] as const;
export const RACI_HARFLERI = ['R', 'A', 'C', 'I'] as const;
const raciHarfi = z.enum(RACI_HARFLERI);
const raciSureci = z.enum(RACI_SURECLERI);

export const raciKapsamSorgusu = z.object({
  isMerkeziId: z.coerce.number().int().positive().max(2147483647).optional(),
  istasyonId: z.coerce.number().int().positive().max(2147483647).optional(),
}).refine((s) => s.isMerkeziId === undefined || s.istasyonId === undefined, { message: 'Kapsam ya iş merkezi ya istasyondur.' });

export const raciFaaliyetSemasi = z.object({
  id: KIMLIK, surec: raciSureci, ad: z.string(), aciklama: z.string().nullable(), sira: z.number().int(), aktif: z.boolean(), surum: surumSemasi,
});
// kaynak: harfin geldiği yer; 'kapsam' bu kapsamda yazılmış fark, 'tesis' tesis matrisinden. Kapsamda '-' yazılmış hücre listede
// harfsiz (null) ve kaynağı 'kapsam' olarak durur.
export const raciHucreSemasi = z.object({
  faaliyetId: KIMLIK, rolId: KIMLIK, harf: raciHarfi.nullable(), kaynak: z.enum(['tesis', 'kapsam']),
});
export const raciCevabi = z.object({
  faaliyetler: z.array(raciFaaliyetSemasi),
  roller: z.array(z.object({ id: KIMLIK, ad: z.string(), kisiler: z.array(z.object({ id: KIMLIK, ad: z.string() })) })),
  hucreler: z.array(raciHucreSemasi),
});

const faaliyetAlanlari = {
  surec: raciSureci,
  ad: z.string().trim().min(1).max(120),
  aciklama: z.string().trim().max(200).nullish(),
  sira: z.number().int().min(0).max(9999).optional(),
};
export const raciFaaliyetGovdesi = z.object(faaliyetAlanlari);
export const raciFaaliyetGuncelleGovdesi = z.object({ ...faaliyetAlanlari, aktif: z.boolean(), ...beklenenSurum });

// harf null: hücreyi siler (tesiste boşalır, kapsamda tesise döner); '-': kapsamda tesisteki harfi boşaltır.
export const raciKaydetGovdesi = z.object({
  isMerkeziId: KIMLIK.nullish(),
  istasyonId: KIMLIK.nullish(),
  degisiklikler: z.array(z.object({ faaliyetId: KIMLIK, rolId: KIMLIK, harf: z.enum([...RACI_HARFLERI, '-']).nullable() })).min(1).max(TOPLU_EN_COK_SATIR),
}).refine((g) => g.isMerkeziId == null || g.istasyonId == null, { message: 'Kapsam ya iş merkezi ya istasyondur.' });

export type RaciSureci = (typeof RACI_SURECLERI)[number];
export type RaciHarfi = (typeof RACI_HARFLERI)[number];
export type RaciCevabi = z.output<typeof raciCevabi>;
export type RaciFaaliyeti = z.output<typeof raciFaaliyetSemasi>;
export type RaciHucresi = z.output<typeof raciHucreSemasi>;
export type RaciFaaliyetGovdesi = z.input<typeof raciFaaliyetGovdesi>;
export type RaciFaaliyetGuncelleGovdesi = z.input<typeof raciFaaliyetGuncelleGovdesi>;
export type RaciKaydetGovdesi = z.input<typeof raciKaydetGovdesi>;

// 4421 (karar 4415 a): onay vekaleti. Onaycı kendi adına, satın alma yöneticisi (satin-alma.ayar) herkes adına tanımlar;
// vekil aralıkta (tesis günü, iki uç dahil) verenin onay işlemini taşır. Vekalet silinmez, iptal edilir.
// 4456 a: vekalet onay işlemi bazındadır. Aday listesi tablonun kısıtıyla aynıdır; devredilebilir olanlar modülün uçları
// vekile göre sınıflanınca (4455 M dilimleri) VEKALET_ISLEMLERI'ne girer. Rol yöneticisi (kisiler.rol-yonet) herkes adına tanımlar.
export const VEKALET_ADAY_ISLEMLERI = [
  'satin-alma.onayla', 'malzemeler.onayla', 'siparisler.onayla', 'siparisler.iskonto-onayla', 'siparisler.termin-onayla', 'ik.izin-onay',
  'projeler.gorev-kontrol', 'plan.canliya-al', 'rota.onayla', 'formlar.onayla', 'kalite-merkezi.onayla', 'finans.onay', 'stok.sayim-onayla',
  'belge-merkezi.yonetim-yayimla', 'satin-alma.planlama-onayi',
] as const satisfies readonly Islem[];
export type VekaletAdayIslemi = (typeof VEKALET_ADAY_ISLEMLERI)[number];
export const VEKALET_ISLEMLERI = ['satin-alma.onayla', 'satin-alma.planlama-onayi', 'ik.izin-onay', 'belge-merkezi.yonetim-yayimla'] as const satisfies readonly VekaletAdayIslemi[];
// Pencerede ayrı satırda durur, açılışta seçili gelmez (4456 Risk koşulu).
export const AYRI_SECILEN_VEKALETLER: readonly VekaletAdayIslemi[] = ['finans.onay', 'stok.sayim-onayla'];
export const VEKALET_DURUMLARI = ['planli', 'etkin', 'bitti', 'iptal'] as const;
export type VekaletDurumu = (typeof VEKALET_DURUMLARI)[number];

const kisiKimligi = z.number().int().positive().max(2147483647);
const kisiOzeti = z.object({ id: z.number().int(), ad: z.string() });

export const vekaletSemasi = z.object({
  id: z.number().int(),
  veren: kisiOzeti,
  vekil: kisiOzeti,
  islem: z.enum(VEKALET_ADAY_ISLEMLERI),
  baslangic: tarihSemasi,
  bitis: tarihSemasi,
  aciklama: z.string(),
  durum: z.enum(VEKALET_DURUMLARI),
  tanimlayanAdi: z.string(),
  olusturma: zamanSemasi,
  iptal: z.object({ kisiAdi: z.string(), zaman: zamanSemasi, not: z.string() }).nullable(),
  surum: surumSemasi,
  // Satırı iptal edebilen: veren, rol yöneticisi ya da (satın alma satırında) satın alma yöneticisi, yalnız planlı ya da etkin vekalette.
  iptalEdebilir: z.boolean(),
});
export type Vekalet = z.output<typeof vekaletSemasi>;

// Onaycı yalnız verdiği ve aldığı vekaleti, yönetici hepsini görür. `yeniVerebilir`: kendi onay işlemi (vekaletle gelen değil) ya da yönetici.
export const vekaletlerCevabi = z.object({
  vekaletler: z.array(vekaletSemasi),
  yeniVerebilir: z.boolean(),
  herkesAdina: z.boolean(),
  benId: z.number().int(),
});
export type VekaletlerCevabi = z.output<typeof vekaletlerCevabi>;

// Yeni vekalet penceresinin seçenekleri: veren (yöneticiye onay işlemini kendisi taşıyanlar, onaycıya yalnız kendisi) ve vekil
// (etkin, girişli, verilebilecek onaylardan en az birinin okuma işlemini kendisi taşıyan kişiler).
// 4456: verenin yanında kendi (vekaletle gelmeyen) devredilebilir onayları durur; pencere yalnız bunları listeler.
export const vekaletSecenekleriCevabi = z.object({
  verenler: z.array(kisiOzeti.extend({ islemler: z.array(z.enum(VEKALET_ADAY_ISLEMLERI)) })),
  // Vekilin devralabileceği onaylar: ekranını kendisi açabildikleri.
  vekiller: z.array(kisiOzeti.extend({ islemler: z.array(z.enum(VEKALET_ADAY_ISLEMLERI)) })),
});
export type VekaletSecenekleriCevabi = z.output<typeof vekaletSecenekleriCevabi>;

export const vekaletEkleGovdesi = z.object({
  verenKisiId: kisiKimligi,
  vekilKisiId: kisiKimligi,
  baslangic: tarihSemasi,
  bitis: tarihSemasi,
  aciklama: z.string().trim().max(500).prefault(''),
  // 4456: seçilen her onay için bir satır (hepsi ya da hiçbiri). Verilmezse satın alma onayı (önceki pencere).
  islemler: z.array(z.string().max(80)).min(1).max(VEKALET_ADAY_ISLEMLERI.length).prefault(['satin-alma.onayla']),
}).strict();
export type VekaletEkleGovdesi = z.output<typeof vekaletEkleGovdesi>;
export const vekaletEkleCevabi = z.object({ vekaletler: z.array(vekaletSemasi) });
export type VekaletEkleCevabi = z.output<typeof vekaletEkleCevabi>;

export const vekaletParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const vekaletIptalGovdesi = z.object({ surum: surumSemasi, not: z.string().trim().max(500).prefault('') }).strict();
export type VekaletIptalGovdesi = z.output<typeof vekaletIptalGovdesi>;
