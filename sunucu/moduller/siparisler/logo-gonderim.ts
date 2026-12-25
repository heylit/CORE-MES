import type { Db } from '#cekirdek/db.ts';
import { gecersiz } from '#cekirdek/hata.ts';
import { ORAN_ESKIME_GUNU, ORAN_KULLANIMLARI } from '#paylasilan/sozlesme/finans.ts';
import type { SiparisDurumu } from '#paylasilan/sozlesme/siparisler.ts';
import { kurCiftiGetir } from '../finans/disari.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { teklifLogoDurumu, teklifLogoDurumuGider, type TeklifLogoDurumu } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// Logo satış işinin kaynağı (H10, soru 238): tipler logo modülünün SatisKaynagi arayüzüyle yapısal olarak aynıdır (logo iç tipi ithal edilmez).
// Yetki denetlemez; çağıran Logo işidir.
export interface SiparislerLogoTeklifi {
  id: number; no: string; tarih: string; gecerlilikBitis: string | null; paraBirimi: string; kur: string | null; firmaId: number | null;
  // 3471: sürümün notu ve satırın tanımı Logo'da teklif notu ve satır açıklaması olur.
  not: string | null;
  // 4636 B: teklif başlığının projesi (4612) ve proje Logo'da yokken ilk bekleme anı.
  projeId: number | null; projeBekleme: Date | null;
  satirlar: {
    satirId: number; stokKodu: string | null; hizmet: boolean; miktar: string; birim: string; birimFiyat: string; iskontoYuzdesi: string | null; termin: string | null;
    aciklama: string | null;
  }[];
}
export interface SiparislerLogoSiparisi {
  id: number; no: string; tarih: string; teklifKayitNo: string | null;
  // 3315: Siparişler'deki sipariş kimliği; Logo projesini projelerden bununla bulur.
  siparisId: number;
  // 3471: müşteri sipariş no, sipariş açıklaması ve satır açıklaması Logo siparişine gider.
  musteriSiparisNo: string | null; not: string | null;
  satirlar: {
    satirId: number; teklifSatirRef: string | null; miktar: string; termin: string | null; aciklama: string | null;
    // 4153: yalnız teklifsiz siparişte; satırın kartı, birimi ve fiyatı.
    stokKodu?: string | null; hizmet?: boolean; birim?: string; birimFiyat?: string | null;
  }[];
  // 4153 3 b: teklif sırası "gönderilmeyecek" ise dolu; sipariş Logo'da teklif bağı olmadan açılır.
  teklifsiz: { firmaId: number; paraBirimi: string; kur: string | null; kdvOrani: string } | null;
}
export type SiparislerLogoSonucu = { kayitNo: string; satirlar: { satirId: number; logoSatirRef: string }[] } | { hata: string };

// Müşteriye ilk verilen sürüm teklifin kendi numarasıyla, sonrakiler "-R<n>" ekiyle gider: Logo'da her sürüm ayrı tekliftir.
const surumluNo = (no: string, surumNo: number): string => (surumNo === 1 ? no : `${no}-R${String(surumNo)}`);

// İskonto teklif sürümünün tek oranıdır; Logo'ya satır iskontosu olarak gider. Kur Siparişler'de tutulmaz: TRY dışı teklifte her
// gönderimde Finans'tan teklif tarihi için okunur (muhasebe kaydı gibi alış kuru; Finans'ın kur tablosuna yazılmaz). Kur yoksa teklif
// bu turda gitmez, Logo sırasına neden yazılır; sıra "hata" ile bekleyenlerin arkasına geçer ve kur girilince sonraki turda gider.
export const kurYokIletisi = (paraBirimi: string, tarih: string): string => `${paraBirimi} için ${tarih} kuru Finans'ta yok ya da çok eski.`;
const GUN_MS = 86_400_000;
// Teklif tarihine kadarki son kur ORAN_ESKIME_GUNU'nden eskiyse yok sayılır: eski kur sessizce Logo'ya gitmez (güvenli yön).
const kurEskiMi = (kurTarihi: string, teklifTarihi: string): boolean => (Date.parse(teklifTarihi) - Date.parse(kurTarihi)) / GUN_MS > ORAN_ESKIME_GUNU;

