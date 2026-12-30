// 5695: Depo işleri ve Üretim emri işlerinin fason ve ürün sevki satırlarında hazır, giden, dönen ve firmadaki adet; yapılamayan düğme ve nedeni.
// Satırlar birleştikten sonra, yetki süzgecinden önce yazılır. Kaynakları toplu okunur.
import type { Db } from '#cekirdek/db.ts';
import type { Gunluk } from '#cekirdek/gunluk.ts';
import type { IsSatiri } from '#paylasilan/sozlesme/stok.ts';
import { malzemeOzetleri } from '../../malzemeler/disari.ts';
import { emirlerinSevkKalemleri } from '../../sevkiyat/disari.ts';
import { emirAdimlari, emirDurumlari, emirMalzemeleri, ihtiyaciBitenEmirler, kapanisSonuclari } from '../../uretim-emirleri/disari.ts';
import {
  sevkAdediBinde, eylemleriPasifYap, fasonDugmeNedenleri, gonderenEylem, SAGLAM_YOK, sevkKaynaklariSec, sipariseGoreNot, urunHazirAdedi, type FasonEsi, type IsAdetleri, type IsinEmri, type SevkBakiyesi,
} from '../kurallar.ts';
import * as sorgular from '../sorgular.ts';
import { acikNcrPartileri } from './dis-akis.ts';
import { paylariYaz } from './fason-korumasi.ts';
import { siparisFasonIsleri, type SiparisFasonIsi } from './siparis-fason-isi.ts';

// donusSatiri: işin dönüş satırı (hizmet siparişi, sevkiyatın geliş kalemi).
export interface AdetKaynagi extends FasonEsi { emirId?: number | null; donusSatiri?: boolean; urunSevki?: { firmaId: number | null } }
export type AdetliSatir = IsSatiri & AdetKaynagi;
export type AdetEki = Partial<Pick<IsSatiri, 'adetler' | 'enCokGonderilir' | 'pasifEylemler' | 'eylemler' | 'aciklama' | 'emirIptal'>>;

const fasonMu = (s: AdetliSatir): boolean => s.isEmriId != null && (s.fasonGidisi === true || s.fasonDonecek === true || s.donusSatiri === true);
const gonderecegi = (s: AdetliSatir): number => s.enCokGonderilir ?? Number(s.miktar ?? 0);

// gidisler: işin gidiş satırları da listede (sevkiyat ve fason kaynakları okundu); değilse dönüş satırının hazır adedi bilinmez.
export async function isAdetleri(db: Db, satirlar: readonly AdetliSatir[], gidisler: boolean, gunluk?: Gunluk): Promise<AdetEki[]> {
  try {
    const emirler = [...new Set(satirlar.flatMap((s) => (s.emirId == null || !(fasonMu(s) || s.urunSevki !== undefined || s.anahtar.startsWith('siparis:')) ? [] : [s.emirId])))];
    const bitti = await ihtiyaciBitenEmirler(db, emirler);
    const fason = await fasonEkleri(db, satirlar, gidisler, bitti);
    const urun = await urunEkleri(db, satirlar);
    return satirlar.map((s, i) => ({ ...fason[i], ...urun[i], ...(s.emirId != null && bitti.has(s.emirId) ? { emirIptal: true as const } : {}) }));
  } catch (hata) {
    // Adetler okunamazsa satır bugünkü düğmesiyle gelir; iş listesi düşmez, sıfır uydurulmaz.
    gunluk?.uyar('stok işleri: adetler okunamadı', hata);
    return satirlar.map(() => ({}));
  }
}

