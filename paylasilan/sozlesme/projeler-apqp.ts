import { z } from 'zod';
import { beklenenSurum, surumSemasi } from '../surum.ts';
import { tarihSemasi, zamanSemasi } from '../zaman.ts';
import { gorevDurumuSemasi } from './projeler.ts';

// APQP kaydı (3845 a, dilim 3): proje başına isteğe bağlı; PPAP seviyesi, faz kapısı kararları, PPAP öğe durumu ve PSW.
// Yazma `projeler.apqp-yaz`, kapı kararı ve PSW `projeler.apqp-kapi` (3845 dilim 3 a); okuma projeyi gören herkese.

export const APQP_FAZ_SAYISI = 5;
export const PPAP_OGE_SAYISI = 18;
export const KAPI_KARARLARI = ['gec', 'sartli', 'dur'] as const;
export const PSW_DURUMLARI = ['hazirlaniyor', 'gonderildi', 'onaylandi', 'sartli', 'ret'] as const;
export const PPAP_OGE_DURUMLARI = ['bekliyor', 'tamam', 'gerekmez'] as const;
export const KAPI_SARTI_EN_COK = 50;
// 4025: şart takip edilen iştir; açık ya da tamam. "Gecikti" saklanmaz: açık ve son günü bugünden önce olan şarttır.
export const SART_DURUMLARI = ['acik', 'tamam'] as const;
// 4205 D1: çapraz fonksiyonlu ekip (CFT) alanları; lider projede tektir.
export const EKIP_ALANLARI = ['tasarim', 'uretim', 'planlama', 'kalite', 'satin-alma'] as const;
export const EKIP_EN_COK = 30;

const zorunluMetin = (azami: number, ileti: string) => z.string().trim().min(1, ileti).max(azami, `En çok ${azami} karakter.`);
const istegeMetin = (azami: number) =>
  z.string().max(azami).nullish().transform((m) => {
    const kirpik = m?.trim();
    return kirpik ? kirpik : null;
  });
const kimlik = z.number().int().positive().max(2147483647);

export const seviyeSemasi = z.number().int().min(1, 'Seviye 1-5 arasıdır.').max(5, 'Seviye 1-5 arasıdır.');
export const fazSemasi = z.coerce.number<number>().int().min(1).max(APQP_FAZ_SAYISI);
export const ogeSemasi = z.coerce.number<number>().int().min(1).max(PPAP_OGE_SAYISI);

export const apqpParametresi = z.object({ id: z.coerce.number<number>().int().positive().max(2147483647) });
export const kapiParametresi = apqpParametresi.extend({ faz: fazSemasi });
export const ogeParametresi = apqpParametresi.extend({ oge: ogeSemasi });
export const sartParametresi = kapiParametresi.extend({ sira: z.coerce.number<number>().int().min(1).max(KAPI_SARTI_EN_COK) });

// 4205 D1: künye baştan yazılır (tarihler ve bütün ekip). Aynı kişi aynı alanda iki kez olmaz; lider en çok bir (sunucuda da).
export const ekipUyesiGovdesi = z.object({ alan: z.enum(EKIP_ALANLARI), kisiId: kimlik, lider: z.boolean().default(false) });
export const kunyeGovdesi = z.object({
  sopTarihi: tarihSemasi.nullable(),
  ppapSunumTarihi: tarihSemasi.nullable(),
  ekip: z.array(ekipUyesiGovdesi).max(EKIP_EN_COK, `Ekip en çok ${String(EKIP_EN_COK)} kişidir.`),
  ...beklenenSurum,
});

export const apqpAcGovdesi = z.object({ seviye: seviyeSemasi });
export const seviyeGovdesi = z.object({ seviye: seviyeSemasi, ...beklenenSurum });
export const pswGovdesi = z.object({ durum: z.enum(PSW_DURUMLARI).nullable(), ...beklenenSurum });
// 4205 a: "gerekmez" (N/A) gerekçesiz yazılmaz; önceden gerekçesiz yazılmış öğe olduğu gibi kalır.
export const ogeGovdesi = z.object({
  durum: z.enum(PPAP_OGE_DURUMLARI),
  aciklama: istegeMetin(500),
  ...beklenenSurum,
}).refine((g) => g.durum !== 'gerekmez' || g.aciklama !== null, { message: 'Uygulanmaz için gerekçe zorunlu.', path: ['aciklama'] });

