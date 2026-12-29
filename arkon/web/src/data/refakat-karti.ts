/* Refakat kartı (kart #156, Soru 134, 1337 a): iş üç yoldan kartla açılır: sıradaki işin altında istasyonda satırı olan kartlardan "Aç",
   Üretim Terminali'nde el okuyucuyla kartın okutulması ya da Malzeme Teslim'de kart okutulup "İş emrini aç" (CORE adresi
   `?emir=<id>&kart=<id>`). Kart seçilmezse iş kartsız açılır;
   kartı stok sayımdan bulur. Seçilen kart işin üzerinde durur (`kart`) ve her sayım satırına `refakatPartisiId` olarak yazılır. */
import { tmiPlani } from './tmi-plan';

// Sunucunun verdiği kart (GET /arkon/refakat-kartlari). İstisna kartının lotu yoktur; sayılan ve sınır bilinmiyorsa null (Soru 132).
export interface RefakatKarti {
  id: number; uretimEmriId: number; etiket: string; lotNo: string | null;
  malzemeKod: string | null; malzemeAd: string | null; birim: string | null; verilen: string;
  istasyondaSatirVar: boolean; sayilan: number | null; sinir: number | null;
  // 3337-3 a: kartın sabit adedi ve bu adımdaki dağılımı; eski sunucu ve adetsiz kartta yok ya da null.
  adet?: number | null; dagilim?: { adet: number; saglam: number; hurda: number; kolda?: number; islemde: number } | null;
  // Numaralı üretim lotunun kartı; eski sunucuda yok.
  uretimLotu?: boolean;
}

// Terminal işin altında yalnız bu istasyonda satırı olan kartları gösterir.
export const istasyondakiKartlar = (kartlar: readonly RefakatKarti[], emirId: number | null): RefakatKarti[] =>
  emirId === null ? [] : kartlar.filter((k) => k.uretimEmriId === emirId && k.istasyondaSatirVar);

// Sınır yumuşak kilittir (Soru 132): dolunca söylenir, sayım durmaz. Sınırı bilinmeyen kart için sınır gösterilmez.
export const sinirMetni = (k: Pick<RefakatKarti, 'sayilan' | 'sinir'>): string | null =>
  k.sayilan === null || k.sinir === null ? null : `${k.sayilan} / ${k.sinir}`;
// Toplam sabit (3337-3 a): "Kart 30 · sağlam 12 · hurda 1 · işlemde 17"; kola parça gittiyse "· kolda 4" de yazılır. Dağılımı olmayan kartta null.
export const dagilimMetni = (k: Pick<RefakatKarti, 'dagilim'>): string | null => {
  const d = k.dagilim;
  if (!d) return null;
  return `Kart ${d.adet} · sağlam ${d.saglam} · hurda ${d.hurda}${d.kolda ? ` · kolda ${d.kolda}` : ''} · işlemde ${d.islemde}`;
};
export const kartDoldu = (k: Pick<RefakatKarti, 'sayilan' | 'sinir'>): boolean => k.sayilan !== null && k.sinir !== null && k.sayilan >= k.sinir;

// Sayım satırının kart alanı; kartsız işte alan yazılmaz (sunucu kartsız sayımı stokta kartla eşler).
export const sayimKartAlani = (kart: unknown): { refakatPartisiId: number } | null =>
  typeof kart === 'number' && Number.isInteger(kart) && kart > 0 ? { refakatPartisiId: kart } : null;

// 4706: kart okutulmadı, terminal istasyondaki tek malzemeden bulduysa `kartSistemden` da gider: başlatmanın izi bunu ayırır, sayım o lotu kişinin
// seçtiği lot saymaz (5511).
export const isinKartAlani = (is: { kart?: unknown; kartSistemden?: unknown }): { refakatPartisiId: number; kartSistemden?: true } | null => {
  const kart = sayimKartAlani(is.kart);
  return kart !== null && is.kartSistemden === true ? { ...kart, kartSistemden: true } : kart;
};

