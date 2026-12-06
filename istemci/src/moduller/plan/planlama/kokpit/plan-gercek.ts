import { acikSure, type KokpitIsi, type KokpitModeli } from './kurallar.ts';
import type { AdimSayimi } from './pano.ts';

// 4236 K1: süren işte plan ve gerçek. Saf; çubuk, tezgâh hücresi, üst rozet ve pano aynı sonucu okur.
// Olması gereken adet standart parça süresindendir (sunucunun kalan süresi / kalan adet), işin C'sinden değil: süren işin bitişini motor
// her çözümde sayımdan yeniden kurar (kalan adet x birim süre), C'ye göre oran hep "plana uygun" çıkardı. Geç başlamak bu farka girmez
// (o, emrin "Geç" durumudur); fark yalnız başladığından beri hızdır.
// Saatler tezgâhın açık saatiyle sayılır (vardiya dışı, duruş ve kapalı gün geçen süreye girmez); açık saati bilinmeyen tezgâhta duvar saati.
type Pencere = readonly (readonly [number, number])[] | undefined;
export type PlanGercekDurumu = 'geride' | 'onde' | 'planinda';
export interface PlanVeGercek {
  sayilan: number; adet: number;
  // Çubuk dolgusu: sayılan / adet (0..1).
  oran: number;
  // Şu an sayılmış olması gereken adet; fark artıysa geride (adet).
  beklenen: number; fark: number; durum: PlanGercekDurumu;
  // Bu hızla (başladığından beri sayılan / açık saat) bitiş; sayım yoksa null.
  tahmin: number | null;
  // Tahmin plandaki bitişten TAHMIN_PAYI'ndan fazla sonra: çubukta kesik kuyruk.
  gecBiter: boolean;
}
// SmartES ve terminal sayımı gecikmeli düşebilir: iki adetten ve adedin %5'inden küçük fark "planında" sayılır.
export const farkEsigi = (adet: number): number => Math.max(2, Math.ceil(adet * 0.05));
export const TAHMIN_PAYI = 0.25;

// Açık saatle ileri: t'den sonra `sure` açık saat geçince varılan an; pencere biterse kalan duvar saatiyle eklenir.
export function acikIlerlet(W: Pencere, t: number, sure: number): number {
  if (sure <= 0) return t;
  if (!W) return t + sure;
  let kalan = sure, an = t;
  for (const [a, b] of W) {
    if (b <= an) continue;
    const bas = Math.max(a, an), sig = b - bas;
    if (sig >= kalan) return bas + kalan;
    kalan -= sig; an = b;
  }
  return an + kalan;
}

export function planVeGercek(
  x: Pick<KokpitIsi, 'S' | 'C' | 'basladi' | 'bitti' | 'std'>, sayilan: number | undefined, W: Pencere, simdi: number,
): PlanVeGercek | null {
  const std = x.std;
  if (!x.basladi || x.bitti === true || std === undefined || sayilan === undefined || !(std.A > 0) || simdi < x.S) return null;
  const adet = std.A, gecen = acikSure(W, x.S, simdi);
  const beklenen = std.birim === null ? adet : Math.min(adet, Math.floor(gecen / std.birim + 1e-9));
  const fark = beklenen - sayilan, esik = farkEsigi(adet);
  const durum: PlanGercekDurumu = fark >= esik ? 'geride' : -fark >= esik ? 'onde' : 'planinda';
  const tahmin = sayilan > 0 && gecen > 0 ? acikIlerlet(W, simdi, Math.max(0, adet - sayilan) * (gecen / sayilan)) : null;
  return { sayilan, adet, oran: Math.min(1, Math.max(0, sayilan / adet)), beklenen, fark, durum, tahmin, gecBiter: tahmin !== null && tahmin > x.C + TAHMIN_PAYI };
}

// Kısa yazı: "18/50 · 10 geride", "30/40 · 3 önde", "22/30 · planında".
export function planGercekYazisi(g: PlanVeGercek): string {
  const ek = g.durum === 'geride' ? `${String(g.fark)} geride` : g.durum === 'onde' ? `${String(-g.fark)} önde` : 'planında';
  return `${String(g.sayilan)}/${String(g.adet)} · ${ek}`;
}

// İşin plan ve gerçeği: bölünmüş adımın payında payın sayımı, bölünmemiş adımda sunucunun canlı sayacı (yoksa planın sayılanı, o da
// yoksa çalışan adımın sağlam sayımı).
// Sayım ya da standart süre bilinmiyorsa null (çubuk eskisi gibi zamana göre dolar).
export function isPlanGercegi(m: Pick<KokpitModeli, 'acik' | 'simdi'>, x: KokpitIsi, sayim: AdimSayimi | undefined): PlanVeGercek | null {
  return planVeGercek(x, x.pay ? x.pay.sayilan : sayim?.say ?? x.sayilan ?? x.std?.n, m.acik[x.m], m.simdi);
}
// Üst rozet: plana göre geride olan süren işler, toplam geride adet ve emirleri.
export interface GerideOzeti { isler: string[]; adet: number; emirler: ReadonlySet<string> }
export function gerideOzeti(m: Pick<KokpitModeli, 'acik' | 'simdi' | 'isler'>, sayimlar: Readonly<Record<string, AdimSayimi>> | null | undefined): GerideOzeti {
  const isler: string[] = [], emirler = new Set<string>();
  let top = 0;
  for (const x of Object.values(m.isler)) {
    const g = isPlanGercegi(m, x, sayimlar?.[x.adim ?? x.id]);
    if (g?.durum !== 'geride') continue;
    isler.push(x.id); emirler.add(x.job); top += g.fark;
  }
  return { isler, adet: top, emirler };
}
