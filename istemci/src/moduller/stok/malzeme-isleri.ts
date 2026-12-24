import type { GelecekSepetCevabi, IsMalzemeleriCevabi, MalzemeIstegi, Teslim } from '#paylasilan/sozlesme/stok.ts';
import type { RozetTonu } from '../../ortak/arayuz/index.ts';
import type { KontrolIsi } from './kontrol-kurallar.ts';
import { acikIstek, eldekiMalzeme, isteMiktari, malzemeYetiyor } from './is-malzeme-durumu.ts';

// Okut'un malzeme ekranları iş iş gruplanır (4843, kullanıcı A'yı seçti): operatörde satır iş, depocuda gideceği ya da geldiği yerdir. Büyük
// kart satır açılınca çizilir; satır, basınca yazılacak malzemeyi ve sayısını kendi üstünde söyler.
export type KartEylemi = 'al' | 'iste' | 'gonder';
export interface MalzemeKarti<C = unknown> {
  anahtar: string;
  isId: number | null; isAd: string | null; isNo: string | null;
  yer: string;
  ad: string; miktar: string;
  durum: string; ton: RozetTonu;
  eylem: KartEylemi | null;
  // Toplu düğmenin yazacağı satır; büyük kartın düğmesi kendi komutunu kurar.
  isi: KontrolIsi | null;
  // Büyük kartı çizen; saf kurallar içine bakmaz.
  ciz: C;
}
export interface IsGrubu<C = unknown> { anahtar: string; baslik: string; alt: string | null; simdi: boolean; kartlar: MalzemeKarti<C>[] }
export interface IsBolumu<C = unknown> { anahtar: string; baslik: string; gruplar: IsGrubu<C>[]; kapali?: boolean }

export const ISSIZ = 'İşi belli olmayan';
// Toplu düğme yalnız yazacağı her malzeme satırda yazılıyken çıkar; fazlasında önce kart açılır.
export const TOPLU_SINIRI = 3;

export function iseGore<C>(kartlar: readonly MalzemeKarti<C>[], simdi: ReadonlySet<number> = new Set()): IsGrubu<C>[] {
  const g = new Map<number | null, MalzemeKarti<C>[]>();
  for (const k of kartlar) g.set(k.isId, [...(g.get(k.isId) ?? []), k]);
  return [...g].map(([id, l]) => {
    // Aynı işin satırları ayrı uçlardan gelir; adı bilen satır bütün gruba yeter. Ad yoksa emir no yazılır, uydurulmaz.
    const ad = l.find((k) => k.isAd !== null)?.isAd ?? null;
    const no = l.find((k) => k.isNo !== null)?.isNo ?? null;
    return { anahtar: `is-${String(id)}`, baslik: id === null ? ISSIZ : ad ?? no ?? `İş #${String(id)}`, alt: id === null || ad === null ? null : no, simdi: id !== null && simdi.has(id), kartlar: l };
  }).sort((a, b) => Number(b.simdi) - Number(a.simdi) || Number(a.anahtar === 'is-null') - Number(b.anahtar === 'is-null'));
}
// `on`: aynı yer iki bölümde de varsa satırların açık hâli karışmasın.
export function yereGore<C>(kartlar: readonly MalzemeKarti<C>[], on = 'yer'): IsGrubu<C>[] {
  const g = new Map<string, MalzemeKarti<C>[]>();
  for (const k of kartlar) g.set(k.yer, [...(g.get(k.yer) ?? []), k]);
  return [...g].map(([yer, l]) => {
    const isler = new Set(l.flatMap((k) => (k.isId === null ? [] : [k.isId]))).size;
    return { anahtar: `${on}-${yer}`, baslik: yer, alt: `${isler > 0 ? `${String(isler)} iş · ` : ''}${String(l.length)} malzeme`, simdi: false, kartlar: l };
  }).sort((a, b) => b.kartlar.length - a.kartlar.length || a.baslik.localeCompare(b.baslik, 'tr'));
}

// Türkçe büyük-küçük harf (I/ı, İ/i) aynı sayılır.
const duz = (m: string): string => m.toLocaleLowerCase('tr');
export const kartUyar = (k: MalzemeKarti, ara: string): boolean => {
  const a = duz(ara.trim());
  return a === '' || duz([k.ad, k.isAd, k.isNo, k.yer].filter(Boolean).join(' ')).includes(a);
};
// İşin bir malzemesi uyuyorsa iş bütün malzemesiyle kalır: toplu düğme aramanın gizlediği satırı yazmasın.
export const isleriSuz = <C>(gruplar: readonly IsGrubu<C>[], ara: string): IsGrubu<C>[] => gruplar.filter((g) => g.kartlar.some((k) => kartUyar(k, ara)));

