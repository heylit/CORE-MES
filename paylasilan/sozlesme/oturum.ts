import { z } from 'zod';
import { gizli } from '../gizli.ts';
import { CIHAZ_PROFILLERI, kullaniciSemasi } from '../kullanici.ts';
import { listeCevapSemasi, sayfaSorguAlanlari } from '../liste.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { zamanSemasi } from '../zaman.ts';

const KULLANICI_ADI = z.string().trim().min(1, 'Kullanıcı adı zorunlu.').max(80);

// Yönetici parolayla, öteki kullanıcı PIN'le girer (ADR 0012); hangisinin geçerli olduğuna sunucu karar verir.
export const girisGovdesi = z
  .object({
    kullaniciAdi: KULLANICI_ADI,
    parola: gizli(z.string().min(1, 'Parola zorunlu.').max(200)).optional(),
    pin: gizli(z.string().min(1, 'PIN zorunlu.').max(20)).optional(),
  })
  .refine((g) => (g.parola === undefined) !== (g.pin === undefined), { message: 'PIN ya da parola girin.', path: ['pin'] });

// Yöneticinin verdiği geçici PIN oturum açmaz: kişi aynı ekranda kendi PIN'ini belirler, oturum o zaman açılır.
export const pinBelirleGovdesi = z.object({
  kullaniciAdi: KULLANICI_ADI,
  geciciPin: gizli(z.string().min(1, 'Geçici PIN zorunlu.').max(20)),
  yeniPin: gizli(z.string().max(20)),
});

// İstasyonda kartla giriş (kart #1326, 1897 b): okuyucunun yazdığı kart numarası kişiyi bulur; PIN sorulmaz.
// Yalnız İstasyon profilli ortak cihazda geçer; kart numarası denetim kaydına girmez. Kart numarasının biçimini sunucu denetler (okuyucuya göre değişir).
export const kartGirisGovdesi = z.object({
  kart: gizli(z.string().min(1, 'Kartı okutun.').max(64)),
}).strict();

// Kişinin kendi parolasını değiştirmesi: eski parola girişle aynı bekleme kuralına tabidir.
export const kendiParolaGovdesi = z.object({ eskiParola: gizli(z.string().max(200)), yeniParola: gizli(z.string().max(200)) });
export const parolaCevabi = z.object({ tamam: z.literal(true) });

// Kişinin kendi PIN'i: eski olarak geçerli PIN ya da parola; girişle aynı bekleme kuralına tabidir.
export const kendiPinGovdesi = z.object({ eski: gizli(z.string().max(200)), yeniPin: gizli(z.string().max(20)) });

// Cihaz nabzı (kart 1666, 1621 a, 1745 a): kişi, konum ve istemci saati yok. Son eşitleme "kaç saniye önce" diye gelir, zamanı sunucu
// hesaplar. Kuyruğu ya da eşitlemesi olmayan istemci (Arkon dışı) null gönderir; sıfır uydurulmaz. Sınırlar bozuk istemcinin sayaçları
// taşıramayacağı kadar dardır.
export const NABIZ_KUYRUK_AZAMI = 100_000;
export const NABIZ_JS_HATA_AZAMI = 10_000;
export const NABIZ_SURUM_AZAMI = 64;
export const NABIZ_ESITLEME_SN_AZAMI = 10 * 365 * 24 * 60 * 60;
export const nabizGovdesi = z.object({
  surum: z.string().trim().min(1).max(NABIZ_SURUM_AZAMI).nullable(),
  kuyruk: z.number().int().min(0).max(NABIZ_KUYRUK_AZAMI).nullable(),
  sonEsitlemeSn: z.number().int().min(0).max(NABIZ_ESITLEME_SN_AZAMI).nullable(),
  jsHata: z.number().int().min(0).max(NABIZ_JS_HATA_AZAMI),
  // Üretim terminalinin cihaz kimliği. Nabız kaydına yazılmaz; biçimi bozuksa nabız yine yazılır, haber düşer.
  terminal: z.string().min(1).max(64).optional(),
}).strict();
// yazildi false: nabız bir dakikadan sık geldi ve yazılmadı.
export const nabizCevabi = z.object({ yazildi: z.boolean() });

