import { z } from 'zod';
import { secilenFirmaKodu } from './ayarlar.ts';
import { kayitIziSemasi } from '../kayit-izi.ts';
import { listeCevapSemasi, listeSorguAlanlari } from '../liste.ts';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { EMIR_TURLERI } from './emir-turleri.ts';
import { hazirlikMaddeKodu } from './uretim-emirleri.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';

// Projeler (kart #803): proje kaydı. Kod üretim emri numarasına girer ve Logo'daki proje koduyla eşleşebilecek biçimdedir.

export const PROJE_DURUMLARI = ['aktif', 'tamamlandi', 'iptal'] as const;

export * from './proje-kategorileri.ts';
import { MUSTERI_KATEGORISI, PROJE_KATEGORI_KODLARI, genelOlurMu } from './proje-kategorileri.ts';
export const projeKategoriSemasi = z.enum(PROJE_KATEGORI_KODLARI, { error: 'Kategori seçin.' });
export const projeDurumuSemasi = z.enum(PROJE_DURUMLARI);

// PRJ-01: büyük harf, rakam, nokta, alt çizgi ve tire; en çok 24. Tire Logo proje kodlarında vardır ve CORE kodu Logo koduyla aynı
// kalmalıdır (Logo'ya giden belge CORE proje kodunu taşır); emir numarası proje kodunu taşımaz, kodu ayrıştıran yer yoktur (4525).
export const PROJE_KODU_EN_COK = 24;
export const PROJE_KODU_BICIMI = /^[A-Z0-9._-]{1,24}$/;
export const projeKoduSemasi = z
  .string()
  .trim()
  .min(1, 'Proje kodu zorunlu.')
  .transform((k) => k.toLocaleUpperCase('tr').replaceAll('İ', 'I'))
  .pipe(z.string().max(PROJE_KODU_EN_COK, `Proje kodu en çok ${PROJE_KODU_EN_COK} karakter olmalı.`)
    .regex(PROJE_KODU_BICIMI, 'Proje kodunda yalnız harf (A-Z), rakam, nokta, alt çizgi ve tire olabilir.'));

// Boş ya da yalnız boşluk "yok" demektir; boş dizgi saklanmaz.
const istege = (azami: number) =>
  z.string().max(azami).nullish().transform((m) => {
    const kirpik = m?.trim();
    return kirpik ? kirpik : null;
  });

// PRJ-09: bütçeyi yalnız `finans.maliyet-oku` olan görür ve yazar; işlemi olmayanın gövdesindeki bütçe yok sayılır. Bütçe en çok iki ondalıklı, eksi olmayan tutardır; para birimi verilmezse TRY.
export const BUTCE_BICIMI = /^\d{1,16}(\.\d{1,2})?$/;
const butceTutariSemasi = z.string().trim().regex(BUTCE_BICIMI, 'Bütçe en çok iki ondalıklı bir tutar olmalı (örnek: 250000.00).');
const paraBirimiSemasi = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, 'Para birimi üç harfli koddur (TRY gibi).');
const butceAlanlari = {
  butceTutari: butceTutariSemasi.nullish().transform((t) => t ?? null),
  butceParaBirimi: paraBirimiSemasi.nullish().transform((p) => p ?? null),
};

const projeAlanlari = {
  ad: z.string().trim().min(1, 'Proje adı zorunlu.').max(200),
  firmaId: z.number().int().positive().nullish().transform((f) => f ?? null),
  baslangic: tarihSemasi.nullish().transform((t) => t ?? null),
  bitis: tarihSemasi.nullish().transform((t) => t ?? null),
  aciklama: istege(1000),
  ...butceAlanlari,
};

// PRJ-04: bitiş başlangıçtan önce olamaz (veritabanında da kısıt).
const tarihSirasi = (g: { baslangic: string | null; bitis: string | null }) => g.baslangic === null || g.bitis === null || g.bitis >= g.baslangic;
const TARIH_SIRASI = { message: 'Bitiş başlangıçtan önce olamaz.', path: ['bitis'] };

export const idParametresi = z.object({ id: z.coerce.number<number>().int().positive() });

// Siparişten açılışta firma siparişten alınır; gövdede firma yoktur (PRJ-07, PRJ-08).
// 3269 a: görev şablonu proje açılınca uygulanır. Alan gönderilmezse varsayılan şablon (varsa), `null` şablonsuz demektir.
const siparistenAlanlar = {
  // 4612 a: verilmezse kod kendiliğinden (müşterinin kısaltmasıyla); Logo'dan alma Logo kodunu verir.
  kod: projeKoduSemasi.optional(), ad: projeAlanlari.ad, baslangic: projeAlanlari.baslangic, bitis: projeAlanlari.bitis, aciklama: projeAlanlari.aciklama,
  ...butceAlanlari,
  sablonId: z.number().int().positive().max(2147483647).nullable().optional(),
  // 3399 a: gönderilmezse siparişin firma kodu, o da yoksa varsayılan kod.
  firmaKodu: secilenFirmaKodu.optional(),
};
export const siparistenProjeGovdesi = z.object(siparistenAlanlar).refine(tarihSirasi, TARIH_SIRASI);
// 4612 a (224 ve PRJ-10 kalktı): proje siparişsiz açılır; kod kendiliğinden verilir (gövdede kod yok). Sipariş seçilirse firma
// siparişten gelir ve kategori Müşteri'dir. Müşteri kategorisinde firma ya da sipariş gerekir: kod öneki müşterinin kısaltmasıdır.
// genel: yalnız tekrar eden iç iş kategorilerinde yıllık tek "GEN" projesi (26-IDR-GEN).
export const MUSTERI_FIRMASI_ZORUNLU = 'Müşteri projesinde müşteri ya da sipariş seçin.';
export const GENEL_OLMAZ = 'Yıllık genel proje yalnız Üretim, İdari, Muhasebe, İnsan kaynakları ve Bilgi işlem kategorilerinde açılır.';
export const SIPARISLI_MUSTERI = 'Siparişli proje Müşteri kategorisindedir.';
const kimlikNo = z.number().int().positive().max(2147483647);
export const projeOlusturGovdesi = z
  .object({
    ad: projeAlanlari.ad, baslangic: projeAlanlari.baslangic, bitis: projeAlanlari.bitis, aciklama: projeAlanlari.aciklama,
    ...butceAlanlari,
    sablonId: siparistenAlanlar.sablonId,
    firmaKodu: siparistenAlanlar.firmaKodu,
    // Siparişli projede verilmezse Müşteri'dir; siparişsiz projede zorunlu.
    kategori: projeKategoriSemasi.optional(),
    firmaId: kimlikNo.nullish().transform((f) => f ?? null),
    siparisId: kimlikNo.nullish().transform((f) => f ?? null),
    genel: z.boolean().prefault(false),
  })
  .transform((g, c) => {
    const kategori = g.kategori ?? (g.siparisId === null ? null : MUSTERI_KATEGORISI);
    if (kategori === null) {
      c.addIssue({ code: 'custom', message: 'Kategori seçin.', path: ['kategori'] });
      return z.NEVER;
    }
    return { ...g, kategori };
  })
  .refine(tarihSirasi, TARIH_SIRASI)
  .refine((g) => g.kategori !== MUSTERI_KATEGORISI || g.firmaId !== null || g.siparisId !== null, { message: MUSTERI_FIRMASI_ZORUNLU, path: ['firmaId'] })
  .refine((g) => g.siparisId === null || g.kategori === MUSTERI_KATEGORISI, { message: SIPARISLI_MUSTERI, path: ['kategori'] })
  .refine((g) => !g.genel || genelOlurMu(g.kategori), { message: GENEL_OLMAZ, path: ['genel'] });
