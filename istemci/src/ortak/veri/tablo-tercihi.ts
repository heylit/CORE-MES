import { useCallback, useEffect, useSyncExternalStore } from 'react';

// Tablo görünümü (3748): satır aralığı bütün tablolar için tek tercihtir, gizlenen sütunlar tabloya göre saklanır.
// Tercih tarayıcıdadır; sunucuya yazılmaz. Depolama kapalıysa bellekte kalır ve sayfa yenilenince düşer.
export type Yogunluk = 'rahat' | 'yogun';

const YOGUNLUK_ANAHTARI = 'tmi:tablo:yogunluk';
const sutunAnahtari = (tablo: string): string => `tmi:tablo:sutun:${tablo}`;
const grupAnahtari = (tablo: string): string => `tmi:tablo:grup:${tablo}`;

const bellek = new Map<string, string | null>();
const dinleyiciler = new Set<() => void>();
const abone = (d: () => void): (() => void) => { dinleyiciler.add(d); return () => { dinleyiciler.delete(d); }; };

function oku(anahtar: string): string | null {
  if (bellek.has(anahtar)) return bellek.get(anahtar) ?? null;
  let deger: string | null = null;
  try { deger = localStorage.getItem(anahtar); } catch { /* depolama kapalı */ }
  bellek.set(anahtar, deger);
  return deger;
}

function yaz(anahtar: string, deger: string | null): void {
  bellek.set(anahtar, deger);
  try {
    if (deger === null) localStorage.removeItem(anahtar);
    else localStorage.setItem(anahtar, deger);
  } catch { /* depolama kapalı; bellekte kalır */ }
  dinleyiciler.forEach((d) => d());
}

// Seçilmemişse null: cihazın varsayılan aralığı (dokunmatikte geniş, farede dar) geçerlidir.
export function useYogunluk(): [Yogunluk | null, (y: Yogunluk | null) => void] {
  const deger = useSyncExternalStore(abone, () => oku(YOGUNLUK_ANAHTARI));
  const secili: Yogunluk | null = deger === 'rahat' || deger === 'yogun' ? deger : null;
  const degistir = useCallback((y: Yogunluk | null) => { yaz(YOGUNLUK_ANAHTARI, y); }, []);
  return [secili, degistir];
}

// Saklanan değer virgülle ayrılmış sütun anahtarlarıdır; aynı dizgi aynı kümeyi verir, böylece çizim kararlı kalır.
const kumeler = new Map<string, ReadonlySet<string>>();
const BOS: ReadonlySet<string> = new Set();
function kume(deger: string | null): ReadonlySet<string> {
  if (!deger) return BOS;
  let k = kumeler.get(deger);
  if (!k) { k = new Set(deger.split(',').filter(Boolean)); kumeler.set(deger, k); }
  return k;
}

// Tablo adı yoksa hiçbir sütun gizli değildir (kancanın koşulsuz çağrılabilmesi için).
export function useGizliSutunlar(tablo: string | null): [ReadonlySet<string>, (anahtar: string, gizli: boolean) => void] {
  const deger = useSyncExternalStore(abone, () => (tablo === null ? null : oku(sutunAnahtari(tablo))));
  const gizli = kume(deger);
  const degistir = useCallback((anahtar: string, gizle: boolean) => {
    if (tablo === null) return;
    const yeni = new Set(kume(oku(sutunAnahtari(tablo))));
    if (gizle) yeni.add(anahtar); else yeni.delete(anahtar);
    yaz(sutunAnahtari(tablo), yeni.size ? [...yeni].sort().join(',') : null);
  }, [tablo]);
  return [gizli, degistir];
}

// 3797: tablonun seçili gruplaması. Saklanan değer seçeneğin anahtarı ya da 'yok'; hiç seçilmemişse null (ekranın varsayılanı geçer).
export function useGrupSecimi(tablo: string | null): [string | null, (secim: string) => void] {
  const deger = useSyncExternalStore(abone, () => (tablo === null ? null : oku(grupAnahtari(tablo))));
  const degistir = useCallback((secim: string) => { if (tablo !== null) yaz(grupAnahtari(tablo), secim); }, [tablo]);
  return [deger, degistir];
}

// 3881: veri ızgarası düzeni (sütun sırası, genişlik, sabitleme), tabloya göre. Bozuk ya da eski biçimli değer yok sayılır.
export type SutunSabiti = 'sol' | 'sag' | 'yok';
export interface TabloDuzeni {
  sira: readonly string[];
  genislik: Readonly<Record<string, number>>;
  sabit: Readonly<Record<string, SutunSabiti>>;
}
export const BOS_DUZEN: TabloDuzeni = { sira: [], genislik: {}, sabit: {} };
const duzenAnahtari = (tablo: string): string => `tmi:tablo:duzen:${tablo}`;
const duzenler = new Map<string, TabloDuzeni>();

