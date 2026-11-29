import type { KmMsaDurumu, KmMsaEsikleri, KmMsaSonucu } from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';

// 3848-4: GRR çalışmasının saf kuralları. Hesap ortalama-açıklık yöntemidir (AIAG MSA); K1, K2, K3 tablo sabitleri yöntemin
// d2* değerlerinin tersidir (el kitabı bu oturumda açılmadı; testte sabitler d2*'den ve bağımsız örnek hesapla denetlenir).
export const GRR_K1: Readonly<Record<number, number>> = { 2: 0.8862, 3: 0.5908 };
export const GRR_K2: Readonly<Record<number, number>> = { 2: 0.7071, 3: 0.5231 };
export const GRR_K3: Readonly<Record<number, number>> = { 2: 0.7071, 3: 0.5231, 4: 0.4467, 5: 0.403, 6: 0.3742, 7: 0.3534, 8: 0.3375, 9: 0.3249, 10: 0.3146 };

export const MSA_ILETILER = {
  calismaYok: 'MSA çalışması bulunamadı.',
  resimYok: 'Resim bulunamadı.',
  resimPasif: 'Resim parçadan kaldırılmış; MSA çalışması yazılmaz.',
  resimEski: 'Eski revizyon salt okunur; MSA çalışması güncel revizyonda yazılır.',
  balonYok: 'Seçilen balon bu resmin etkin balonlarında yok.',
  boyutUymuyor: 'Ölçüm tablosu parça, operatör ve tekrar sayısıyla uyuşmuyor.',
  operatorTekrar: 'Operatör etiketleri birbirinden farklı olmalıdır.',
  resimDegisemez: 'Çalışmanın resmi ve balonu sonradan değişmez; yeni çalışma açın.',
} as const;
export type MsaIletisi = keyof typeof MSA_ILETILER;

export type Olcumler = readonly (readonly (readonly (number | null)[])[])[];

// KM-MSA-1: tablo operatör x parça x tekrar boyutundadır; operatör etiketleri tekildir.
export function msaGovdeReddi(g: { parcaSayisi: number; tekrarSayisi: number; operatorler: readonly string[]; olcumler: Olcumler }): MsaIletisi | null {
  const etiketler = g.operatorler.map((o) => o.trim().toLocaleLowerCase('tr'));
  if (new Set(etiketler).size !== etiketler.length) return 'operatorTekrar';
  if (g.olcumler.length !== g.operatorler.length) return 'boyutUymuyor';
  if (g.olcumler.some((o) => o.length !== g.parcaSayisi || o.some((p) => p.length !== g.tekrarSayisi))) return 'boyutUymuyor';
  return null;
}

const ort = (a: readonly number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
const aciklik = (a: readonly number[]): number => Math.max(...a) - Math.min(...a);

// KM-MSA-2: bütün hücreler doluysa ortalama-açıklık hesabı; eksik hücre ya da sabiti olmayan boyutta null (sıfır uydurulmaz).
// EV = R̿·K1; AV = √((X̄fark·K2)² − EV²/(n·r)), negatifse 0; GRR = √(EV²+AV²); PV = Rp·K3; TV = √(GRR²+PV²);
// %tolerans = 100·6·GRR/tolerans; ndc = ⌊1,41·PV/GRR⌋.
export function grrHesapla(olcumler: Olcumler, tolerans: number | null): KmMsaSonucu | null {
  const k = olcumler.length, n = olcumler[0]?.length ?? 0, r = olcumler[0]?.[0]?.length ?? 0;
  const k1 = GRR_K1[r], k2 = GRR_K2[k], k3 = GRR_K3[n];
  if (k1 === undefined || k2 === undefined || k3 === undefined) return null;
  if (olcumler.some((o) => o.length !== n || o.some((p) => p.length !== r || p.some((v) => v === null)))) return null;
  const dolu = olcumler as readonly (readonly (readonly number[])[])[];
  const rCiftCizgi = ort(dolu.map((o) => ort(o.map(aciklik))));
  const opOrt = dolu.map((o) => ort(o.flat()));
  const parcaOrt = Array.from({ length: n }, (_, i) => ort(dolu.flatMap((o) => o[i] ?? [])));
  const ev = rCiftCizgi * k1;
  const avKare = (aciklik(opOrt) * k2) ** 2 - ev ** 2 / (n * r);
  const av = avKare > 0 ? Math.sqrt(avKare) : 0;
  const grr = Math.hypot(ev, av);
  const pv = aciklik(parcaOrt) * k3;
  const tv = Math.hypot(grr, pv);
  // Toplam değişkenlik ya da GRR sıfırsa oran tanımsızdır: null (sıfır uydurulmaz).
  const yuzde = (x: number): number | null => (tv === 0 ? null : (100 * x) / tv);
  const tol = tolerans !== null && tolerans > 0 ? tolerans : null;
  return {
    ev, av, grr, pv, tv, yuzdeEv: yuzde(ev), yuzdeAv: yuzde(av), yuzdeGrr: yuzde(grr), yuzdePv: yuzde(pv),
    tolerans: tol, yuzdeGrrTolerans: tol === null ? null : (100 * 6 * grr) / tol, ndc: grr === 0 ? null : Math.floor((1.41 * pv) / grr),
  };
}

// KM-MSA-3: durum toleransa göre %GRR'den (tolerans yoksa süreç değişkenliğine göre) ve ndc'den. Eşik boşsa değerlendirilmez (null).
export function msaDurumu(s: KmMsaSonucu | null, e: KmMsaEsikleri): KmMsaDurumu | null {
  if (s === null || e.yeterli === null || e.sinir === null) return null;
  const yuzde = s.yuzdeGrrTolerans ?? s.yuzdeGrr;
  if (yuzde === null) return null;
  if (yuzde > e.sinir || (e.ndcEnAz !== null && s.ndc !== null && s.ndc < e.ndcEnAz)) return 'yetersiz';
  return yuzde < e.yeterli ? 'yeterli' : 'sartli';
}

// Tolerans balonun üst ve alt sınırının farkıdır; biri yoksa ya da sayı değilse null.
export function balonToleransi(alt: string | null, ust: string | null): number | null {
  if (alt === null || ust === null) return null;
  const t = Number(ust) - Number(alt);
  return Number.isFinite(t) && t > 0 ? t : null;
}