export const siparisParametresi = z.object({ siparisId: z.coerce.number<number>().int().positive().max(2147483647) });

// Güncelleme tam kayıttır; kod yoktur (PRJ-03: açıldıktan sonra değişmez). PRJ-16: gönderilmeyen alan sessizce silinmez, gövde reddedilir;
// silmek için alan `null` gönderilir. Bütçe istisnadır: maliyet görmeyen onu hiç göndermez; yoksa var olan kalır, `null` siler.
export const projeGuncelleGovdesi = z
  .object({
    ad: projeAlanlari.ad,
    firmaId: z.number().int().positive().nullable(),
    baslangic: tarihSemasi.nullable(),
    bitis: tarihSemasi.nullable(),
    aciklama: z.string().max(1000).nullable().transform((m) => {
      const kirpik = m?.trim();
      return kirpik ? kirpik : null;
    }),
    butceTutari: butceTutariSemasi.nullable().optional(),
    butceParaBirimi: paraBirimiSemasi.nullable().optional(),
    durum: projeDurumuSemasi,
    // PRJ-17: tamamlanmış ya da iptal projeyi yeniden aktife alırken zorunlu; sunucu denetler ve statü geçmişine yazar.
    yenidenAcmaGerekcesi: istege(500),
    // PRJ-59: açık görevi olan proje tamamlanırken zorunlu; açık görevler bu gerekçeyle iptal edilir. En kısa uzunluğu sunucu denetler.
    acikGorevIptalGerekcesi: istege(500),
    // PRJ-59: kişinin formda gördüğü açık görevlerin damgası (yönetim cevabındaki `acikGorevDamgasi`); görmediği yeni görev iptal olmaz.
    acikGorevDamgasi: z.string().max(64).optional(),
    // 3399 a: gönderilmezse kayıtlı kod kalır; null kodu kaldırır.
    firmaKodu: secilenFirmaKodu.optional(),
    ...beklenenSurum,
  })
  .refine(tarihSirasi, TARIH_SIRASI);

export const projeListesiSorgusu = z.object({
  ...listeSorguAlanlari(['kod', 'kategori', 'ad', 'firma', 'firmaKodu', 'baslangic', 'bitis', 'durum']),
  ara: z.string().trim().max(80).optional(),
  durum: projeDurumuSemasi.optional(),
  statuId: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  kategori: projeKategoriSemasi.optional(),
  // 4612 a: "1" arşivdeki projeleri listeler; verilmezse arşiv görünmez.
  arsiv: z.enum(['1']).optional(),
});

export const projeSemasi = z.object({
  id: z.number().int(),
  kod: z.string(),
  ad: z.string(),
  durum: projeDurumuSemasi,
  firmaId: z.number().int().nullable(),
  // Firma adı finanstan okunur; bulunamazsa null (uydurulmaz).
  firmaAd: z.string().nullable(),
  // 3399 a: kendi firma kodumuz (Firma kodları); eski projede null.
  firmaKodu: z.string().nullable(),
  // 4613 a, 4612 a: sunucu her zaman yazar; isteğe bağlı olması alandan önceki istemci örnekleri içindir.
  kategori: projeKategoriSemasi.optional(),
  arsiv: z.boolean().optional(),
  // 4612 a (tur 2): projeye bağlı en son teklifin sonucu; proje durumu elle değişir, sonuç teklif ve siparişten türer. Teklifsiz projede null.
  sonuc: z.object({ metin: z.string(), teklifNo: z.string() }).nullable().optional(),
  // Proje siparişten açıldıysa o sipariş (176 a), "ana sipariş"; elle açılan projede null. 4020 c: sonradan eklenen siparişler
  // siparis-kalemleri okumasındadır.
  siparisId: z.number().int().nullable(),
  // Bütçe yalnız `finans.maliyet-oku` olana gelir (180); işlemi olmayana alan hiç gelmez. Girilmediyse null:
  // hedef o zaman plan maliyetidir (198 a).
  butceTutari: z.string().nullable().optional(),
  butceParaBirimi: z.string().nullable().optional(),
  baslangic: tarihSemasi.nullable(),
  bitis: tarihSemasi.nullable(),
  // 3244 b: bitiş siparişin terminine bağlı mı; bağlıysa termin kayınca bitiş de kayar, elle değişen bitiş bağı koparır.
  bitisBagli: z.boolean(),
  aciklama: z.string().nullable(),
  olusturma: zamanSemasi,
  guncelleme: zamanSemasi.nullable(),
  // 5047: açan ve son düzenleyen; sunucu her zaman yazar, isteğe bağlı olması alandan önceki istemci örnekleri içindir.
  iz: kayitIziSemasi.optional(),
  surum: surumSemasi,
  // 890 c: projenin son statü kaydı; hiç yazılmadıysa null.
  statu: z.lazy(() => guncelStatuSemasi).nullable(),
  // PRJ-14: iptal dışındaki görevlerin plan süresiyle ağırlıklı ilerlemesi, yüzde; görev yoksa null (sıfır uydurulmaz).
  ilerleme: z.number().int().min(0).max(100).nullable(),
  // 3588: aktif projenin bitiş kademesi (kademeli uyarı defterindeki en yüksek, 1-5); bitişi olmayan, kapanmış ya da kademesiz projede null.
  kademe: z.number().int().min(1).max(5).nullable().optional(),
});

export const projeListesiCevabi = listeCevapSemasi(projeSemasi);

// 3244 b: bitiş yeniden siparişin terminine bağlanır; yalnız siparişten açılan projede.
export const bitisBaglaGovdesi = z.object({ ...beklenenSurum });

// 3244 b: projenin siparişinden gelen kalemler, terminleri ve üretim çeşidi partileriyle. Fiyat gelmez.
// Partisiz kalem tek seri parti sayılır; boş dizi öyle okunur.
export const projeSiparisKalemiSemasi = z.object({
  id: z.number().int(),
  sira: z.number().int(),
  malzemeNo: z.number().int(),
  malzemeKodu: z.string().nullable(),
  malzemeAdi: z.string().nullable(),
  birim: z.string().nullable(),
  miktar: z.string(),
  termin: tarihSemasi.nullable(),
  terminElle: z.boolean(),
  partiler: z.array(z.object({ id: z.number().int(), emirTuru: z.enum(EMIR_TURLERI), adet: z.string() })),
  // 4323 D4b: kalemin teslim takvimi (adet + termin, sırasıyla); boşsa kalem tek terminlidir. İsteğe bağlı: sunucu her zaman yazar.
  takvim: z.array(z.object({ id: z.number().int(), sira: z.number().int(), adet: z.string(), termin: tarihSemasi })).optional(),
});
// 4020 c: proje birden çok siparişe bağlanır; ana sipariş önde. emirli: kalemlerine bağlı emir var, sipariş projeden çıkmaz.
export const projeSiparisiSemasi = z.object({
  id: z.number().int(),
  no: z.string(),
  termin: tarihSemasi.nullable(),
  durum: z.string(),
  ana: z.boolean(),
  emirli: z.boolean(),
  kalemler: z.array(projeSiparisKalemiSemasi),
});
export const projeSiparisKalemleriCevabi = z.object({
  // Bütün siparişlerin en geç termini; termine bağlı bitiş budur. Siparişsiz projede null.
  enGecTermin: tarihSemasi.nullable(),
  siparisler: z.array(projeSiparisiSemasi),
});
// 4612 a (D3c): arşive giden proje (silinen tekliften) geri alınır; yalnız sürüm.
export const projeArsivdenCikarGovdesi = z.object({ ...beklenenSurum });
export type ProjeArsivdenCikarGovdesi = z.infer<typeof projeArsivdenCikarGovdesi>;

