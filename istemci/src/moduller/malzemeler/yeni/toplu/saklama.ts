// Yarım tablo kişinin tarayıcısında 7 gün durur (kişi kimliğiyle ayrı anahtarda). Saklanan yalnız kişinin yazdığıdır; sunucudan gelen veri girmez.
// Aynı tabloyu iki sekme birden yazmasın diye tabloyu bir sekme tutar.
import { SUTUNLAR, SATIR_SINIRI, bosSatir, doluMu, type Alan, type TopluSatir } from './kurallar.ts';

const ON_EK = 'tmi-malzemeler-toplu-';
const SURUM = 1;
export const SAKLAMA_MS = 7 * 24 * 60 * 60 * 1000;
// Arka plandaki sekmenin zamanlayıcısı dakikada bire düşer; tutan sekme ancak bundan uzun susarsa kapanmış sayılır.
export const SEKME_SUSMA_MS = 150_000;
export const NABIZ_MS = 20_000;

const tabloAnahtari = (kisiId: number) => `${ON_EK}${String(kisiId)}`;
export const sekmeAnahtari = (kisiId: number) => `${ON_EK}sekme-${String(kisiId)}`;

type SakliSatir = Pick<TopluSatir, 'h' | 'gerekce' | 'gerekceAd' | 'kart' | 'ret' | 'farkli'>;
interface Sakli { surum: number; t: number; satirlar: SakliSatir[] }

const nesneMi = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const metinYaDaYok = (v: unknown): boolean => v === undefined || typeof v === 'string';
const satirMi = (v: unknown): v is SakliSatir => nesneMi(v) && nesneMi(v['h']) && Object.entries(v['h']).every(([k, x]) => k in SUTUNLAR && typeof x === 'string')
  && metinYaDaYok(v['gerekce']) && metinYaDaYok(v['kart']) && metinYaDaYok(v['ret']) && (v['farkli'] === undefined || v['farkli'] === true) && (v['gerekceAd'] === undefined || v['gerekceAd'] === true);
function coz(ham: string | null, simdi: number): Sakli | null {
  if (ham === null) return null;
  try {
    const v: unknown = JSON.parse(ham);
    return nesneMi(v) && v['surum'] === SURUM && typeof v['t'] === 'number' && simdi - v['t'] < SAKLAMA_MS && Array.isArray(v['satirlar']) && v['satirlar'].every(satirMi)
      ? (v as unknown as Sakli) : null;
  } catch { return null; }
}

// Süresi dolan ya da biçimi eski kayıtlar kimin olursa olsun silinir.
export function eskileriTemizle(simdi = Date.now()): void {
  try {
    const l = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k !== null && /^tmi-malzemeler-toplu-\d+$/.test(k));
    for (const k of l) if (coz(localStorage.getItem(k!), simdi) === null) localStorage.removeItem(k!);
  } catch { /* depo kapalı */ }
}

export function tabloOku(kisiId: number, simdi = Date.now()): TopluSatir[] {
  try {
    return (coz(localStorage.getItem(tabloAnahtari(kisiId)), simdi)?.satirlar ?? []).slice(0, SATIR_SINIRI).map((s) => ({ ...bosSatir(), ...s, h: s.h as Partial<Record<Alan, string>> }));
  } catch { return []; }
}

// Yazılamazsa (depo kapalı ya da dolu) false; tablo yine çalışır.
export function tabloSakla(kisiId: number, satirlar: readonly TopluSatir[], simdi = Date.now()): boolean {
  const l = satirlar.filter((s) => s.kod === undefined && doluMu(s)).map((s): SakliSatir => ({
    h: s.h, ...(s.gerekce === undefined ? {} : { gerekce: s.gerekce }), ...(s.gerekceAd ? { gerekceAd: true } : {}), ...(s.kart === undefined ? {} : { kart: s.kart }), ...(s.ret === undefined ? {} : { ret: s.ret }), ...(s.farkli ? { farkli: true } : {}),
  }));
  try {
    if (l.length === 0) localStorage.removeItem(tabloAnahtari(kisiId));
    else localStorage.setItem(tabloAnahtari(kisiId), JSON.stringify({ surum: SURUM, t: simdi, satirlar: l } satisfies Sakli));
    return true;
  } catch { return false; }
}

function tutan(kisiId: number): { sekme: string; t: number } | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(sekmeAnahtari(kisiId)) ?? 'null');
    return nesneMi(v) && typeof v['sekme'] === 'string' && typeof v['t'] === 'number' ? { sekme: v['sekme'], t: v['t'] } : null;
  } catch { return null; }
}
export const sekmeBendeMi = (kisiId: number, sekme: string): boolean => { const x = tutan(kisiId); return x === null || x.sekme === sekme; };
// `zorla`: kişi "Burada sürdür" dedi; öteki sekme bunu depo olayından öğrenir ve saklamayı bırakır.
export function sekmeAl(kisiId: number, sekme: string, zorla = false, simdi = Date.now()): boolean {
  const x = tutan(kisiId);
  if (!zorla && x !== null && x.sekme !== sekme && simdi - x.t < SEKME_SUSMA_MS) return false;
  try { localStorage.setItem(sekmeAnahtari(kisiId), JSON.stringify({ sekme, t: simdi })); } catch { /* depo kapalı: tek sekme gibi çalışır */ }
  return true;
}
export function sekmeBirak(kisiId: number, sekme: string): void {
  try { if (tutan(kisiId)?.sekme === sekme) localStorage.removeItem(sekmeAnahtari(kisiId)); } catch { /* depo kapalı */ }
}
