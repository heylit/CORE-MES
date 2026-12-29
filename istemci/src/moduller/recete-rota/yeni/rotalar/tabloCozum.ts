import { sade, sayiCoz } from '../../../../ortak/arayuz/index.ts';
import type { DurumCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { FIRMADA_MUAYENE_ADI } from '#paylasilan/kaynakta-muayene.ts';
import { sayi } from '../bicim.ts';
import { disKontrolAdi, disKontrolMu, fasonMu, girdiOlur, kucuk, type Adim, type Istasyon, type Malzeme, type Operasyon } from './kurallar.ts';
import { SURE_EN_COK, TERMIN_EN_COK_GUN } from './ortak.tsx';

// Tabloya yazılan ya da yapıştırılan metnin kataloga ve sayıya çevrilmesi. Belirsiz olan yazılmaz, nedeni söylenir; en yakını seçilmez.
export type Firma = NonNullable<DurumCevabi['fasonFirms']>[number];
// yok: metne hiçbir kayıt uymadı (belirsiz ya da kullanım dışı olandan ayrılır).
export type Cozum<T> = { deger: T } | { neden: string; yok?: true };
export const FIRE_EN_COK = 95;

const duz = (x: string): string => kucuk(x.trim()).replace(/ı/g, 'i').replace(/\s+/g, ' ');
// İki rakamın arasındaki ayırıcı anlamlıdır: "TRN 10" ile "TRN-10" aynıdır, "T-11" ile "T1-1" ayrı koddur, "Ø1,5" ile "Ø15" ayrı ölçüdür.
const kodSade = (x: string): string => x.trim().split(/(?<=\d)[^\p{L}\d]+(?=\d)/u).map(sade).join('-');

interface Aday<T> { oge: T; kodlar: readonly (string | null | undefined)[]; ad: string; aktif: boolean }
interface Dizin<T> { tur: string; basamaklar: ReadonlyMap<string, readonly Aday<T>[]>[] }
function dizinKur<T>(tur: string, adaylar: readonly Aday<T>[]): Dizin<T> {
  const kur = (anahtarlar: (a: Aday<T>) => string[]) => {
    const m = new Map<string, Aday<T>[]>();
    for (const a of adaylar) for (const k of new Set(anahtarlar(a))) if (k !== '') { const l = m.get(k); if (l) l.push(a); else m.set(k, [a]); }
    return m;
  };
  const kodlar = (a: Aday<T>) => a.kodlar.flatMap((x) => x ?? []);
  return { tur, basamaklar: [kur((a) => kodlar(a).map(duz)), kur((a) => kodlar(a).map(kodSade)), kur((a) => [duz(a.ad)]), kur((a) => [kodSade(a.ad)])] };
}
// Önce kod, sonra ad; her birinde önce olduğu gibi, sonra noktalamasız. İç kimlikle eşleşmez ("12" kodu 12 olandır, kimliği 12 olan değil).
function esle<T>(d: Dizin<T>, metin: string): Cozum<T> {
  for (const [i, anahtar] of [duz(metin), kodSade(metin), duz(metin), kodSade(metin)].entries()) {
    const uyan = d.basamaklar[i]?.get(anahtar) ?? [];
    if (uyan.length === 0) continue;
    const acik = uyan.filter((a) => a.aktif);
    if (acik.length === 1) return { deger: acik[0]!.oge };
    return { neden: acik.length > 1 ? `Birden çok ${d.tur} uyuyor (${acik.slice(0, 3).map((a) => a.kodlar.find(Boolean) ?? a.ad).join(', ')}); kodunu tam yaz` : `Bu ${d.tur} kullanım dışı` };
  }
  return { neden: `Böyle ${d.tur} yok`, yok: true };
}

export type Yer = { tur: 'istasyon'; id: string } | { tur: 'firma'; id: string } | { tur: 'fason' } | { tur: 'disKontrol' } | { tur: 'firmada' };
export interface TabloKatalogu {
  op: ReadonlyMap<string, Operasyon>;
  istasyon: ReadonlyMap<string, Istasyon>;
  firma: ReadonlyMap<string, Firma>;
  malzeme: ReadonlyMap<string, Malzeme>;
  // Kendi rotası olan kart adımın çıktısı olamaz.
  rotali: (malzemeId: string) => boolean;
  opDizini: Dizin<Operasyon>;
  // Rotada görünen kod ("TRN20") yalnız kısaltmadan kurulur.
  opKisaDizini: Dizin<Operasyon>;
  yerDizini: Dizin<Yer>;
  malzemeDizini: Dizin<Malzeme>;
}
export function tabloKatalogu(g: Pick<TabloKatalogu, 'op' | 'istasyon' | 'malzeme' | 'rotali'> & { firmalar: readonly Firma[] }): TabloKatalogu {
  const op = [...g.op.values()];
  return {
    op: g.op, istasyon: g.istasyon, malzeme: g.malzeme, rotali: g.rotali, firma: new Map(g.firmalar.map((f) => [f.id, f])),
    opDizini: dizinKur('operasyon', op.map((o) => ({ oge: o, kodlar: [o.code, o.abbr], ad: o.name, aktif: o.aktif }))),
    opKisaDizini: dizinKur('operasyon', op.map((o) => ({ oge: o, kodlar: [o.abbr ?? o.code], ad: '', aktif: o.aktif }))),
    yerDizini: dizinKur<Yer>('istasyon ya da fason firma', [
      ...[...g.istasyon.values()].map((x) => ({ oge: { tur: 'istasyon' as const, id: x.id }, kodlar: [x.code], ad: x.name, aktif: x.aktif })),
      ...g.firmalar.map((x) => ({ oge: { tur: 'firma' as const, id: x.id }, kodlar: [x.code], ad: x.name, aktif: true })),
    ]),
    malzemeDizini: dizinKur('malzeme', [...g.malzeme.values()].map((m) => ({ oge: m, kodlar: [m.code], ad: m.name, aktif: m.aktif !== false }))),
  };
}

export function opCoz(k: TabloKatalogu, metin: string): Cozum<Operasyon> {
  if (metin.trim() === '') return { neden: 'Operasyon yaz' };
  const s = esle(k.opDizini, metin);
  if ('deger' in s) return s;
  // Hat ve şerit operasyonu sırasıyla yazar ("TRN20"); oradan kopyalanan kod da tanınır. Sıra en az 10'dur: "FRZ5" süresi yapışık yazılmış operasyondur, FRZ sayılmaz.
  const kod = /^(\D*\p{L})\d{2,}$/u.exec(metin.trim())?.[1];
  const t = kod === undefined ? s : esle(k.opKisaDizini, kod);
  return 'deger' in t ? t : s;
}
export const FASON_METNI = 'Fason';
export const DIS_KONTROL_METNI = 'Dış kontrol';
export function yerCoz(k: TabloKatalogu, metin: string): Cozum<Yer> {
  if (sade(metin) === sade(FASON_METNI)) return { deger: { tur: 'fason' } };
  if (sade(metin) === sade(DIS_KONTROL_METNI)) return { deger: { tur: 'disKontrol' } };
  if (sade(metin) === sade(FIRMADA_MUAYENE_ADI)) return { deger: { tur: 'firmada' } };
  return esle(k.yerDizini, metin);
}
export function malzemeCoz(k: TabloKatalogu, metin: string, urunId: string, giren: boolean): Cozum<Malzeme> {
  if (metin.trim() === '') return { neden: 'Malzeme kodunu yaz' };
  const s = esle(k.malzemeDizini, metin);
  if ('neden' in s) return s;
  if (s.deger.id === urunId) return { neden: 'Ürün kendi rotasında giren ya da çıkan olamaz' };
  return giren && !girdiOlur(s.deger) ? { neden: 'Bu kart giren olamaz' } : s;
}
// Hücrede görünen ad geri okununca aynı karta gitmeli: kısaltması başka operasyonun koduysa kod, o da olmazsa ad yazılır.
export const opMetni = (k: TabloKatalogu, id: string): string => {
  const o = k.op.get(id);
  if (!o) return '';
  return [o.abbr, o.code, o.name].find((x) => { const s = x ? esle(k.opDizini, x) : null; return s !== null && 'deger' in s && s.deger.id === id; }) ?? o.abbr ?? o.code;
};
const yerAdi = (k: TabloKatalogu, yer: Extract<Yer, { id: string }>, kod: string | null, ad: string): string =>
  [kod, ad].find((x) => { const s = x ? esle(k.yerDizini, x) : null; return s !== null && 'deger' in s && 'id' in s.deger && s.deger.tur === yer.tur && s.deger.id === yer.id; }) ?? kod ?? ad;
export function yerMetni(k: TabloKatalogu, a: Adim): string {
  if (disKontrolMu(a)) return disKontrolAdi(a);
  if (fasonMu(a)) { const f = a.fasonId === null ? undefined : k.firma.get(a.fasonId); return f ? yerAdi(k, { tur: 'firma', id: f.id }, f.code, f.name) : FASON_METNI; }
  const i = a.stationId === null ? undefined : k.istasyon.get(a.stationId);
  return i ? yerAdi(k, { tur: 'istasyon', id: i.id }, i.code, i.name) : '';
}

export type SayiSutunu = 'haz' | 'isl' | 'deg' | 'gun' | 'fire' | 'adet';
const BIRIM: Readonly<Record<SayiSutunu, RegExp>> = { haz: /\s*dk$/i, isl: /\s*dk$/i, deg: /\s*dk$/i, gun: /\s*g[uü]n$/i, fire: /^%\s*|\s*%$/, adet: /\s*ad(et)?$/i };
export function sayiYazisi(sutun: SayiSutunu, metin: string): Cozum<number | null> {
  const m = metin.trim().replace(BIRIM[sutun], '');
  if (m === '') return sutun === 'adet' ? { neden: 'Miktar yaz' } : { deger: null };
  const n = sayiCoz(m);
  if (n === null || Number.isNaN(n)) return { neden: /^\d{1,3}(\.\d{3})+$/.test(m) ? `${m} belirsiz: ${m.replace(/\./g, '')} mi ${m.replace('.', ',')} mi? Noktasız ya da virgülle yaz` : 'Sayı yaz' };
  if (n < 0) return { neden: 'Eksi olamaz' };
  if (sutun === 'gun') return Number.isInteger(n) && n >= 1 && n <= TERMIN_EN_COK_GUN ? { deger: n } : { neden: `Gün 1 ile ${String(TERMIN_EN_COK_GUN)} arasında tam sayı olmalı` };
  if (sutun === 'fire') return n <= FIRE_EN_COK ? { deger: n } : { neden: `Fire en çok %${String(FIRE_EN_COK)} olabilir` };
  if (sutun === 'isl' && n === 0) return { neden: 'İşlem süresi sıfır olamaz' };
  if (sutun === 'adet' && n === 0) return { neden: 'Miktar sıfırdan büyük olmalı' };
  return n <= SURE_EN_COK ? { deger: n } : { neden: `En çok ${sayi(SURE_EN_COK)} olabilir` };
}

export const sayiMetni = (n: number | null | undefined): string => (n === null || n === undefined ? '' : String(Math.round(n * 10_000) / 10_000).replace('.', ','));

// Tek hücrede malzeme listesi: "HM-1 x2; YM-3". Miktarı yazılmayan 1'dir.
export const kalemMetni = (k: TabloKatalogu, l: readonly { itemId: string; qty: number }[]): string => l.map((x) => `${k.malzeme.get(x.itemId)?.code ?? '?'} x${sayiMetni(x.qty)}`).join('; ');
export function kalemListesi(k: TabloKatalogu, metin: string, urunId: string, giren: boolean): Cozum<{ itemId: string; qty: number }[]> {
  const l: { itemId: string; qty: number }[] = [];
  for (const p of metin.split(/[;\n]/).map((x) => x.trim()).filter((x) => x !== '')) {
    // Kartın adı da "x sayı" ile bitebilir ("Lama 40 x 10"): önce metnin bütünü aranır, yoksa sonu miktardır.
    const tam = malzemeCoz(k, p, urunId, giren);
    const t = 'neden' in tam && tam.yok ? /^(.*\S)\s+[x×]\s*([\d.,]+)$/i.exec(p) : null;
    const m = t === null ? tam : malzemeCoz(k, t[1]!, urunId, giren);
    if ('neden' in m) return { neden: `${t?.[1] ?? p}: ${m.neden}` };
    const n = t === null ? { deger: 1 } : sayiYazisi('adet', t[2]!);
    if ('neden' in n) return { neden: `${m.deger.code}: ${n.neden}` };
    if (l.some((x) => x.itemId === m.deger.id)) return { neden: `${m.deger.code} iki kez yazılmış` };
    l.push({ itemId: m.deger.id, qty: n.deger ?? 1 });
  }
  return { deger: l };
}

export function dalHarfleri(metin: string, izinli: readonly string[]): Cozum<string[]> {
  const l = metin.toLocaleUpperCase('tr').split(/[\s,;]+/).filter((x) => x !== '');
  const yanlis = l.find((x) => !izinli.includes(x));
  return yanlis === undefined ? { deger: [...new Set(l)].sort() } : { neden: `Dal ${izinli[0] ?? 'A'} ile ${izinli.at(-1) ?? 'H'} arasında bir harf olmalı` };
}