export const projeSiparisEkleGovdesi = z.object({
  ...beklenenSurum,
  siparisId: z.number({ error: 'Sipariş seçimi zorunlu.' }).int().positive().max(2147483647),
});
export const projeSiparisCikarGovdesi = z.object({ ...beklenenSurum });
export const projeSiparisParametresi = z.object({
  id: z.coerce.number<number>().int().positive(),
  siparisId: z.coerce.number<number>().int().positive().max(2147483647),
});
export const siparisProjeleriCevabi = z.object({ projeler: z.array(projeSemasi) });

// Proje açarken sipariş seçici: yalnız onaylı siparişler, sipariş no ya da müşteri sipariş no ile aranır.
// 4020 c: firmaId verilirse yalnız o firmanın siparişleri (projeye sipariş eklerken).
export const siparisSecenekleriSorgusu = z.object({
  ara: z.string().trim().max(80).prefault(''),
  firmaId: z.coerce.number<number>().int().positive().max(2147483647).optional(),
  // 4020-2: projeye eklerken başka aktif projeye bağlı sipariş listelenmez.
  bagsiz: z.enum(['1']).optional(),
});
export const siparisSecenekleriCevabi = z.object({
  siparisler: z.array(z.object({ id: z.number().int(), no: z.string(), firmaAd: z.string().nullable(), termin: tarihSemasi.nullable() })),
});

export const firmaSecenekleriSorgusu = z.object({ ara: z.string().trim().max(80).prefault('') });
export const firmaSecenekleriCevabi = z.object({
  firmalar: z.array(z.object({ id: z.number().int(), ad: z.string(), kod: z.string().nullable() })),
});

// --- Proje yönetimi (890 c): statü, kilometre taşı, görev. Görev tutar taşımaz (911 b); plan ve gerçekleşen zaman çizelgesi planlamadadır (908). ---

// Statü rengi ortak rozet tonlarıdır; sabit renk tutulmaz.
export const STATU_TONLARI = ['tamam', 'uyari', 'hata', 'pasif', 'bilgi', 'vurgu'] as const;
export const statuTonuSemasi = z.enum(STATU_TONLARI);
export const STATU_AD_EN_COK = 80;
const zorunluMetin = (azami: number, ileti: string) => z.string().trim().min(1, ileti).max(azami, `En çok ${azami} karakter.`);

export const statuSemasi = z.object({
  id: z.number().int(),
  ad: z.string(),
  ton: statuTonuSemasi,
  sira: z.number().int(),
  etkin: z.boolean(),
  surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});
export const statuListesiCevabi = z.object({
  statuler: z.array(statuSemasi),
  // Listede olmayan statünün elle yazılmasına izin (Projeler ayarı).
  serbestStatu: z.boolean(),
  ayarSurum: surumSemasi,
});
export const statuEkleGovdesi = z.object({
  ad: zorunluMetin(STATU_AD_EN_COK, 'Statü adı zorunlu.'),
  ton: statuTonuSemasi,
  sira: z.number().int().min(0).max(10000),
});
export const statuGuncelleGovdesi = statuEkleGovdesi.extend({ etkin: z.boolean(), ...beklenenSurum });
export const statuAyariGovdesi = z.object({ serbestStatu: z.boolean(), ...beklenenSurum });

// PRJ-11: statü ya listeden seçilir ya da (izin açıksa) elle yazılır; ikisi birden olmaz.
export const statuYazGovdesi = z
  .object({
    statuId: z.number().int().positive().max(2147483647).nullish().transform((v) => v ?? null),
    metin: istege(STATU_AD_EN_COK),
    not: istege(500),
  })
  .refine((g) => (g.statuId === null) !== (g.metin === null), { message: 'Listeden bir statü seçin ya da statüyü yazın.', path: ['statuId'] });

// Güncel statü ve geçmiş satırı. Serbest yazılmış statünün tonu yoktur (ekranda gri ve kesik çerçeve).
export const guncelStatuSemasi = z.object({
  statuId: z.number().int().nullable(),
  ad: z.string(),
  ton: statuTonuSemasi.nullable(),
  serbest: z.boolean(),
  an: zamanSemasi,
});
export const statuKaydiSemasi = guncelStatuSemasi.extend({
  id: z.number().int(),
  not: z.string().nullable(),
  kisiAd: z.string().nullable(),
});

export const kilometreTasiParametresi = z.object({ tasId: z.coerce.number<number>().int().positive().max(2147483647) });
export const kilometreTasiEkleGovdesi = z.object({
  ad: zorunluMetin(200, 'Kilometre taşı adı zorunlu.'),
  sira: z.number().int().min(0).max(10000),
  tabanTarih: tarihSemasi,
});
export const kilometreTasiGuncelleGovdesi = z.object({
  ad: zorunluMetin(200, 'Kilometre taşı adı zorunlu.'),
  sira: z.number().int().min(0).max(10000),
  gercekTarih: tarihSemasi.nullish().transform((t) => t ?? null),
  etkin: z.boolean(),
  ...beklenenSurum,
});
// PRJ-13: taban tarih yalnız gerekçeyle yenilenir; eski değer geçmişte kalır.
export const tabanYenileGovdesi = z.object({
  yeniTarih: tarihSemasi,
  gerekce: zorunluMetin(500, 'Taban tarihi neden değişiyor? Gerekçe zorunlu.'),
  ...beklenenSurum,
});
export const tabanKaydiSemasi = z.object({
  eskiTarih: tarihSemasi, yeniTarih: tarihSemasi, gerekce: z.string(), kisiAd: z.string().nullable(), an: zamanSemasi,
});
export const kilometreTasiSemasi = z.object({
  id: z.number().int(),
  ad: z.string(),
  sira: z.number().int(),
  tabanTarih: tarihSemasi,
  gercekTarih: tarihSemasi.nullable(),
  etkin: z.boolean(),
  tabanGecmisi: z.array(tabanKaydiSemasi),
  surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});