export const kapiSartiGovdesi = z.object({
  metin: zorunluMetin(300, 'Şart maddesi zorunlu.'),
  sorumluKisiId: kimlik,
  sonGun: tarihSemasi,
});
// Şartlı geçişte açıklama ve en az bir şart maddesi; dur kararında açıklama zorunlu; geçişte şart maddesi olmaz (sunucuda da).
export const kapiKarariGovdesi = z.object({
  karar: z.enum(KAPI_KARARLARI),
  aciklama: istegeMetin(1000),
  sartlar: z.array(kapiSartiGovdesi).max(KAPI_SARTI_EN_COK).default([]),
  // 4025 A6: önceki kapılarda açık şart varken geç/şartlı karar bu onayla kaydedilir (uyarı, engel değil).
  acikSartlaGec: z.boolean().default(false),
  ...beklenenSurum,
});
// 4025 A2: şartı sorumlusu ya da kapı yetkilisi kapatır; açıklama isteğe bağlı. Geri açma gerekçesiz olmaz.
export const sartKapatGovdesi = z.object({ aciklama: istegeMetin(500) });
export const sartGeriAcGovdesi = z.object({ gerekce: zorunluMetin(500, 'Gerekçe zorunlu.') });
export const kapiYenidenAcGovdesi = z.object({ gerekce: zorunluMetin(500, 'Gerekçe zorunlu.'), ...beklenenSurum });

export const kapiSartiSemasi = z.object({
  sira: z.number().int(),
  metin: z.string(),
  sorumluKisiId: z.number().int(),
  sorumluAd: z.string().nullable(),
  sonGun: tarihSemasi,
  durum: z.enum(SART_DURUMLARI),
  // Kapanmış şartta kapatan ve an; açık şartta üçü de null.
  kapatanAd: z.string().nullable(),
  kapanisAn: zamanSemasi.nullable(),
  kapanisAciklama: z.string().nullable(),
});
export const sartKomutuCevabi = z.object({ sart: kapiSartiSemasi });
// 4025 A4: kişinin sorumlu olduğu açık şartlar (Görevlerim). Projeyi okuyamayan sorumlu da kendi şartını ve proje kodunu görür.
export const sartlarimCevabi = z.object({
  sartlar: z.array(z.object({
    projeId: z.number().int(),
    projeKod: z.string(),
    faz: z.number().int(),
    sira: z.number().int(),
    metin: z.string(),
    sonGun: tarihSemasi,
  })),
});
export const kapiKaydiSemasi = z.object({
  id: z.number().int(),
  faz: z.number().int(),
  karar: z.enum(KAPI_KARARLARI),
  aciklama: z.string().nullable(),
  kararVerenAd: z.string().nullable(),
  kararAn: zamanSemasi,
  sartlar: z.array(kapiSartiSemasi),
  // 4025 A6: önceki kapılarda açık şart varken onayla verilmiş karar.
  acikSartlaGecildi: z.boolean(),
  // Yeniden açılmış kararın izi; geçerli kararda üçü de null.
  yenidenAcanAd: z.string().nullable(),
  yenidenAcmaGerekcesi: z.string().nullable(),
  yenidenAcmaAn: zamanSemasi.nullable(),
});
export const ppapOgeSemasi = z.object({
  oge: z.number().int(),
  // Elle işaretlenmemiş öğe null: durum teslimattan türer ya da bilinmez (sıfır uydurulmaz).
  durum: z.enum(PPAP_OGE_DURUMLARI).nullable(),
  aciklama: z.string().nullable(),
  guncelleyenAd: z.string().nullable(),
  guncelleme: zamanSemasi.nullable(),
});
export const apqpKaydiSemasi = z.object({
  seviye: z.number().int(),
  durdu: z.boolean(),
  pswDurumu: z.enum(PSW_DURUMLARI).nullable(),
  // Geçerli kararı "geç" ya da "şartlı" olan son faz; hiç geçilmemişse 0.
  gecilenFaz: z.number().int(),
  acanAd: z.string().nullable(),
  acilis: zamanSemasi,
  // 4205 D1: girilmemiş tarih null.
  sopTarihi: tarihSemasi.nullable(),
  ppapSunumTarihi: tarihSemasi.nullable(),
  ekip: z.array(z.object({ alan: z.enum(EKIP_ALANLARI), kisiId: z.number().int(), kisiAd: z.string().nullable(), lider: z.boolean() })),
  surum: surumSemasi,
});
// Teslimat (dilim 2): fazın kapısından önce bitmesi gereken iş. Kaynağı olan teslimat sahibinden okunur (proses halkası,
// proje, PSW); kaynağı olmayan PPAP öğesi elle işaretlenir. Durum bilinmiyorsa null (sıfır uydurulmaz).
export const TESLIMAT_DURUMLARI = ['tamam', 'eksik', 'bekliyor', 'gerekmez'] as const;
export const TESLIMAT_KAYNAKLARI = ['proses', 'proje', 'psw', 'elle'] as const;
export const teslimatSemasi = z.object({
  anahtar: z.string(),
  faz: z.number().int(),
  ad: z.string(),
  ppapOge: z.number().int().nullable(),
  kaynak: z.enum(TESLIMAT_KAYNAKLARI),
  durum: z.enum(TESLIMAT_DURUMLARI).nullable(),
  ozet: z.string().nullable(),
  // Sahip sayfası ("Rotayı aç"); elle işaretlenen öğede null.
  yol: z.string().nullable(),
  yolAdi: z.string().nullable(),
  // 4205 D2: satıra bağlı açık görev; satırın sorumlusu, hedefi, gerçekleşeni, yüzdesi ve belge no/rev'i buradan okunur. Görevsiz satırda null.
  gorev: z.object({
    id: z.number().int(),
    ad: z.string(),
    durum: gorevDurumuSemasi,
    onaylandi: z.boolean(),
    // Yapan kişi; role atanmış görevde rolün adı. İkisi de yoksa null.
    yapanAd: z.string().nullable(),
    planBitis: tarihSemasi,
    gercekBitis: tarihSemasi.nullable(),
    ilerleme: z.number().int(),
    kanitNo: z.string().nullable(),
    kanitRev: z.string().nullable(),
    riskNotu: z.string().nullable(),
  }).nullable(),
  // 4205 D5: kaynak modüldeki son yayın (parça başına); null bilinmez ya da satırın otomatik kaynağı yok, boş dizi yayın yok.
  otomatikKanit: z.array(z.object({ parcaKodu: z.string(), revizyon: z.string(), tarih: tarihSemasi })).nullable(),
});
export const apqpParcasiSemasi = z.object({
  no: z.number().int(),
  kod: z.string(),
  ad: z.string().nullable(),
  parcaRevizyonu: z.string().nullable(),
  rotaRevizyonu: z.string().nullable(),
  // 3975-2: parçanın Kalite Merkezi'ndeki en yeni PPAP dosyası (dosya null: dosya yok). Okuma bağlı değilse ya da kişi Kalite
  // Merkezi'ni okuyamıyorsa bilinmez (null). APQP'nin kendi öğe ve PSW kaydı bundan etkilenmez.
  ppap: z.object({
    dosya: z.object({
      id: z.number().int(), revizyon: z.string().nullable(), pswDurumu: z.enum(PSW_DURUMLARI),
      // 4206 D6: dosyanın son paketi (paket yoksa null); not ve müşteri imzalı PSW taşınmaz, PDF Kalite Merkezi'nde indirilir.
      sonPaket: z.object({
        no: z.number().int(), onayli: z.boolean(), pdfVar: z.boolean(), gonderme: zamanSemasi.nullable(),
        musteriKarari: z.enum(['onaylandi', 'sartli', 'ret']).nullable(),
      }).nullable(),
    }).nullable(),
  }).nullable(),
});