async function fasonEkleri(db: Db, satirlar: readonly AdetliSatir[], gidisler: boolean, bitti: ReadonlySet<number>): Promise<AdetEki[]> {
  const isler = await siparisFasonIsleri(db, satirlar.flatMap((s) => (fasonMu(s) ? [s.isEmriId!] : [])));
  if (isler.size === 0) return satirlar.map(() => ({}));
  const emirler = [...new Set([...isler.values()].flatMap((x) => x.dokum.map((d) => d.uretimEmriId)))];
  const durumlar = await emirDurumlari(db, emirler);
  const iptaller = emirler.filter((id) => durumlar.get(id) === 'iptal');
  const biten = iptaller.every((id) => bitti.has(id)) ? bitti : await ihtiyaciBitenEmirler(db, iptaller);
  const kapanislar = iptaller.length === 0 ? new Map<number, unknown>() : await kapanisSonuclari(db, iptaller);
  const isinEmri = (is: SiparisFasonIsi): IsinEmri => {
    if (is.dokum.some((d) => durumlar.get(d.uretimEmriId) !== 'iptal')) return 'acik';
    if (is.dokum.some((d) => !biten.has(d.uretimEmriId))) return 'devredildi';
    const firmadakiler = is.dokum.filter((d) => d.firmada > 0);
    return firmadakiler.length > 0 && firmadakiler.every((d) => !kapanislar.has(d.uretimEmriId)) ? 'iptal-kapanissiz' : 'iptal';
  };
  const gidisSatirlari = satirlar.filter((s) => s.fasonGidisi === true && s.isEmriId != null);
  return satirlar.map((s): AdetEki => {
    const is = fasonMu(s) ? isler.get(s.isEmriId!) : undefined;
    if (is === undefined || (!is.fason && is.gonderilen === 0)) return {};
    const emir = isinEmri(is);
    const gidis = s.fasonGidisi === true;
    const oteki = gidisSatirlari.filter((g) => is.adimlar.includes(g.isEmriId!));
    const hazir = gidis ? gonderecegi(s) : gidisler ? oteki.reduce((t, g) => t + gonderecegi(g), 0) : null;
    const isinToplami = is.dokum.length > 1 || satirlar.filter((x) => fasonMu(x) && x.isEmriId === s.isEmriId).length > 1;
    const a: IsAdetleri = emir === 'devredildi' ? { hazir: null, giden: null, donen: null, hurda: null, firmada: null }
      : { hazir: emir === 'acik' ? hazir : 0, giden: Math.max(0, is.gonderilen - is.cikacak), donen: is.donen, hurda: is.hurda, firmada: is.firmada, ...(isinToplami ? { isinToplami: true as const } : {}) };
    const n = fasonDugmeNedenleri({
      donusSatiri: !gidis, emir, giden: a.giden, firmada: a.firmada, hazir, saglamYok: (gidis ? [s] : oteki).some((g) => g.enCokGonderilir === 0), firmasiz: s.firmasiz === true,
      gonderVar: gonderenEylem(s) !== null, kabulVar: s.kabul !== undefined || s.eylemler.some((e) => e.anahtar === 'kabul-et'),
    });
    const not = gidis ? null : sipariseGoreNot(s, a);
    return {
      adetler: a, ...(not === null ? {} : { aciklama: `${s.aciklama} ${not}` }),
      ...eylemleriPasifYap(s, [
        ...(n.gonder === null ? [] : [{ anahtar: gonderenEylem(s) ?? 'fasona-gonder' as const, neden: n.gonder }]), ...(n.kabul === null ? [] : [{ anahtar: 'kabul-et' as const, neden: n.kabul }]),
      ], n.kabul === null ? s.kabul ?? null : null),
    };
  });
}

