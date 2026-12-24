import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { LogoBelgeIcerigi } from '#paylasilan/sozlesme/logo-belge-icerigi.ts';
import type { LogoAynaKalemi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBekleyenBelge, LogoBekleyenlerCevabi, LogoBelgeAyrintisiCevabi, LogoEksigi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { logoCarisiOlanFirmalar } from '../../musteri-tedarikci/disari.ts';
import { kartlar } from '../logodan-alma.ts';
import { belgeGosterimi, LOGODAN_ALMA_ILETILERI } from '../logodan-alma-kurallari.ts';
import { LOGODAN_SATIN_ALMA_ILETILERI, satinAlmaGosterimi, type SatinAlmaIcerigi } from '../logodan-satin-alma-kurallari.ts';
import type { SatisSiparisiIcerigi } from '../satis-siparisi-sozlesmesi.ts';
import { aynaAramaKalibi, bekleyenHali, belgeEksigi, CORE_A_AL_ILETILERI, firmaYokMu, teklifGosterimi } from './kurallar.ts';
import { senkronIlkGunu } from './servis.ts';
import * as s from './sorgular.ts';

// 4763 S2: eksiği yüzünden henüz sipariş olmamış Logo belgeleri sipariş listesinde görünür. Siparişler modülü logoyu ithal etmez; bu
// okuyucuları kablolama bağlar. Hiçbiri Logo'ya istek atmaz.
export interface BekleyenSuzgeci { ara: string; firmaId: number | null; fiyatGorur: boolean }

const fiyatsiz = (satirlar: readonly LogoAynaKalemi[], fiyatGorur: boolean): LogoAynaKalemi[] =>
  satirlar.map((k) => (fiyatGorur ? k : { ...k, birimFiyat: null, tutar: null }));

// Satış siparişi içeriği kalem adı taşımaz: adsız kalemde CORE kartının adı gösterilir (kart yoksa boş kalır).
async function adlariTamamla<T extends { satirlar: LogoAynaKalemi[] }>(db: Db, belgeler: readonly T[]): Promise<T[]> {
  const adsiz = belgeler.flatMap((b) => b.satirlar.flatMap((k) => (k.ad === null && k.kod !== null ? [k.kod] : [])));
  const adlar = adsiz.length === 0 ? new Map<string, { ad: string | null }>() : await kartlar(db, adsiz);
  return belgeler.map((b) => ({ ...b, satirlar: b.satirlar.map((k) => (k.ad === null && k.kod !== null ? { ...k, ad: adlar.get(k.kod)?.ad ?? null } : k)) }));
}

// Para birimi, tutar, fiyat ve termin okunan içerikten gelir; talepte bunların hiçbiri yoktur.
function gosterimli<T extends { satirlar: LogoAynaKalemi[]; paraBirimi: string | null; icerik: unknown; terminler: unknown }>(tur: LogoOtomatikAlmaTuru, x: T): T & { termin: string | null } {
  if (tur === 'satin-alma-talebi' || x.icerik === null || typeof x.icerik !== 'object') return { ...x, termin: null };
  const g = tur === 'satis-siparisi' ? belgeGosterimi(x.icerik as SatisSiparisiIcerigi)
    : tur === 'satis-teklifi' ? { ...teklifGosterimi(x.icerik as LogoBelgeIcerigi), termin: null }
    : satinAlmaGosterimi(x.icerik as SatinAlmaIcerigi, x.terminler !== null && typeof x.terminler === 'object' ? x.terminler as Record<string, string | null> : null);
  return { ...x, ...('net' in x ? { net: g.net } : {}), paraBirimi: g.paraBirimi, termin: g.termin, satirlar: x.satirlar.map((k, i) => ({ ...k, ...(g.satirlar[i] ?? {}) })) };
}

const TERMIN_YOK: readonly string[] = [LOGODAN_ALMA_ILETILERI.terminYok, LOGODAN_SATIN_ALMA_ILETILERI.terminYok];

async function cevir(db: Db, tur: LogoOtomatikAlmaTuru, kayitlar: readonly s.BekleyenKaydi[], fiyatGorur: boolean): Promise<LogoBekleyenBelge[]> {
  const firmalar = await logoCarisiOlanFirmalar(db, kayitlar.flatMap((x) => (x.cariKodu === null ? [] : [x.cariKodu])));
  return (await adlariTamamla(db, kayitlar.map((x) => gosterimli(tur, x)))).map((x) => {
    const f = x.cariKodu === null ? undefined : firmalar.get(x.cariKodu.trim().toUpperCase());
    // Firma bağlanınca "CORE'da yok" nedeni yeniden değerlendirmeyi beklemeden düşer.
    const nedenler = f === undefined ? x.nedenler : x.nedenler.filter((n) => !firmaYokMu(n, x.cariKodu ?? ''));
    const firmaEksik = tur !== 'satin-alma-talebi' && (f === undefined || !f.aktif || nedenler.some((n) => n.startsWith(`${f.ad}: `)));
    const hal = bekleyenHali(tur, x);
    const bekler = hal === 'eksik' || hal === 'oneri';
    return {
      logoKayitNo: x.logoKayitNo, no: x.ayrilanNo, logoNo: x.logoNo, tarih: x.tarih, termin: x.termin, hal, nedenler,
      eksik: belgeEksigi(bekler ? x.satirlar : [], {
        firma: bekler && firmaEksik, termin: bekler && TERMIN_YOK.some((t) => nedenler.includes(t)), fiyat: 0, bekler: hal === 'eksik',
      }),
      cariKodu: x.cariKodu, cariAdi: x.cariAdi, coreFirma: f === undefined ? null : { id: f.id, ad: f.ad }, musteriSiparisNo: x.musteriSiparisNo,
      net: fiyatGorur ? x.net : null, paraBirimi: fiyatGorur ? x.paraBirimi : null, kalemler: fiyatsiz(x.satirlar, fiyatGorur),
    };
  });
}

export async function bekleyenBelgeler(db: Db, tur: LogoOtomatikAlmaTuru, g: BekleyenSuzgeci): Promise<{ belgeler: LogoBekleyenBelge[]; senkronOncesi: number }> {
  const ilkGun = await senkronIlkGunu(db, tur);
  const belgeler = await cevir(db, tur, await s.bekleyenler(db, tur, { kalip: aynaAramaKalibi(g.ara), ilkGun }), g.fiyatGorur);
  return {
    belgeler: g.firmaId === null ? belgeler : belgeler.filter((b) => b.coreFirma?.id === g.firmaId),
    senkronOncesi: ilkGun === null ? 0 : await s.senkronOncesiSayisi(db, tur, ilkGun),
  };
}

// Açılmış siparişin eksiği: Logo'da kalan satırları ve Logo'da sonradan değişip görülmemiş olması.
const siparisEksigi = (x: { eksikSatir: number; satirlar: LogoAynaKalemi[]; farklar: readonly unknown[]; iptalUyarisi: string | null }): LogoEksigi => ({
  ...belgeEksigi(x.eksikSatir === 0 ? [] : x.satirlar, { firma: false, termin: false, fiyat: 0, bekler: x.eksikSatir > 0 }),
  logodaDegisti: x.farklar.length > 0 || x.iptalUyarisi !== null,
});
// Açılmış siparişlerin Logo'da kalmış satırları ve görülmemiş farkları: sipariş kimliği -> özet.
export async function siparislerinLogoEksikleri(db: Db, tur: LogoOtomatikAlmaTuru): Promise<Map<number, LogoEksigi>> {
  return new Map((await s.eksikliSiparisler(db, tur, null)).map((x) => [x.coreId, siparisEksigi(x)]));
}

// Tek siparişin Logo'da kalan satır sayısı (kâğıdın ibaresi ve gönderim engeli).
export async function siparisinLogodaKalanSatiri(db: Db, tur: LogoOtomatikAlmaTuru, siparisId: number): Promise<number> {
  const [x] = await s.eksikliSiparisler(db, tur, siparisId);
  if (x === undefined) return 0;
  const e = siparisEksigi(x);
  return e.malzeme + e.satir + e.eklenecek;
}

// 4763 S4: listesi istemcide süzülen satın alma için bekleyenler ve açılmış siparişlerin Logo'da kalan satırları tek cevapta.
export async function bekleyenler(db: Db, tur: LogoOtomatikAlmaTuru, fiyatGorur: boolean): Promise<LogoBekleyenlerCevabi> {
  return {
    ...(await bekleyenBelgeler(db, tur, { ara: '', firmaId: null, fiyatGorur })),
    eksikler: [...(await siparislerinLogoEksikleri(db, tur))].map(([siparisId, eksik]) => ({ siparisId, eksik })),
  };
}

export async function bekleyenAyrintisi(db: Db, tur: LogoOtomatikAlmaTuru, logoKayitNo: number, fiyatGorur: boolean): Promise<LogoBelgeAyrintisiCevabi> {
  const satir = await s.aynaSatiriBul(db, tur, logoKayitNo);
  if (satir === null) throw bulunamadi(CORE_A_AL_ILETILERI.yok);
  if (satir.durum === 'alindi' || satir.durum === 'bagli') return { siparisId: satir.coreId, belge: null };
  const kayit = await s.bekleyenBul(db, satir.id);
  return { siparisId: null, belge: kayit === null ? null : (await cevir(db, tur, [kayit], fiyatGorur))[0] ?? null };
}

export async function siparisinLogoEksigi(db: Db, tur: LogoOtomatikAlmaTuru, siparisId: number, fiyatGorur: boolean): Promise<SiparisinLogoEksigiCevabi> {
  const [x] = await adlariTamamla(db, (await s.eksikliSiparisler(db, tur, siparisId)).map((k) => gosterimli(tur, k)));
  if (x === undefined) return { fark: null, eksik: null };
  // Fiyatı görmeyen fiyatın değiştiğini görür, değerlerini görmez.
  const farklar = x.farklar.map((f) => (f.alan === 'fiyat' && !fiyatGorur ? { ...f, eski: null, yeni: null } : f));
  const fark = (farklar.length === 0 && x.iptalUyarisi === null) || x.okuma === null ? null
    : { logoKayitNo: x.logoKayitNo, logoNo: x.logoNo, okuma: x.okuma, iptal: x.iptalUyarisi, paraBirimi: x.paraBirimi, farklar };
  if (x.eksikSatir === 0) return { fark, eksik: null };
  const eksikler = x.satirlar.filter((k) => { const e = belgeEksigi([k], { firma: false, termin: false, fiyat: 0, bekler: false }); return e.malzeme + e.satir + e.eklenecek > 0; });
  return {
    fark,
    eksik: {
      logoKayitNo: x.logoKayitNo, logoNo: x.logoNo, paraBirimi: fiyatGorur ? x.paraBirimi : null, nedenler: x.nedenler, satirlar: fiyatsiz(eksikler, fiyatGorur),
      ozet: siparisEksigi(x),
    },
  };
}
