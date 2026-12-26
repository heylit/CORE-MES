import type { Db } from '#cekirdek/db.ts';
import { kayitNoktasi } from '#cekirdek/db.ts';
import { bulunamadi, cakisma, dogrulama } from '#cekirdek/hata.ts';
import { kisitKorumali } from '#cekirdek/kisit.ts';
import type { DenetimSecimi } from '#cekirdek/uc.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type {
  AyarlarCevabi, KayitTuru, KaynakKlasoruCevabi, MevcutAcCevabi, MevcutCevabi, TopluGeriAlCevabi,
} from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { kullaniciYukle, rollerVeBayraklari } from '../kisiler/disari.ts';
import {
  FIRMASIZ_PROJELER_ADI, FIYATLI_FORMLAR_ADI, FORM_BOLUMU_KAYNAGI, FORM_SABLONLARI_ADI, FORM_SABLONLARI_DUZEYLERI, FORM_SABLONLARI_KAYNAGI, formBolumuKlasorAdi, FIYATLI_FORMLAR_DUZEYLERI, FIYATLI_FORMLAR_KAYNAGI, GKK_ACILAMAYAN, GKK_AY_KAYNAGI, GKK_DUZEYLERI, GKK_KOK_ADI, GKK_KOK_KAYNAGI, gkkAyAnahtari, gkkAyKlasorAdi, KAYIT_ILETILERI, duzeySirasi, KOK_ADI, KOK_DUZEYLERI, RFQ_ANLASMA_ADI, RFQ_ANLASMA_DUZEYLERI, SATIN_ALMA_ADI, SATIN_ALMA_DUZEYLERI, SATIN_ALMA_KOK_KAYNAGI, SATIN_ALMA_TALEBI_KAYNAGI, SATIS_RFQ_ADI, SIPARISSIZ_PROJELER_ADI, adAnahtari, firmaKlasorAdi, projeKlasorAdi,
  rfqKlasorAdi, sablonDenetle, satinAlmaTalebiKlasorAdi, sistemDosyaAdi, siparisKlasorAdi, TOPLANTI_KAYNAGI, TOPLANTI_YILI_KAYNAGI, TOPLANTILAR_ADI,
  TOPLANTILAR_DUZEYLERI, TOPLANTILAR_KAYNAGI, toplantiKlasorAdi, toplantiYili, zincirKaynagi,
} from './kurallar.ts';
import type { FirmaBilgisi, KayitZinciri, SiparisBilgisi } from './kurallar.ts';
import { dortGozAcikMi } from './kalici-silme.ts';
import { gorunumKur, sistemYukle } from './servis.ts';
import * as s from './sorgular.ts';

// Kayda bağlı klasörler (kart 3288; 2067-4 a, ADR 0030 eki). Müşteri, sipariş ve proje açılınca kaynak modülün olayı klasörü buradan
// açtırır; dinleyici ve kaydı okuyan karşılıklar sunucu/kablolama.ts'te bağlanır (bu modül kaynak modülleri ithal etmez, onlar da bunu). Sistem yazması klasör
// düzeyine takılmaz: kayıt sahibi modülün ucunda yetki zaten denetlenmiştir. Olusturan kişi kaydı açan kişidir.

const KLASOR_KISITLARI = { ortak_dosyalar_klasor_ad_tekil: { ileti: KAYIT_ILETILERI.adCakisti, alan: 'ad' } };

interface Garanti { id: number; yeni: boolean }

async function klasorGarantile(
  db: Db, kisiId: number, topluIs: string | null, k: { kaynakTur: string; kaynakId: number | null; ustId: number; ad: string },
): Promise<Garanti> {
  const var_ = await s.kaynakKlasoru(db, k.kaynakTur, k.kaynakId);
  if (var_ !== null) return { id: var_.id, yeni: false };
  await s.klasorKilitle(db, k.ustId);
  const id = await kisitKorumali(KLASOR_KISITLARI, () => s.klasorEkle(db, {
    ustId: k.ustId, ad: k.ad, adAnahtari: adAnahtari(k.ad), ozelYetki: false, kisiId, kaynakTur: k.kaynakTur, kaynakId: k.kaynakId, topluIs,
  }));
  return { id, yeni: true };
}

// Şablon klasörleri kişi klasörüdür (sistem değil): Ekler/Yönetir düzeyindeki rol yanlarına klasör açabilir.
async function sablonuAc(db: Db, kisiId: number, ustId: number, hedef: 'siparis' | 'proje'): Promise<void> {
  for (const satir of (await s.sablonOku(db)).filter((x) => x.hedef === hedef)) {
    await kisitKorumali(KLASOR_KISITLARI, () => s.klasorEkle(db, { ustId, ad: satir.ad, adAnahtari: adAnahtari(satir.ad), ozelYetki: false, kisiId }));
  }
}

async function kokIste(db: Db): Promise<number> {
  const kok = await s.kaynakKlasoru(db, 'kok', null);
  if (kok === null) throw cakisma(KAYIT_ILETILERI.kokYok);
  return kok.id;
}

async function firmaKlasoru(db: Db, kisiId: number, topluIs: string | null, f: FirmaBilgisi): Promise<number> {
  return (await klasorGarantile(db, kisiId, topluIs, { kaynakTur: 'firma', kaynakId: f.id, ustId: await kokIste(db), ad: firmaKlasorAdi(f) })).id;
}

async function siparisKlasoru(db: Db, kisiId: number, topluIs: string | null, f: FirmaBilgisi, sp: SiparisBilgisi): Promise<number> {
  const ustId = await firmaKlasoru(db, kisiId, topluIs, f);
  // İptal siparişin klasörü arşivde açılır ve toplu işe yazılmaz: toplu işin arşivden çıkarılması onu görünür yapmasın.
  const g = await klasorGarantile(db, kisiId, sp.iptal ? null : topluIs, { kaynakTur: 'siparis', kaynakId: sp.id, ustId, ad: siparisKlasorAdi(sp) });
  if (g.yeni) {
    await sablonuAc(db, kisiId, g.id, 'siparis');
    if (sp.iptal) await s.klasorArsivYaz(db, [g.id], true, kisiId);
  }
  return g.id;
}

