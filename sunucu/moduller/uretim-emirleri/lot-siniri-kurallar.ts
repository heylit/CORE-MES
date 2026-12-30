// Eksi sayımın lot sınırı (saf hesap). Sayım yazıldığı kartta kalır; lot sonra bölünür, numarası değişir, birleşir ya da devredilirse parça
// yeni karttadır. Lotun elindeki bu yüzden kendi sayımından değil, soyundan hesaplanır.

export type SayimTuru = 'saglam' | 'karar_bekliyor' | 'hurda';
// ayrilan: sınır dışı ölçümle ayrılmış bekleyen; kararBekliyor'a girmez, eksi sayım onu düşemez.
export interface LotSayimi { lotId: number | null; saglam: number; kararBekliyor: number; ayrilan?: number; hurda: number; kararNakli: number }

// Doğuş sırasıyla. bolme: adet giden parçadır (null: bilinmiyor). sayildi: giden parça bu adımdan geçmiş mi (null: statüden anlaşılmıyor).
// kararBekliyordu: giden parça bu adımın kalite kararını bekliyordu.
export type LotSoyuBagi =
  | { tur: 'birlesme'; ust: number; alt: number }
  | { tur: 'devir'; ust: number; alt: number }
  | { tur: 'bolme'; ust: number; alt: number; adet: number | null; sayildi: boolean | null; kararBekliyordu: boolean };

export interface LotEldekileri {
  // Lotun bugünkü numarası: birleşmiş ya da numarası değişmiş kart yeni lota gider.
  bugunku: (lotId: number) => number;
  // Lottan düşülebilecek adet: kendi elindeki ve ortak (lotu yazılmamış) sayımdan kalan.
  lotun: (lotId: number, tur: SayimTuru) => number;
  ortak: (tur: SayimTuru) => number;
  eldeki: (lotId: number, tur: SayimTuru) => number;
  // Bu adımda sayılıp lottan bölünerek giden adet.
  bolunen: (lotId: number) => number;
}

type EldekiTuru = SayimTuru | 'ayrilan';
type Eldeki = Record<EldekiTuru, number>;
const TURLER: readonly EldekiTuru[] = ['saglam', 'karar_bekliyor', 'ayrilan', 'hurda'];
const arti = (n: number): number => Math.max(n, 0);