// 3337-2 a: çalışmaya geçiş kaydı işin kartını ya da yetkilinin kartsız gerekçesini taşır; sunucu adımın ilk başlatmasında denetler.
// 3771 a: kart da gerekçe de yoksa yetkilinin telefondan verdiği izin kimliği taşınır.
export function baslatmaKartAlani(is: { kart?: unknown; kartSistemden?: unknown; kartsizGerekce?: unknown; kartsizIzinId?: unknown }): { refakatPartisiId: number; kartSistemden?: true } | { kartsizGerekce: string } | { kartsizIzinId: number } | Record<string, never> {
  const kart = isinKartAlani(is);
  if (kart) return kart;
  if (typeof is.kartsizIzinId === 'number' && Number.isInteger(is.kartsizIzinId) && is.kartsizIzinId > 0) return { kartsizIzinId: is.kartsizIzinId };
  return typeof is.kartsizGerekce === 'string' && is.kartsizGerekce.trim() !== '' ? { kartsizGerekce: is.kartsizGerekce } : {};
}

// Sorulacak emirler: bitmemiş işlerin emirleri, tekrarsız ve sıralı (sorgu anahtarı değişmeden yeniden okunmaz); sunucu en çok 50 alır.
export const AZAMI_KART_EMRI = 50;
// Sayılan ve sınır sayımla değişir; liste dakikada bir yenilenir (yumuşak kilit, anlık olması gerekmez).
export const KART_YENILEME_MS = 60_000;
export function kartEmirleri(isler: readonly { state?: string; emirId: number | null }[]): number[] {
  const l = [...new Set(isler.filter((x) => x.state !== 'done' && x.emirId !== null).map((x) => x.emirId as number))].sort((a, b) => a - b);
  return l.slice(0, AZAMI_KART_EMRI);
}

interface RefakatPaketi { id?: unknown; machine?: string; no?: string; tmi?: { emirId?: number; opNo?: number; plan?: unknown } | null }
interface RefakatIsi { no?: string; state?: string; pkg?: RefakatPaketi | null }

export type RefakatSonucu = { tur: 'ac'; sira: number } | { tur: 'baska-istasyon'; istasyon: string | null } | { tur: 'yok' };

// Kart #1062 kararı: emrin bu istasyondaki sıradaki bitmemiş işi açılır, başlatılmaz. Karar yalnız okur, kayıt yazmaz.
export function refakatIsi(emirId: number, isler: readonly RefakatIsi[], paketler: readonly RefakatPaketi[]): RefakatSonucu {
  // Rotalı emirde iş emri paketi (`tmi.emirId`), rotasız emirde emir paketi (`tmi-ue-<id>`), emir-secimi.ts emirSirasi gibi.
  const emrin = (p: RefakatPaketi | null | undefined): boolean => !!p && (p.tmi?.emirId === emirId || p.id === `tmi-ue-${emirId}`);
  const sira = isler.findIndex((x) => emrin(x.pkg) && x.state !== 'done');
  if (sira >= 0) return { tur: 'ac', sira };
  // Ne sırada ne pakette izi olan emir bu cihazda bilinmiyor: "bu istasyonda işi yok" demek yanıltır.
  if (!isler.some((x) => emrin(x.pkg)) && !paketler.some(emrin)) return { tur: 'yok' };
  // Bu istasyonda bitmemiş işi yok: emrin bitmemiş işlerinden en küçük operasyon numaralısının istasyonu söylenir. Sunucu bitmiş iş
  // emrinin paketinde planı boş bırakır (tmi-plan.ts); bu istasyonda bitirilen iş de sayılmaz.
  const bitenler = new Set(isler.filter((x) => x.state === 'done' && x.pkg).map((x) => x.pkg));
  const sonraki = paketler
    .filter((p) => emrin(p) && !bitenler.has(p) && tmiPlani(p as Parameters<typeof tmiPlani>[0]) !== null)
    .sort((a, b) => (a.tmi?.opNo ?? 0) - (b.tmi?.opNo ?? 0))[0];
  return { tur: 'baska-istasyon', istasyon: sonraki?.machine ?? null };
}