export async function logoyaGidecekSatisTeklifleri(db: Db, sinir: number): Promise<SiparislerLogoTeklifi[]> {
  const sonuc: SiparislerLogoTeklifi[] = [];
  for (const s of await sorgular.logoyaGidecekTeklifSiralari(db, sinir)) {
    const satirlar = await sorgular.logoTeklifSatirlari(db, s.teklif_id, s.surum_no);
    const kartlar = await malzemeOzetleri(db, satirlar.flatMap((r) => (r.malzeme_no === null ? [] : [r.malzeme_no])));
    const iskonto = Number(s.iskonto_orani) > 0 ? s.iskonto_orani : null;
    let kur: string | null = null;
    if (s.para_birimi !== 'TRY') {
      const g = await kurCiftiGetir(db, s.para_birimi, s.tarih, ORAN_KULLANIMLARI.muhasebe.kur);
      kur = g === null || kurEskiMi(g.tarih, s.tarih) ? null : g.kur;
      if (kur === null || !(Number(kur) > 0)) {
        await sorgular.logoHatasiYaz(db, 'teklif', s.id, kurYokIletisi(s.para_birimi, s.tarih));
        continue;
      }
    }
    sonuc.push({
      id: s.id, no: surumluNo(s.no, s.surum_no), tarih: s.tarih, gecerlilikBitis: s.gecerlilik, paraBirimi: s.para_birimi, kur, firmaId: s.firma_id,
      not: s.aciklama, projeId: s.proje_id, projeBekleme: s.proje_bekleme,
      satirlar: satirlar.map((r) => {
        const kart = r.malzeme_no === null ? undefined : kartlar.get(r.malzeme_no);
        return {
          satirId: r.satir_id, stokKodu: kart?.kod ?? null, hizmet: kart?.tur === 'hizmet', miktar: r.miktar, birim: r.birim ?? kart?.birim ?? '',
          birimFiyat: r.birim_fiyat, iskontoYuzdesi: iskonto, termin: s.termin_tarihi, aciklama: r.tanim,
        };
      }),
    });
  }
  return sonuc;
}

export async function logoyaGidecekSatisSiparisleri(db: Db, sinir: number): Promise<SiparislerLogoSiparisi[]> {
  const sonuc: SiparislerLogoSiparisi[] = [];
  for (const s of await sorgular.logoyaGidecekSiparisSiralari(db, sinir)) {
    const satirlar = await sorgular.logoSiparisSatirlari(db, s.siparis_id, s.teklif_id, s.surum_no);
    if (s.teklif_durumu === 'gonderilmeyecek') {
      // Kur teklifteki gibi Finans'tan, sipariş tarihi için okunur; yoksa sipariş bu turda gitmez, neden sırasına yazılır.
      let kur: string | null = null;
      if (s.para_birimi !== 'TRY') {
        const g = await kurCiftiGetir(db, s.para_birimi, s.tarih, ORAN_KULLANIMLARI.muhasebe.kur);
        kur = g === null || kurEskiMi(g.tarih, s.tarih) ? null : g.kur;
        if (kur === null || !(Number(kur) > 0)) {
          await sorgular.logoHatasiYaz(db, 'siparis', s.id, kurYokIletisi(s.para_birimi, s.tarih));
          continue;
        }
      }
      const kartlar = await malzemeOzetleri(db, satirlar.map((r) => r.malzeme_no));
      sonuc.push({
        id: s.id, no: s.no, tarih: s.tarih, teklifKayitNo: null, siparisId: s.siparis_id, musteriSiparisNo: s.musteri_siparis_no, not: s.aciklama,
        teklifsiz: { firmaId: s.firma_id, paraBirimi: s.para_birimi, kur, kdvOrani: s.kdv_orani },
        satirlar: satirlar.map((r) => {
          const kart = kartlar.get(r.malzeme_no);
          return {
            satirId: r.satir_id, teklifSatirRef: null, miktar: r.miktar, termin: r.termin, aciklama: r.aciklama, stokKodu: kart?.kod ?? null,
            hizmet: kart?.tur === 'hizmet', birim: kart?.birim ?? '', birimFiyat: r.birim_fiyat,
          };
        }),
      });
      continue;
    }
    sonuc.push({
      id: s.id, no: s.no, tarih: s.tarih, teklifKayitNo: s.teklif_kayit_no, siparisId: s.siparis_id, musteriSiparisNo: s.musteri_siparis_no, not: s.aciklama,
      teklifsiz: null,
      satirlar: satirlar.map((r) => {
        const ref = r.teklif_satir_id === null ? undefined : s.teklif_refleri?.[String(r.teklif_satir_id)];
        return { satirId: r.satir_id, teklifSatirRef: typeof ref === 'string' ? ref : null, miktar: r.miktar, termin: r.termin, aciklama: r.aciklama };
      }),
    });
  }
  return sonuc;
}