// Ürün sevkinde hazır adet, çıkışın (urunDepoCikisi) seçiminden; giden, emrin depodan çıkmış ürün kalemlerinin toplamıdır.
async function urunEkleri(db: Db, satirlar: readonly AdetliSatir[]): Promise<AdetEki[]> {
  const l = satirlar.filter((s) => s.urunSevki !== undefined && s.emirId != null);
  if (l.length === 0) return satirlar.map(() => ({}));
  const kalemler = await emirlerinSevkKalemleri(db, l.map((s) => s.emirId!));
  // Çıkan ürün emrin ürünüdür; kalemde kart yazmayabilir.
  const urunler = await emirMalzemeleri(db, [...new Set(l.map((s) => s.emirId!))]);
  const urunu = (s: AdetliSatir): number | null => urunler.get(s.emirId!)?.malzemeNo ?? null;
  const izlenen = await malzemeOzetleri(db, [...new Set(l.flatMap((s) => { const no = urunu(s); return no === null ? [] : [no]; }))]);
  const ciftler = new Map(l.flatMap((s) => {
    const no = urunu(s), tur = no === null ? undefined : izlenen.get(no)?.tur;
    return no !== null && (tur === 'mamul' || tur === 'yarimamul') ? [[s.emirId!, no] as const] : [];
  }));
  const bakiyeler = await fasonaAyrilanla(db, ciftler);
  const ncr = await acikNcrPartileri(db, bakiyeler);
  const sonuc: AdetEki[] = [];
  for (const s of satirlar) {
    if (s.urunSevki === undefined || s.emirId == null) { sonuc.push({}); continue; }
    const istenen = s.miktar === null ? null : sevkAdediBinde(s.miktar);
    let hazir = istenen === null ? null : Number(istenen / 1000n);
    if (istenen !== null && hazir !== null && ciftler.has(s.emirId)) {
      const kendi = bakiyeler.filter((b) => b.uretimEmriId === s.emirId && b.malzemeId === ciftler.get(s.emirId!));
      const tam = hazir;
      hazir = urunHazirAdedi(istenen, sevkKaynaklariSec<SevkBakiyesi>(kendi, istenen, ncr));
      if (hazir < tam) hazir = urunHazirAdedi(istenen, sevkKaynaklariSec<SevkBakiyesi>([...await yoldakiler(db, s.urunSevki.firmaId, ciftler.get(s.emirId)!, s.emirId), ...kendi], istenen, ncr));
    }
    const cikan = kalemler.filter((k) => k.uretimEmriId === s.emirId && k.cikti);
    const giden = cikan.some((k) => k.adet === null) ? null : cikan.reduce((t, k) => t + Number(k.adet), 0);
    const isinToplami = l.filter((x) => x.emirId === s.emirId).length > 1;
    const gonder = gonderenEylem(s);
    sonuc.push({
      adetler: { hazir, giden, donen: null, hurda: null, firmada: null, ...(isinToplami ? { isinToplami: true as const } : {}) },
      ...(hazir !== null && s.miktar !== null && hazir < Number(s.miktar) ? { enCokGonderilir: hazir } : {}),
      ...eylemleriPasifYap(s, hazir === 0 && gonder !== null ? [{ anahtar: gonder, neden: SAGLAM_YOK }] : []),
    });
  }
  return sonuc;
}
type EmirBakiyesi = SevkBakiyesi & { uretimEmriId: number; malzemeId: number };
// Müşteriye çıkmayan, fasona gidecek pay yalnız fason adımı olan emirde vardır; öteki emirler için okunmaz.
async function fasonaAyrilanla(db: Db, ciftler: ReadonlyMap<number, number>): Promise<EmirBakiyesi[]> {
  if (ciftler.size === 0) return [];
  const okunan = (await sorgular.emirlerinSevkBakiyeleri(db, [...ciftler].map(([uretimEmriId, malzemeId]) => ({ uretimEmriId, malzemeId })))).map((b) => ({ ...b, malzemeId: ciftler.get(b.uretimEmriId)! }));
  const fasonlu = new Set((await emirAdimlari(db, [...ciftler.keys()])).filter((a) => a.fason).map((a) => a.uretimEmriId));
  const sonuc = okunan.filter((b) => !fasonlu.has(b.uretimEmriId));
  for (const malzemeId of new Set([...ciftler].flatMap(([e, m]) => (fasonlu.has(e) ? [m] : [])))) sonuc.push(...await paylariYaz(db, malzemeId, okunan.filter((b) => b.malzemeId === malzemeId && fasonlu.has(b.uretimEmriId))));
  return sonuc;
}
async function yoldakiler(db: Db, firmaId: number | null, malzemeId: number, emirId: number): Promise<SevkBakiyesi[]> {
  const konumId = firmaId === null ? null : await sorgular.firmaKonumu(db, firmaId, 'yolda');
  return konumId === null ? [] : (await sorgular.istasyondakiEmirBakiyeleri(db, konumId, malzemeId, emirId)).map((b) => ({ ...b, konumId, konumTuru: 'yolda' as const }));
}