// Oturum yoksa kullanici null döner; açılış sorgusu 401 üretmez.
export const oturumCevabi = z.object({ kullanici: kullaniciSemasi.nullable() });
// Sınırlı hesabın gizlilik taahhüdü (kart 2158, 2158-5 a): kişinin kendi açık onayı.
export const gizlilikTaahhuduGovdesi = z.object({ kabul: z.literal(true) });
export const girisCevabi = oturumCevabi.extend({ pinBelirlenecek: z.literal(true).optional() });

// Çıkış gövdesiz cevap verir (204).
export const cikisCevabi = z.undefined();

// Cihaza bağlı oturum (2226-6 a): W3C DBSC oturum talimatı; alan adları belirtimin kendisidir. Tarayıcı okur, ekran kullanmaz.
export const cihazBagiCevabi = z.object({
  session_identifier: z.string(),
  refresh_url: z.string(),
  scope: z.object({ include_site: z.boolean() }),
  credentials: z.array(z.object({ type: z.literal('cookie'), name: z.string(), attributes: z.string() })),
});

// Hesap kilidi: ad, bütün cihazlardan art arda hatalı denemeden sonra bir süre kilitlenir. Liste yalnız etkin kilitleri verir;
// açma kilidin kimliğiyle yapılır (ad bir kişiye bağlı olmayabilir). Açan kişi ve an sunucudan gelir.
export const hesapKilidiSemasi = z.object({
  id: z.number().int(),
  kullaniciAdi: z.string(),
  kilitlendi: zamanSemasi,
  bitis: zamanSemasi,
});
export const hesapKilitleriSorgusu = z.object({ ...sayfaSorguAlanlari });
export const hesapKilitleriCevabi = listeCevapSemasi(hesapKilidiSemasi);
export const hesapKilidiParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const hesapKilidiAcCevabi = z.object({ acilan: z.number().int().min(1) });

// Akıllı saat (kart #1632). Saat eşleşme isteği açar ve 6 rakamlı kodu gösterir; kişi kodu Profil'de onaylar; saat isteğin
// gizli anahtarıyla sorar ve onaylanmışsa yalnız saat okuma uçlarını açan, en çok 12 saat geçerli belirteci bir kez alır.
// Kod, anahtar ve belirteç denetim kaydına girmez (gizli gövde alanı; cevaplar kaydedilmez).
const SAAT_KODU = z.string().regex(/^[0-9]{6}$/, 'Kod 6 rakam olmalı.');
const SAAT_ANAHTARI = z.string().regex(/^[A-Za-z0-9_-]{20,200}$/, 'Geçersiz istek.');
export const saatIstegiCevabi = z.object({ istek: SAAT_ANAHTARI, kod: SAAT_KODU, son: zamanSemasi });
export const saatIstegiSorGovdesi = z.object({ istek: gizli(SAAT_ANAHTARI) }).strict();
// Bilinmeyen ya da süresi dolmuş istek 401 alır (cevap değil hata: denetim kaydına girmez).
export const saatIstegiSorCevabi = z.discriminatedUnion('durum', [
  z.object({ durum: z.literal('bekliyor') }),
  z.object({ durum: z.literal('onaylandi'), belirtec: z.string(), son: zamanSemasi, kisi: z.object({ ad: z.string() }) }),
]);
export const saatOnaylaGovdesi = z.object({ kod: gizli(SAAT_KODU) }).strict();
export const saatCihaziSemasi = z.object({ id: z.number().int(), kisiId: z.number().int(), acildi: zamanSemasi, son: zamanSemasi });
export const saatCihazlariCevabi = z.object({ cihazlar: z.array(saatCihaziSemasi) });

