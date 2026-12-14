// 4471: Üretim Hazırlık'tan terminale gönderirken eksik bilgiye bakan kurallar. Zod'suzdur: ekran (paketDenetimi, toplu gönderim) ve sunucu
// (Arkon yayın kapısı) aynı listeyi ve aynı kararı buradan alır; ayrı liste tutulmaz. Paket gövdesi bilinmeyen değer olarak okunur.
import type { TerminalEtkisi } from './kural-gecisi-sabitleri.ts';

// Kod hem Hazırlık şablonu satırının maddesi hem ayar anahtarının sonudur. Hazırlık madde tablosuna satır olarak girmez (başlatma maddesi değildir).
export const GONDERME_MADDELERI = ['gonderme-adim', 'gonderme-bilgi', 'gonderme-resim', 'gonderme-plan', 'gonderme-liste', 'gonderme-seri'] as const;
export type GondermeMaddesi = (typeof GONDERME_MADDELERI)[number];
export const gondermeMaddesiMi = (m: string): m is GondermeMaddesi => (GONDERME_MADDELERI as readonly string[]).includes(m);
export const GONDERME_MADDE_ADI: Readonly<Record<GondermeMaddesi, string>> = {
  'gonderme-adim': 'Operasyon adımı', 'gonderme-bilgi': 'İş emri bilgisi', 'gonderme-resim': 'Teknik resim',
  'gonderme-plan': 'Kontrol planı ya da numune planı', 'gonderme-liste': 'Toplama, montaj ya da boya listesi', 'gonderme-seri': 'Seri numarası şablonu',
};
export const gondermeAyari = <M extends GondermeMaddesi>(m: M) => `uretim-emirleri.${m}` as const;
export type GondermeAyari = ReturnType<typeof gondermeAyari<GondermeMaddesi>>;
// Kurulum değeri Uyarır (kullanıcı 14.12: "durdurur olmasın uyarı olsun hepsi").
export const GONDERME_KURULUM: TerminalEtkisi = 'gec';
// Okunamayan değer Durdurur sayılır (terminal kurallarıyla aynı).
export const gondermeEtkisi = (d: unknown): TerminalEtkisi => (d === 'sor' || d === 'gec' ? d : 'durdur');

// Arkon paketinin iş türü (opType); bilinmeyen tür talaşlıdır (ekranın isTuru'yla aynı).
export const GONDERME_IS_TURLERI = ['cnc', 'kalite', 'depo', 'mark', 'boya', 'montaj', 'tesviye'] as const;
export type GondermeIsTuru = (typeof GONDERME_IS_TURLERI)[number];

const nesne = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const dizi = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const sayi = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN);
const dolu = (v: unknown): boolean => (typeof v === 'string' ? v.trim() !== '' : typeof v === 'number' ? Number.isFinite(v) : v !== null && v !== undefined && v !== false);

export function gondermeIsTuru(govde: unknown): GondermeIsTuru {
  const t = nesne(govde)?.['opType'];
  return typeof t === 'string' && (GONDERME_IS_TURLERI as readonly string[]).includes(t) ? t as GondermeIsTuru : 'cnc';
}

// Maddenin pakette tam olup olmadığı; null: madde bu iş türünde ölçülmez. İstasyon ayarının boş alanı ekrandaki tür varsayılanını alır
// (istemci hazirlik/kurallar.ts VARSAYILAN_AYARLAR; ortak fikstür testi iki tarafın aynı sonucu verdiğini ölçer).
// 4472: CORE iş emri paketinde emrin talimat maddeleri de "Operasyon adımı"dır. Sayıyı yalnız iş emri paketinde sunucu yazar (tmi alanları
// istemciden alınmaz); yerel ya da emir düzeyi pakette alan sayılmaz, orada yalnız paket adımı (steps) geçer.
const IS_EMRI_PAKETI = /^tmi-ie-[1-9]\d*(-p[1-9]\d*)?$/;
const talimatSayisi = (p: Readonly<Record<string, unknown>>): number =>
  typeof p['id'] === 'string' && IS_EMRI_PAKETI.test(p['id']) ? sayi(nesne(p['tmi'])?.['talimat']) : 0;