// 3269: "kontrolde" yalnız kontrol edeni olan görevdedir; yapan bitirince görev kontrole geçer, onayla biter.
export const GOREV_DURUMLARI = ['yapilacak', 'suruyor', 'bekliyor', 'kontrolde', 'bitti', 'iptal'] as const;
export const gorevDurumuSemasi = z.enum(GOREV_DURUMLARI);
export const gorevParametresi = z.object({ gorevId: z.coerce.number<number>().int().positive().max(2147483647) });
const kimlikYaDaYok = z.number().int().positive().max(2147483647).nullish().transform((v) => v ?? null);
const gorevPlanAlanlari = {
  kilometreTasiId: kimlikYaDaYok,
  ad: zorunluMetin(200, 'Görev adı zorunlu.'),
  aciklama: istege(1000),
  sorumluKisiId: kimlikYaDaYok,
  planBaslangic: tarihSemasi,
  planBitis: tarihSemasi,
  oncekiGorevId: kimlikYaDaYok,
  // 3269: yapan kişi (sorumluKisiId) ya da rol; kontrol eden ve yedeği kişi ya da rol. Aşama görevlerin gruplandığı addır.
  asama: istege(80),
  yapanRolId: kimlikYaDaYok,
  kontrolKisiId: kimlikYaDaYok,
  kontrolRolId: kimlikYaDaYok,
  yedekKontrolKisiId: kimlikYaDaYok,
  yedekKontrolRolId: kimlikYaDaYok,
  // 3458: kanıtı zorunlu görev kanıtsız bitmez. Verilmezse eklemede kapalı, düzenlemede olduğu gibi kalır.
  kanitZorunlu: z.boolean().optional(),
};
const APQP_TESLIMAT_ANAHTARI = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, 'Bilinmeyen APQP satırı.');
const planSirasi = (g: { planBaslangic: string; planBitis: string }) => g.planBitis >= g.planBaslangic;
const PLAN_SIRASI = { message: 'Plan bitişi başlangıçtan önce olamaz.', path: ['planBitis'] };
// 4141: kabul süresi 1-30 gün; boş süre yok demektir.
const kabulGunSemasi = z.number().int().min(1, 'Kabul süresi en az 1 gün.').max(30, 'Kabul süresi en çok 30 gün.').nullish().transform((v) => v ?? null);
const KABUL_ROLLU = { message: 'Kabul süresi yalnız rol ve o rolden kişi birlikte seçiliyken verilir.', path: ['kabulGun'] };
const kabulRollu = (k: { kabulGun: number | null; yapanKisiId: number | null; yapanRolId: number | null }) =>
  k.kabulGun === null || (k.yapanKisiId !== null && k.yapanRolId !== null);
const TEK_YAPAN = { message: 'Görev ya bir kişiye ya da bir role atanır.', path: ['yapanRolId'] };
const TEK_KONTROL = { message: 'Kontrol eden ya bir kişi ya da bir roldür.', path: ['kontrolRolId'] };
const TEK_YEDEK = { message: 'Yedek kontrol eden ya bir kişi ya da bir roldür.', path: ['yedekKontrolRolId'] };
const YEDEK_KONTROLLU = { message: 'Yedek kontrol eden yalnız kontrol edeni olan görevde seçilir.', path: ['yedekKontrolKisiId'] };
type Kontrol = { kontrolKisiId: number | null; kontrolRolId: number | null };
type Yedek = Kontrol & { yedekKontrolKisiId: number | null; yedekKontrolRolId: number | null };
const tekYapan = (g: { sorumluKisiId: number | null; yapanRolId: number | null }) => g.sorumluKisiId === null || g.yapanRolId === null;
const tekKontrol = (g: Kontrol) => g.kontrolKisiId === null || g.kontrolRolId === null;
const tekYedek = (g: Yedek) => g.yedekKontrolKisiId === null || g.yedekKontrolRolId === null;
const yedekKontrollu = (g: Yedek) => (g.yedekKontrolKisiId === null && g.yedekKontrolRolId === null) || g.kontrolKisiId !== null || g.kontrolRolId !== null;
// 4205 D3: APQP sekmesinden verilen görev satıra bağlı açılır; sonradan düzenlemede bağ değişmez.
export const gorevEkleGovdesi = z.object({ ...gorevPlanAlanlari, apqpTeslimat: APQP_TESLIMAT_ANAHTARI.nullish().transform((v) => v ?? null) })
  .refine(planSirasi, PLAN_SIRASI)
  .refine(tekYapan, TEK_YAPAN).refine(tekKontrol, TEK_KONTROL).refine(tekYedek, TEK_YEDEK).refine(yedekKontrollu, YEDEK_KONTROLLU);
export const gorevGuncelleGovdesi = z
  .object({
    ...gorevPlanAlanlari,
    gercekBaslangic: tarihSemasi.nullish().transform((t) => t ?? null),
    gercekBitis: tarihSemasi.nullish().transform((t) => t ?? null),
    ilerleme: z.number().int().min(0).max(100),
    durum: gorevDurumuSemasi,
    ...beklenenSurum,
  })
  .refine(planSirasi, PLAN_SIRASI)
  .refine(tekYapan, TEK_YAPAN).refine(tekKontrol, TEK_KONTROL).refine(tekYedek, TEK_YEDEK).refine(yedekKontrollu, YEDEK_KONTROLLU);
export const gorevSemasi = z.object({
  id: z.number().int(),
  kilometreTasiId: z.number().int().nullable(),
  ad: z.string(),
  aciklama: z.string().nullable(),
  sorumluKisiId: z.number().int().nullable(),
  sorumluAd: z.string().nullable(),
  planBaslangic: tarihSemasi,
  planBitis: tarihSemasi,
  gercekBaslangic: tarihSemasi.nullable(),
  gercekBitis: tarihSemasi.nullable(),
  ilerleme: z.number().int(),
  durum: gorevDurumuSemasi,
  oncekiGorevId: z.number().int().nullable(),
  asama: z.string().nullable(),
  yapanRolId: z.number().int().nullable(),
  yapanRolAd: z.string().nullable(),
  kontrolKisiId: z.number().int().nullable(),
  kontrolKisiAd: z.string().nullable(),
  kontrolRolId: z.number().int().nullable(),
  kontrolRolAd: z.string().nullable(),
  yedekKontrolKisiId: z.number().int().nullable(),
  yedekKontrolKisiAd: z.string().nullable(),
  yedekKontrolRolId: z.number().int().nullable(),
  yedekKontrolRolAd: z.string().nullable(),
  // Kontrollü görev onayla bitti: ekranda "Onaylandı". Kontrolsüz görevde hep false.
  onaylandi: z.boolean(),
  // 3430 a: hazırlık görevi (maddeye ve emre bağlı) listede "Hazırlık" rozetiyle ayrılır; proje görevinde null.
  hazirlikMaddesi: z.string().nullable(),
  // 3458: kanıt zorunluluğu ve yapılacak adımların sayısı (adımı olan görevde ilerleme bunlardan gelir).
  kanitZorunlu: z.boolean(),
  // 4141: kişi bu güne kadar başlatmazsa görev rolün havuzuna düşer; süresiz görevde null.
  kabulSon: tarihSemasi.nullable(),
  // 4205 D2: APQP takip satırına bağlı görevde satırın anahtarı; belge no, revizyon ve risk notu (sarı ışık) yapanın yazdığıdır.
  apqpTeslimat: z.string().nullable(),
  kanitNo: z.string().nullable(),
  kanitRev: z.string().nullable(),
  riskNotu: z.string().nullable(),
  // 4967: PFMEA aksiyonundan açılan görevde parça; öteki görevlerde null.
  pfmeaMalzemeNo: z.number().int().nullable(),
  adimToplam: z.number().int(),
  adimYapilan: z.number().int(),
  surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});