// Proje: siparişliyse siparişin altına, siparişsizse müşterinin "Siparişsiz projeler"ine, firmasızsa kökteki "Firmasız projeler"e.
async function projeKlasoruAc(db: Db, kisiId: number, topluIs: string | null, z: Extract<KayitZinciri, { tur: 'proje' }>): Promise<number> {
  let ustId: number;
  if (z.firma !== null && z.siparis !== null) ustId = await siparisKlasoru(db, kisiId, topluIs, z.firma, z.siparis);
  else if (z.firma !== null) {
    const firmaId = await firmaKlasoru(db, kisiId, topluIs, z.firma);
    ustId = (await klasorGarantile(db, kisiId, topluIs, { kaynakTur: 'siparissiz-projeler', kaynakId: z.firma.id, ustId: firmaId, ad: SIPARISSIZ_PROJELER_ADI })).id;
  } else {
    ustId = (await klasorGarantile(db, kisiId, topluIs, { kaynakTur: 'firmasiz-projeler', kaynakId: null, ustId: await kokIste(db), ad: FIRMASIZ_PROJELER_ADI })).id;
  }
  const g = await klasorGarantile(db, kisiId, topluIs, { kaynakTur: 'proje', kaynakId: z.proje.id, ustId, ad: projeKlasorAdi(z.proje) });
  if (g.yeni) await sablonuAc(db, kisiId, g.id, 'proje');
  return g.id;
}

// 3829: RFQ klasörü müşterinin tek "Satış RFQ" klasörü altında; iptal RFQ'nun klasörü arşivde açılır (sipariş gibi). Şablon yok.
async function rfqKlasoru(db: Db, kisiId: number, topluIs: string | null, z: Extract<KayitZinciri, { tur: 'rfq' }>): Promise<number> {
  const firmaId = await firmaKlasoru(db, kisiId, topluIs, z.firma);
  const ustId = (await klasorGarantile(db, kisiId, topluIs, { kaynakTur: 'satis-rfq', kaynakId: z.firma.id, ustId: firmaId, ad: SATIS_RFQ_ADI })).id;
  const g = await klasorGarantile(db, kisiId, z.rfq.iptal ? null : topluIs, { kaynakTur: 'rfq', kaynakId: z.rfq.id, ustId, ad: rfqKlasorAdi(z.rfq) });
  await anlasmaKlasoru(db, kisiId, g.id, z.rfq.id);
  if (g.yeni && z.rfq.iptal) await s.klasorArsivYaz(db, [g.id], true, kisiId);
  return g.id;
}

// Anlaşmalar alt klasörü özel düzeyle açılır (miras almaz) ve satırları aynı transaction'da yazılır: düzeysiz bir an görünür olmaz.
// Dilim 2b'de açılmış RFQ klasörü olayda eşitlenirken alır. Yerel olarak bulunmayan rol atlanır.
async function anlasmaKlasoru(db: Db, kisiId: number, rfqKlasorId: number, rfqId: number): Promise<void> {
  if ((await s.kaynakKlasoru(db, 'rfq-anlasma', rfqId)) !== null) return;
  await s.klasorKilitle(db, rfqKlasorId);
  const id = await kisitKorumali(KLASOR_KISITLARI, () => s.klasorEkle(db, {
    ustId: rfqKlasorId, ad: RFQ_ANLASMA_ADI, adAnahtari: adAnahtari(RFQ_ANLASMA_ADI), ozelYetki: true, kisiId, kaynakTur: 'rfq-anlasma', kaynakId: rfqId,
  }));
  const roller = await rollerVeBayraklari(db);
  await s.yetkiSatirlariniYaz(db, id, roller.flatMap((r) => {
    const d = RFQ_ANLASMA_DUZEYLERI[r.kod];
    return d === undefined || r.yonetici ? [] : [{ rolId: r.id, duzey: d }];
  }));
}

// 4026 a: "Fiyatlı formlar" kayıt klasörünün özel düzeyli alt klasörüdür; ilk fiyatlı PDF yüklenirken açılır (eski kayıtlarda da).
// Açılış ve düzey satırları aynı transaction'dadır: düzeysiz bir an görünür olmaz. Yerel olarak bulunmayan rol atlanır.
async function fiyatliFormlarKlasoru(db: Db, kisiId: number, ustId: number): Promise<number> {
  const var_ = await s.kaynakKlasoru(db, FIYATLI_FORMLAR_KAYNAGI, ustId);
  if (var_ !== null) return var_.id;
  await s.klasorKilitle(db, ustId);
  const yeniden = await s.kaynakKlasoru(db, FIYATLI_FORMLAR_KAYNAGI, ustId);
  if (yeniden !== null) return yeniden.id;
  const id = await kisitKorumali(KLASOR_KISITLARI, () => s.klasorEkle(db, {
    ustId, ad: FIYATLI_FORMLAR_ADI, adAnahtari: adAnahtari(FIYATLI_FORMLAR_ADI), ozelYetki: true, kisiId, kaynakTur: FIYATLI_FORMLAR_KAYNAGI, kaynakId: ustId,
  }));
  const roller = await rollerVeBayraklari(db);
  await s.yetkiSatirlariniYaz(db, id, roller.flatMap((r) => {
    const d = FIYATLI_FORMLAR_DUZEYLERI[r.kod];
    return d === undefined || r.yonetici ? [] : [{ rolId: r.id, duzey: d }];
  }));
  return id;
}

function zincirAc(db: Db, kisiId: number, topluIs: string | null, z: KayitZinciri): Promise<number> {
  if (z.tur === 'firma') return firmaKlasoru(db, kisiId, topluIs, z.firma);
  if (z.tur === 'siparis') return siparisKlasoru(db, kisiId, topluIs, z.firma, z.siparis);
  if (z.tur === 'rfq') return rfqKlasoru(db, kisiId, topluIs, z);
  return projeKlasoruAc(db, kisiId, topluIs, z);
}

export type KlasorSonucu = { tamam: true; klasorId: number } | { tamam: false; neden: string };

// KK-8 (Risk K3): kaydın kendi transaction'ında, ara noktayla çalışır. Klasör kural reddiyle açılamazsa ara noktaya dönülür, kayıt
// yazılmaya devam eder ve satır "Açılamayan klasörler"e aynı transaction'da düşer. Kural reddi dışındaki hata (süre aşımı, kilitlenme)
// kaydı da durdurur: yeniden denenince geçecek hata "açılamadı" diye saklanmaz. Günlüğe ad yazılmaz.
export async function kayitKlasoruAc(db: Db, kisiId: number, zincir: KayitZinciri, topluIs: string | null = null): Promise<KlasorSonucu> {
  const kaynak = zincirKaynagi(zincir);
  const sonuc = await kayitNoktasi(db, () => zincirAc(db, kisiId, topluIs, zincir));
  if (sonuc.tamam) {
    await s.acilamayanSil(db, kaynak.tur, kaynak.id);
    return { tamam: true, klasorId: sonuc.deger };
  }
  await s.acilamayanYaz(db, { tur: kaynak.tur, id: kaynak.id, neden: sonuc.hata.message, zincir, kisiId });
  return { tamam: false, neden: sonuc.hata.message };
}

