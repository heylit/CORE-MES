import type { TeklifAyrintiCevabi, TeklifSurumuCevabi as Surum } from '#paylasilan/sozlesme/siparisler.ts';
import { girilenFiyat } from './satis-birimi.ts';

export type KosulAlani = 'iskonto' | 'kdv' | 'teslim' | 'termin' | 'odeme' | 'gecerlilik' | 'not';
export interface KosulFarki { alan: KosulAlani; eski: string | null; yeni: string | null }
export interface KalemFarki { satirId: number; eski: string | null; yeni: string | null; yuzde: number | null }
export interface ToplamFarki { eski: string; yeni: string; yuzde: number | null; kdvDahil: boolean }
type Satir = TeklifAyrintiCevabi['satirlar'][number];
export interface KalemDegisimi { eski: Satir | null; yeni: Satir | null }
export interface SurumFarki { degisen: KalemDegisimi[]; siraDegisti: boolean; kosullar: KosulFarki[]; kalemler: KalemFarki[]; toplam: ToplamFarki | null }

// İskonto fiyat kapsamındadır; fiyat görmeyen için hiç hesaplanmaz. KDV oranı fiyat sayılmaz (kullanıcı kararı 24.11), herkese görünür;
// KDV tutarı ve toplamlar fiyat yetkisine bağlı kalır.
export const FIYAT_KOSULLARI: ReadonlySet<KosulAlani> = new Set<KosulAlani>(['iskonto']);

const SAYISAL: ReadonlySet<KosulAlani> = new Set<KosulAlani>(['iskonto', 'kdv']);

function ayriMi(alan: KosulAlani, e: string | null, y: string | null): boolean {
  if (e === null || y === null) return e !== y;
  return SAYISAL.has(alan) ? Number(e) !== Number(y) : e !== y;
}

function yuzde(e: string, y: string): number | null {
  const a = Number(e);
  return a > 0 ? ((Number(y) - a) / a) * 100 : null;
}

const ayniSayi = (a: string | null, b: string | null): boolean => a === b || (a !== null && b !== null && Number(a) === Number(b));
const ayniMetin = (a: string | null | undefined, b: string | null | undefined): boolean => (a ?? '') === (b ?? '');
const ayniKalem = (e: Satir, y: Satir): boolean => ayniSayi(e.miktar, y.miktar) && e.tanim === y.tanim && e.birim === y.birim && ayniMetin(e.aciklama, y.aciklama) && ayniMetin(e.musteriKodu, y.musteriKodu)
  && (e.siparisBirimi?.id ?? null) === (y.siparisBirimi?.id ?? null) && ayniSayi(e.yerlilikOrani, y.yerlilikOrani);

// 4687: kalemleri farklı iki sürüm; kalem kartıyla (kartsızda tanımıyla) eşleşir. Eklenen, çıkan ve bilgisi değişen kalem döner;
// eşleşen kalemlerin birbirine göre yeri ayrıca denetlenir.
function kalemDegisimi(onceki: Surum, yeni: Surum, satirlar: ReadonlyMap<number, Satir>): { degisen: KalemDegisimi[]; siraDegisti: boolean; esi: Map<number, number> } {
  const al = (s: Surum) => s.fiyatlar.flatMap((f) => { const x = satirlar.get(f.satirId); return x === undefined ? [] : [x]; }).sort((a, b) => a.sira - b.sira);
  const kalan = al(onceki);
  const esi = new Map<number, number>();
  const eskiYerler: number[] = [];
  const degisen: KalemDegisimi[] = [];
  const kimlik = (s: Satir) => (s.malzemeNo === null ? s.tanim : String(s.malzemeNo));
  for (const y of al(yeni)) {
    const ayni = kalan.findIndex((x) => x.id === y.id);
    const i = ayni >= 0 ? ayni : kalan.findIndex((x) => kimlik(x) === kimlik(y));
    const e = i < 0 ? null : (kalan.splice(i, 1)[0] ?? null);
    if (e !== null) { esi.set(y.id, e.id); eskiYerler.push(e.sira); }
    if (e === null || !ayniKalem(e, y)) degisen.push({ eski: e, yeni: y });
  }
  return { degisen: [...degisen, ...kalan.map((e) => ({ eski: e, yeni: null }))], siraDegisti: eskiYerler.some((s, i) => i > 0 && s < (eskiYerler[i - 1] ?? s)), esi };
}

// Ardışık iki sürümün farkı (3635). Saftır; veri istemcide zaten vardır, sunucudan ek bir şey istenmez.
export function surumFarki(onceki: Surum, yeni: Surum, fiyatGorur: boolean, satirlar: ReadonlyMap<number, Satir> = new Map()): SurumFarki {
  const { degisen, siraDegisti, esi } = kalemDegisimi(onceki, yeni, satirlar);
  const alanlar: [KosulAlani, string | null, string | null][] = [
    ['iskonto', onceki.iskontoOrani, yeni.iskontoOrani],
    ['kdv', onceki.kdvOrani, yeni.kdvOrani],
    ['teslim', onceki.teslimGun === null ? null : String(onceki.teslimGun), yeni.teslimGun === null ? null : String(yeni.teslimGun)],
    ['termin', onceki.terminTarihi, yeni.terminTarihi],
    ['odeme', onceki.odemeKosulu, yeni.odemeKosulu],
    ['gecerlilik', onceki.gecerlilik, yeni.gecerlilik],
    ['not', onceki.aciklama, yeni.aciklama],
  ];
  const kosullar = alanlar
    .filter(([alan]) => fiyatGorur || !FIYAT_KOSULLARI.has(alan))
    .filter(([alan, e, y]) => ayriMi(alan, e, y))
    .map(([alan, eski, yeniDeger]) => ({ alan, eski, yeni: yeniDeger }));
  if (!fiyatGorur) return { degisen, siraDegisti, kosullar, kalemler: [], toplam: null };
  // 4341: satış birimli satırda girilen (satış birimindeki) fiyat karşılaştırılır; satırın birimi sürümler arasında değişmez (TKL-03).
  const eskiFiyat = new Map(onceki.fiyatlar.map((f) => [f.satirId, girilenFiyat(f)]));
  const kalemler = yeni.fiyatlar.flatMap((f) => {
    const eskiId = esi.get(f.satirId) ?? f.satirId;
    if (!eskiFiyat.has(eskiId)) return [];
    const e = eskiFiyat.get(eskiId) ?? null;
    const y = girilenFiyat(f);
    if (e === y || (e !== null && y !== null && Number(e) === Number(y))) return [];
    return [{ satirId: f.satirId, eski: e, yeni: y, yuzde: e === null || y === null ? null : yuzde(e, y) }];
  });
  // Yalnız iki tarafta da genel toplam varsa genel toplamlar, yoksa ikisinde de KDV hariç toplam karşılaştırılır; KDV'li ile KDV'siz toplam karıştırılmaz.
  const genel = onceki.genelToplam !== null && yeni.genelToplam !== null;
  const e = genel ? onceki.genelToplam : onceki.toplam;
  const y = genel ? yeni.genelToplam : yeni.toplam;
  const toplam = e === null || y === null || Number(e) === Number(y) ? null : { eski: e, yeni: y, yuzde: yuzde(e, y), kdvDahil: genel };
  return { degisen, siraDegisti, kosullar, kalemler, toplam };
}

export const farkVarMi = (f: SurumFarki): boolean => f.degisen.length > 0 || f.siraDegisti || f.kosullar.length > 0 || f.kalemler.length > 0 || f.toplam !== null;