export type GondermeDurumu = Readonly<Record<GondermeMaddesi, boolean | null>>;
export function gondermeDurumu(govde: unknown): GondermeDurumu {
  const p = nesne(govde) ?? {};
  const tur = gondermeIsTuru(p);
  const st = nesne(p['st']) ?? {};
  const hedef = sayi(p['target']);
  const plan = dizi(p['plan']);
  let liste: boolean | null = null;
  if (tur === 'depo') {
    const kalemler = dizi(st['items']);
    liste = kalemler.length > 0 && kalemler.every((i) => dolu(nesne(i)?.['code']) && sayi(nesne(i)?.['qty']) > 0);
  } else if (tur === 'montaj') liste = dizi(st['bom']).length > 0;
  else if (tur === 'boya') {
    const ral = st['ral'] ?? '7016', min = sayi(st['dftMin'] ?? 60), max = sayi(st['dftMax'] ?? 90), kur = sayi(st['cureMin'] ?? 12);
    liste = dolu(ral) && max > min && kur > 0;
  }
  const fmt = st['fmt'] ?? (tur === 'mark' ? '{PARCA}-{YY}{WW}-{SEQ:5}' : '');
  // Muayenede numune: CORE iş emri paketinde lot hedef adettir, numune hedefi aşmaz (arkon/web muayene-lotu.ts).
  let numune = true;
  if (tur === 'kalite') {
    const n = sayi(st['n'] ?? 8), lot = sayi(st['lot'] ?? 200);
    const tmi = nesne(p['tmi']) !== null && Number.isSafeInteger(hedef) && hedef > 0;
    numune = tmi ? Math.min(n, hedef) > 0 : n > 0 && lot >= n;
  }
  return {
    'gonderme-adim': dizi(p['steps']).length > 0 || talimatSayisi(p) > 0,
    'gonderme-bilgi': dolu(p['no']) && dolu(p['part']) && dolu(p['rev']) && dolu(p['op']) && hedef > 0,
    'gonderme-resim': dolu(p['primary']),
    'gonderme-plan': plan.length > 0 && numune,
    'gonderme-liste': liste,
    'gonderme-seri': tur === 'mark' ? typeof fmt === 'string' && /\{SEQ(:\d+)?\}/i.test(fmt) : null,
  };
}

// Hazırlık şablonundan işin türü için gelen "gerekli mi" (sunucu pakete `tmi.gonderme` olarak yazar). Satırı olmayan madde bugünkü tür
// kuralına uyar: adım ve iş emri bilgisi her türde, resim talaşlıda, plan muayenede, liste depo/montaj/boyada, seri şablonu markalamada.
export type GondermeSablonu = Readonly<Partial<Record<GondermeMaddesi, boolean>>>;
const TUR_GEREKLI: Readonly<Record<GondermeMaddesi, (t: GondermeIsTuru) => boolean>> = {
  'gonderme-adim': () => true, 'gonderme-bilgi': () => true, 'gonderme-resim': (t) => t === 'cnc', 'gonderme-plan': (t) => t === 'kalite',
  'gonderme-liste': (t) => t === 'depo' || t === 'montaj' || t === 'boya', 'gonderme-seri': (t) => t === 'mark',
};
export function gondermeSablonuOku(govde: unknown): GondermeSablonu {
  const g = nesne(nesne(nesne(govde)?.['tmi'])?.['gonderme']) ?? {};
  return Object.fromEntries(GONDERME_MADDELERI.flatMap((m) => (typeof g[m] === 'boolean' ? [[m, g[m]]] : [])));
}
export const gondermeGerekliMi = (m: GondermeMaddesi, tur: GondermeIsTuru, sablon: GondermeSablonu): boolean => sablon[m] ?? TUR_GEREKLI[m](tur);

// Gerekli olup tam olmayan maddeler, liste sırasıyla. Ölçülmeyen (null) madde eksik sayılmaz.
export function gondermeEksikleri(govde: unknown, sablon: GondermeSablonu = gondermeSablonuOku(govde)): GondermeMaddesi[] {
  const d = gondermeDurumu(govde), tur = gondermeIsTuru(govde);
  return GONDERME_MADDELERI.filter((m) => d[m] === false && gondermeGerekliMi(m, tur, sablon));
}

export interface GondermeKarari { durdur: GondermeMaddesi[]; sor: GondermeMaddesi[]; gec: GondermeMaddesi[] }
export function gondermeKarari(eksikler: readonly GondermeMaddesi[], etki: (m: GondermeMaddesi) => TerminalEtkisi): GondermeKarari {
  const k: GondermeKarari = { durdur: [], sor: [], gec: [] };
  for (const m of eksikler) k[etki(m)].push(m);
  return k;
}
export const gondermeAdlari = (l: readonly GondermeMaddesi[]): string[] => l.map((m) => GONDERME_MADDE_ADI[m]);