// Açık oturumlarım (2226-7 a): kişi kendi açık oturumlarını görür ve bu cihaz dışındakileri kapatır. Adres gösterilmez; tarayıcı
// yalnız özetiyle ("Chrome · Windows").
export const acikOturumSemasi = z.object({
  id: z.number().int(),
  tarayici: z.string().nullable(),
  acildi: zamanSemasi,
  sonGorulme: zamanSemasi,
  buCihaz: z.boolean(),
  cihazaBagli: z.boolean(),
});
export const acikOturumlarCevabi = z.object({ oturumlar: z.array(acikOturumSemasi) });
export const digerOturumlariKapatCevabi = z.object({ kapanan: z.number().int().nonnegative() });
export const saatCihaziParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const saatCihaziKapatCevabi = z.object({ tamam: z.literal(true) });

// Ortak cihaz (kart #739, karar 738 a). Cihaz belirteci HttpOnly çerezdedir, cevaba girmez. `GET /oturum/cihaz` oturumdaki cihazın
// ortak olup olmadığını verir; kayıtsız ya da iptal edilmiş cihaz kişiseldir (kalıcı yerel veri tutmaz).
const ORTAK_CIHAZ_ADI = z.string().trim().min(1, 'Cihaz adı boş olamaz.').max(80, 'Cihaz adı en çok 80 karakter.');
// Kart #1358: `ortak` yalnız istasyon profilli kayıtlı cihazda doğrudur (kart girişi, çıkışta kalan yerel veri). `profil` bu cihazın
// geçerli profilidir: kayıtsız ya da profil atanmamış cihazda kayıtsız cihaz ayarındaki profil. Sunucu profil alanlarını her zaman
// yazar; şemada isteğe bağlı olmaları, alanları bilmeyen istemci dallarının (ayarlar, arkon) ayrı dalda güncellenebilmesi içindir.
const cihazProfiliSemasi = z.enum(CIHAZ_PROFILLERI);
export const cihazDurumuCevabi = z.object({
  ortak: z.boolean(), id: z.number().int().nullable(), ad: z.string().nullable(), profil: cihazProfiliSemasi.optional(),
});
// profil null: atanmamış; cihaz kayıtsız cihaz profilini alır. profilSurum atama satırının sürümüdür (atama yoksa null).
export const ortakCihazSemasi = z.object({
  id: z.number().int(), ad: z.string(), kaydedenKisiId: z.number().int(), kaydedildi: zamanSemasi, buCihaz: z.boolean(),
  profil: cihazProfiliSemasi.nullable().optional(), profilSurum: surumSemasi.nullable().optional(),
});
export const ortakCihazlarCevabi = z.object({ cihazlar: z.array(ortakCihazSemasi) });
// Profil verilmezse istasyon (739 a). Profil yalnız Tam profilli cihazdan atanır; başka cihazdan kayıt profilsiz yapılır.
export const ortakCihazKaydetGovdesi = z.object({ ad: ORTAK_CIHAZ_ADI, profil: cihazProfiliSemasi.optional() }).strict();
export const ortakCihazKaydetCevabi = z.object({ cihaz: ortakCihazSemasi });
export const ortakCihazParametresi = z.object({ id: z.coerce.number<number>().int().positive() });
export const ortakCihazKapatCevabi = z.object({ tamam: z.literal(true) });
// Atama: ilk atamada surum null, değiştirmede okunan profilSurum.
export const profilAtaGovdesi = z.object({ profil: cihazProfiliSemasi, surum: surumSemasi.nullable() }).strict();
export const profilAtaCevabi = z.object({ cihaz: ortakCihazSemasi });