// APQP açılmamış projede `apqp` null; kapı, öğe, parça ve teslimat listeleri boştur.
export const apqpCevabi = z.object({
  apqp: apqpKaydiSemasi.nullable(),
  kapilar: z.array(kapiKaydiSemasi),
  ogeler: z.array(ppapOgeSemasi),
  parcalar: z.array(apqpParcasiSemasi),
  teslimatlar: z.array(teslimatSemasi),
  // Kilometre taşlarında açık "Kapı N" taşı olan fazlar; kapı kararı o taşı kapatır.
  acikKapiTaslari: z.array(z.number().int()),
});

export type KapiKarari = (typeof KAPI_KARARLARI)[number];
export type PswDurumu = (typeof PSW_DURUMLARI)[number];
export type PpapOgeDurumu = (typeof PPAP_OGE_DURUMLARI)[number];
export type KapiKarariVerisi = z.output<typeof kapiKarariGovdesi>;
export type OgeVerisi = z.output<typeof ogeGovdesi>;
export type ApqpCevabi = z.output<typeof apqpCevabi>;
export type KapiKaydi = z.output<typeof kapiKaydiSemasi>;
export type Teslimat = z.output<typeof teslimatSemasi>;
export type TeslimatDurumu = (typeof TESLIMAT_DURUMLARI)[number];
export type ApqpParcasi = z.output<typeof apqpParcasiSemasi>;
export type EkipAlani = (typeof EKIP_ALANLARI)[number];
export type KunyeVerisi = z.output<typeof kunyeGovdesi>;
export type SartDurumu = (typeof SART_DURUMLARI)[number];
export type KapiSarti = z.output<typeof kapiSartiSemasi>;
export type SartKomutuCevabi = z.output<typeof sartKomutuCevabi>;
export type SartlarimCevabi = z.output<typeof sartlarimCevabi>;
