import { icinde } from '../kurallar.ts';
import type { KmVerisi } from '../veri.ts';
import { kayitlariKur, OZET_YOK } from '../kayitlar/satirlar.ts';
import { asama, olayGunu, olayParcasi, olaySorunu, olayUyar, type Olay } from '../uygunsuzluk/asama.ts';
import { aylar } from './aylar.ts';

export const DONEMLER = [
  { anahtar: '30', gun: 30, ay: 6, baslik: 'Son 30 gün' }, { anahtar: '90', gun: 90, ay: 6, baslik: 'Son 90 gün' }, { anahtar: '365', gun: 365, ay: 12, baslik: 'Son 12 ay' },
] as const;
export type Donem = (typeof DONEMLER)[number];
export const donemOku = (d: string | null): Donem => DONEMLER.find((x) => x.anahtar === d) ?? DONEMLER[1];

interface Dilim { etiket: string; deger: number }
export interface KaliteOzeti {
  acik: number; kritik: number; karar: number; geciken: number;
  // Dönemde muayene yoksa null; sıfır uydurulmaz.
  kabul: number | null; muayene: number;
  acilanKapanan: { etiket: string; birinci: number; ikinci: number }[];
  hataTipleri: Dilim[]; parcalar: Dilim[]; aylikMuayene: Dilim[];
}

const EN_COK = 6;
function dagit<T>(l: readonly T[], ad: (x: T) => string): Dilim[] {
  const m = new Map<string, number>();
  for (const x of l) { const k = ad(x); if (k !== '') m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'tr')).slice(0, EN_COK).map(([etiket, deger]) => ({ etiket, deger }));
}
// Kapanış günü yazılı değilse kapalı kaydın son yazılışı kapanışıdır (Arşiv süzgeciyle aynı kural).
function kapanisi(o: Olay): string {
  if (asama(o) !== 'kapali') return '';
  return [o.ncr, ...o.dofler, ...o.virler].flatMap((r) => { if (!r) return []; const k = r.kapanis; return [(typeof k === 'string' && k) || r._degisti || '']; }).sort().at(-1) ?? '';
}

// Üstteki sayılar arkasındaki listelerin süzgecidir: aynı kayıtlar, aynı kural.
export function ozetHesapla(veri: KmVerisi, olaylar: readonly Olay[], donem: Donem, simdi: string): KaliteOzeti {
  const say = (s: 'acik' | 'karar' | 'geciken'): number => olaylar.filter((o) => olayUyar(o, s, simdi)).length;
  const donemde = olaylar.filter((o) => o.ncr !== null && icinde(olayGunu(o), donem.gun, simdi));
  const muayeneler = kayitlariKur(veri, OZET_YOK).filter((k) => k.tur === 'muayene' || k.tur === 'fai');
  const sonuclanan = muayeneler.filter((k) => k.tur === 'muayene' && !k.arsiv && icinde(k.gun, donem.gun, simdi));
  const ay = aylar(donem.ay, false, new Date(`${simdi}T12:00:00`));
  return {
    acik: say('acik'), kritik: olaylar.filter((o) => olayUyar(o, 'acik', simdi) && o.ncr?.ciddiyet === 'Kritik').length, karar: say('karar'), geciken: say('geciken'),
    kabul: sonuclanan.length === 0 ? null : Math.round((100 * sonuclanan.filter((k) => k.sonuc === 'Kabul').length) / sonuclanan.length), muayene: sonuclanan.length,
    acilanKapanan: ay.map((a) => ({
      etiket: a.etiket, birinci: olaylar.filter((o) => olayGunu(o).startsWith(a.anahtar)).length, ikinci: olaylar.filter((o) => kapanisi(o).startsWith(a.anahtar)).length,
    })),
    hataTipleri: dagit(donemde, olaySorunu), parcalar: dagit(donemde, (o) => { const p = olayParcasi(o); return p.no || p.ad; }),
    aylikMuayene: ay.map((a) => ({ etiket: a.etiket, deger: muayeneler.filter((k) => k.gun.startsWith(a.anahtar)).length })),
  };
}

export function ozetSatirlari(o: KaliteOzeti, donem: Donem): [string, string, number | null][] {
  const g = donem.baslik, ay = `Son ${String(donem.ay)} ay`;
  const dilimler = (ad: string, l: readonly Dilim[]) => l.map((x): [string, string, number] => [ad, x.etiket, x.deger]);
  return [
    ['Açık uygunsuzluk', 'Şu an', o.acik], ['Karar bekleyen', 'Şu an', o.karar], ['Geciken DÖF', 'Şu an', o.geciken], ['Muayene kabul oranı (%)', g, o.kabul], ['Sonuçlanan muayene', g, o.muayene],
    ...o.acilanKapanan.flatMap((x): [string, string, number][] => [['Açılan', x.etiket, x.birinci], ['Kapanan', x.etiket, x.ikinci]]),
    ...dilimler(`Hata tipi, ${g}`, o.hataTipleri), ...dilimler(`Parça, ${g}`, o.parcalar), ...dilimler(`Aylık muayene, ${ay}`, o.aylikMuayene),
  ];
}