export function lotEldekileri(sayimlar: readonly LotSayimi[], soy: readonly LotSoyuBagi[]): LotEldekileri {
  const elde = new Map<number, Eldeki>();
  const al = (id: number): Eldeki => {
    const e = elde.get(id) ?? { saglam: 0, karar_bekliyor: 0, ayrilan: 0, hurda: 0 };
    elde.set(id, e);
    return e;
  };
  const lotsuz: Eldeki = { saglam: 0, karar_bekliyor: 0, ayrilan: 0, hurda: 0 };
  const nakil = new Map<number, number>();
  const bolunenler = new Map<number, number>();
  for (const s of sayimlar) {
    const e = s.lotId === null ? lotsuz : al(s.lotId);
    e.saglam += s.saglam;
    e.karar_bekliyor += s.kararBekliyor;
    e.ayrilan += s.ayrilan ?? 0;
    e.hurda += s.hurda;
    if (s.lotId !== null) nakil.set(s.lotId, (nakil.get(s.lotId) ?? 0) + s.kararNakli);
  }
  const yeni = new Map<number, number>();
  const bugunku = (id: number): number => {
    let n = id;
    for (const gorulen = new Set<number>(); yeni.has(n) && !gorulen.has(n);) { gorulen.add(n); n = yeni.get(n)!; }
    return n;
  };
  const tasi = (ust: Eldeki, alt: Eldeki, tur: EldekiTuru, adet: number): number => {
    const n = Math.min(arti(adet), arti(ust[tur]));
    ust[tur] -= n;
    alt[tur] += n;
    return n;
  };
  // Payı bilinmeyen bölme: üstten düşülmez, yalnız bölünenin açığı üstün elinden kapanır; kalan pay ikisinin ortağıdır.
  const ortakPaylar: { ust: number; alt: number; adet: number }[] = [];
  for (const b of soy) {
    const ust = al(b.ust);
    const alt = al(b.alt);
    if (b.tur === 'birlesme') {
      for (const t of TURLER) { alt[t] += ust[t]; ust[t] = 0; }
      yeni.set(b.ust, b.alt);
    } else if (b.tur === 'devir') {
      // Parça öteki emrindir; bu emrin adımındaki sayımı artık hiçbir lotunda düşülemez.
      for (const t of TURLER) ust[t] = Math.min(ust[t], 0);
    } else if (b.sayildi === true && b.adet !== null) {
      // Kalite kararı bekleyeni parçanın bugünkü lotuna taşır; taşınan pay ikinci kez verilmez.
      const pay = b.kararBekliyordu ? arti(b.adet - (nakil.get(b.alt) ?? 0)) : b.adet;
      const bekleyen = b.kararBekliyordu ? tasi(ust, alt, 'karar_bekliyor', pay) : 0;
      const ayrilan = b.kararBekliyordu ? tasi(ust, alt, 'ayrilan', pay - bekleyen) : 0;
      const saglam = tasi(ust, alt, 'saglam', pay - bekleyen - ayrilan);
      bolunenler.set(b.ust, (bolunenler.get(b.ust) ?? 0) + bekleyen + ayrilan + saglam);
    } else if (b.sayildi !== false) {
      let kalan = b.adet ?? Number.MAX_SAFE_INTEGER;
      for (const t of ['saglam', 'karar_bekliyor'] as const) kalan -= tasi(ust, alt, t, Math.min(kalan, arti(-alt[t])));
      ortakPaylar.push({ ust: b.ust, alt: b.alt, adet: kalan });
    }
  }
  const eldeki = (lotId: number, tur: SayimTuru): number => elde.get(bugunku(lotId))?.[tur] ?? 0;
  // Bir lotun elindekinden fazla düşülmüş adet ortak sayımdan gitmiştir; kalanı bütün lotlar için azalır.
  const ortak = (tur: SayimTuru): number => lotsuz[tur] + [...elde.values()].reduce((n, e) => n + Math.min(e[tur], 0), 0);
  const lotun = (lotId: number, tur: SayimTuru): number => {
    const id = bugunku(lotId);
    const paylar = tur === 'hurda' ? 0 : ortakPaylar.filter((p) => bugunku(p.alt) === id && bugunku(p.ust) !== id)
      .reduce((n, p) => n + Math.min(p.adet, arti(eldeki(p.ust, tur))), 0);
    return arti(arti(eldeki(id, tur)) + paylar + ortak(tur));
  };
  return { bugunku, lotun, ortak, eldeki, bolunen: (lotId) => bolunenler.get(bugunku(lotId)) ?? 0 };
}

export const LOTTA_SAYILMIS_YOK = 'Bu lotta bu adımda sayılmış parça yok; doğru lotu seçin.';
export const lottaSayilmisYetmez = (adet: number): string =>
  adet <= 0 ? LOTTA_SAYILMIS_YOK : `Bu lotta sayılmış ${String(adet)} parça var. Fazlası başka lotta sayılmış; doğru lotu seçin.`;
// Sayım tek kartla yapılmış, parçanın bir kısmı başka lottandır.
export const baskaLottanSayildi = (ilk: string, oteki: readonly { lotNo: string; adet: number }[], artis: boolean): string =>
  oteki.map((o) => (artis ? `${ilk} lotunda o kadar parça yoktu; ${String(o.adet)} parça ${o.lotNo} lotundan sayıldı. Kalanı sayarken ${o.lotNo} kartını okutun.`
    : `${ilk} lotunda o kadar sayılmış parça yoktu; ${String(o.adet)} parça ${o.lotNo} lotundan düşüldü.`)).join(' ');
// partilerde: iş bölünürken sayılmış parçanın partilerin lotuna geçen kısmı.
export const lotSiniriIhlali = (eldeki: number, dusulen: number, partilerde = 0): string | null =>
  (dusulen <= eldeki ? null : partilerde <= 0 ? lottaSayilmisYetmez(eldeki) : `${String(partilerde)} parça partilere ayrıldı; bu lotta düşülebilecek ${String(eldeki)} parça var. Önce partiyi ana işe geri katın.`);