const nesneMi = (d: unknown): d is Record<string, unknown> => typeof d === 'object' && d !== null && !Array.isArray(d);

export function duzenCoz(deger: string | null): TabloDuzeni {
  if (!deger) return BOS_DUZEN;
  const hazir = duzenler.get(deger);
  if (hazir) return hazir;
  let ham: unknown = null;
  try { ham = JSON.parse(deger); } catch { /* bozuk değer */ }
  if (!nesneMi(ham)) return BOS_DUZEN;
  const sira = Array.isArray(ham.sira) ? ham.sira.filter((a): a is string => typeof a === 'string') : [];
  const genislik: Record<string, number> = {};
  if (nesneMi(ham.genislik)) {
    for (const [a, g] of Object.entries(ham.genislik)) if (typeof g === 'number' && Number.isFinite(g) && g > 0) genislik[a] = Math.round(g);
  }
  const sabit: Record<string, SutunSabiti> = {};
  if (nesneMi(ham.sabit)) {
    for (const [a, y] of Object.entries(ham.sabit)) if (y === 'sol' || y === 'sag' || y === 'yok') sabit[a] = y;
  }
  const duzen = { sira, genislik, sabit };
  duzenler.set(deger, duzen);
  return duzen;
}

const duzenBos = (d: TabloDuzeni) => d.sira.length === 0 && Object.keys(d.genislik).length === 0 && Object.keys(d.sabit).length === 0;

export function useTabloDuzeni(tablo: string | null): [TabloDuzeni, (duzen: TabloDuzeni | null) => void] {
  const deger = useSyncExternalStore(abone, () => (tablo === null ? null : oku(duzenAnahtari(tablo))));
  const duzen = duzenCoz(deger);
  const degistir = useCallback((yeni: TabloDuzeni | null) => {
    if (tablo !== null) yaz(duzenAnahtari(tablo), yeni === null || duzenBos(yeni) ? null : JSON.stringify(yeni));
  }, [tablo]);
  return [duzen, degistir];
}

// 3881: tabloya göre kayıtlı görünümler. Değer ekranındır (süzgeç, sıralama, düzen); burada yalnız ad ve JSON olarak saklanır.
export interface KayitliGorunum { ad: string; deger: unknown }
// 3927: kayıtlı görünüm arama metni ve süzgeç taşır; aynı tarayıcıyı paylaşan kişiler birbirininkini görmesin diye kullanıcıya
// göre saklanır. Kullanıcısız eski anahtar (3881) kimin olduğu bilinmediğinden kimseye taşınmaz, silinir.
const gorunumAnahtari = (kullanici: number, tablo: string): string => `tmi:kullanici:${String(kullanici)}:tablo:gorunumler:${tablo}`;
const eskiGorunumAnahtari = (tablo: string): string => `tmi:tablo:gorunumler:${tablo}`;
const gorunumListeleri = new Map<string, readonly KayitliGorunum[]>();
const BOS_LISTE: readonly KayitliGorunum[] = [];

function gorunumCoz(deger: string | null): readonly KayitliGorunum[] {
  if (!deger) return BOS_LISTE;
  const hazir = gorunumListeleri.get(deger);
  if (hazir) return hazir;
  let ham: unknown = null;
  try { ham = JSON.parse(deger); } catch { /* bozuk değer */ }
  const liste = Array.isArray(ham)
    ? ham.filter((g): g is KayitliGorunum => nesneMi(g) && typeof g.ad === 'string' && g.ad.trim() !== '' && 'deger' in g)
    : [];
  gorunumListeleri.set(deger, liste);
  return liste;
}

// Kullanıcı bilinmiyorsa (oturum yok) liste boştur ve saklanmaz.
export function useKayitliGorunumler(
  tablo: string, kullanici: number | null,
): [readonly KayitliGorunum[], (liste: readonly KayitliGorunum[]) => void] {
  const deger = useSyncExternalStore(abone, () => (kullanici === null ? null : oku(gorunumAnahtari(kullanici, tablo))));
  const liste = gorunumCoz(deger);
  useEffect(() => { if (oku(eskiGorunumAnahtari(tablo)) !== null) yaz(eskiGorunumAnahtari(tablo), null); }, [tablo]);
  const degistir = useCallback((yeni: readonly KayitliGorunum[]) => {
    if (kullanici !== null) yaz(gorunumAnahtari(kullanici, tablo), yeni.length ? JSON.stringify(yeni) : null);
  }, [tablo, kullanici]);
  return [liste, degistir];
}

// Testlerin birbirini etkilememesi için.
export function tabloTercihleriniSifirla(): void { bellek.clear(); }