// 4704: istenen iş emrinin (`?is=`) bu istasyondaki bitmemiş işi. Paylaşılmış işte paket adı pay ekiyle biter (`tmi-ie-<id>-p2`). Burada
// değilse aynı emrin başka adımı açılmaz; paketi biliniyorsa istasyonu söylenir.
export function isEmriIsi(isEmriId: number, isler: readonly RefakatIsi[], paketler: readonly RefakatPaketi[]): RefakatSonucu {
  const kendisi = (p: RefakatPaketi | null | undefined): boolean => typeof p?.id === 'string' && (p.id === `tmi-ie-${isEmriId}` || p.id.startsWith(`tmi-ie-${isEmriId}-p`));
  const sira = isler.findIndex((x) => kendisi(x.pkg) && x.state !== 'done');
  if (sira >= 0) return { tur: 'ac', sira };
  const paket = paketler.find(kendisi);
  return paket === undefined ? { tur: 'yok' } : { tur: 'baska-istasyon', istasyon: isler.some((x) => kendisi(x.pkg)) ? null : paket.machine ?? null };
}

// 2928 a: terminalde okutulan kart işi yalnız belirsizlik yoksa açar. Belirsiz: emrin burada birden çok bitmemiş işi var, başka iş
// çalışıyor ya da istasyon insanlı (montaj gibi; Atölye görüşü: tek eşleşmede de tek dokunuşla onay). Seçimde çalışan iş kendiliğinden
// durmaz; geçiş penceresi yine sorar. Emrin burada işi yoksa (montaja gelen alt parça karti) kart yalnız teslim alınır.
export type KartSecimNedeni = 'cok-is' | 'calisan-is' | 'insanli' | 'montaj-girdisi';
export type KartOkutmaKarari =
  | { tur: 'ac'; sira: number }
  | { tur: 'sec'; adaylar: number[]; neden: KartSecimNedeni }
  | { tur: 'yalniz-teslim'; istasyon: string | null }
  | { tur: 'yok' };
export function kartOkutmaKarari(
  emirId: number, isler: readonly RefakatIsi[], paketler: readonly RefakatPaketi[], g: { acikSira: number; insanli: boolean; girdiAdaylari?: readonly number[] },
): KartOkutmaKarari {
  const emrin = (p: RefakatPaketi | null | undefined): boolean => !!p && (p.tmi?.emirId === emirId || p.id === `tmi-ue-${emirId}`);
  const adaylar = isler.flatMap((x, i) => (emrin(x.pkg) && x.state !== 'done' ? [i] : []));
  if (adaylar.length === 0) {
    // 2933 a: ayrı emirle üretilen alt parçanın emrinin burada işi yoksa parçayı girdi olarak kullanan bitmemiş işler önerilir.
    const girdi = [...new Set(g.girdiAdaylari ?? [])].filter((i) => isler[i] !== undefined && isler[i]!.state !== 'done');
    if (girdi.length > 0) return { tur: 'sec', adaylar: girdi.sort((a, b) => a - b), neden: 'montaj-girdisi' };
    const r = refakatIsi(emirId, isler, paketler);
    return r.tur === 'yok' ? r : { tur: 'yalniz-teslim', istasyon: r.tur === 'baska-istasyon' ? r.istasyon : null };
  }
  if (adaylar.length > 1) return { tur: 'sec', adaylar, neden: 'cok-is' };
  const sira = adaylar[0]!;
  if (sira === g.acikSira) return { tur: 'ac', sira };
  if (isler.some((x, i) => i !== sira && x.state === 'running')) return { tur: 'sec', adaylar, neden: 'calisan-is' };
  if (g.insanli) return { tur: 'sec', adaylar, neden: 'insanli' };
  return { tur: 'ac', sira };
}

// 2933 a: kartla gelen parçanın malzemesi istasyondaki hangi işlerin rota girdisi. Eşleşme yalnız malzemeyle; karta bağ yazılmaz.
export function girdiAdaylari(parcaMalzemeleri: readonly number[], isGirdileri: readonly { sira: number; malzemeIdler: readonly number[] }[]): number[] {
  const parca = new Set(parcaMalzemeleri);
  return isGirdileri.filter((x) => x.malzemeIdler.some((m) => parca.has(m))).map((x) => x.sira);
}