async function logoSonucuYaz(db: Db, tur: 'teklif' | 'siparis', id: number, sonuc: SiparislerLogoSonucu): Promise<void> {
  if ('hata' in sonuc) { await sorgular.logoHatasiYaz(db, tur, id, sonuc.hata); return; }
  const refler = Object.fromEntries(sonuc.satirlar.map((r) => [String(r.satirId), r.logoSatirRef]));
  if (!(await sorgular.logoBasarisiYaz(db, tur, id, sonuc.kayitNo, refler))) {
    throw gecersiz(`Siparişler Logo sırası ${String(id)} bulunamadı ya da başka bir Logo kaydıyla gönderilmiş.`);
  }
}

export const satisTeklifiLogoSonucu = (db: Db, id: number, sonuc: SiparislerLogoSonucu): Promise<void> => logoSonucuYaz(db, 'teklif', id, sonuc);
export const satisTeklifiLogoyaGonderilmeyecek = (db: Db, siraIdler: readonly number[]): Promise<void> => sorgular.teklifSiralariGonderilmeyecek(db, siraIdler);
export const satisSiparisiLogoSonucu = (db: Db, id: number, sonuc: SiparislerLogoSonucu): Promise<void> => logoSonucuYaz(db, 'siparis', id, sonuc);

// 4636 A: Logo'daki onay durumu CORE'dakinden farklı teklif sürümleri. Liste (3a) ve gönderim aynı süzgeçten geçer (Risk 3).
// Gönderimde (ayir) satırlar kilitlenir, başka turun kilitlediği atlanır ve değer "gönderimde" işaretlenir; işaret sonuç gelince kalkar.
// Logo kayıt no sayı değilse (eski elle bağlama gibi) satır atlanır. Yetki denetlemez; çağıran Logo işidir.
export interface SiparislerTeklifDurumu {
  id: number; logoKayitNo: number; no: string; surumNo: number; istenen: TeklifLogoDurumu; gonderilen: TeklifLogoDurumu | null; hata: string | null;
  // Bu satır için Logo'ya son durum isteğinin zamanı; ondan eski ayna okuması bu isteğin sonucunu göstermez.
  sonIstek: Date | null;
}
// Ayırmada en çok `sinir` satır işaretlenir; işaretlenip gönderilmeyen satır kalmaz (sonraki tur kalanları alır).
export async function logoyaGidecekTeklifDurumlari(
  db: Db, esik: Date, ayir: { simdi: Date; sinir: number } | null,
): Promise<SiparislerTeklifDurumu[]> {
  const sonuc: SiparislerTeklifDurumu[] = [];
  for (const r of await sorgular.logoTeklifDurumuSatirlari(db, ayir !== null)) {
    const logoKayitNo = Number(r.logo_kayit_no);
    if (!Number.isInteger(logoKayitNo) || logoKayitNo <= 0) continue;
    const istenen = teklifLogoDurumu({ durum: r.teklif_durumu, kabulSurumu: r.kabul_surumu, sonSurum: r.son_surum }, r.surum_no);
    const nedenZamani = istenen === 2 && r.teklif_durumu !== 'red' && r.teklif_durumu !== 'kabul' ? r.ust_surum_zamani : r.guncelleme;
    const x = { istenen, gonderilen: r.gonderilen as TeklifLogoDurumu | null, gonderiliyor: r.gonderiliyor as TeklifLogoDurumu | null, nedenZamani };
    if (!teklifLogoDurumuGider(x, esik)) continue;
    if (ayir !== null && sonuc.length >= ayir.sinir) break;
    if (ayir !== null) await sorgular.logoTeklifDurumuGonderiliyor(db, r.id, x.istenen, ayir.simdi);
    sonuc.push({ id: r.id, logoKayitNo, no: r.no, surumNo: r.surum_no, istenen: x.istenen, gonderilen: x.gonderilen, hata: r.hata, sonIstek: r.son_istek });
  }
  return sonuc;
}
// İstek atılmadan hemen önce, ayrı transaction'da (ayırma ve istek atılmayan sonuçlar bu zamanı değiştirmez; Risk A-2).
export const teklifDurumuIstegi = (db: Db, id: number, simdi: Date): Promise<void> => sorgular.logoTeklifDurumuIstegi(db, id, simdi);
export const teklifDurumuLogoSonucu = (
  db: Db, id: number, s: { tur: 'basarili'; deger: TeklifLogoDurumu } | { tur: 'reddedildi' | 'bilinmiyor'; hata: string }, simdi: Date,
): Promise<void> => sorgular.logoTeklifDurumuSonucuYaz(db, id, s, simdi);