// Kayıt adı değişince klasör adı izler (firma adı, proje adı, müşteri sipariş no). Klasörü olmayan kayıt için bir şey yapmaz.
export async function kayitKlasoruAdiniGuncelle(db: Db, kisiId: number, zincir: KayitZinciri): Promise<void> {
  const kaynak = zincirKaynagi(zincir);
  const ad = zincir.tur === 'firma' ? firmaKlasorAdi(zincir.firma) : zincir.tur === 'siparis' ? siparisKlasorAdi(zincir.siparis)
    : zincir.tur === 'rfq' ? rfqKlasorAdi(zincir.rfq) : projeKlasorAdi(zincir.proje);
  const k = await s.kaynakKlasoru(db, kaynak.tur, kaynak.id);
  if (k === null) return;
  const sonuc = await kayitNoktasi(db, () => kisitKorumali(KLASOR_KISITLARI, () => s.sistemAdiYaz(db, k.id, ad, adAnahtari(ad))));
  if (!sonuc.tamam) await s.acilamayanYaz(db, { tur: kaynak.tur, id: kaynak.id, neden: sonuc.hata.message, zincir, kisiId });
}

// Sipariş iptal edilince klasör arşive kalkar, iptal geri alınınca döner (Kurgu 3). Dosya silinmez.
export async function kayitKlasoruArsivle(db: Db, kisiId: number, tur: KayitTuru, id: number, arsiv: boolean): Promise<void> {
  const k = await s.kaynakKlasoru(db, tur, id);
  if (k !== null) await s.klasorArsivYaz(db, [k.id], arsiv, kisiId);
}

// Kaynak olayı (kart 3288-2): kaydın klasörü yoksa açılır; varsa adı kayda, siparişte arşiv durumu iptale eşitlenir. Olay her
// yazmada gelir; değişmeyen ad ve arşiv yazılmaz. Klasörün taşınması (kaydın firması ya da siparişi değişti) yoktur (UYUM-BORCU 10).
export async function kayitEsitle(db: Db, kisiId: number, zincir: KayitZinciri): Promise<void> {
  const kaynak = zincirKaynagi(zincir);
  const k = await s.kaynakKlasoru(db, kaynak.tur, kaynak.id);
  if (k === null) { await kayitKlasoruAc(db, kisiId, zincir); return; }
  await kayitKlasoruAdiniGuncelle(db, kisiId, zincir);
  if (zincir.tur === 'siparis' && k.arsiv !== zincir.siparis.iptal) await s.klasorArsivYaz(db, [k.id], zincir.siparis.iptal, kisiId);
  if (zincir.tur === 'rfq' && k.arsiv !== zincir.rfq.iptal) await s.klasorArsivYaz(db, [k.id], zincir.rfq.iptal, kisiId);
  if (zincir.tur === 'rfq') {
    // Dilim 2b'den kalan klasörde kişinin açtığı aynı adlı klasör olabilir: kayıt yazılır, satır "Açılamayan klasörler"e düşer.
    const sonuc = await kayitNoktasi(db, () => anlasmaKlasoru(db, kisiId, k.id, zincir.rfq.id));
    if (!sonuc.tamam) await s.acilamayanYaz(db, { tur: kaynak.tur, id: kaynak.id, neden: sonuc.hata.message, zincir, kisiId });
  }
}

// Mevcut kayıtların kaynağı (toplu komut): kablolama.ts kaynak modüllerin `disari.ts`'inden kurar. Bağlı değilse sayım "bağlı değil" döner.
export type KayitKaynagi = (db: Db) => Promise<KayitZinciri[]>;
let kayitKaynagi: KayitKaynagi | null = null;
export function kayitKaynagiKaydet(k: KayitKaynagi | null): void { kayitKaynagi = k; }

// Ayarlar ---------------------------------------------------------------------------------------------------------------------

const zincirEtiketi = (z: unknown): string => {
  const x = z as Partial<KayitZinciri> | null;
  if (x?.tur === 'firma' && x.firma !== undefined) return `Müşteri ${firmaKlasorAdi(x.firma)}`;
  if (x?.tur === 'siparis' && x.siparis !== undefined) return `Sipariş ${x.siparis.no}`;
  if (x?.tur === 'proje' && x.proje !== undefined) return `Proje ${x.proje.kod}`;
  if (x?.tur === 'rfq' && x.rfq !== undefined) return `RFQ ${x.rfq.no}`;
  const y = z as Partial<SatinAlmaZinciri> | null;
  if (y?.tur === SATIN_ALMA_TALEBI_KAYNAGI && y.talep !== undefined) return `Satın alma ${y.talep.no}`;
  const g = z as Partial<GkkZinciri> | null;
  if (g?.tur === GKK_ACILAMAYAN && g.gkk !== undefined) return `GKK ${g.gkk.gkkNo}`;
  return 'Kayıt';
};

export async function ayarlar(db: Db): Promise<AyarlarCevabi> {
  const kok = await s.kaynakKlasoru(db, 'kok', null);
  const sablon = await s.sablonOku(db);
  return {
    silmeDortGoz: await dortGozAcikMi(db),
    kok: kok === null ? null : { id: kok.id, ad: kok.ad },
    sablon: { siparis: sablon.filter((x) => x.hedef === 'siparis').map((x) => x.ad), proje: sablon.filter((x) => x.hedef === 'proje').map((x) => x.ad) },
    acilamayan: (await s.acilamayanlar(db)).map((a) => ({ tur: a.tur, id: a.id, etiket: zincirEtiketi(a.zincir), neden: a.neden, zaman: a.zaman })),
    topluIsler: await s.topluIsler(db),
  };
}

// Risk K1: kök göçle değil, yöneticinin komutuyla bir kez açılır. Üst düzeyde aynı adlı kişi klasörü varsa durur, iki klasörü
// birleştirmez. Rol düzeyleri 2067-5 a'dandır; yerel olarak bulunmayan rol atlanır.
export async function kokAc(db: Db, kullanici: Kullanici): Promise<AyarlarCevabi> {
  if ((await s.kaynakKlasoru(db, 'kok', null)) !== null) throw cakisma(KAYIT_ILETILERI.kokVar);
  // Sistem kökünün kendisi ad çakışması sayılmaz: eşzamanlı ikinci açılış tekil dizine takılır ve "kök açık" ile döner.
  if ((await s.baskaKokAdiDolu(db, adAnahtari(KOK_ADI), 'kok')) !== null) throw cakisma(KAYIT_ILETILERI.kokAdiDolu);
  const ekleme = await kayitNoktasi(db, () => s.klasorEkle(db, {
    ustId: null, ad: KOK_ADI, adAnahtari: adAnahtari(KOK_ADI), ozelYetki: true, kisiId: kullanici.id, kaynakTur: 'kok',
  }));
  if (!ekleme.tamam) {
    if ((await s.kaynakKlasoru(db, 'kok', null)) !== null) throw cakisma(KAYIT_ILETILERI.kokVar);
    throw ekleme.hata;
  }
  const id = ekleme.deger;
  const roller = await rollerVeBayraklari(db);
  const satirlar = roller.flatMap((r) => {
    const d = KOK_DUZEYLERI[r.kod];
    return d === undefined || r.yonetici ? [] : [{ rolId: r.id, duzey: d }];
  });
  await s.yetkiSatirlariniYaz(db, id, satirlar);
  await s.klasorEkle(db, {
    ustId: id, ad: FIRMASIZ_PROJELER_ADI, adAnahtari: adAnahtari(FIRMASIZ_PROJELER_ADI), ozelYetki: false, kisiId: kullanici.id, kaynakTur: 'firmasiz-projeler',
  });
  return ayarlar(db);
}