// Proje ayrıntısının yönetim bölümleri tek okumada: güncel statü, geçmiş, kilometre taşları, görevler ve statü seçenekleri.
export const projeYonetimiCevabi = z.object({
  statu: guncelStatuSemasi.nullable(),
  statuGecmisi: z.array(statuKaydiSemasi),
  kilometreTaslari: z.array(kilometreTasiSemasi),
  gorevler: z.array(gorevSemasi),
  ilerleme: z.number().int().nullable(),
  // 3905: projede kişinin göremediği görev var mı; boş liste "görev yok" ya da "dağıtılmadı" diye okunmasın.
  gizliGorevVar: z.boolean(),
  // PRJ-59: bitmemiş ve iptal edilmemiş görev sayısı, kişinin göremedikleri dahil; proje kapatılırken gösterilir.
  acikGorevSayisi: z.number().int().optional(),
  // O görevlerin kimliklerinin özeti: biri kapanıp biri eklenirse sayı aynı kalır, damga değişir. Kimlikler gösterilmez.
  acikGorevDamgasi: z.string().optional(),
  // Statü penceresi için: yalnız etkin statüler ve serbest yazı izni.
  statuler: z.array(statuSemasi),
  serbestStatu: z.boolean(),
});
export const kisiSecenekleriCevabi = z.object({ kisiler: z.array(z.object({ id: z.number().int(), ad: z.string() })) });
// 4141 a: kisiler, rolün etkin kişileridir; ekranda rol seçilince kişi listesini süzer.
export const rolSecenekleriCevabi = z.object({ roller: z.array(z.object({ id: z.number().int(), ad: z.string(), kisiler: z.array(z.number().int()) })) });

// --- 3269: görev akışı (üstlen, başla, bitir, onayla, geri gönder) ---
// Kişi yalnız kendisine ya da rolüne atanan görevi işler, yalnız kendisine ya da rolüne atanan kontrolü onaylar (sunucuda).
export const gorevKomutuGovdesi = z.object({ ...beklenenSurum });
// 3396 a: hazırlık görevinin yapanı kişi ya da rol olarak değişir (Proje > Hazırlık yan paneli); ikisi birden değil.
export const hazirlikAtaGovdesi = z.object({ sorumluKisiId: kimlikYaDaYok, yapanRolId: kimlikYaDaYok, ...beklenenSurum })
  .refine((g) => g.sorumluKisiId === null || g.yapanRolId === null, { message: 'Yapan kişi ya da rol olur, ikisi birden değil.', path: ['yapanRolId'] });
export type HazirlikAtaGovdesi = z.input<typeof hazirlikAtaGovdesi>;
export const hazirlikAtaCevabi = z.object({ id: z.number().int(), surum: z.number().int() });

// 3396 a: hazırlık görevinin kademe geçmişi (ortak kademeli uyarı defteri, 3405).
export const kademeGecmisiCevabi = z.object({
  kademeler: z.array(z.object({ kademe: z.number().int(), an: zamanSemasi, bildirildi: z.boolean(), aliciSayisi: z.number().int() })),
});
export type KademeGecmisiCevabi = z.output<typeof kademeGecmisiCevabi>;
export const geriGonderGovdesi = z.object({
  gerekce: zorunluMetin(500, 'Neden geri gönderiyorsun? Gerekçe zorunlu.'),
  ...beklenenSurum,
});
// 3458-4 a: atanan kişi görevi gerekçeyle geri çevirir.
export const geriCevirGovdesi = z.object({
  gerekce: zorunluMetin(500, 'Neden geri çeviriyorsun? Gerekçe zorunlu.'),
  ...beklenenSurum,
});
export type GeriCevirGovdesi = z.input<typeof geriCevirGovdesi>;
// 3580: iptal gerekçeli bir olaydır; tekli ve toplu iptal aynı gerekçe kuralını kullanır (3-500 karakter).
// 4141: 'sure' kişinin kabul süresi doldu, görev rolün havuzuna düştü (sunucu yazar; kişi, süresi dolan kişidir).
export const GOREV_OLAYLARI = ['ustlen', 'basla', 'bitti', 'onay', 'geri', 'cevir', 'iptal', 'sure'] as const;
// PRJ-59: 409'un nedeni; form listeyi yenileyip kişiden yeniden onay ister.
export const ACIK_GOREVLER_DEGISTI = 'acik-gorevler-degisti';
export const IPTAL_GEREKCE_EN_AZ = 3;
export const IPTAL_GEREKCE_EN_COK = 500;
export const TOPLU_IPTAL_EN_COK = 200;
const iptalGerekcesi = z.string({ error: 'Gerekçe gerekli; eski sayfa açık olabilir, sayfayı yenileyin.' }).trim()
  .min(IPTAL_GEREKCE_EN_AZ, `Gerekçe en az ${IPTAL_GEREKCE_EN_AZ} karakter olmalı.`)
  .max(IPTAL_GEREKCE_EN_COK, `En çok ${IPTAL_GEREKCE_EN_COK} karakter.`);