// 4635: Logo'daki halle karşılaştırma için CORE tarafı; yalnız okur, yetki denetlemez.
export const siparisDurumlari = async (db: Db, idler: readonly number[]): Promise<Map<number, SiparisDurumu>> =>
  new Map((await sorgular.siparisDurumlari(db, idler)).map((x) => [x.id, x.durum]));
export const siparisinLogoSatirBaglari = async (db: Db, siparisId: number): Promise<Map<number, number>> =>
  new Map((await sorgular.siparisinLogoSatirBaglari(db, siparisId)).map((x) => [Number(x.ref), x.satirId]));
// Logo kayıt no -> o teklif sürümünün Logo'da olması gereken onay durumu. Siparişe dönmüş teklif kabul edilmiş sayılır.
export async function teklifLogoBeklenenleri(db: Db, teklifIdler: readonly number[]): Promise<Map<string, TeklifLogoDurumu>> {
  const sonuc = new Map<string, TeklifLogoDurumu>();
  for (const r of await sorgular.logodakiTeklifSurumleri(db, teklifIdler)) {
    const beklenen = teklifLogoDurumu({ ...r, durum: r.durum === 'siparis' ? 'kabul' : r.durum }, r.surumNo);
    if (beklenen !== null) sonuc.set(r.kayitNo, beklenen);
  }
  return sonuc;
}

// 4636 B, 5126: teklifin ve siparişin projesi. Bekleme ilk kez yazılır ve kalıcıdır; kod, Logo'daki belgede bilinen proje kodudur.
export const teklifProjeBeklemesi = (db: Db, id: number, simdi: Date): Promise<Date> => sorgular.logoProjeBeklemesi(db, 'teklif', id, simdi);
export const teklifLogoProjeKodu = (db: Db, id: number, kod: string | null): Promise<void> => sorgular.logoProjeKoduYaz(db, 'teklif', id, kod);
export const siparisProjeBeklemesi = (db: Db, id: number, simdi: Date): Promise<Date> => sorgular.logoProjeBeklemesi(db, 'siparis', id, simdi);
export const siparisLogoProjeKodu = (db: Db, id: number, kod: string | null): Promise<void> => sorgular.logoProjeKoduYaz(db, 'siparis', id, kod);

export interface SiparislerLogoProjesi {
  id: number; logoKayitNo: number; no: string;
  // Yazılacak kod (proje Logo'da) ve CORE'un Logo'daki belgede bildiği kod (yoksa projesiz).
  kod: string; bilinen: string | null; sonIstek: Date | null; hata: string | null;
}
// Proje kodu Logo'daki belgeden farklı olan satırlar (B3). hedef: sorulan projelerin Logo'da açılmış kodu (açılmamış olan dönmez, satırı atlanır).
// Sorgu sayısı belge sayısından bağımsızdır; işi bitmiş belge kilitlenmez. En çok `sinir` satır "gönderimde" işaretlenir (A-1 kalıbı);
// işaretlenen her satır bu turda gönderilir.
export type LogoProjeAdayi = sorgular.LogoProjeAdayi;
export type LogoProjeHedefi = (adaylar: readonly LogoProjeAdayi[]) => Promise<(LogoProjeAdayi & { kod: string })[]>;
export async function logoyaGidecekProjeler(db: Db, tur: 'teklif' | 'siparis', simdi: Date, hedef: LogoProjeHedefi, sinir: number): Promise<SiparislerLogoProjesi[]> {
  const adaylar = await sorgular.logoProjeAdaylari(db, tur, simdi);
  const kodlar = adaylar.length === 0 ? [] : await hedef(adaylar);
  if (kodlar.length === 0) return [];
  const satirlar = await sorgular.logoProjeYazilacaklar(db, tur, simdi, kodlar, sinir);
  for (const r of satirlar) await sorgular.logoProjeGonderiliyor(db, tur, r.id, r.kod, simdi);
  return satirlar.map(projeSatiri);
}
const projeSatiri = (r: sorgular.LogoProjeSatiri): SiparislerLogoProjesi =>
  ({ id: r.id, logoKayitNo: Number(r.logo_kayit_no), no: r.no, kod: r.kod, bilinen: r.bilinen, sonIstek: r.son_istek, hata: r.hata });