export async function sablonKaydet(db: Db, g: { siparis: readonly string[]; proje: readonly string[] }): Promise<AyarlarCevabi> {
  for (const [hedef, adlar] of [['siparis', g.siparis], ['proje', g.proje]] as const) {
    const ret = sablonDenetle(adlar);
    if (ret !== null) throw dogrulama(ret, hedef);
    await s.sablonYaz(db, hedef, adlar.map((ad) => ({ ad: ad.trim(), adAnahtari: adAnahtari(ad) })));
  }
  return ayarlar(db);
}

export async function yenidenDene(db: Db, kullanici: Kullanici, tur: KayitTuru, id: number): Promise<AyarlarCevabi> {
  const satir = await s.acilamayanOku(db, tur, id);
  if (satir === null) throw bulunamadi(KAYIT_ILETILERI.kaynakYok);
  await kayitKlasoruAc(db, kullanici.id, satir.zincir as KayitZinciri);
  return ayarlar(db);
}

// 4517: satın alma talebinin bekleyen dosyaları yeniden yazılır; denetim satırı bu ucun kaydına eklenir.
export async function satinAlmaYenidenDene(
  db: Db, kullanici: Kullanici, talepId: string, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<AyarlarCevabi> {
  const satir = await s.acilamayanOku(db, SATIN_ALMA_TALEBI_KAYNAGI, talepId);
  if (satir === null) throw bulunamadi(KAYIT_ILETILERI.kaynakYok);
  const z = satir.zincir as SatinAlmaZinciri;
  // İçerik onu satın almada yükleyen ya da üreten kişinindir (dosya modülü bağlayanın yükleyen olmasını ister): yazma onun adınadır.
  const sahibi = (await kullaniciYukle(db, satir.kisiId)) ?? kullanici;
  await satinAlmaDosyalariniYaz(db, sahibi, z.talep, z.dosyalar, denetimEki);
  return ayarlar(db);
}

// 4589: GKK formu yazılamadıysa PDF GKK kaydından yeniden üretilir; üretici kalite modülündedir, kablolama.ts'te bağlanır.
export async function gkkYenidenDene(
  db: Db, kullanici: Kullanici, girisId: number, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<AyarlarCevabi> {
  const satir = await s.acilamayanOku(db, GKK_ACILAMAYAN, girisId);
  if (satir === null || gkkUretici === null) throw bulunamadi(KAYIT_ILETILERI.kaynakYok);
  await gkkUretici(db, kullanici, girisId, denetimEki);
  return ayarlar(db);
}

// Ekranda gösterilen sayı ile toplu komutun açacağı liste aynı yerden okunur; ayrı süzülürse onaylanan sayı hiç tutmaz (4972).
// Klasörsüz kayıtlardan kök açıldıktan sonra denenip açılamayanlar çıkarılır: onlar "Açılamayan klasörler"den tek tek denenir.
async function topluAcilacaklar(db: Db): Promise<KayitZinciri[]> {
  if (kayitKaynagi === null) return [];
  const disarida = new Set([...await s.kaynakliKimlikler(db), ...await s.denenipAcilamayanlar(db)].map((k) => `${k.tur}:${k.id}`));
  return (await kayitKaynagi(db)).filter((z) => { const k = zincirKaynagi(z); return !disarida.has(`${k.tur}:${k.id}`); });
}

const say = (liste: readonly KayitZinciri[]) => ({
  firma: liste.filter((z) => z.tur === 'firma').length,
  siparis: liste.filter((z) => z.tur === 'siparis').length,
  proje: liste.filter((z) => z.tur === 'proje').length,
});

export async function mevcutSayim(db: Db): Promise<MevcutCevabi> {
  return { bagli: kayitKaynagi !== null, kokVar: (await s.kaynakKlasoru(db, 'kok', null)) !== null, klasorsuz: say(await topluAcilacaklar(db)) };
}

export const TOPLU_GRUP = 100;

// Risk K4: yeni işlem açmaz (uç `ortak-dosyalar.yetki-ver` ister); eşgüçlüdür (kısmi tekil dizin, klasörü olan atlanır); her çağrı en
// çok TOPLU_GRUP kayıt açar ve kendi transaction'ındadır; açılanlar toplu iş kimliğiyle işaretlenir. İlk çağrıda gösterilen sayı
// verilir; değişmişse durur. Açılamayan kayıt hata listesine düşer ve toplu komutta yeniden denenmez;
// kök yokken düşmüş kayıt denenmemiş sayılır, açılır.
export async function mevcutAc(
  db: Db, kullanici: Kullanici, g: { topluIs: string; beklenen: { firma: number; siparis: number; proje: number } | null },
): Promise<MevcutAcCevabi> {
  if (kayitKaynagi === null) throw cakisma(KAYIT_ILETILERI.kaynakSaglayiciYok);
  await kokIste(db);
  const liste = await topluAcilacaklar(db);
  if (g.beklenen !== null) {
    const simdi = say(liste);
    if (simdi.firma !== g.beklenen.firma || simdi.siparis !== g.beklenen.siparis || simdi.proje !== g.beklenen.proje) {
      throw cakisma(KAYIT_ILETILERI.beklenenFarkli, { simdi });
    }
  }
  let acilan = 0;
  let acilamayan = 0;
  for (const z of liste.slice(0, TOPLU_GRUP)) {
    const sonuc = await kayitKlasoruAc(db, kullanici.id, z, g.topluIs);
    if (sonuc.tamam) acilan += 1; else acilamayan += 1;
  }
  return { acilan, acilamayan, kalan: Math.max(0, liste.length - TOPLU_GRUP) };
}

// Risk K4 d: toplu işin klasörleri tek komutla arşive kalkar; altında dosya olan klasör atlanır (kullanıcının yüklediği dosya
// gözden kaybolmasın). `geriAl` false: arşivden geri döner.
export async function topluArsiv(db: Db, kullanici: Kullanici, topluIs: string, arsiv: boolean): Promise<TopluGeriAlCevabi> {
  const klasorler = await s.topluIsKlasorleri(db, topluIs);
  if (klasorler.length === 0) throw bulunamadi(KAYIT_ILETILERI.topluIsYok);
  const secilen = arsiv ? klasorler.filter((k) => !k.dolu) : klasorler;
  const yazilan = await s.klasorArsivYaz(db, secilen.map((k) => k.id), arsiv, kullanici.id);
  return { arsivlenen: yazilan.length, atlanan: klasorler.length - secilen.length };
}

// Kayıt ekranındaki "Klasör" bağlantısı: klasör kişiye görünmüyorsa 404 (ADR 0030, 5); bağlantı sunucunun cevabına dayanır.
// 4026 a: kaydın "Fiyatlı formlar" klasörü (yoksa açılır). Kişi kayıt klasörünü görmüyorsa ya da alt klasöre ekleyemiyorsa null:
// istemci yüklemeyi hiç başlatmaz (dosya baytı yetkisiz gönderilmez), alt klasörün varlığı fiyat görmeyene sızmaz.
export async function fiyatliFormlarKlasoruBul(db: Db, kullanici: Kullanici, tur: KayitTuru, id: number): Promise<KaynakKlasoruCevabi> {
  const k = await s.kaynakKlasoru(db, tur, id);
  if (k === null || !(await gorunumKur(db, kullanici)).gorunur(k.id)) return { klasorId: null };
  const altId = await fiyatliFormlarKlasoru(db, kullanici.id, k.id);
  const g = await gorunumKur(db, kullanici);
  return { klasorId: g.gorunur(altId) && duzeySirasi(g.duzey(altId)) >= duzeySirasi('ekler') ? altId : null };
}

export async function kaynakKlasoruBul(db: Db, kullanici: Kullanici, tur: KayitTuru, id: number): Promise<KaynakKlasoruCevabi> {
  const k = await s.kaynakKlasoru(db, tur, id);
  if (k === null) return { klasorId: null };
  return { klasorId: (await gorunumKur(db, kullanici)).gorunur(k.id) ? k.id : null };
}

// Form şablonları (4102-5 b, ADR 0030 eki) ----------------------------------------------------------------------------------------
// Formlar modülü yayınladığı PDF'i bölümün klasörüne ekler; yetki Formlar'ın ucunda denetlenmiştir (sistem yazması). Kök ve bölüm
// klasörü ilk yüklemede açılır. Kök göçle açılmaz (olusturan kişi yok); üst düzeyde aynı adlı kişi klasörü varsa durur, birleştirmez.

export interface FormBolumu { bolumId: number; ad: string }

async function formKoku(db: Db, kisiId: number): Promise<number> {
  const var_ = await s.kaynakKlasoru(db, FORM_SABLONLARI_KAYNAGI, null);
  if (var_ !== null) return var_.id;
  // Kökün kilitlenecek üstü yok: eşzamanlı ikinci açılış tekil dizine takılır, yeniden okunur.
  const sonuc = await kayitNoktasi(db, async () => {
    const id = await s.klasorEkle(db, {
      ustId: null, ad: FORM_SABLONLARI_ADI, adAnahtari: adAnahtari(FORM_SABLONLARI_ADI), ozelYetki: true, kisiId, kaynakTur: FORM_SABLONLARI_KAYNAGI,
    });
    const roller = await rollerVeBayraklari(db);
    await s.yetkiSatirlariniYaz(db, id, roller.flatMap((r) => {
      const d = FORM_SABLONLARI_DUZEYLERI[r.kod];
      return d === undefined || r.yonetici ? [] : [{ rolId: r.id, duzey: d }];
    }));
    return id;
  });
  if (sonuc.tamam) return sonuc.deger;
  const yeniden = await s.kaynakKlasoru(db, FORM_SABLONLARI_KAYNAGI, null);
  if (yeniden !== null) return yeniden.id;
  if ((await s.kokAdiDolu(db, adAnahtari(FORM_SABLONLARI_ADI))) !== null) throw cakisma(KAYIT_ILETILERI.formKokAdiDolu);
  throw sonuc.hata;
}

// Bölümün klasörü (yoksa kök ve bölüm açılır). Bölüm klasörü özel düzeysiz açılır, kökten miras alır.
export async function formBolumuKlasoru(db: Db, kisiId: number, b: FormBolumu): Promise<number> {
  const var_ = await s.kaynakKlasoru(db, FORM_BOLUMU_KAYNAGI, b.bolumId);
  if (var_ !== null) return var_.id;
  const kokId = await formKoku(db, kisiId);
  await s.klasorKilitle(db, kokId);
  const yeniden = await s.kaynakKlasoru(db, FORM_BOLUMU_KAYNAGI, b.bolumId);
  if (yeniden !== null) return yeniden.id;
  const ad = formBolumuKlasorAdi({ id: b.bolumId, ad: b.ad });
  return kisitKorumali(KLASOR_KISITLARI, () => s.klasorEkle(db, {
    ustId: kokId, ad, adAnahtari: adAnahtari(ad), ozelYetki: false, kisiId, kaynakTur: FORM_BOLUMU_KAYNAGI, kaynakId: b.bolumId,
  }));
}

// Bölüm adı değişince klasör adı izler; klasörü olmayan bölüm için bir şey yapmaz. Aynı yerde aynı adlı klasör varsa ara noktaya
// dönülür ve sonuç bildirilir: bölümün kendi kaydı durmaz.
export async function formBolumuAdiniEsitle(db: Db, b: FormBolumu): Promise<KlasorSonucu> {
  const k = await s.kaynakKlasoru(db, FORM_BOLUMU_KAYNAGI, b.bolumId);
  if (k === null) return { tamam: false, neden: KAYIT_ILETILERI.formKlasoruYok };
  const ad = formBolumuKlasorAdi({ id: b.bolumId, ad: b.ad });
  const sonuc = await kayitNoktasi(db, () => kisitKorumali(KLASOR_KISITLARI, () => s.sistemAdiYaz(db, k.id, ad, adAnahtari(ad))));
  return sonuc.tamam ? { tamam: true, klasorId: k.id } : { tamam: false, neden: sonuc.hata.message };
}

// PDF bölümün klasörüne eklenir; aynı adlı dosya varsa yeni sürüm olur. İçerik çağıran kişinin yüklediği içeriktir (dosya modülü
// denetler). Klasör düzeyine takılmaz; görmek yine düzeye bağlıdır.
export async function formBolumuneDosyaEkle(
  db: Db, kullanici: Kullanici, b: FormBolumu, dosya: { ad: string; ozet: string }, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<{ klasorId: number; dosyaId: number; surumSirasi: number }> {
  const klasorId = await formBolumuKlasoru(db, kullanici.id, b);
  return { klasorId, ...(await sistemYukle(db, kullanici, klasorId, dosya, denetimEki)) };
}

// Satın alma belgeleri (4517 a, ADR 0030 eki) -----------------------------------------------------------------------------------
// Satın alma modülü ürettiği PDF'i ve teklife eklenen proformayı talebin klasörüne yazdırır; yetki satın almanın ucunda denetlenmiştir
// (sistem yazması, klasör düzeyine takılmaz). Kök ve talep klasörü ilk yazmada açılır. Yazma satın alma kaydının transaction'ında ara
// noktayla koşar (Risk 2): kural reddinde noktaya dönülür, satın alma kaydı sürer ve dosya "Açılamayan klasörler"e düşer.

export interface SatinAlmaTalebi { id: string; no: string }
export interface SatinAlmaDosyasi { ad: string; ozet: string }
interface SatinAlmaZinciri { tur: typeof SATIN_ALMA_TALEBI_KAYNAGI; talep: SatinAlmaTalebi; dosyalar: SatinAlmaDosyasi[] }

async function satinAlmaKoku(db: Db, kisiId: number): Promise<number> {
  const var_ = await s.kaynakKlasoru(db, SATIN_ALMA_KOK_KAYNAGI, null);
  if (var_ !== null) return var_.id;
  if ((await s.baskaKokAdiDolu(db, adAnahtari(SATIN_ALMA_ADI), SATIN_ALMA_KOK_KAYNAGI)) !== null) throw cakisma(KAYIT_ILETILERI.satinAlmaKokAdiDolu);
  // Kökün kilitlenecek üstü yok: eşzamanlı ikinci açılış tekil dizine takılır, yeniden okunur.
  const sonuc = await kayitNoktasi(db, async () => {
    const id = await s.klasorEkle(db, {
      ustId: null, ad: SATIN_ALMA_ADI, adAnahtari: adAnahtari(SATIN_ALMA_ADI), ozelYetki: true, kisiId, kaynakTur: SATIN_ALMA_KOK_KAYNAGI,
    });
    const roller = await rollerVeBayraklari(db);
    await s.yetkiSatirlariniYaz(db, id, roller.flatMap((r) => {
      const d = SATIN_ALMA_DUZEYLERI[r.kod];
      return d === undefined || r.yonetici ? [] : [{ rolId: r.id, duzey: d }];
    }));
    return id;
  });
  if (sonuc.tamam) return sonuc.deger;
  const yeniden = await s.kaynakKlasoru(db, SATIN_ALMA_KOK_KAYNAGI, null);
  if (yeniden !== null) return yeniden.id;
  throw sonuc.hata;
}

export async function satinAlmaTalebiKlasoru(db: Db, kisiId: number, t: SatinAlmaTalebi): Promise<number> {
  const var_ = await s.anahtarliKaynakKlasoru(db, SATIN_ALMA_TALEBI_KAYNAGI, t.id);
  if (var_ !== null) return var_.id;
  const kokId = await satinAlmaKoku(db, kisiId);
  await s.klasorKilitle(db, kokId);
  const yeniden = await s.anahtarliKaynakKlasoru(db, SATIN_ALMA_TALEBI_KAYNAGI, t.id);
  if (yeniden !== null) return yeniden.id;
  const ad = satinAlmaTalebiKlasorAdi(t);
  return kisitKorumali(KLASOR_KISITLARI, () => s.klasorEkle(db, {
    ustId: kokId, ad, adAnahtari: adAnahtari(ad), ozelYetki: false, kisiId, kaynakTur: SATIN_ALMA_TALEBI_KAYNAGI, kaynakAnahtar: t.id,
  }));
}

// Aynı adlı dosyanın son sürümü aynı içerikse yeni sürüm açılmaz (aynı form ikinci kez indirildi).
async function satinAlmaDosyasiYaz(
  db: Db, kullanici: Kullanici, klasorId: number, d: SatinAlmaDosyasi, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<void> {
  const ad = sistemDosyaAdi(d.ad, 'Belge');
  await s.klasorKilitle(db, klasorId);
  const var_ = await s.etkinDosyaKilitle(db, klasorId, adAnahtari(ad));
  if (var_ !== null && (await s.sonSurumOzeti(db, var_.id))?.ozet === d.ozet) return;
  await sistemYukle(db, kullanici, klasorId, { ad, ozet: d.ozet }, denetimEki);
}

async function satinAlmaDosyalariniYaz(
  db: Db, kullanici: Kullanici, t: SatinAlmaTalebi, dosyalar: readonly SatinAlmaDosyasi[], denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<KlasorSonucu> {
  const sonuc = await kayitNoktasi(db, async () => {
    const klasorId = await satinAlmaTalebiKlasoru(db, kullanici.id, t);
    for (const d of dosyalar) await satinAlmaDosyasiYaz(db, kullanici, klasorId, d, denetimEki);
    return klasorId;
  });
  if (sonuc.tamam) {
    await s.acilamayanSil(db, SATIN_ALMA_TALEBI_KAYNAGI, t.id);
    return { tamam: true, klasorId: sonuc.deger };
  }
  const zincir: SatinAlmaZinciri = { tur: SATIN_ALMA_TALEBI_KAYNAGI, talep: t, dosyalar: [...dosyalar] };
  await s.acilamayanYaz(db, { tur: SATIN_ALMA_TALEBI_KAYNAGI, id: t.id, neden: sonuc.hata.message, zincir, kisiId: kullanici.id });
  return { tamam: false, neden: sonuc.hata.message };
}

// Talebin bekleyen (açılamamış) dosyaları da bu yazmayla yeniden denenir: başarılı olursa satır kalkar.
export async function satinAlmaTalebineDosyaEkle(
  db: Db, kullanici: Kullanici, t: SatinAlmaTalebi, dosya: SatinAlmaDosyasi, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<KlasorSonucu> {
  const bekleyen = await s.acilamayanOku(db, SATIN_ALMA_TALEBI_KAYNAGI, t.id);
  const onceki = bekleyen === null ? [] : (bekleyen.zincir as SatinAlmaZinciri).dosyalar.filter((d) => d.ad !== dosya.ad || d.ozet !== dosya.ozet);
  return satinAlmaDosyalariniYaz(db, kullanici, t, [...onceki, dosya], denetimEki);
}

// 4517 Risk 2: satın alma belgeyi üretemeden ya da içeriği yazamadan düştüyse klasöre yazma hiç başlamamıştır; iz yine açılamayan
// listesine düşer (bekleyen dosyalar korunur), yönetici yeniden dener, kişi belgeyi yeniden indirir ya da gönderir.
export async function satinAlmaKaydiYazilamadi(db: Db, kisiId: number, t: SatinAlmaTalebi, neden: string): Promise<void> {
  const bekleyen = await s.acilamayanOku(db, SATIN_ALMA_TALEBI_KAYNAGI, t.id);
  const onceki = bekleyen === null ? null : (bekleyen.zincir as SatinAlmaZinciri);
  const zincir: SatinAlmaZinciri = { tur: SATIN_ALMA_TALEBI_KAYNAGI, talep: t.no === '' && onceki !== null ? onceki.talep : t, dosyalar: onceki?.dosyalar ?? [] };
  await s.acilamayanYaz(db, { tur: SATIN_ALMA_TALEBI_KAYNAGI, id: t.id, neden, zincir, kisiId: bekleyen?.kisiId ?? kisiId });
}

// 4517: talebin klasöründe bu adlı etkin dosyanın son sürümü verilen özetlerden biri mi (aynı belge yeniden üretildi). Okumadır.
export async function satinAlmaDosyasiGuncelMi(db: Db, talepId: string, ad: string, ozetler: readonly string[]): Promise<boolean> {
  if (ozetler.length === 0) return false;
  const k = await s.anahtarliKaynakKlasoru(db, SATIN_ALMA_TALEBI_KAYNAGI, talepId);
  if (k === null) return false;
  const d = await s.etkinDosya(db, k.id, adAnahtari(sistemDosyaAdi(ad, 'Belge')));
  const son = d === null ? null : await s.sonSurumOzeti(db, d.id);
  return son !== null && ozetler.includes(son.ozet);
}

// Talep iptal edilince klasör arşive kalkar (geri açılınca döner); klasörü olmayan talep için bir şey yapmaz.
export async function satinAlmaTalebiArsivle(db: Db, kisiId: number, talepId: string, arsiv: boolean): Promise<void> {
  const k = await s.anahtarliKaynakKlasoru(db, SATIN_ALMA_TALEBI_KAYNAGI, talepId);
  if (k !== null && k.arsiv !== arsiv) await s.klasorArsivYaz(db, [k.id], arsiv, kisiId);
}

// GKK formları (4589 b, ADR 0030 eki) --------------------------------------------------------------------------------------------
// Kalite modülü GKK kaydedilince (ve hatalının kararı verilince) dolu formu "Giriş kontrolü (GKK) > yyyy-aa" klasörüne yazdırır; yetki
// kalitenin ucunda denetlenmiştir (sistem yazması). Ay GKK'nın ilk kayıt tarihidir (tesis saati): karar ertesi aya düşse de ikinci
// sürüm aynı klasördedir. Yazma ara noktayla koşar; hata GKK'yı durdurmaz, mal kabul satırı kimliğiyle açılamayan listesine düşer.

export interface GkkBelgesi { girisId: number; gkkNo: string; yil: number; ay: number }
interface GkkZinciri { tur: typeof GKK_ACILAMAYAN; gkk: GkkBelgesi }
export type GkkUretici = (db: Db, kullanici: Kullanici, girisId: number, denetimEki: (satirlar: readonly DenetimSecimi[]) => void) => Promise<void>;
let gkkUretici: GkkUretici | null = null;
export function gkkUreticiKaydet(u: GkkUretici | null): void { gkkUretici = u; }

async function gkkKoku(db: Db, kisiId: number): Promise<number> {
  const var_ = await s.kaynakKlasoru(db, GKK_KOK_KAYNAGI, null);
  if (var_ !== null) return var_.id;
  if ((await s.kokAdiDolu(db, adAnahtari(GKK_KOK_ADI))) !== null) throw cakisma(KAYIT_ILETILERI.gkkKokAdiDolu);
  const sonuc = await kayitNoktasi(db, async () => {
    const id = await s.klasorEkle(db, { ustId: null, ad: GKK_KOK_ADI, adAnahtari: adAnahtari(GKK_KOK_ADI), ozelYetki: true, kisiId, kaynakTur: GKK_KOK_KAYNAGI });
    const roller = await rollerVeBayraklari(db);
    await s.yetkiSatirlariniYaz(db, id, roller.flatMap((r) => {
      const d = GKK_DUZEYLERI[r.kod];
      return d === undefined || r.yonetici ? [] : [{ rolId: r.id, duzey: d }];
    }));
    return id;
  });
  if (sonuc.tamam) return sonuc.deger;
  const yeniden = await s.kaynakKlasoru(db, GKK_KOK_KAYNAGI, null);
  if (yeniden !== null) return yeniden.id;
  throw sonuc.hata;
}

async function gkkAyKlasoru(db: Db, kisiId: number, yil: number, ay: number): Promise<number> {
  const anahtar = gkkAyAnahtari(yil, ay);
  const var_ = await s.kaynakKlasoru(db, GKK_AY_KAYNAGI, anahtar);
  if (var_ !== null) return var_.id;
  const kokId = await gkkKoku(db, kisiId);
  return (await klasorGarantile(db, kisiId, null, { kaynakTur: GKK_AY_KAYNAGI, kaynakId: anahtar, ustId: kokId, ad: gkkAyKlasorAdi(yil, ay) })).id;
}

// Aynı adlı dosyanın son sürümü aynı içerikse yeni sürüm açılmaz (aynı GKK yeniden denendi).
export async function gkkDosyaEkle(
  db: Db, kullanici: Kullanici, g: GkkBelgesi, dosya: { ad: string; ozet: string }, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<KlasorSonucu> {
  const sonuc = await kayitNoktasi(db, async () => {
    const klasorId = await gkkAyKlasoru(db, kullanici.id, g.yil, g.ay);
    const ad = sistemDosyaAdi(dosya.ad, 'GKK');
    await s.klasorKilitle(db, klasorId);
    const var_ = await s.etkinDosyaKilitle(db, klasorId, adAnahtari(ad));
    if (var_ === null || (await s.sonSurumOzeti(db, var_.id))?.ozet !== dosya.ozet) await sistemYukle(db, kullanici, klasorId, { ad, ozet: dosya.ozet }, denetimEki);
    return klasorId;
  });
  if (sonuc.tamam) {
    await s.acilamayanSil(db, GKK_ACILAMAYAN, g.girisId);
    return { tamam: true, klasorId: sonuc.deger };
  }
  await gkkKaydiYazilamadi(db, kullanici.id, g, sonuc.hata.message);
  return { tamam: false, neden: sonuc.hata.message };
}

export async function gkkKaydiYazilamadi(db: Db, kisiId: number, g: GkkBelgesi, neden: string): Promise<void> {
  const zincir: GkkZinciri = { tur: GKK_ACILAMAYAN, gkk: g };
  await s.acilamayanYaz(db, { tur: GKK_ACILAMAYAN, id: g.girisId, neden, zincir, kisiId });
}

// Toplantılar (4146; 4129-5, KARAR 4129 md1 a, ADR 0030 eki) -----------------------------------------------------------------------
// Toplantılar modülü kapanan toplantının işaretli çizim kopyasını toplantının klasörüne ekler; yetki toplantılar ucunda denetlenmiştir
// (sistem yazması). Ana kaydın klasörü varsa onun "Toplantılar" alt klasörü, yoksa üst düzeydeki "Toplantılar" > <yıl> kullanılır;
// ana kaydın klasörü toplantı adına açılmaz (zincir ve adlar kaynak modüldedir). Ara klasörler ve toplantı klasörü miras alır.

export interface ToplantiKlasoru {
  toplantiId: number;
  tarih: string;
  baslik: string;
  kayit: { tur: KayitTuru; id: number } | null;
}

async function toplantiKoku(db: Db, kisiId: number): Promise<number> {
  const var_ = await s.kaynakKlasoru(db, TOPLANTILAR_KAYNAGI, null);
  if (var_ !== null) return var_.id;
  // Kökün kilitlenecek üstü yok: eşzamanlı ikinci açılış tekil dizine takılır, yeniden okunur (form şablonları kökü gibi).
  const sonuc = await kayitNoktasi(db, async () => {
    const id = await s.klasorEkle(db, {
      ustId: null, ad: TOPLANTILAR_ADI, adAnahtari: adAnahtari(TOPLANTILAR_ADI), ozelYetki: true, kisiId, kaynakTur: TOPLANTILAR_KAYNAGI,
    });
    const roller = await rollerVeBayraklari(db);
    await s.yetkiSatirlariniYaz(db, id, roller.flatMap((r) => {
      const d = TOPLANTILAR_DUZEYLERI[r.kod];
      return d === undefined || r.yonetici ? [] : [{ rolId: r.id, duzey: d }];
    }));
    return id;
  });
  if (sonuc.tamam) return sonuc.deger;
  const yeniden = await s.kaynakKlasoru(db, TOPLANTILAR_KAYNAGI, null);
  if (yeniden !== null) return yeniden.id;
  if ((await s.kokAdiDolu(db, adAnahtari(TOPLANTILAR_ADI))) !== null) throw cakisma(KAYIT_ILETILERI.toplantiKokAdiDolu);
  throw sonuc.hata;
}

// Toplantı klasörünün üstü: kayıt klasörünün "Toplantılar"ı (kaynak kimliği kayıt klasörüdür) ya da kökteki yıl klasörü.
async function toplantiUstu(db: Db, kisiId: number, t: ToplantiKlasoru, yil: number): Promise<number> {
  const kayitKlasoru = t.kayit === null ? null : await s.kaynakKlasoru(db, t.kayit.tur, t.kayit.id);
  if (kayitKlasoru !== null) {
    return (await klasorGarantile(db, kisiId, null, { kaynakTur: TOPLANTILAR_KAYNAGI, kaynakId: kayitKlasoru.id, ustId: kayitKlasoru.id, ad: TOPLANTILAR_ADI })).id;
  }
  const kokId = await toplantiKoku(db, kisiId);
  return (await klasorGarantile(db, kisiId, null, { kaynakTur: TOPLANTI_YILI_KAYNAGI, kaynakId: yil, ustId: kokId, ad: String(yil) })).id;
}

// Toplantının klasörü (yoksa üstleriyle açılır). Aynı yerde aynı adlı klasör varsa (aynı gün aynı başlık) ad toplantı numarasını taşır.
export async function toplantiKlasoru(db: Db, kisiId: number, t: ToplantiKlasoru): Promise<number> {
  const var_ = await s.kaynakKlasoru(db, TOPLANTI_KAYNAGI, t.toplantiId);
  if (var_ !== null) return var_.id;
  const yil = toplantiYili(t.tarih);
  if (yil === null) throw dogrulama(KAYIT_ILETILERI.toplantiTarihi, 'tarih');
  const ustId = await toplantiUstu(db, kisiId, t, yil);
  const ac = (ad: string) => klasorGarantile(db, kisiId, null, { kaynakTur: TOPLANTI_KAYNAGI, kaynakId: t.toplantiId, ustId, ad });
  const ilk = await kayitNoktasi(db, () => ac(toplantiKlasorAdi(t)));
  return ilk.tamam ? ilk.deger.id : (await ac(toplantiKlasorAdi(t, true))).id;
}

// Başlık ya da tarih değişince klasör adı izler; klasörü olmayan toplantı için bir şey yapmaz. Çakışmada numaralı ad denenir; o da
// olmazsa ara noktaya dönülür ve sonuç bildirilir: toplantının kendi kaydı durmaz. Klasör taşınmaz (yıl ya da ana kayıt değişse de).
export async function toplantiKlasoruAdiniEsitle(db: Db, t: ToplantiKlasoru): Promise<KlasorSonucu> {
  const k = await s.kaynakKlasoru(db, TOPLANTI_KAYNAGI, t.toplantiId);
  if (k === null) return { tamam: false, neden: KAYIT_ILETILERI.toplantiKlasoruYok };
  const yaz = (ad: string) => kayitNoktasi(db, () => kisitKorumali(KLASOR_KISITLARI, () => s.sistemAdiYaz(db, k.id, ad, adAnahtari(ad))));
  if (k.ad === toplantiKlasorAdi(t) || k.ad === toplantiKlasorAdi(t, true)) return { tamam: true, klasorId: k.id };
  const ilk = await yaz(toplantiKlasorAdi(t));
  if (ilk.tamam) return { tamam: true, klasorId: k.id };
  const ikinci = await yaz(toplantiKlasorAdi(t, true));
  return ikinci.tamam ? { tamam: true, klasorId: k.id } : { tamam: false, neden: ikinci.hata.message };
}

// Dosya toplantının klasörüne eklenir; aynı adlı dosya varsa yeni sürüm olur. İçerik çağıran kişinin yüklediği içeriktir (dosya
// modülü denetler). Klasör düzeyine takılmaz; görmek yine düzeye bağlıdır.
export async function toplantiKlasorunaDosyaEkle(
  db: Db, kullanici: Kullanici, t: ToplantiKlasoru, dosya: { ad: string; ozet: string }, denetimEki: (satirlar: readonly DenetimSecimi[]) => void,
): Promise<{ klasorId: number; dosyaId: number; surumSirasi: number }> {
  const klasorId = await toplantiKlasoru(db, kullanici.id, t);
  return { klasorId, ...(await sistemYukle(db, kullanici, klasorId, dosya, denetimEki)) };
}
