import { isBekliyor, type IsBekliyor } from '#cekirdek/zamanlayici.ts';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { UygulamaHatasi, bulunamadi, cakisma } from '#cekirdek/hata.ts';
import { tesisGunBasi, tesisGunu } from '#paylasilan/tesis-zamani.ts';
import type { EntegrasyonKomutCevabi } from '#paylasilan/sozlesme/entegrasyon.ts';
import {
  LOGO_OTOMATIK_ALMA_TURLERI, type LogoAynaAlCevabi, type LogoAynaKalemi, type LogoAynaKumesi, type LogoAynaListesiCevabi, type LogoOtomatikAlmaCevabi, type LogoOtomatikAlmaTuru,
} from '#paylasilan/sozlesme/logo.ts';
import type { LogoBagAdaylariCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { ayarSonlari, sistemAyariOku } from '../../ayarlar/disari.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { kisiAdlari } from '../../kisiler/disari.ts';
import { firmaLogoKodlari, logoCarisiOlanFirmalar } from '../../musteri-tedarikci/disari.ts';
import { kartlar } from '../logodan-alma.ts';

// Firma eksiği iletisi (satış ve satın alma kuralları, eski kayıtlardaki metin dahil) bu parçayı taşır.
import type { KopruIstemcisi } from '../kopru.ts';
import type { TxAcan } from '../servis.ts';
import { BEKLEME_NEDENLERI } from '../servis.ts';
import {
  CORE_A_AL_ILETILERI, DEGISEN_ILK_GERI_MS, LOGODA_YOK_ILETISI, OTOMATIK_ALMA_DENETIM_YOLU, OTOMATIK_ALMA_KAYNAGI, OKUMA_ILK_TARIHI, degisenAfter, degisenImleci, OTOMATIK_ALMA_AYARI, elleTurReddi, firmaYokMu, gecmisFisMi, gecmisKayitMi, okumaBaslangici, olasiEslesmeReddi, otomatikAlmaDurumu,
  denemeSinirlari, SIPARISE_EKLE_ILETILERI, turSirasiGeldi, yenidenDenenirMi, aynaAciklamasi, aynaAramaKalibi, DURDURMAYAN_KALEM_EKSIKLERI, baslikIptali,
  CIFT_SAYIM_ILETILERI, hataNedeni,
} from './kurallar.ts';
import type { LogoSatirDurumu } from './kurallar.ts';
import { icerigiYenile, logodaKalkti, silinenleriIsle, terminleriDoldur } from './esit-kalma.ts';
import type { FarkBelgesi } from './fark-kurallari.ts';
import { SATIN_ALMA_SIPARISI_TURU } from './satin-alma-siparisi.ts';
import { SATIN_ALMA_TALEBI_TURU } from './satin-alma-talebi.ts';
import { SATIS_SIPARISI_TURU } from './satis-siparisi.ts';
import { SATIS_TEKLIFI_TURU } from './satis-teklifi.ts';
import * as s from './sorgular.ts';
import type { AynaKaydi, LogoBasligi } from './sorgular.ts';

export type { AynaKaydi, LogoBasligi } from './sorgular.ts';
export { LogoOkumaHatasi } from './kurallar.ts';

// Türün değerlendirmesi: alınır ya da (eşleşme bekliyor) "salt" / (çift sayım şüphesi) "bekliyor" ve nedenleri.
// eksiksiz: liste son sayfasına kadar okundu (sayfa sınırına takılmadı); tam okumada Logo'da silinen fişi ayırmak için.
export interface YeniOkunan { yer: { firma: number; donem: number } | null; basliklar: LogoBasligi[]; eksiksiz?: boolean }
// Değişenler sayfası: başlıklar türün biçiminde; imleç son satırın (değişme UTC, kayıt no) çifti, sayfa doluysa devam edilir.
export interface DegisenOkunan { basliklar: LogoBasligi[]; imlec: { degisme: string; ref: number } | null; devam: boolean }
export interface AynaIcerigi { satirlar: LogoAynaKalemi[]; ek?: Record<string, unknown>; logoDurumu?: number | null }
// 4431 D2: "bagli" değerlendirme bağı yazmıştır (devir); ayna satırı CORE kaydına bağlı olur.
// 4763: alınırken eksikSatir siparişe girmeyen Logo satırlarıdır (nedenleriyle); alınmayan belge "numaraAyrilir" ise CORE numarasıyla bekler.
export type AynaDegerlendirmesi = { alinir: true; eksikSatir?: number; nedenler?: string[] }
  | { alinir: false; durum: 'salt' | 'bekliyor' | 'iptal'; nedenler: string[]; numaraAyrilir?: boolean }
  | { alinir: false; durum: 'bagli'; bag: { coreId: number; coreNo: string } };

export interface SatirTamamlama { siparisId: number; siparisNo: string; eklenen: number; eksikSatir: number; nedenler: string[] }

// SENKRON tür kaydı (S0). Okuma (Logo'ya GET) ve modül işi (değerlendir, aç, bağlı mı) türündür; imleç, geri pencere, günlük tam okuma,
// yeniden değerlendirme ve "aç + ayna alındı" tek transaction'ı ortak sürücüdedir. Değişen okuma ve güncelleme S5'te eklenir.
export interface OtomatikAlmaTurKaydi {
  tur: LogoOtomatikAlmaTuru;
  // since'tan büyük Logo kayıt no'lu, from günü ve sonrası tarihli başlıklar (bütün sayfalar), kayıt no sıralı; yer liste zarfının firma ve
  // dönemidir (boş sayfada da gelir; 4428), aynadaki gibi (dönemsiz türde sabit dönem).
  yeniOku: (kopru: KopruIstemcisi, a: { since: number; from: string }) => Promise<YeniOkunan>;
  // Kalemler; ek türe özgü içerik alanlarıdır (aynanın ek'ine eklenir), logoDurumu içerikte okunan Logo durumu (öneri gibi).
  icerikOku: (kopru: KopruIstemcisi, b: LogoBasligi) => Promise<AynaIcerigi>;
  // Yeniden değerlendirmeden önce içerik Logo'dan yeniden okunsun mu (ör. Logo'da öneri durumundaki sipariş); okunamayan satır her zaman okunur.
  yenidenOkunur?: (a: AynaKaydi) => boolean;
  // 4667: aynadaki içerik eski yardımcının okumasıyla eksik (ör. talepte satır türü yok); turda ve geçmiş içerik okumasında Logo'dan yeniden okunur.
  icerikEski?: (a: AynaKaydi) => boolean;
  // CORE'un Logo'ya gönderdiği ya da elle bağlanan fiş geri gelmez (SENKRON kesin cevaplar 2): aynı firma ve dönemde bağlıysa CORE kaydı
  // döner, fiş aynada "bagli" satırı olur (4428).
  coreBagi: (db: Db, b: LogoBasligi) => Promise<{ coreId: number; coreNo: string } | null>;
  degerlendir: (db: Db, k: AynaKaydi) => Promise<AynaDegerlendirmesi>;
  // Modül kaydını hep taslak açar (4422 Madde 1 b); ayna satırıyla aynı transaction'da çağrılır.
  ac: (db: Db, k: AynaKaydi, kisiId: number) => Promise<{ coreId: number; coreNo: string }>;
  // 4763: eksikli belgeye CORE numarası ayırır. Bu türde bekleyen belge 30 günden sonra da (günde bir) denenir.
  numaraAyir?: (db: Db) => Promise<string>;
  // 4763: açılmış belgenin eksik satırlarını yeniden değerlendirir ve uygun olanı ekler. Kişi numarasıyla (senkron) yalnız taslağa, kullanıcıyla
  // (ucu onay yetkisini denetler) onaylıya da.
  satirTamamla?: (db: Db, k: AynaKaydi & { coreId: number }, kisi: number | Kullanici) => Promise<SatirTamamlama>;
  // 4763 S5: sipariş olmuş belgenin Logo'daki değişikliğe eşlenmesi (esit-kalma.ts). farkBelgesi içerikten karşılaştırılan alanları çıkarır,
  // siparisSatirlari siparişte olan Logo satırlarıdır; terminDoldur CORE'da boş termini yazar ve dolanları döner; iptalEt bağsız siparişi iptal
  // eder, edemezse engelini döner. İkisi senkronu açan kişi adınadır.
  farkBelgesi?: (ek: Record<string, unknown>) => FarkBelgesi | null;
  siparisSatirlari?: (db: Db, siparisId: number) => Promise<ReadonlySet<number>>;
  terminDoldur?: (db: Db, k: AynaKaydi & { coreId: number }, terminler: ReadonlyMap<number, string>, kisiId: number) => Promise<ReadonlySet<number>>;
  iptalEt?: (db: Db, k: AynaKaydi & { coreId: number }, kisiId: number, neden: string) => Promise<{ engel: string | null }>;
  // 4763 S5: çift sayım şüphesinde kişinin kararı: aynı firmanın Logo kaydı olmayan siparişleri ve birine bağlama. Yoksa tür bu kararı vermez.
  bagAdaylari?: (db: Db, firmaId: number) => Promise<{ siparisId: number; no: string; tarih: string; aciklama: string | null }[]>;
  varOlanaBagla?: (db: Db, kullanici: Kullanici, k: AynaKaydi, siparisId: number, firmaId: number, simdi: Date) => Promise<{ siparisNo: string }>;
  // Logo yardımcısında okuma ucu yoksa tur koşmaz, şerit "yardımcı güncel değil" der.
  yardimcidaYok?: () => boolean;
  // 4515: anahtardan önceki tarihli fiş aynaya başlıkla girer ve "CORE'a al" ile alınır. Yoksa bu fişler okunmaz (bugünkü gibi).
  gecmisAlinir?: boolean;
  // R1: geçmiş fişte aynı firmanın açık CORE kaydında aynı kart ve miktar varsa o kaydın numarası (olası eşleşme); içerik okunmuş olmalı.
  olasiEslesme?: (db: Db, k: AynaKaydi) => Promise<string | null>;
  // 4515 madde 4: Logo'da sonradan değişen fişlerin başlıkları (değişenler ucu). Yoksa değişen fiş yalnız 30 dk'lık yeniden değerlendirmeyle görülür.
  degisenleriOku?: (kopru: KopruIstemcisi, a: { after: string; since: number; from: string }) => Promise<DegisenOkunan>;
  // 4635: Logo durumu satır satır izlenen türde içeriğin ek'inden satır durumları. Yoksa (teklif) yalnız başlık durumu ve iptali izlenir.
  logoSatirDurumlari?: (ek: Record<string, unknown>) => LogoSatirDurumu[] | null;
  // 4540 (1): içeriği yeni okunmuş geçmiş fişte kalemlerin CORE eksiği (yalnız okur; açmaz, bağlamaz). Yoksa kalemler eksiksiz yazılır.
  kalemEksikleri?: (db: Db, k: AynaKaydi) => Promise<LogoAynaKalemi[]>;
}
// Bağlı türler (D2 satış siparişi; 4419 satın alma ve D4 teklif ekler). Testler kendi kaydını koyabilsin diye dizi değişebilir.
const DEGISEN_SAYFA_SINIRI = 50;
export const TUR_KAYITLARI: OtomatikAlmaTurKaydi[] = [SATIS_SIPARISI_TURU, SATIS_TEKLIFI_TURU, SATIN_ALMA_SIPARISI_TURU, SATIN_ALMA_TALEBI_TURU];

const icerikOkunamadi = (n: string): string => `Logo içeriği okunamadı: ${n}`;
const kaydi = (tur: LogoOtomatikAlmaTuru): OtomatikAlmaTurKaydi | undefined => TUR_KAYITLARI.find((k) => k.tur === tur);

export const OTOMATIK_ALMA_KAPALI = 'Logo\'dan otomatik alma kapalı (anahtarı açık ve bağlı tür yok); istek atılmıyor.';

interface Acan { acik: boolean; kisiId: number | null; zaman: string | null }
// Kayıtlar anahtarı son açan kişi adına açılır; başlangıç anahtarın açıldığı andır (öncesindeki fişler otomatik gelmez).
async function anahtarlar(db: Db): Promise<Map<LogoOtomatikAlmaTuru, Acan>> {
  const turler = LOGO_OTOMATIK_ALMA_TURLERI.filter((t) => OTOMATIK_ALMA_AYARI[t] !== null);
  const sonlar = await ayarSonlari(db, turler.map((t) => OTOMATIK_ALMA_AYARI[t]!));
  return new Map(turler.map((t, i) => {
    const son = sonlar[i]!;
    return [t, { acik: son.ayar.deger === true, kisiId: son.guncelleyenKisiId, zaman: son.zaman }];
  }));
}

// Değerlendir ve uygunsa aç: modül kaydı ile ayna "alindi" aynı transaction'dadır (iki satır hiçbir anda birlikte görünmez, SENKRON Test 1).
// Açma düşerse (ör. kayıt no tekil kısıtı) transaction geri alınır, satır "hata" ve nedeniyle kalır.
async function degerlendirVeAc(vt: TxAcan, k: OtomatikAlmaTurKaydi, id: number, kisiId: number, simdi: Date): Promise<void> {
  try {
    await vt.tx(async (db) => {
      const kayit = await s.aynaKaydi(db, id);
      if (kayit === null || kayit.durum === 'alindi' || kayit.durum === 'bagli') return;
      const d = await k.degerlendir(db, kayit);
      if (!d.alinir) {
        if (d.durum === 'bagli') await s.bagliYaz(db, id, d.bag, simdi);
        else await s.durumYaz(db, id, d.durum, d.nedenler, simdi);
        if (d.durum !== 'bagli' && d.numaraAyrilir === true && kayit.ayrilanNo === null && k.numaraAyir !== undefined) {
          await s.numaraAyrildiYaz(db, id, await k.numaraAyir(db));
        }
        return;
      }
      await s.alindiYaz(db, id, await k.ac(db, kayit, kisiId), simdi, { satir: d.eksikSatir ?? 0, nedenler: d.nedenler ?? [] });
      // 4635: alındığı andaki Logo durumu; sonraki değişimler değişenler yolundan gelir.
      await s.logoDurumuYaz(db, id, {
        logoDurumu: kayit.logoDurumu, iptal: baslikIptali(kayit.ek), satirlar: k.logoSatirDurumlari?.(kayit.ek) ?? null, degisme: null, simdi,
      });
    });
  } catch (e) {
    await vt.tx((db) => s.durumYaz(db, id, 'hata', [`CORE'da açılamadı: ${hataNedeni(e)}`], simdi));
  }
}

// 4763: açılmış belgenin eksik satırları yeniden değerlendirilir; Logo'ya istek atmaz (içerik değişince değişenler yolu yeniler). Logo'da
// değişip okunamayan belgede satır eklenmez: eski adet ya da fiyatla girerdi.
async function eksikleriTamamla(vt: TxAcan, k: OtomatikAlmaTurKaydi, id: number, kisiId: number, simdi: Date): Promise<void> {
  if (k.satirTamamla === undefined) return;
  try {
    await vt.tx(async (db) => {
      const kayit = await s.aynaKaydi(db, id);
      if (kayit === null || kayit.durum !== 'alindi' || kayit.eksikSatir === 0 || kayit.coreId === null || kayit.icerikEski) return;
      await s.eksikSatirYaz(db, id, await k.satirTamamla!(db, { ...kayit, coreId: kayit.coreId }, kisiId), simdi);
    });
  } catch (e) {
    await vt.tx(async (db) => {
      const kayit = await s.aynaKaydi(db, id);
      if (kayit !== null && kayit.eksikSatir > 0) await s.eksikSatirYaz(db, id, { eksikSatir: kayit.eksikSatir, nedenler: [`Satır eklenemedi: ${hataNedeni(e)}`] }, simdi);
    });
  }
}

// 4763: eksiği CORE'da giderilmiş olabilecek işaretli belgeler, tur zamanı beklenmeden. Bu yol Logo'ya sormaz: "hata" belgenin içeriği
// okunamamış olabilir, onu tur yeniden okuyup değerlendirir.
export async function isaretlileriDegerlendir(vt: TxAcan, k: OtomatikAlmaTurKaydi, kisiId: number, baslangic: Date, simdi: Date): Promise<void> {
  const ilkGun = tesisGunu(baslangic);
  for (const a of await vt.tx((db) => s.isaretlileriAl(db, k.tur))) {
    if (a.durum === 'alindi') await eksikleriTamamla(vt, k, a.id, kisiId, simdi);
    else if (a.durum !== 'hata' && !gecmisKayitMi(a, ilkGun)) await degerlendirVeAc(vt, k, a.id, kisiId, simdi);
  }
}

// 4763: onaylı siparişe tamamlanan Logo satırını kişi ekler ("Siparişe ekle"); taslakta da çalışır. Komutun transaction'ında koşar.
export async function sipariseEkle(db: Db, tur: LogoOtomatikAlmaTuru, logoKayitNo: number, kullanici: Kullanici, simdi: Date): Promise<SatirTamamlama> {
  const k = kaydi(tur);
  if (k?.satirTamamla === undefined) throw cakisma(SIPARISE_EKLE_ILETILERI.turYok);
  if ((await anahtarlar(db)).get(tur)?.acik !== true) throw cakisma(SIPARISE_EKLE_ILETILERI.kapali);
  const satir = await s.aynaSatiriBul(db, tur, logoKayitNo);
  const kayit = satir === null ? null : await s.aynaKaydi(db, satir.id);
  if (kayit === null) throw bulunamadi(CORE_A_AL_ILETILERI.yok);
  if (kayit.durum !== 'alindi' || kayit.coreId === null) throw cakisma(SIPARISE_EKLE_ILETILERI.acilmadi);
  if (kayit.eksikSatir === 0) throw cakisma(SIPARISE_EKLE_ILETILERI.eksikYok);
  if (kayit.icerikEski) throw cakisma(SIPARISE_EKLE_ILETILERI.icerikEski);
  const r = await k.satirTamamla(db, { ...kayit, coreId: kayit.coreId }, kullanici);
  await s.eksikSatirYaz(db, kayit.id, r, simdi);
  if (r.eklenen === 0 && r.eksikSatir > 0) throw kalanRet(`${SIPARISE_EKLE_ILETILERI.eklenemedi} ${r.nedenler.join(' ')}`.trim(), { nedenler: r.nedenler });
  return r;
}

// Kart alındı, bağlandı ya da eşlendi; firma bağlandı ya da değişti: o koda bakan bekleyen belgeler işaretlenir.
export async function kartHazir(db: Db, logoKodu: string): Promise<void> { await s.kodluBelgeleriIsaretle(db, logoKodu.trim()); }
export async function firmaHazir(db: Db, firmaId: number): Promise<void> {
  const kod = (await firmaLogoKodlari(db, [firmaId])).get(firmaId)?.logoKodu ?? null;
  if (kod !== null) await s.carininBelgeleriniIsaretle(db, kod);
}

// Bir türün turu: yeni başlıkları okur, aynaya yazar ve değerlendirir; sonra alınamayanları (30 dk arayla, 30 gün boyunca) yeniden değerlendirir.
// Okuma hatası türü "durdu"ya düşürür, imleç ilerlemez; sonraki tur aynı yerden okur.
export async function turuCalistir(vt: TxAcan, kopru: KopruIstemcisi, k: OtomatikAlmaTurKaydi, kisiId: number, baslangic: Date, simdi: Date): Promise<void> {
  const imlec = await vt.tx((db) => s.imlecOku(db, k.tur));
  const { since, tam } = okumaBaslangici({ sonRef: imlec?.sonRef ?? 0, sonTamOkuma: imlec?.sonTamOkuma ?? null }, simdi);
  // VARSAYIM: Logo tarihi tesis günüdür; anahtarın açıldığı günden önceki tarihli fiş otomatik gelmez. Geçmişi alınan türde (4515)
  // başlığı okunur ve aynada "CORE'a al" bekler; ötekinde Logo'dan istenmez.
  const ilkGun = tesisGunu(baslangic);
  const from = k.gecmisAlinir === true ? OKUMA_ILK_TARIHI : ilkGun;
  let basliklar: LogoBasligi[];
  let yeniYer: { firma: number; donem: number } | null = null;
  try {
    let okunan = await k.yeniOku(kopru, { since, from });
    // Dönem değişince kayıt numaraları baştan başlar: imleç ve dönem başlangıcı hemen yazılır, yeni dönem baştan okunur (Risk 4428-2).
    const yer = okunan.yer;
    if (yer !== null && (await vt.tx((db) => s.donemYaz(db, k.tur, yer, simdi)))) {
      yeniYer = yer;
      if (since > 0) okunan = await k.yeniOku(kopru, { since: 0, from });
    }
    basliklar = okunan.basliklar;
    // Tam okumada liste eksiksizse Logo'da silinmiş fişin alınmamış satırı aynadan kalkar (4515; alınmış kayda dokunulmaz). Boş liste
    // silmez (Logo'nun boş döndüğü bir arıza bütün aynayı boşaltmasın; Risk 4515 D3b notu 2); silinenler denetim kaydına yazılır.
    if (tam && okunan.eksiksiz === true && okunan.yer !== null && basliklar.length > 0) {
      const refler = basliklar.map((b) => b.logoKayitNo);
      const yer2 = okunan.yer;
      await vt.tx(async (db) => {
        const silinen = await s.logodaOlmayanlariSil(db, k.tur, yer2, from, refler);
        if (silinen.length > 0) await denetimYaz(db, {
          kisiId: null, yontem: 'POST', yol: OTOMATIK_ALMA_DENETIM_YOLU, modul: 'logo', yetki: k.tur.startsWith('satin-alma') ? 'satin-alma.yaz' : 'siparisler.yaz',
          parametre: { tur: k.tur }, govde: { kaynak: OTOMATIK_ALMA_KAYNAGI, islem: 'logoda-yok', neden: LOGODA_YOK_ILETISI, firma: yer2.firma, donem: yer2.donem, silinen },
        });
      });
      await silinenleriIsle(vt, kopru, k, { yer: yer2, from, refler, kisiId, simdi });
    }
  } catch (e) {
    await vt.tx((db) => s.imlecYaz(db, k.tur, { simdi, hata: `Logo okunamadı: ${hataNedeni(e)}` }));
    return;
  }
  let sonRef = imlec?.sonRef ?? 0;
  let firma = imlec?.firma ?? null;
  let donem = imlec?.donem ?? null;
  if (yeniYer !== null) [sonRef, firma, donem] = [0, yeniYer.firma, yeniYer.donem];
  for (const b of basliklar) {
    // Dönem değişince kayıt no sırası baştan başlar: imleç yeni dönemin en büyüğüne iner.
    if (donem !== null && (b.donem !== donem || b.firma !== firma)) sonRef = 0;
    [firma, donem] = [b.firma, b.donem];
    sonRef = Math.max(sonRef, b.logoKayitNo);
    const gecmis = gecmisFisMi(b.tarih, ilkGun);
    if (gecmis && k.gecmisAlinir !== true) continue;
    const atla = await vt.tx(async (db) => {
      if (await s.aynadaVarMi(db, k.tur, b)) return true;
      const bag = await k.coreBagi(db, b);
      if (bag === null) return false;
      await s.aynaBagliEkle(db, k.tur, b, bag, simdi);
      return true;
    });
    if (atla) continue;
    // Geçmiş fişin içeriği okunmaz (sistemi yormaz); kişi "CORE'a al" deyince okunur.
    if (gecmis) {
      await vt.tx((db) => s.aynaEkle(db, k.tur, b, { satirlar: [] }, 'salt', [CORE_A_AL_ILETILERI.gecmis], simdi));
      continue;
    }
    let icerik: AynaIcerigi;
    try {
      icerik = await k.icerikOku(kopru, b);
    } catch (e) {
      await vt.tx((db) => s.aynaEkle(db, k.tur, b, { satirlar: [] }, 'hata', [icerikOkunamadi(hataNedeni(e))], simdi));
      continue;
    }
    const id = await vt.tx((db) => s.aynaEkle(db, k.tur, b, icerik, 'salt', [], simdi));
    if (id !== null) await degerlendirVeAc(vt, k, id, kisiId, simdi);
  }
  // 4515 madde 4: Logo'da sonradan değişen fiş. Okunamazsa tür "durdu"ya düşer, imleçler ilerlemez.
  const yenidenDegerlendirilen = new Set<number>();
  try {
    await degisenleriIsle(vt, kopru, k, { kisiId, ilkGun, from, simdi }, yenidenDegerlendirilen);
  } catch (e) {
    await vt.tx((db) => s.imlecYaz(db, k.tur, { simdi, hata: `Logo değişenleri okunamadı: ${hataNedeni(e)}` }));
    return;
  }
  const surekli = k.numaraAyir !== undefined;
  for (const a of await vt.tx((db) => s.alinmamislar(db, k.tur, { ilkGun, ...denemeSinirlari(simdi, surekli) }))) {
    if (yenidenDegerlendirilen.has(a.id) || gecmisKayitMi(a, ilkGun) || !yenidenDenenirMi(a, simdi, surekli)) continue;
    if (a.durum === 'hata' || k.yenidenOkunur?.(a) === true || k.icerikEski?.(a) === true) {
      try {
        const icerik = await k.icerikOku(kopru, a);
        await vt.tx((db) => s.icerikYaz(db, a.id, icerik));
      } catch (e) {
        await vt.tx((db) => s.durumYaz(db, a.id, 'hata', [icerikOkunamadi(hataNedeni(e))], simdi));
        continue;
      }
    }
    await degerlendirVeAc(vt, k, a.id, kisiId, simdi);
  }
  if (k.satirTamamla !== undefined) {
    for (const a of await vt.tx((db) => s.eksikliAlinmislar(db, k.tur, denemeSinirlari(simdi, true).sonDeneme))) {
      if (a.icerikEski) await eskiIcerigiYenile(vt, kopru, k, a.id, kisiId, simdi);
      await eksikleriTamamla(vt, k, a.id, kisiId, simdi);
    }
  }
  await vt.tx((db) => s.imlecYaz(db, k.tur, { simdi, sonRef, firma, donem, tam }));
}

// Değişen fişin aynadaki (alınmamış) satırı başlığıyla güncellenir; geçmiş fişin içeriği yine okunmaz, ötekinin içeriği yeniden okunur ve
// değerlendirilir (eksik Logo'da giderildiyse alınır). Aynada olmayan fiş yeni fiş yolundan gelir. Sayfa sayfa; imleç her sayfadan sonra yazılır.
async function degisenleriIsle(
  vt: TxAcan, kopru: KopruIstemcisi, k: OtomatikAlmaTurKaydi, a: { kisiId: number; ilkGun: string; from: string; simdi: Date }, islenen: Set<number>,
): Promise<void> {
  if (k.degisenleriOku === undefined) return;
  const imlec = await vt.tx((db) => s.degisenImleciOku(db, k.tur));
  if (imlec?.degisme == null) {
    const ilk = degisenImleci(new Date(a.simdi.getTime() - DEGISEN_ILK_GERI_MS).toISOString());
    if (ilk !== null) await vt.tx((db) => s.degisenImleciYaz(db, k.tur, ilk, 0));
    return;
  }
  let yer = { after: degisenAfter(imlec.degisme), since: imlec.ref };
  for (let i = 0; i < DEGISEN_SAYFA_SINIRI; i += 1) {
    const sayfa = await k.degisenleriOku(kopru, { ...yer, from: a.from });
    for (const b of sayfa.basliklar) {
      const gecmis = gecmisFisMi(b.tarih, a.ilkGun);
      if (gecmis && k.gecmisAlinir !== true) continue;
      const { id, numarali, alinmis } = await vt.tx(async (db) => {
        const satir = await s.degisenAynaSatiri(db, k.tur, b);
        if (satir !== null) await s.baslikGuncelle(db, satir.id, b);
        return { id: satir?.id ?? null, numarali: (satir?.ayrilanNo ?? null) !== null, alinmis: satir === null ? await s.alinmisAynaSatiri(db, k.tur, b) : null };
      });
      // 4635 (Risk 2): alınmış ya da bağlı fişte yalnız Logo durumu güncellenir; değerlendirme ve alma yeniden koşmaz.
      if (alinmis !== null) {
        await logoDurumuGuncelle(vt, kopru, k, alinmis, b, a.kisiId, a.simdi);
        await eksikleriTamamla(vt, k, alinmis.id, a.kisiId, a.simdi);
        continue;
      }
      if (id === null || (gecmis && !numarali)) continue;
      islenen.add(id);
      try {
        const icerik = await k.icerikOku(kopru, b);
        await vt.tx((db) => s.icerikYaz(db, id, icerik));
      } catch (e) {
        await vt.tx((db) => s.durumYaz(db, id, 'hata', [icerikOkunamadi(hataNedeni(e))], a.simdi));
        continue;
      }
      await degerlendirVeAc(vt, k, id, a.kisiId, a.simdi);
    }
    const son = sayfa.imlec;
    if (son !== null) {
      await vt.tx((db) => s.degisenImleciYaz(db, k.tur, son.degisme, son.ref));
      yer = { after: degisenAfter(son.degisme), since: son.ref };
    }
    if (!sayfa.devam || son === null) return;
  }
}

// 4635: alınmış fişin Logo durumu. Satırı ya da farkı izlenen türde içerik yeniden okunur; okunamazsa başlık durumu yazılır, satır durumları
// eskisi kalır ve sonraki tur yeniden okur. Eski değişme zamanlı okuma hiçbir şey yazmaz.
async function logoDurumuGuncelle(
  vt: TxAcan, kopru: KopruIstemcisi, k: OtomatikAlmaTurKaydi, { id, durum }: { id: number; durum: 'alindi' | 'bagli' }, b: LogoBasligi, kisiId: number, simdi: Date,
): Promise<void> {
  let satirlar: LogoSatirDurumu[] | null = null;
  let logoDurumu = b.logoDurumu;
  let icerik: AynaIcerigi | null = null;
  let okunamadi: string | null = null;
  const siparisi = durum === 'alindi' && k.farkBelgesi !== undefined;
  if (k.logoSatirDurumlari !== undefined || siparisi) {
    try {
      icerik = await k.icerikOku(kopru, b);
      satirlar = k.logoSatirDurumlari?.(icerik.ek ?? {}) ?? null;
      if (icerik.logoDurumu !== undefined) logoDurumu = icerik.logoDurumu;
    } catch (e) {
      satirlar = null;
      okunamadi = hataNedeni(e);
    }
  }
  const iptal = baslikIptali(b.ek);
  const kalkti = iptal === true || (siparisi && icerik !== null && k.farkBelgesi?.(icerik.ek ?? {})?.iptal === true);
  const yazildi = await vt.tx(async (db) => {
    const yeni = await s.logoDurumuYaz(db, id, { logoDurumu, iptal, satirlar, degisme: b.degisme, simdi });
    if (okunamadi !== null) await s.icerikEskidiYaz(db, id, icerikOkunamadi(okunamadi), simdi);
    if (yeni && !kalkti) await s.logoIptalUyarisiniKaldir(db, id);
    const kayit = yeni && icerik !== null ? await s.aynaKaydi(db, id) : null;
    // 4763: satırı eksik belgenin içeriği de yenilenir; eklenecek satır Logo'daki son haliyle girer.
    if (kayit !== null && icerik !== null && (siparisi || kayit.eksikSatir > 0)) await icerigiYenile(db, k, kayit, { satirlar: icerik.satirlar, ek: icerik.ek ?? {} }, simdi);
    return yeni;
  });
  if (!yazildi || !siparisi) return;
  if (kalkti) await logodaKalkti(vt, k, id, { kisiId, silindi: false, simdi });
  else await terminleriDoldur(vt, k, id, kisiId, simdi);
}

// 4763: Logo'da değiştiği tur içeriği okunamamış belge. Okunamazsa eski kalır, sonraki tur yeniden dener.
async function eskiIcerigiYenile(vt: TxAcan, kopru: KopruIstemcisi, k: OtomatikAlmaTurKaydi, id: number, kisiId: number, simdi: Date): Promise<void> {
  const kayit = await vt.tx((db) => s.aynaKaydi(db, id));
  if (kayit === null) return;
  let kalkti = false;
  try {
    const icerik = await k.icerikOku(kopru, kayit);
    kalkti = k.farkBelgesi?.(icerik.ek ?? {})?.iptal === true;
    await vt.tx(async (db) => {
      const son = await s.aynaKaydi(db, id);
      if (son === null) return;
      await icerigiYenile(db, k, son, icerik, simdi);
      const satirlar = k.logoSatirDurumlari?.(icerik.ek ?? {}) ?? null;
      if (satirlar !== null) await s.logoSatirDurumuYaz(db, id, satirlar, simdi);
    });
  } catch (e) {
    await vt.tx((db) => s.icerikEskidiYaz(db, id, icerikOkunamadi(hataNedeni(e)), simdi));
    return;
  }
  if (kalkti) await logodaKalkti(vt, k, id, { kisiId, silindi: false, simdi });
  else await terminleriDoldur(vt, k, id, kisiId, simdi);
}

// 4515 (soru 1 a): "CORE'a al". Geçmiş fiş (anahtardan önceki tarihli) kişi adına alınır: içerik şimdi okunur, türün değerlendirmesi ve
// çift sayım koruması aynen uygulanır (Logo numarası ya da bağı CORE'da varsa ret; şüphede ret). Olası eşleşmede (R1) kişi o numarayı onaylar.
// Komutun transaction'ında koşar (Logo okuması 4174 almasındaki gibi); alınamazsa satırın yeni nedenleri ve bağı kalır, 409 döner.
// Senkron sonrası fiş kendiliğinden alınır; bu komut onu almaz.
const kalanRet = (mesaj: string, ayrinti?: unknown): UygulamaHatasi => new UygulamaHatasi('CAKISMA', mesaj, { ayrinti, yazilarKalir: true });
export async function coreaAl(
  db: Db, kopru: KopruIstemcisi | null, tur: LogoOtomatikAlmaTuru, logoKayitNo: number, a: { kisiId: number; onay: string | null; simdi: Date },
): Promise<LogoAynaAlCevabi> {
  const k = kaydi(tur);
  if (k === undefined || k.gecmisAlinir !== true) throw cakisma(CORE_A_AL_ILETILERI.turYok);
  if (kopru === null) throw cakisma(CORE_A_AL_ILETILERI.kopruYok);
  const ilkGun = await senkronIlkGunu(db, tur);
  const satir = await s.aynaSatiriBul(db, tur, logoKayitNo);
  if (satir === null) throw bulunamadi(CORE_A_AL_ILETILERI.yok);
  if (satir.coreNo !== null) throw cakisma(CORE_A_AL_ILETILERI.zatenAlindi(satir.coreNo));
  if (ilkGun === null || !gecmisKayitMi(satir, ilkGun)) throw cakisma(CORE_A_AL_ILETILERI.gecmisDegil);
  const bag = await k.coreBagi(db, satir);
  if (bag !== null) {
    await s.bagliYaz(db, satir.id, bag, a.simdi);
    throw kalanRet(CORE_A_AL_ILETILERI.coredaVar(bag.coreNo));
  }
  let icerik: AynaIcerigi;
  try {
    icerik = await k.icerikOku(kopru, satir);
  } catch (e) {
    throw cakisma(icerikOkunamadi(hataNedeni(e)));
  }
  await s.icerikYaz(db, satir.id, icerik);
  const kayit = await s.aynaKaydi(db, satir.id);
  if (kayit === null) throw bulunamadi(CORE_A_AL_ILETILERI.yok);
  const d = await k.degerlendir(db, kayit);
  if (d.alinir || (d.durum !== 'bagli' && d.numaraAyrilir === true)) {
    const olasi = olasiEslesmeReddi((await k.olasiEslesme?.(db, kayit)) ?? null, a.onay);
    if (olasi !== null) throw kalanRet(CORE_A_AL_ILETILERI.olasi(olasi), { olasiEslesme: olasi });
  }
  // Geçmiş işareti satırda kalır: senkron onu yine kendiliğinden almaz.
  return belgeyiAl(db, k, kayit, d, [CORE_A_AL_ILETILERI.gecmis], a);
}

// Kişinin kararıyla alma: tamsa sipariş açılır; eksiği varsa belge numara alır ve bekler (4763); ikisi de olmazsa nedeni yazılır, 409 döner.
async function belgeyiAl(
  db: Db, k: OtomatikAlmaTurKaydi, kayit: AynaKaydi, d: AynaDegerlendirmesi, onEk: readonly string[], a: { kisiId: number; simdi: Date },
): Promise<LogoAynaAlCevabi> {
  if (d.alinir) {
    const r = await k.ac(db, kayit, a.kisiId);
    const nedenler = d.nedenler ?? [];
    await s.alindiYaz(db, kayit.id, r, a.simdi, { satir: d.eksikSatir ?? 0, nedenler });
    return { ...r, nedenler };
  }
  if (d.durum === 'bagli') {
    await s.bagliYaz(db, kayit.id, d.bag, a.simdi);
    throw kalanRet(CORE_A_AL_ILETILERI.coredaVar(d.bag.coreNo));
  }
  if (d.numaraAyrilir === true && k.numaraAyir !== undefined) {
    const coreNo = kayit.ayrilanNo ?? await k.numaraAyir(db);
    await s.durumYaz(db, kayit.id, d.durum, d.nedenler, a.simdi);
    await s.numaraAyrildiYaz(db, kayit.id, coreNo);
    return { coreId: null, coreNo, nedenler: d.nedenler };
  }
  const nedenler = [...onEk, ...d.nedenler];
  await s.durumYaz(db, kayit.id, d.durum, nedenler, a.simdi);
  throw kalanRet(`${CORE_A_AL_ILETILERI.alinamadi} ${d.nedenler.join(' ')}`.trim(), { nedenler });
}

// 4763 S5: çift sayım şüphesiyle bekleyen belge ve carisinin CORE firması.
async function supheliBelge(db: Db, tur: LogoOtomatikAlmaTuru, logoKayitNo: number, kilitle = true): Promise<{ k: OtomatikAlmaTurKaydi; kayit: AynaKaydi; firmaId: number | null }> {
  const k = kaydi(tur);
  if (k?.varOlanaBagla === undefined) throw cakisma(CIFT_SAYIM_ILETILERI.turYok);
  const satir = await s.aynaSatiriBul(db, tur, logoKayitNo);
  if (satir === null) throw bulunamadi(CORE_A_AL_ILETILERI.yok);
  const kayit = (await s.aynaKaydi(db, satir.id, kilitle))!;
  if (kayit.coreId !== null) throw cakisma(CORE_A_AL_ILETILERI.zatenAlindi(satir.coreNo ?? ''));
  if (kayit.durum !== 'bekliyor') throw cakisma(CIFT_SAYIM_ILETILERI.supheYok);
  const kod = kayit.cariKodu?.trim().toUpperCase() ?? null;
  return { k, kayit, firmaId: kod === null ? null : (await logoCarisiOlanFirmalar(db, [kod])).get(kod)?.id ?? null };
}
export async function bagAdaylari(db: Db, tur: LogoOtomatikAlmaTuru, logoKayitNo: number): Promise<LogoBagAdaylariCevabi> {
  const { k, firmaId } = await supheliBelge(db, tur, logoKayitNo, false);
  return { adaylar: firmaId === null ? [] : await k.bagAdaylari?.(db, firmaId) ?? [] };
}
// "Yeni sipariş olarak al": kişi aynı sipariş olmadığını söyledi; karar belgede kalır, belge eksikliyse sonraki turlar da şüpheyi sormaz.
export async function yeniSiparisOlarakAl(db: Db, tur: LogoOtomatikAlmaTuru, logoKayitNo: number, a: { kisiId: number; simdi: Date }): Promise<LogoAynaAlCevabi> {
  const { k, kayit } = await supheliBelge(db, tur, logoKayitNo);
  await s.ciftSayimOnayiYaz(db, kayit.id, a.kisiId, a.simdi);
  const onayli = { ...kayit, ciftSayimOnayli: true };
  return belgeyiAl(db, k, onayli, await k.degerlendir(db, onayli), [], a);
}
// "Var olanla bağla": belge aynı firmanın Logo kaydı olmayan siparişinin kaydı olur; sipariş değişmez.
export async function varOlanaBagla(
  db: Db, tur: LogoOtomatikAlmaTuru, logoKayitNo: number, siparisId: number, kullanici: Kullanici, simdi: Date,
): Promise<{ coreId: number; coreNo: string }> {
  const { k, kayit, firmaId } = await supheliBelge(db, tur, logoKayitNo);
  if (firmaId === null) throw cakisma(CIFT_SAYIM_ILETILERI.firmaYok);
  const { siparisNo } = await k.varOlanaBagla!(db, kullanici, kayit, siparisId, firmaId, simdi);
  await s.ciftSayimOnayiYaz(db, kayit.id, kullanici.id, simdi);
  await s.bagliYaz(db, kayit.id, { coreId: siparisId, coreNo: siparisNo }, simdi);
  return { coreId: siparisId, coreNo: siparisNo };
}
// "Gördüm": sipariş değişmez, fark ve iptal uyarısı kalkar.
export async function farkGoruldu(db: Db, tur: LogoOtomatikAlmaTuru, siparisId: number, okuma: string): Promise<void> {
  if (!(await s.farkGorulduYaz(db, tur, siparisId, okuma))) throw cakisma(CIFT_SAYIM_ILETILERI.farkDegisti);
}

// 4540 (1): geçmiş fişin içeriği turda okunmaz (sistemi yormaz); liste gösterdiği sayfadaki içeriksiz geçmiş fişleri (en çok bir sayfa)
// bu komutla okutur, kalemler ve CORE eksikleri aynaya yazılır. Fiş alınmaz, durumu değişmez. Okunamayan fiş atlanır, sayıda görünür.
// okunan yalnız Logo'dan okunanları sayar.
export async function gecmisIcerikleriOku(
  db: Db, kopru: KopruIstemcisi | null, tur: LogoOtomatikAlmaTuru, logoKayitNolari: readonly number[],
): Promise<{ okunan: number; okunamayan: number }> {
  const k = kaydi(tur);
  if (k === undefined || k.gecmisAlinir !== true) throw cakisma(CORE_A_AL_ILETILERI.turYok);
  if (kopru === null) throw cakisma(CORE_A_AL_ILETILERI.kopruYok);
  let okunan = 0;
  let okunamayan = 0;
  for (const no of [...new Set(logoKayitNolari)]) {
    const satir = await s.aynaSatiriBul(db, tur, no);
    if (satir === null || satir.coreNo !== null) continue;
    const kayit = await s.aynaKaydi(db, satir.id);
    if (kayit === null) continue;
    // İçeriği okunmuş fişte Logo'ya gidilmez; kalem eksikleri CORE'dan yeniden hesaplanır (kart alındı ya da eşlendiyse düşer).
    if (kayit.satirlar.length > 0 && k.icerikEski?.(kayit) !== true) {
      if (k.kalemEksikleri && kayit.ek['icerik'] !== undefined) await s.icerikYaz(db, satir.id, { satirlar: await k.kalemEksikleri(db, kayit) });
      continue;
    }
    let icerik: AynaIcerigi;
    try {
      icerik = await k.icerikOku(kopru, satir);
    } catch {
      okunamayan += 1;
      continue;
    }
    await s.icerikYaz(db, satir.id, icerik);
    const yeni = await s.aynaKaydi(db, satir.id);
    if (yeni !== null && k.kalemEksikleri) await s.icerikYaz(db, satir.id, { satirlar: await k.kalemEksikleri(db, yeni) });
    okunan += 1;
  }
  return { okunan, okunamayan };
}

// Zamanlanmış iş: köprü yoksa ya da ana bağlantı kapalıysa bekler; açık her bağlı türü sırayla döner (tek köprü oturumu, isler.ts sıralar).
// turler verilirse yalnız onlar döner.
export async function otomatikAlmaIsi(
  vt: TxAcan, kopru: KopruIstemcisi | null, saat: () => Date = () => new Date(), turler?: readonly LogoOtomatikAlmaTuru[],
): Promise<IsBekliyor | undefined> {
  if (kopru === null) return isBekliyor(BEKLEME_NEDENLERI['ortam-degiskeni-yok']);
  const { baglanti, acanlar } = await vt.tx(async (db) => ({ baglanti: await sistemAyariOku(db, 'logo.baglanti'), acanlar: await anahtarlar(db) }));
  if (baglanti !== true) return isBekliyor(BEKLEME_NEDENLERI.kapali);
  let kostu = false;
  for (const [tur, a] of acanlar) {
    if (turler !== undefined && !turler.includes(tur)) continue;
    const k = kaydi(tur);
    if (k === undefined || !a.acik || a.kisiId === null || a.zaman === null || k.yardimcidaYok?.() === true) continue;
    kostu = true;
    await turuCalistir(vt, kopru, k, a.kisiId, new Date(a.zaman), saat());
  }
  return kostu ? undefined : isBekliyor(OTOMATIK_ALMA_KAPALI);
}

// 4458: iş kısa aralıkla uyanır; türü beş dakikası dolunca ya da "Logo'dan yenile" isteyince döndürür. Sıra süreç belleğindedir: iş ve
// istek aynı süreçtedir, tur zamanlayıcının kilidiyle tek koşar. Döndürecek tür yoksa son bekleme nedeni korunur (sağlık ayrıntısı).
export interface SenkronSirasi { son: Map<LogoOtomatikAlmaTuru, number>; istenen: Set<LogoOtomatikAlmaTuru>; suren: Set<LogoOtomatikAlmaTuru>; bekleme: IsBekliyor | undefined }
export const senkronSirasi = (): SenkronSirasi => ({ son: new Map(), istenen: new Set(), suren: new Set(), bekleme: undefined });
const SIRA = senkronSirasi();

async function isaretliBelgeler(vt: TxAcan, saat: () => Date): Promise<void> {
  if (!(await vt.tx((db) => s.isaretliVarMi(db)))) return;
  const { baglanti, acanlar } = await vt.tx(async (db) => ({ baglanti: await sistemAyariOku(db, 'logo.baglanti'), acanlar: await anahtarlar(db) }));
  if (baglanti !== true) return;
  for (const [tur, a] of acanlar) {
    const k = kaydi(tur);
    if (k !== undefined && a.acik && a.kisiId !== null && a.zaman !== null) await isaretlileriDegerlendir(vt, k, a.kisiId, new Date(a.zaman), saat());
  }
}

export async function zamanliOtomatikAlma(
  vt: TxAcan, kopru: KopruIstemcisi | null, saat: () => Date = () => new Date(), sira: SenkronSirasi = SIRA,
): Promise<IsBekliyor | undefined> {
  if (kopru !== null) await isaretliBelgeler(vt, saat);
  const an = saat().getTime();
  const turler = LOGO_OTOMATIK_ALMA_TURLERI.filter((t) => turSirasiGeldi(sira.son.get(t) ?? null, sira.istenen.has(t), an));
  if (turler.length === 0) return sira.bekleme;
  for (const t of turler) { sira.son.set(t, an); sira.istenen.delete(t); sira.suren.add(t); }
  try {
    sira.bekleme = await otomatikAlmaIsi(vt, kopru, saat, turler);
    return sira.bekleme;
  } finally {
    for (const t of turler) sira.suren.delete(t);
  }
}

// "Logo'dan yenile": türün turunu sıradaki uyanışa (en çok birkaç saniye) ister. Kapalıyken, tur sürerken ya da sıradayken ve son turdan
// bir dakika geçmeden istek reddedilir (409); Logo'ya bu istekle istek atılmaz, tur zamanlanmış turun aynısıdır (kayıtlar anahtarı açan
// kişi adına açılır).
export async function elleTurIste(
  db: Db, tur: LogoOtomatikAlmaTuru, a: { kopruVar: boolean; simdi: Date }, sira: SenkronSirasi = SIRA,
): Promise<EntegrasyonKomutCevabi> {
  const acan = (await anahtarlar(db)).get(tur) ?? { acik: false, kisiId: null, zaman: null };
  const k = kaydi(tur);
  const imlec = await s.imlecOku(db, tur);
  const durum = otomatikAlmaDurumu({
    turBagli: k !== undefined, anahtarAcik: acan.acik, baglantiAcik: (await sistemAyariOku(db, 'logo.baglanti')) === true, kopruVar: a.kopruVar,
    yardimcidaYok: k?.yardimcidaYok?.() === true, durduNedeni: imlec?.sonHata ?? null,
  });
  const ret = elleTurReddi({
    durum, siradaMi: sira.istenen.has(tur) || sira.suren.has(tur), sonTur: imlec?.sonTur == null ? null : new Date(imlec.sonTur), simdi: a.simdi,
  });
  if (ret !== null) throw cakisma(ret);
  sira.istenen.add(tur);
  return { sonuc: 'tamam', ileti: 'Logo\'dan birkaç saniye içinde okunacak.' };
}

// Senkron anahtarının açıldığı tesis günü; kapalıysa null.
export async function senkronIlkGunu(db: Db, tur: LogoOtomatikAlmaTuru): Promise<string | null> {
  const acan = (await anahtarlar(db)).get(tur);
  return acan?.acik !== true || acan.zaman == null ? null : tesisGunu(new Date(acan.zaman));
}

// Fiyat yalnız fiyat görebilene; görmeyende net, para ve kalem fiyatları boş gider.
function fiyatSuz({ cariAdi, net, paraBirimi, satirlar, ...x }: s.AlinamayanSatiri, fiyatGorur: boolean): LogoOtomatikAlmaCevabi['alinamayanlar'][number] {
  return {
    ...x, firmaAdi: cariAdi, net: fiyatGorur ? net : null, paraBirimi: fiyatGorur ? paraBirimi : null,
    satirlar: fiyatGorur ? satirlar : satirlar.map((r) => ({ ...r, birimFiyat: null, tutar: null })),
  };
}

// 4515: listelerdeki salt okunur satırlar, sayfalı. Geçmiş: fiş tarihi anahtarın açıldığı tesis gününden önce (senkron onu kendiliğinden almaz).
// 4605: arama ve küme (firma, kalem, bekliyor, hata, geçmiş) bütün listede; firma kümesi carinin CORE'daki şimdiki bağından.
export async function aynaListesi(
  db: Db, tur: LogoOtomatikAlmaTuru,
  a: { fiyatGorur: boolean; sayfa: number; sayfaBoyu: number; ara?: string; kume?: LogoAynaKumesi | '' },
): Promise<LogoAynaListesiCevabi> {
  const ilkGun = await senkronIlkGunu(db, tur);
  const cariler = await s.alinamayanCariKodlari(db, tur);
  const bagli = cariler.length === 0 ? [] : [...(await logoCarisiOlanFirmalar(db, cariler)).keys()];
  const { satirlar, toplam, kumeler } = await s.alinamayanSayfasi(db, tur, {
    limit: a.sayfaBoyu, atla: (a.sayfa - 1) * a.sayfaBoyu, kalip: aynaAramaKalibi(a.ara ?? ''), kume: a.kume ?? '', ilkGun,
    bagliCariler: bagli, durdurmayanEksikler: DURDURMAYAN_KALEM_EKSIKLERI,
  });
  // 4552: carinin CORE'daki firması o anki bağdan okunur; satır firmayı alınca ya da eşleyince bir sonraki turu beklemeden düzelir.
  const firmalar = await logoCarisiOlanFirmalar(db, satirlar.flatMap((x) => (x.cariKodu === null ? [] : [x.cariKodu])));
  // Satış siparişi içeriği kalem adı taşımaz: adsız kalemde CORE kartının adı gösterilir (kart yoksa boş kalır).
  const adsiz = satirlar.flatMap((x) => x.satirlar.flatMap((k) => (k.ad === null && k.kod !== null ? [k.kod] : [])));
  const kartAdlari = adsiz.length === 0 ? new Map<string, { ad: string | null }>() : await kartlar(db, adsiz);
  return {
    satirlar: satirlar.map((x) => {
      const f = x.cariKodu === null ? undefined : firmalar.get(x.cariKodu.trim().toUpperCase());
      const y = { ...x, satirlar: x.satirlar.map((k) => {
        const a = k.aciklama === undefined ? {} : { aciklama: aynaAciklamasi(k.aciklama) };
        return k.ad === null && k.kod !== null ? { ...k, ...a, ad: kartAdlari.get(k.kod)?.ad ?? null } : { ...k, ...a };
      }) };
      // Firma alınınca "CORE'da yok" nedeni sonraki turu beklemeden düşer (kayıt o turda değerlendirilir).
      const z = f === undefined || x.cariKodu === null ? y : { ...y, nedenler: y.nedenler.filter((n) => !firmaYokMu(n, x.cariKodu ?? '')) };
      return { ...fiyatSuz(z, a.fiyatGorur), gecmis: ilkGun !== null && x.tarih < ilkGun, coreFirma: f === undefined ? null : { id: f.id, ad: f.ad } };
    }),
    toplam, sayfa: a.sayfa, sayfaBoyu: a.sayfaBoyu, kumeler,
  };
}

// Şerit cevabı: durum, son tur, açan kişi, bugün alınan, alınamayanlar (Logo kalemleriyle) ve son alınanlar. Fiyat yalnız fiyat görebilene.
export async function otomatikAlmaCevabi(
  db: Db, tur: LogoOtomatikAlmaTuru, a: { fiyatGorur: boolean; kopruVar: boolean; simdi: Date },
): Promise<LogoOtomatikAlmaCevabi> {
  const acan = (await anahtarlar(db)).get(tur) ?? { acik: false, kisiId: null, zaman: null };
  const k = kaydi(tur);
  const imlec = await s.imlecOku(db, tur);
  const durum = otomatikAlmaDurumu({
    turBagli: k !== undefined, anahtarAcik: acan.acik, baglantiAcik: (await sistemAyariOku(db, 'logo.baglanti')) === true, kopruVar: a.kopruVar,
    yardimcidaYok: k?.yardimcidaYok?.() === true, durduNedeni: imlec?.sonHata ?? null,
  });
  const ad = acan.acik && acan.kisiId !== null ? (await kisiAdlari(db, [acan.kisiId])).get(acan.kisiId) ?? null : null;
  const alinamayanlar = await s.alinamayanlar(db, tur);
  return {
    durum,
    sonTur: imlec?.sonTur ?? null,
    acanKisi: ad,
    durduNedeni: durum === 'durdu' ? imlec?.sonHata ?? null : null,
    bugunAlinan: await s.alinanSayisi(db, tur, new Date(tesisGunBasi(tesisGunu(a.simdi)))),
    alinamayanSayisi: await s.alinamayanSayisi(db, tur),
    alinamayanlar: alinamayanlar.map((x) => fiyatSuz(x, a.fiyatGorur)),
    sonAlinanlar: await s.sonAlinanlar(db, tur),
  };
}