// 5147: son isteği esik'ten eski, sonucu bilinmeyen tek satır; istek zamanı simdi olur, nedeni sonuç gelene kadar durur.
export async function yenidenDenenecekProje(db: Db, tur: 'teklif' | 'siparis', simdi: Date, esik: Date, hedef: LogoProjeHedefi): Promise<SiparislerLogoProjesi | null> {
  const adaylar = await sorgular.logoProjeAdaylari(db, tur, esik, true);
  const acik = adaylar.length === 0 ? [] : await hedef(adaylar);
  const r = acik.length === 0 ? null : await sorgular.logoProjeYenidenDenenecek(db, tur, esik, acik);
  if (r === null) return null;
  await sorgular.logoProjeIstegi(db, tur, r.id, simdi);
  return projeSatiri(r);
}
export const logoProjeCevapsizVarMi = (db: Db, andan: Date): Promise<boolean> => sorgular.logoProjeCevapsizVarMi(db, andan);
export const logoProjeDurumlari = (db: Db, tur: 'teklif' | 'siparis', belgeIdler: readonly number[]): Promise<sorgular.LogoProjeDurumu[]> =>
  sorgular.logoProjeDurumlari(db, tur, belgeIdler);
export const logoProjesiIstegi = (db: Db, tur: 'teklif' | 'siparis', id: number, simdi: Date): Promise<void> => sorgular.logoProjeIstegi(db, tur, id, simdi);
export const logoProjesiSonucu = (
  db: Db, tur: 'teklif' | 'siparis', id: number, s: Parameters<typeof sorgular.logoProjeSonucuYaz>[3],
): Promise<void> => sorgular.logoProjeSonucuYaz(db, tur, id, s);

// Logo modülünün rozeti ve araması için: belge kimliğinden sıralara ya da sıradan belgeye.
export const logoSiralari = (db: Db, tur: 'teklif' | 'siparis', belgeIdler: readonly number[]) => sorgular.logoSiraEslemesi(db, tur, 'belge', belgeIdler);
export const logoSiraBelgeleri = (db: Db, tur: 'teklif' | 'siparis', siraIdler: readonly number[]) => sorgular.logoSiraEslemesi(db, tur, 'sira', siraIdler);

// 4947: sıranın belgesi numarasıyla (teklifte sürümlü). Yetki denetlemez.
export interface LogoSiraBasligi { belgeId: number; no: string; firmaId: number | null; tarih: string | null }
export async function logoSiraBasliklari(db: Db, tur: 'teklif' | 'siparis', siraIdler: readonly number[]): Promise<Map<number, LogoSiraBasligi>> {
  if (siraIdler.length === 0) return new Map();
  return new Map((await sorgular.logoSiraBasliklari(db, tur, siraIdler)).map((x) => [
    x.siraId, { belgeId: x.belgeId, no: x.surumNo === null ? x.no : surumluNo(x.no, x.surumNo), firmaId: x.firmaId, tarih: x.tarih },
  ]));
}

export const logoSiparisTeklifSiralari = (db: Db, siparisIdler: readonly number[]) => sorgular.logoSiparisTeklifSiralari(db, siparisIdler);
export type { LogoSiparisTeklifSirasi } from './sorgular.ts';

// 3360-2 a: Logo'ya elle bağlama. Bağlanacak sıra belgenin en yeni sırasıdır; numara Logo'daki gibi sürümlüdür. Yetki denetlemez.
// Tutar karşılaştırma içindir: KDV hariç (teklifte iskontolu); KDV dahil siparişte ve KDV oranı girilmiş teklif sürümünde, yoksa null.
export interface SiparislerLogoBaglamaSirasi {
  siraId: number; durum: 'bekliyor' | 'gonderildi' | 'hata' | 'gonderilmeyecek'; logoKayitNo: string | null; no: string; firmaId: number | null; tarih: string;
  tutar: { kdvHaric: string; kdvDahil: string | null; paraBirimi: string };
  // 4174: sipariş Logo'dan alındı; bağı kaldırılamaz (kaldırılsa CORE onu Logo'ya ikinci kez gönderirdi).
  logodanAlindi: boolean;
}
export async function logoBaglamaSirasi(db: Db, tur: 'teklif' | 'siparis', belgeId: number): Promise<SiparislerLogoBaglamaSirasi | null> {
  const s = await sorgular.logoBaglamaSirasi(db, tur, belgeId);
  if (s === null) return null;
  return { siraId: s.id, durum: s.durum, logoKayitNo: s.logo_kayit_no, no: tur === 'teklif' && s.surum_no !== null ? surumluNo(s.no, s.surum_no) : s.no, firmaId: s.firma_id, tarih: s.tarih,
    tutar: { kdvHaric: s.kdv_haric, kdvDahil: s.kdv_dahil, paraBirimi: s.para_birimi }, logodanAlindi: s.logodan_alindi,
  };
}
export const logoSirasiniGeriAl = (db: Db, tur: 'teklif' | 'siparis', siraId: number): Promise<boolean> => sorgular.logoSirasiniGeriAl(db, tur, siraId);