export const cihazProfiliKaydiSemasi = z.object({
  kod: cihazProfiliSemasi, sayfalar: z.array(z.string()).nullable(), surum: surumSemasi,
  guncelleyenKisiId: z.number().int().nullable(), guncellendi: zamanSemasi.nullable(),
});
export const cihazProfilleriCevabi = z.object({
  profiller: z.array(cihazProfiliKaydiSemasi),
  ayar: z.object({ kayitsizProfil: cihazProfiliSemasi, surum: surumSemasi }),
});
export const cihazProfiliParametresi = z.object({ kod: z.enum(['istasyon', 'telefon']) });
export const profilSayfalariGovdesi = z.object({
  ...beklenenSurum, sayfalar: z.array(z.string().max(80)).max(200),
}).strict();
export const profilSayfalariCevabi = z.object({ profil: cihazProfiliKaydiSemasi });
export const kayitsizProfilGovdesi = z.object({ ...beklenenSurum, kayitsizProfil: cihazProfiliSemasi }).strict();
export const kayitsizProfilCevabi = z.object({ kayitsizProfil: cihazProfiliSemasi, surum: surumSemasi });

export type CihazDurumu = z.output<typeof cihazDurumuCevabi>;
export type CihazProfiliKaydi = z.output<typeof cihazProfiliKaydiSemasi>;
export type CihazProfilleriCevabi = z.output<typeof cihazProfilleriCevabi>;
export type ProfilAtaGovdesi = z.input<typeof profilAtaGovdesi>;
export type ProfilAtaCevabi = z.output<typeof profilAtaCevabi>;
export type ProfilSayfalariGovdesi = z.input<typeof profilSayfalariGovdesi>;
export type ProfilSayfalariCevabi = z.output<typeof profilSayfalariCevabi>;
export type KayitsizProfilGovdesi = z.input<typeof kayitsizProfilGovdesi>;
export type KayitsizProfilCevabi = z.output<typeof kayitsizProfilCevabi>;
export type OrtakCihaz = z.output<typeof ortakCihazSemasi>;
export type OrtakCihazlarCevabi = z.output<typeof ortakCihazlarCevabi>;
export type OrtakCihazKaydetCevabi = z.output<typeof ortakCihazKaydetCevabi>;
export type OrtakCihazKapatCevabi = z.output<typeof ortakCihazKapatCevabi>;

export type GirisGovdesi = z.input<typeof girisGovdesi>;
export type KartGirisGovdesi = z.input<typeof kartGirisGovdesi>;
export type PinBelirleGovdesi = z.input<typeof pinBelirleGovdesi>;
export type GirisCevabi = z.output<typeof girisCevabi>;
export type KendiParolaGovdesi = z.input<typeof kendiParolaGovdesi>;
export type KendiPinGovdesi = z.input<typeof kendiPinGovdesi>;
export type NabizGovdesi = z.input<typeof nabizGovdesi>;
export type NabizCevabi = z.output<typeof nabizCevabi>;
export type OturumCevabi = z.output<typeof oturumCevabi>;
export type CikisCevabi = z.output<typeof cikisCevabi>;
export type CihazBagiCevabi = z.output<typeof cihazBagiCevabi>;
export type HesapKilidi = z.output<typeof hesapKilidiSemasi>;
export type HesapKilitleriSorgusu = z.input<typeof hesapKilitleriSorgusu>;
export type HesapKilitleriCevabi = z.output<typeof hesapKilitleriCevabi>;
export type HesapKilidiAcCevabi = z.output<typeof hesapKilidiAcCevabi>;
export type SaatIstegiCevabi = z.output<typeof saatIstegiCevabi>;
export type SaatIstegiSorCevabi = z.output<typeof saatIstegiSorCevabi>;
export type SaatOnaylaGovdesi = z.input<typeof saatOnaylaGovdesi>;
export type SaatCihazi = z.output<typeof saatCihaziSemasi>;
export type SaatCihazlariCevabi = z.output<typeof saatCihazlariCevabi>;
export type AcikOturumlarCevabi = z.output<typeof acikOturumlarCevabi>;
export type DigerOturumlariKapatCevabi = z.output<typeof digerOturumlariKapatCevabi>;