export const gorevIptalGovdesi = z.object({ gerekce: iptalGerekcesi, ...beklenenSurum });
export type GorevIptalGovdesi = z.input<typeof gorevIptalGovdesi>;
// Her görev kendi sürümüyle gelir; biri reddedilirse ötekiler yazılır (sonuçlar görev başınadır).
export const topluGorevIptalGovdesi = z.object({
  gorevler: z.array(z.object({ id: z.number().int().positive().max(2147483647), ...beklenenSurum })).min(1).max(TOPLU_IPTAL_EN_COK)
    .refine((l) => new Set(l.map((g) => g.id)).size === l.length, { message: 'Aynı görev iki kez seçilemez.' }),
  gerekce: iptalGerekcesi,
});
export type TopluGorevIptalGovdesi = z.input<typeof topluGorevIptalGovdesi>;
export const topluGorevIptalCevabi = z.object({
  // yenidenDenenir: sürüm çakışması (409); öteki ret (bitmiş, kapalı proje) yeniden denemekle geçmez.
  sonuclar: z.array(z.object({ id: z.number().int(), tamam: z.boolean(), ileti: z.string().nullable(), yenidenDenenir: z.boolean() })),
});
export type TopluGorevIptalCevabi = z.output<typeof topluGorevIptalCevabi>;
export const gorevOlayiSemasi = z.object({
  olay: z.enum(GOREV_OLAYLARI), kisiAd: z.string().nullable(), gerekce: z.string().nullable(), an: zamanSemasi,
});
// Ekranın göstereceği düğmeler: sunucu aynı kuralla yazmayı da denetler.
export const gorevIzinleriSemasi = z.object({
  ustlenebilir: z.boolean(), baslayabilir: z.boolean(), bitirebilir: z.boolean(), onaylayabilir: z.boolean(), geriCevirebilir: z.boolean(),
});
// 3458: görevin içi. Adım işaretleyen ve kanıt ekleyen atanmış yapandır; adım listesini görev yazan da değiştirir; not herkesindir.
export const gorevAdimiSemasi = z.object({
  id: z.number().int(), ad: z.string(), yapildi: z.boolean(), yapanAd: z.string().nullable(), an: zamanSemasi.nullable(),
});
export const gorevNotuSemasi = z.object({ id: z.number().int(), kisiAd: z.string().nullable(), metin: z.string(), an: zamanSemasi });
export const gorevKanitiSemasi = z.object({
  ozet: z.string(), ad: z.string(), boyut: z.number().int(), tur: z.string(), ekleyenAd: z.string().nullable(), zaman: z.string(),
});
export const gorevIcerikIzinleriSemasi = z.object({
  adimIsaretler: z.boolean(), adimYazar: z.boolean(), kanitEkler: z.boolean(), notYazar: z.boolean(),
});
export const gorevAyrintisiCevabi = z.object({
  gorev: gorevSemasi,
  proje: z.object({ id: z.number().int(), kod: z.string(), ad: z.string() }).nullable(),  // 3842-1 b: projesiz toplantı ve PFMEA görevinde null
  olaylar: z.array(gorevOlayiSemasi),
  izinler: gorevIzinleriSemasi,
  adimlar: z.array(gorevAdimiSemasi),
  notlar: z.array(gorevNotuSemasi),
  kanitlar: z.array(gorevKanitiSemasi),
  icerikIzinleri: gorevIcerikIzinleriSemasi,
});
export const adimEkleGovdesi = z.object({ ad: zorunluMetin(200, 'Adım adı zorunlu.') });
export const adimIsaretleGovdesi = z.object({ yapildi: z.boolean() });
export const adimParametresi = gorevParametresi.extend({ adimId: z.coerce.number<number>().int().positive().max(2147483647) });
export const notEkleGovdesi = z.object({ metin: zorunluMetin(2000, 'Not boş olamaz.') });
// 4205 D2: APQP satırına bağlı görevin belge no ve revizyonu, risk notu (sarı ışık ve kurtarma). Boş bırakılan silinir.
export const apqpKanitGovdesi = z.object({ kanitNo: istege(60), kanitRev: istege(20), riskNotu: istege(500) });
export const kanitBaglaGovdesi = z.object({ ozet: z.string().regex(/^[0-9a-f]{64}$/), dosyaAdi: zorunluMetin(200, 'Dosya adı zorunlu.') });
export const kanitParametresi = gorevParametresi.extend({ ozet: z.string().regex(/^[0-9a-f]{64}$/) });
export type AdimEkleGovdesi = z.input<typeof adimEkleGovdesi>;
export type AdimIsaretleGovdesi = z.input<typeof adimIsaretleGovdesi>;
export type ApqpKanitVerisi = z.output<typeof apqpKanitGovdesi>;
export type NotEkleGovdesi = z.input<typeof notEkleGovdesi>;
export type KanitBaglaGovdesi = z.input<typeof kanitBaglaGovdesi>;
export type GorevAdimi = z.output<typeof gorevAdimiSemasi>;
export type GorevNotu = z.output<typeof gorevNotuSemasi>;
export type GorevKaniti = z.output<typeof gorevKanitiSemasi>;
// Proje görevlerim: kişinin açık görevleri. "bana" kişiye atanan, "rolume" rolüne açık (üstlenilmemiş), "kontrolumde" onayını
// bekleyen, "yaptim" kişinin bitirip kontrolde bekleyen görevi.
export const GOREVLERIM_TURLERI = ['bana', 'rolume', 'kontrolumde', 'yaptim'] as const;
export const gorevlerimSatiri = gorevSemasi.extend({
  tur: z.enum(GOREVLERIM_TURLERI),
  projeId: z.number().int().nullable(),
  projeKod: z.string().nullable(),
  projeAd: z.string().nullable(),
  izinler: gorevIzinleriSemasi,
  // 3396 a: hazırlık görevinin ulaştığı en yüksek kademe (1-5); hazırlık görevi değilse ya da kademe yoksa null.
  kademe: z.number().int().nullable(),
});
export const gorevlerimCevabi = z.object({ gorevler: z.array(gorevlerimSatiri) });

// --- 3269: görev şablonu ---
// 4205 D4: 'sop' ve 'ppap' APQP künyesindeki tarihlerden sayar; tarih yoksa proje bitişine (termin) düşer.
export const SABLON_DAYANAKLARI = ['baslangic', 'termin', 'sop', 'ppap'] as const;
export const KONTROL_KOSULLARI = ['her-zaman', 'yeni-revize'] as const;
export const SABLON_KALEMI_EN_COK = 100;
export const SABLON_ADIM_EN_COK = 50;
export const sablonKalemiGovdesi = z.object({
  // Kalemler sırayla gönderilir; önceki kalem bu listedeki sıra numarasıdır (0'dan), kimlik değil.
  ad: zorunluMetin(200, 'Görev adı zorunlu.'),
  aciklama: istege(1000),
  asama: istege(80),
  dayanak: z.enum(SABLON_DAYANAKLARI),
  gun: z.number().int().min(-365).max(365),
  sureGun: z.number().int().min(1, 'Süre en az 1 gün.').max(365),
  yapanKisiId: kimlikYaDaYok,
  yapanRolId: kimlikYaDaYok,
  kontrolKisiId: kimlikYaDaYok,
  kontrolRolId: kimlikYaDaYok,
  yedekKontrolKisiId: kimlikYaDaYok,
  yedekKontrolRolId: kimlikYaDaYok,
  oncekiSira: z.number().int().min(0).max(SABLON_KALEMI_EN_COK - 1).nullish().transform((v) => v ?? null),
  hazirlikMaddesi: hazirlikMaddeKodu.nullish().transform((v) => v ?? null),
  kontrolKosulu: z.enum(KONTROL_KOSULLARI).default('her-zaman'),
  // 3458: kalemden açılan görevin yapılacak adımları ve kanıt zorunluluğu.
  adimlar: z.array(zorunluMetin(200, 'Adım adı boş olamaz.')).max(SABLON_ADIM_EN_COK, `Bir görevde en çok ${SABLON_ADIM_EN_COK} adım olur.`).default([]),
  kanitZorunlu: z.boolean().default(false),
  // 4141: kabul süresi (gün); yalnız rol ve rolden kişi birlikte seçiliyken. Boş: süre yok.
  kabulGun: kabulGunSemasi,
  // 3611-1: boş dizi hepsi demektir. Emir türü emrin türüne, operasyon tipi iş emrinin tipine bakar (yalnız iş emri düzeyindeki maddede etkilidir).
  emirTurleri: z.array(z.enum(EMIR_TURLERI)).max(EMIR_TURLERI.length).default([]),
  operasyonTipleri: z.array(z.number().int().positive()).max(50).default([]),
  // 4205 D2: kalemden açılan görev bu APQP takip satırına bağlanır (teslimat anahtarı; bilinen anahtar sunucuda denetlenir).
  apqpTeslimat: APQP_TESLIMAT_ANAHTARI.nullish().transform((v) => v ?? null),
})
  // 4205 a: kalem ya hazırlık maddesine ya APQP satırına bağlanır, ikisine birden değil.
  .refine((k) => k.apqpTeslimat === null || k.hazirlikMaddesi === null, { message: 'Kalem ya hazırlık maddesine ya APQP satırına bağlanır.', path: ['apqpTeslimat'] })
  // 4141 a: yapan ve kontrol edende rol ile o rolden kişi birlikte seçilebilir (kişinin rolde olduğu sunucuda denetlenir); yedek tek kalır.
  .refine((k) => tekYedek(k), TEK_YEDEK).refine(kabulRollu, KABUL_ROLLU).refine((k) => yedekKontrollu(k), YEDEK_KONTROLLU);