// Sayımın lotlara payı: önce ilk aday (kartın ya da işin lotu), elindekinden fazlası sıradakilerden. Hiçbirinin karşılamadığı ilk adayda kalır.
export function sayimPaylari<T extends { eldeki: number }>(adaylar: readonly T[], adet: number): { aday: T; adet: number }[] {
  let kalan = adet;
  const paylar = adaylar.map((aday) => {
    const n = Math.min(kalan, arti(aday.eldeki));
    kalan -= n;
    return { aday, adet: n };
  });
  if (paylar[0] !== undefined) paylar[0].adet += kalan;
  return paylar.filter((p, i) => i === 0 || p.adet > 0);
}

// En eski yeten lot (adaylar eskiden yeniye); hiçbiri tek başına yetmiyorsa null.
export const enEskiYetenLot = (adaylar: readonly number[], dusulen: number, eldeki: (lotId: number) => number): number | null =>
  adaylar.find((id) => eldeki(id) >= dusulen) ?? null;

// Kalite kararından önce bekleyenin kartlar arası nakli: bölünmüş lottan düşülen adet üst kartın bekleyeninden inmiştir. Nakilden sonra her
// kartın bekleyeni kendi elindekidir ve eksi kart kalmaz; toplam değişmez. Toplamı karşılanamayan eksi (eski kayıt) olduğu gibi kalır.
export interface KararNakli { kaynak: number | null; hedef: number; adet: number }
export function kararNakilleri(sayimlar: readonly LotSayimi[], soy: readonly LotSoyuBagi[]): KararNakli[] {
  const e = lotEldekileri(sayimlar, soy);
  const kalan = new Map<number | null, number>();
  for (const s of sayimlar) kalan.set(s.lotId, (kalan.get(s.lotId) ?? 0) + s.kararBekliyor);
  const kartlar = (): number[] => [...kalan.keys()].filter((k): k is number => k !== null).sort((a, b) => a - b);
  const nakiller: KararNakli[] = [];
  const nakil = (kaynak: number | null, hedef: number, enCok: number): number => {
    const adet = Math.min(enCok, arti(kalan.get(kaynak) ?? 0));
    if (adet <= 0) return 0;
    kalan.set(kaynak, kalan.get(kaynak)! - adet);
    kalan.set(hedef, (kalan.get(hedef) ?? 0) + adet);
    nakiller.push({ kaynak, hedef, adet });
    return adet;
  };
  const lotun = (lot: number): number => kartlar().filter((k) => e.bugunku(k) === lot).reduce((n, k) => n + kalan.get(k)!, 0);
  const lotlar = [...new Set([...kartlar().map((k) => e.bugunku(k)), ...soy.map((b) => e.bugunku(b.alt))])].sort((a, b) => a - b);
  // Önce açığı olan lota, elindekinden fazlası üstünde yazılı lotun kartlarından; yetmeyeni lotu yazılmamış bekleyenden.
  for (const lot of lotlar) {
    let eksik = arti(e.eldeki(lot, 'karar_bekliyor')) - lotun(lot);
    if (eksik <= 0) continue;
    const eksiKart = kartlar().find((k) => e.bugunku(k) === lot && kalan.get(k)! < 0) ?? lot;
    for (const k of kartlar()) {
      if (eksik <= 0) break;
      const kaynakLot = e.bugunku(k);
      if (kaynakLot === lot) continue;
      eksik -= nakil(k, eksiKart, Math.min(eksik, arti(lotun(kaynakLot) - arti(e.eldeki(kaynakLot, 'karar_bekliyor')))));
    }
    nakil(null, eksiKart, arti(eksik));
  }
  // Aynı lotun eski ve yeni kartı: eksi kart ötekinden kapanır.
  for (const k of kartlar()) {
    for (const x of kartlar()) if (x !== k && kalan.get(k)! < 0 && e.bugunku(x) === e.bugunku(k)) nakil(x, k, -kalan.get(k)!);
  }
  return nakiller;
}
