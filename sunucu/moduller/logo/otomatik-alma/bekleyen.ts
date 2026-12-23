import type { Db } from '#cekirdek/db.ts';
import { bulunamadi } from '#cekirdek/hata.ts';
import type { LogoAynaKalemi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBekleyenBelge, LogoBelgeAyrintisiCevabi, LogoEksigi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { logoCarisiOlanFirmalar } from '../../musteri-tedarikci/disari.ts';
import { kartlar } from '../logodan-alma.ts';
import { belgeGosterimi, LOGODAN_ALMA_ILETILERI } from '../logodan-alma-kurallari.ts';
import type { SatisSiparisiIcerigi } from '../satis-siparisi-sozlesmesi.ts';
import { aynaAramaKalibi, bekleyenHali, belgeEksigi, CORE_A_AL_ILETILERI, firmaYokMu } from './kurallar.ts';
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

// Satış siparişinde para birimi, tutar, fiyat ve termin okunan içerikten gelir; öteki türler ayna kaydındaki değerleri gösterir.
function gosterimli<T extends { satirlar: LogoAynaKalemi[]; paraBirimi: string | null; icerik: unknown }>(tur: LogoOtomatikAlmaTuru, x: T): T & { termin: string | null } {
  if (tur !== 'satis-siparisi' || x.icerik === null || typeof x.icerik !== 'object') return { ...x, termin: null };
  const g = belgeGosterimi(x.icerik as SatisSiparisiIcerigi);
  return { ...x, ...('net' in x ? { net: g.net } : {}), paraBirimi: g.paraBirimi, termin: g.termin, satirlar: x.satirlar.map((k, i) => ({ ...k, ...(g.satirlar[i] ?? {}) })) };
}

async function cevir(db: Db, tur: LogoOtomatikAlmaTuru, kayitlar: readonly s.BekleyenKaydi[], fiyatGorur: boolean): Promise<LogoBekleyenBelge[]> {
  const firmalar = await logoCarisiOlanFirmalar(db, kayitlar.flatMap((x) => (x.cariKodu === null ? [] : [x.cariKodu])));
  return (await adlariTamamla(db, kayitlar.map((x) => gosterimli(tur, x)))).map((x) => {
    const f = x.cariKodu === null ? undefined : firmalar.get(x.cariKodu.trim().toUpperCase());
    // Firma bağlanınca "CORE'da yok" nedeni yeniden değerlendirmeyi beklemeden düşer.
    const nedenler = f === undefined ? x.nedenler : x.nedenler.filter((n) => !firmaYokMu(n, x.cariKodu ?? ''));
    const firmaEksik = f === undefined || !f.aktif || nedenler.some((n) => n.startsWith(`${f.ad}: `));
    const hal = bekleyenHali(x);
    const bekler = hal === 'eksik' || hal === 'oneri';
    return {
      logoKayitNo: x.logoKayitNo, no: x.ayrilanNo, logoNo: x.logoNo, tarih: x.tarih, termin: x.termin, hal, nedenler,
      eksik: belgeEksigi(bekler ? x.satirlar : [], {
        firma: bekler && firmaEksik, termin: bekler && nedenler.includes(LOGODAN_ALMA_ILETILERI.terminYok), fiyat: 0, bekler: hal === 'eksik',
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

// Açılmış siparişlerin Logo'da kalmış satırları: sipariş kimliği -> eksiğin özeti.
export async function siparislerinLogoEksikleri(db: Db, tur: LogoOtomatikAlmaTuru): Promise<Map<number, LogoEksigi>> {
  return new Map((await s.eksikliSiparisler(db, tur, null)).map((x) => [x.coreId, belgeEksigi(x.satirlar, { firma: false, termin: false, fiyat: 0, bekler: true })]));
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
  if (x === undefined) return { eksik: null };
  const eksikler = x.satirlar.filter((k) => { const e = belgeEksigi([k], { firma: false, termin: false, fiyat: 0, bekler: false }); return e.malzeme + e.satir + e.eklenecek > 0; });
  return {
    eksik: {
      logoKayitNo: x.logoKayitNo, logoNo: x.logoNo, paraBirimi: fiyatGorur ? x.paraBirimi : null, nedenler: x.nedenler, satirlar: fiyatsiz(eksikler, fiyatGorur),
      ozet: belgeEksigi(x.satirlar, { firma: false, termin: false, fiyat: 0, bekler: true }),
    },
  };
}