const sablonAlanlari = {
  ad: zorunluMetin(120, 'Şablon adı zorunlu.'),
  varsayilan: z.boolean(),
  etkin: z.boolean(),
  kalemler: z.array(sablonKalemiGovdesi).max(SABLON_KALEMI_EN_COK, `Şablonda en çok ${SABLON_KALEMI_EN_COK} görev olur.`),
};
const ONCEKI_SIRASI = { message: 'Önceki görev listede bu görevden önce olmalı.', path: ['kalemler'] };
const oncekiOnde = (g: { kalemler: readonly { oncekiSira: number | null }[] }) => g.kalemler.every((k, i) => k.oncekiSira === null || k.oncekiSira < i);
const VARSAYILAN_ETKIN = { message: 'Varsayılan şablon kapatılamaz.', path: ['etkin'] };
const varsayilanEtkin = (g: { varsayilan: boolean; etkin: boolean }) => !g.varsayilan || g.etkin;
export const sablonEkleGovdesi = z.object(sablonAlanlari).refine(oncekiOnde, ONCEKI_SIRASI).refine(varsayilanEtkin, VARSAYILAN_ETKIN);
export const sablonGuncelleGovdesi = z.object({ ...sablonAlanlari, ...beklenenSurum }).refine(oncekiOnde, ONCEKI_SIRASI).refine(varsayilanEtkin, VARSAYILAN_ETKIN);
export const sablonKalemiSemasi = z.object({
  id: z.number().int(),
  ad: z.string(), aciklama: z.string().nullable(), asama: z.string().nullable(),
  dayanak: z.enum(SABLON_DAYANAKLARI), gun: z.number().int(), sureGun: z.number().int(),
  yapanKisiId: z.number().int().nullable(), yapanKisiAd: z.string().nullable(),
  yapanRolId: z.number().int().nullable(), yapanRolAd: z.string().nullable(),
  kontrolKisiId: z.number().int().nullable(), kontrolKisiAd: z.string().nullable(),
  kontrolRolId: z.number().int().nullable(), kontrolRolAd: z.string().nullable(),
  yedekKontrolKisiId: z.number().int().nullable(), yedekKontrolKisiAd: z.string().nullable(),
  yedekKontrolRolId: z.number().int().nullable(), yedekKontrolRolAd: z.string().nullable(),
  oncekiSira: z.number().int().nullable(),
  hazirlikMaddesi: hazirlikMaddeKodu.nullable(),
  kontrolKosulu: z.enum(KONTROL_KOSULLARI),
  adimlar: z.array(z.string()),
  kanitZorunlu: z.boolean(),
  kabulGun: z.number().int().nullable(),
  emirTurleri: z.array(z.enum(EMIR_TURLERI)),
  operasyonTipleri: z.array(z.number().int()),
  apqpTeslimat: z.string().nullable(),
});
export const sablonSemasi = z.object({
  id: z.number().int(), ad: z.string(), varsayilan: z.boolean(), etkin: z.boolean(),
  kalemler: z.array(sablonKalemiSemasi), guncelleme: zamanSemasi.nullable(), surum: surumSemasi,
  iz: kayitIziSemasi.optional(),
});
// 4205 D2: kalemin bağlanabileceği APQP takip satırları (teslimat anahtarı, faz, ad); kaynak sunucudaki tanımdır.
export const sablonListesiCevabi = z.object({
  sablonlar: z.array(sablonSemasi),
  apqpSatirlari: z.array(z.object({ anahtar: z.string(), faz: z.number().int(), ad: z.string() })),
});
// Proje açılış formu için: etkin şablonların adı ve ne kadar görev doğuracağı.
export const sablonSecenekleriCevabi = z.object({
  sablonlar: z.array(z.object({ id: z.number().int(), ad: z.string(), varsayilan: z.boolean(), gorevSayisi: z.number().int(), hazirlikSayisi: z.number().int() })),
});
export const sablondanEkleGovdesi = z.object({ sablonId: z.number().int().positive().max(2147483647) });

// --- 3458 (dilim 2): Görevleri dağıt ---
// İş başlangıcında şablonun satırları gözden geçirilir: kim yapar, kim kontrol eder, ne zamana kadar, kanıt ister mi. Proje görevi
// hemen açılır; hazırlık satırı projeye bağlı açık her emir (ya da iş emri) için açılır ve sonra gelen emirde de bu hâliyle doğar.
export const dagitimSorgusu = z.object({ sablonId: z.coerce.number<number>().int().positive().max(2147483647).optional() });
export const dagitimSatiriSemasi = z.object({
  kalemId: z.number().int(), ad: z.string(), aciklama: z.string().nullable(), asama: z.string().nullable(),
  hazirlikMaddesi: z.string().nullable(), hazirlikAd: z.string().nullable(),
  yapanKisiId: z.number().int().nullable(), yapanRolId: z.number().int().nullable(),
  kontrolKisiId: z.number().int().nullable(), kontrolRolId: z.number().int().nullable(),
  planBaslangic: tarihSemasi, planBitis: tarihSemasi, kanitZorunlu: z.boolean(), adimlar: z.array(z.string()), kabulGun: z.number().int().nullable(),
  apqpTeslimat: z.string().nullable(),
  // Hazırlık satırında projedeki açık emirlere göre kaç görev doğacağı; proje görevinde 1. Emir bilgisi okunamazsa null.
  dogacak: z.number().int().nullable(),
});
export const dagitimCevabi = z.object({
  proje: z.object({ id: z.number().int(), kod: z.string(), ad: z.string(), aktif: z.boolean() }),
  sablonlar: z.array(z.object({ id: z.number().int(), ad: z.string(), varsayilan: z.boolean(), dagitildi: z.boolean() })),
  sablonId: z.number().int().nullable(),
  // Projeye daha önce bir şablon dağıtıldı mı ya da projede görev var mı; ikisi de yoksa iş "dağıtılmadı" sayılır.
  dagitildi: z.boolean(),
  emirSayisi: z.number().int().nullable(),
  satirlar: z.array(dagitimSatiriSemasi),
});
const dagitAtamasi = {
  yapanKisiId: kimlikYaDaYok, yapanRolId: kimlikYaDaYok, kontrolKisiId: kimlikYaDaYok, kontrolRolId: kimlikYaDaYok, kanitZorunlu: z.boolean(),
  kabulGun: kabulGunSemasi,
};
// 4141 a: satırda rol ile o rolden kişi birlikte seçilebilir (kişinin rolde olduğu sunucuda denetlenir).
export const dagitSatiriGovdesi = z.object({ kalemId: z.number().int().positive(), dahil: z.boolean(), ...dagitAtamasi, planBitis: tarihSemasi })
  .refine(kabulRollu, KABUL_ROLLU);