export interface TopluEylem { eylem: KartEylemi; isler: KontrolIsi[] }
export function topluEylem(g: IsGrubu): TopluEylem | null {
  const yapilacak = g.kartlar.filter((k) => k.eylem !== null);
  const ilk = yapilacak[0];
  if (!ilk || yapilacak.length > TOPLU_SINIRI || yapilacak.some((k) => k.eylem !== ilk.eylem || k.isi === null)) return null;
  return { eylem: ilk.eylem!, isler: yapilacak.map((k) => k.isi!) };
}
// Kapalı satırda yazılan malzemeler: yapılacaklar; yapılacak yoksa tek malzemelik satırın kendisi.
export function satirdaYazilan<C>(g: IsGrubu<C>): MalzemeKarti<C>[] {
  const l = g.kartlar.filter((k) => k.eylem !== null || g.kartlar.length === 1);
  return l.length > TOPLU_SINIRI ? [] : l;
}
export function durumSayilari(g: IsGrubu): { durum: string; ton: RozetTonu; sayi: number }[] {
  const s = new Map<string, { durum: string; ton: RozetTonu; sayi: number }>();
  for (const k of g.kartlar) { const v = s.get(k.durum); if (v) v.sayi += 1; else s.set(k.durum, { durum: k.durum, ton: k.ton, sayi: 1 }); }
  const l = [...s.values()];
  return l.length > 1 ? l.filter((x) => x.durum !== BURADA) : l;
}

export const BURADA = 'Burada', EKSIK = 'Eksik', ISTENDI = 'İstendi', GELDI = 'Geldi', HAZIR = 'Hazır', YOLDA = 'Yolda';
export function gelenBolumleri<C>(gruplar: readonly IsGrubu<C>[]): IsBolumu<C>[] {
  const geldi = (g: IsGrubu) => g.kartlar.some((k) => k.eylem === 'al');
  const eksik = (g: IsGrubu) => g.kartlar.some((k) => k.durum === EKSIK || k.durum === ISTENDI || k.durum === YOLDA);
  const oteki = gruplar.filter((g) => !g.simdi);
  // Tek iş varsa kapalı bölüm onu iki dokunuş geriye atar.
  const kapali = gruplar.length > 1;
  return [
    { anahtar: 'simdi', baslik: 'Şimdiki iş', gruplar: gruplar.filter((g) => g.simdi) },
    { anahtar: 'gelen', baslik: 'Malzemesi gelen işler', gruplar: oteki.filter(geldi) },
    { anahtar: 'eksik', baslik: 'Malzemesi eksik işler', gruplar: oteki.filter((g) => !geldi(g) && eksik(g)), kapali },
    { anahtar: 'tamam', baslik: 'Malzemesi tamam', gruplar: oteki.filter((g) => !geldi(g) && !eksik(g)), kapali },
  ].filter((b) => b.gruplar.length > 0);
}

type Is = IsMalzemeleriCevabi['isler'][number];
type IsMalzemesi = Is['malzemeler'][number];
// İşin girdisinin hâli. Gelen teslim ya da önceki istasyonda bekleyen parça eksiği karşılıyorsa girdi ayrıca gösterilmez: aynı malzeme için hem
// "Teslim al" hem "İste" çıkmasın. Yoldaki yalnız bir kısmını karşılıyorsa ikisi de durur; istenen miktar yoldakini düşer (isteMiktari).
// Eksiği karşılayan teslim bu kişinin gelenlerinde görünmeyebilir (birleşmiş emrin başka kolu, başka alıcı): girdi `yolda` diye durur, istenmez.
export function girdiHali(m: IsMalzemesi, uretimEmriId: number, gelenler: readonly Teslim[], bekleyenler: GelecekSepetCevabi['satirlar']): { hal: 'tamam' | 'gelende' | 'istendi' | 'yolda' | 'eksik'; yolda: number } {
  const yolda = [...gelenler, ...bekleyenler].filter((x) => x.uretimEmriId === uretimEmriId && x.malzemeId === m.malzemeId).reduce((t, x) => t + Number(x.miktar), 0);
  if (malzemeYetiyor(m)) return { hal: 'tamam', yolda };
  if (yolda > 0 && yolda + 1e-9 >= Number(m.gereken) - eldekiMalzeme(m)) return { hal: 'gelende', yolda };
  if (m.istek !== null && acikIstek(m.istek.durum)) return { hal: 'istendi', yolda };
  return { hal: Number(isteMiktari(m)) === 0 ? 'yolda' : 'eksik', yolda };
}

// Depo isteği buradan teslim edilir mi (Hazırlık'taki "Teslim et" ile aynı koşul): hazırlanan ya da toplama listesindeki isteğin lotu doğmuştur,
// tamamı yolda olanın işi bitmiştir.
const VERILEBILIR: readonly MalzemeIstegi['durum'][] = ['acik', 'stok_yok', 'hazirlaniyor'];
export const istekVerilir = (i: MalzemeIstegi): boolean => VERILEBILIR.includes(i.durum) && i.toplamaId === null && (!i.yoldaTeslim || !!i.yoldaKismi);
