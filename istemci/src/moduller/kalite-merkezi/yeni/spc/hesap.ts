import { istatistik, oneriler, type Istatistik, type Seri, type SeriNoktasi } from '../spc.ts';
import type { KmTon } from '../kurallar.ts';
import type { YeterlilikDurumu } from '../../studyo/yeterlilik.ts';

export interface Kutu { a: number; b: number; adet: number; disarida: boolean }

// Dağılım grafiğinin kutuları: aralık tolerans sınırlarını da kapsar, kutu sayısı ölçüm sayısının kareköküyle (6-16). Olmayan sınır null'dır.
export function dagilim(s: { noktalar: readonly SeriNoktasi[]; lo: number | null; hi: number | null }): Kutu[] {
  const x = s.noktalar.map((p) => p.v);
  if (!x.length) return [];
  const lo = Math.min(...(s.lo === null ? [] : [s.lo]), ...x);
  const hi = Math.max(...(s.hi === null ? [] : [s.hi]), ...x);
  const k = Math.max(6, Math.min(16, Math.round(Math.sqrt(x.length)) + 3));
  const w = (hi - lo) / k || 1;
  const kutular = Array.from({ length: k }, (_, i) => ({ a: lo + i * w, b: lo + (i + 1) * w, adet: 0, disarida: false }));
  x.forEach((v) => { const i = Math.min(k - 1, Math.max(0, Math.floor((v - lo) / w))); kutular[i]!.adet++; });
  kutular.forEach((b) => { b.disarida = (s.lo !== null && b.b <= s.lo + 1e-12) || (s.hi !== null && b.a >= s.hi - 1e-12); });
  return kutular;
}

export const sinirDisiMi = (v: number, lo: number | null, hi: number | null): boolean => (lo !== null && v < lo - 1e-12) || (hi !== null && v > hi + 1e-12);

// Grafik, özet ve raporun ortak girdisi: emir ölçümleri de eski kayıt da buna iner.
export interface Analiz {
  pn: string; pa: string; ad: string; nominal: string; lo: number | null; hi: number | null;
  noktalar: readonly SeriNoktasi[]; st: Istatistik; cp: number | null; cpk: number | null; pp: number | null; ppk: number | null;
  sonuc: { metin: string; ton: KmTon }; notlar: readonly string[];
}

export function eskiAnaliz(s: Seri, nominal: string): Analiz {
  return { pn: s.pn, pa: s.pa, ad: s.ad, nominal, lo: s.lo, hi: s.hi, noktalar: s.noktalar, st: s, cp: s.cp, cpk: s.cpk, pp: s.pp, ppk: s.ppk, sonuc: s.durum, notlar: oneriler(s) };
}

const iki = (v: number): string => v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Emir ölçümlerinin değerlendirmesi: eşik Sistem Ayarları'ndandır, sabit sayı yoktur.
export function analizNotlari(g: {
  durum: YeterlilikDurumu; ppk: number | null; ppkEnAz: number | null; st: Istatistik; sinirDisi: number; kirpildi: boolean;
}): string[] {
  const l: string[] = [];
  if (g.st.r1.length > 0) l.push(`${String(g.st.r1.length)} nokta kontrol sınırlarının dışında.`);
  if (g.st.r2.length > 0) l.push('Ortalamanın aynı tarafında 8 ya da daha fazla ardışık nokta var (kayma).');
  if (!g.st.kontrolde) l.push('Önce özel nedeni bulun (takım, malzeme, ayar); kontrol dışı süreçte endeksler yanıltır.');
  if (g.sinirDisi > 0) l.push(`${String(g.sinirDisi)} ölçüm sınır dışında.`);
  if (g.durum === 'yeterli' && g.ppk !== null && g.ppkEnAz !== null) l.push(`Ppk ${iki(g.ppk)}, eşik ${iki(g.ppkEnAz)}: yeterli.`);
  if (g.durum === 'yetersiz' && g.ppk !== null && g.ppkEnAz !== null) l.push(`Ppk ${iki(g.ppk)}, eşik ${iki(g.ppkEnAz)}: yetersiz. Ortalamayı merkeze alın ya da değişkenliği azaltın.`);
  if (g.durum === 'esik-yok') l.push('Ppk eşiği Sistem Ayarları\'nda tanımlı değil; yeterli ya da yetersiz denmez.');
  if (g.durum === 'sinir-yok') l.push('Balonun sınırı yok; yeterlilik hesaplanmaz.');
  if (g.kirpildi) l.push('Yalnız son 250 ölçüm hesaba girdi.');
  return l;
}

export const degerlerinIstatistigi = (degerler: readonly number[]): Istatistik => istatistik({ noktalar: degerler.map((v) => ({ v })), lo: 0, hi: 0 });