export const dagitOzelGovdesi = z.object({ ad: zorunluMetin(200, 'Görev adı zorunlu.'), ...dagitAtamasi, planBitis: tarihSemasi })
  .refine(kabulRollu, KABUL_ROLLU);
export const dagitGovdesi = z.object({
  sablonId: z.number().int().positive().max(2147483647).nullable(),
  // Verilmezse şablonun satırları olduğu gibi dağıtılır.
  satirlar: z.array(dagitSatiriGovdesi).max(SABLON_KALEMI_EN_COK).optional(),
  ozel: z.array(dagitOzelGovdesi).max(20, 'Bu işe özel en çok 20 görev eklenir.').default([]),
});
export const dagitCevabi = z.object({ projeGorevi: z.number().int(), hazirlikGorevi: z.number().int() });
// Görevler sayfasındaki şerit: görevi dağıtılmamış aktif projeler (görev yazana).
export const dagitilmamisCevabi = z.object({ projeler: z.array(z.object({ id: z.number().int(), kod: z.string(), ad: z.string() })) });

export type StatuTonu = z.output<typeof statuTonuSemasi>;
export type Statu = z.output<typeof statuSemasi>;
export type StatuListesiCevabi = z.output<typeof statuListesiCevabi>;
export type StatuEkleGovdesi = z.input<typeof statuEkleGovdesi>;
export type StatuGuncelleGovdesi = z.input<typeof statuGuncelleGovdesi>;
export type StatuAyariGovdesi = z.input<typeof statuAyariGovdesi>;
export type StatuYazGovdesi = z.input<typeof statuYazGovdesi>;
export type StatuYazVerisi = z.output<typeof statuYazGovdesi>;
export type GuncelStatu = z.output<typeof guncelStatuSemasi>;
export type StatuKaydi = z.output<typeof statuKaydiSemasi>;
export type KilometreTasi = z.output<typeof kilometreTasiSemasi>;
export type KilometreTasiEkleGovdesi = z.input<typeof kilometreTasiEkleGovdesi>;
export type KilometreTasiGuncelleGovdesi = z.input<typeof kilometreTasiGuncelleGovdesi>;
export type KilometreTasiGuncelleVerisi = z.output<typeof kilometreTasiGuncelleGovdesi>;
export type TabanYenileGovdesi = z.input<typeof tabanYenileGovdesi>;
export type GorevDurumu = z.output<typeof gorevDurumuSemasi>;
export type Gorev = z.output<typeof gorevSemasi>;
export type GorevEkleGovdesi = z.input<typeof gorevEkleGovdesi>;
export type GorevEkleVerisi = z.output<typeof gorevEkleGovdesi>;
export type GorevGuncelleGovdesi = z.input<typeof gorevGuncelleGovdesi>;
export type GorevGuncelleVerisi = z.output<typeof gorevGuncelleGovdesi>;
export type ProjeYonetimiCevabi = z.output<typeof projeYonetimiCevabi>;
export type KisiSecenekleriCevabi = z.output<typeof kisiSecenekleriCevabi>;
export type RolSecenekleriCevabi = z.output<typeof rolSecenekleriCevabi>;
export type GorevKomutuGovdesi = z.input<typeof gorevKomutuGovdesi>;
export type GeriGonderGovdesi = z.input<typeof geriGonderGovdesi>;
export type GorevOlayi = z.output<typeof gorevOlayiSemasi>;
export type GorevIzinleri = z.output<typeof gorevIzinleriSemasi>;
export type GorevAyrintisiCevabi = z.output<typeof gorevAyrintisiCevabi>;
export type GorevlerimTuru = (typeof GOREVLERIM_TURLERI)[number];
export type GorevlerimSatiri = z.output<typeof gorevlerimSatiri>;
export type GorevlerimCevabi = z.output<typeof gorevlerimCevabi>;
export type SablonDayanagi = (typeof SABLON_DAYANAKLARI)[number];
export type KontrolKosulu = (typeof KONTROL_KOSULLARI)[number];
export type SablonKalemiGovdesi = z.input<typeof sablonKalemiGovdesi>;
export type SablonKalemiVerisi = z.output<typeof sablonKalemiGovdesi>;
export type SablonEkleGovdesi = z.input<typeof sablonEkleGovdesi>;
export type SablonEkleVerisi = z.output<typeof sablonEkleGovdesi>;
export type SablonGuncelleGovdesi = z.input<typeof sablonGuncelleGovdesi>;
export type SablonGuncelleVerisi = z.output<typeof sablonGuncelleGovdesi>;
export type SablonKalemi = z.output<typeof sablonKalemiSemasi>;
export type Sablon = z.output<typeof sablonSemasi>;
export type SablonListesiCevabi = z.output<typeof sablonListesiCevabi>;
export type SablonSecenekleriCevabi = z.output<typeof sablonSecenekleriCevabi>;
export type SablondanEkleGovdesi = z.input<typeof sablondanEkleGovdesi>;
export type DagitimSatiri = z.output<typeof dagitimSatiriSemasi>;
export type DagitimCevabi = z.output<typeof dagitimCevabi>;
export type DagitGovdesi = z.input<typeof dagitGovdesi>;
export type DagitVerisi = z.output<typeof dagitGovdesi>;
export type DagitCevabi = z.output<typeof dagitCevabi>;
export type DagitilmamisCevabi = z.output<typeof dagitilmamisCevabi>;

export type ProjeDurumu = z.output<typeof projeDurumuSemasi>;
export type ProjeOlusturGovdesi = z.input<typeof projeOlusturGovdesi>;
export type ProjeOlusturVerisi = z.output<typeof projeOlusturGovdesi>;
export type SiparistenProjeGovdesi = z.input<typeof siparistenProjeGovdesi>;
export type SiparistenProjeVerisi = z.output<typeof siparistenProjeGovdesi>;
export type SiparisProjeleriCevabi = z.output<typeof siparisProjeleriCevabi>;
export type ProjeGuncelleGovdesi = z.input<typeof projeGuncelleGovdesi>;
export type BitisBaglaGovdesi = z.input<typeof bitisBaglaGovdesi>;
export type ProjeSiparisKalemi = z.output<typeof projeSiparisKalemiSemasi>;
export type ProjeSiparisKalemleriCevabi = z.output<typeof projeSiparisKalemleriCevabi>;
export type ProjeSiparisi = z.output<typeof projeSiparisiSemasi>;
export type ProjeSiparisEkleGovdesi = z.output<typeof projeSiparisEkleGovdesi>;
export type ProjeSiparisCikarGovdesi = z.output<typeof projeSiparisCikarGovdesi>;
export type ProjeGuncelleVerisi = z.output<typeof projeGuncelleGovdesi>;
export type ProjeListesiSorgusu = z.input<typeof projeListesiSorgusu>;
export type ProjeListesiSuzgeci = z.output<typeof projeListesiSorgusu>;
export type Proje = z.output<typeof projeSemasi>;
export type ProjeListesiCevabi = z.output<typeof projeListesiCevabi>;
export type SiparisSecenekleriCevabi = z.output<typeof siparisSecenekleriCevabi>;
export type FirmaSecenekleriCevabi = z.output<typeof firmaSecenekleriCevabi>;
