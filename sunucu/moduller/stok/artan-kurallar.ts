// 4985: bitmiş ya da iptal edilmiş işten artan işlenmiş parça o işin adıyla durur; başka iş onu yalnız onayla kullanır. Bir malzemenin
// hareketleri yazılış sırasıyla okunur: başka işin harcadığı artan o anda düşer, sonradan gelen parçayla geri dolmaz. İş yazılmadan taşınan
// parça, sahibiyle birlikte gider.
export interface ArtanHareketi { emirId: number | null; kaynak: string | null; hedef: string | null; miktar: bigint; eksi?: boolean }
// Onayla iş değiştiren parça; satırında kalır.
export interface ArtanDevri { satir: string; eskiEmirId: number; yeniEmirId: number; miktar: bigint }
export interface ArtanPayi { emirId: number; miktar: bigint }

const kucuk = (a: bigint, b: bigint): bigint => (a < b ? a : b);
// null: kimsenin adına yazılmamış parça.
type Sahipler = Map<number | null, bigint>;
interface Satir { duran: Sahipler; eksiler: Map<number, bigint>; acik: bigint }

// eksiler: işlerin satırdaki açık eksisi; satırın bakiyesi o kadar parçayı gizler. Kolun eksisini oradaki üstünün, sonra (eski işten başlayarak)
// kimsenin olmayan parça karşılar.
// duranlar: bütün işlerin satırda duran parçası, işin başka yerdeki kendi eksisi düşülmeden; önce kapananlar.
export interface ArtanDokumu { paylar: ArtanPayi[]; eksiler: ArtanPayi[]; duranlar: ArtanPayi[] }
// kapananlar: ailesinde açık iş kalmamış kapalı işler, önce kapanan önde. grup: işin kendi eksisinin kapatabildiği satırlar (aynı ürün ve operasyon).
export function artanDokumu(
  hareketler: Iterable<ArtanHareketi | ArtanDevri>, kapananlar: readonly number[], grup: (satir: string) => string, ustleri: (emir: number) => readonly number[] = () => [],
): Map<string, ArtanDokumu> {
  const satirlar = new Map<string, Satir>();
  const satirOf = (a: string): Satir => {
    const s = satirlar.get(a) ?? { duran: new Map(), eksiler: new Map(), acik: 0n };
    satirlar.set(a, s);
    return s;
  };
  const kapali = new Set(kapananlar);
  const sonKapanan = [...kapananlar].reverse();
  const al = (s: Satir, sahip: number | null, istenen: bigint, alinan: Sahipler): bigint => {
    const m = kucuk(s.duran.get(sahip) ?? 0n, istenen);
    if (m <= 0n) return istenen;
    s.duran.set(sahip, s.duran.get(sahip)! - m);
    alinan.set(sahip, (alinan.get(sahip) ?? 0n) + m);
    return istenen - m;
  };
  // Önce işin kendisinin ve geldiği işlerin parçası gider; eksi yazılan çıkış orada olmayan parçadır, başkasınınkine dokunmaz. Sonra kimsenin
  // olmayan, sonra kapanmış işlerin (son kapanandan başlayarak: kalan önce kapananındır), en son öteki açık işlerin parçası.
  const cikar = (s: Satir, emirId: number | null, miktar: bigint, eksi: boolean): Sahipler => {
    const alinan: Sahipler = new Map();
    let kalan = miktar;
    if (emirId !== null) for (const e of [emirId, ...ustleri(emirId)]) kalan = al(s, e, kalan, alinan);
    if (eksi && emirId !== null) {
      s.eksiler.set(emirId, (s.eksiler.get(emirId) ?? 0n) + kalan);
      return alinan;
    }
    kalan = al(s, null, kalan, alinan);
    for (const e of sonKapanan) kalan = al(s, e, kalan, alinan);
    for (const e of [...s.duran.keys()].filter((x) => x !== null && !kapali.has(x))) kalan = al(s, e, kalan, alinan);
    s.acik += kalan;
    return alinan;
  };
  const koy = (s: Satir, sahip: number | null, miktar: bigint): void => {
    let kalan = miktar;
    if (sahip !== null) {
      const borc = kucuk(s.eksiler.get(sahip) ?? 0n, kalan);
      if (borc > 0n) s.eksiler.set(sahip, s.eksiler.get(sahip)! - borc);
      kalan -= borc;
    }
    const kapanan = kucuk(s.acik, kalan);
    s.acik -= kapanan;
    s.duran.set(sahip, (s.duran.get(sahip) ?? 0n) + kalan - kapanan);
  };
  for (const h of hareketler) {
    if ('satir' in h) {
      const s = satirOf(h.satir);
      al(s, h.eskiEmirId, h.miktar, new Map());
      koy(s, h.yeniEmirId, h.miktar);
      continue;
    }
    const alinan: Sahipler = h.kaynak === null ? new Map() : cikar(satirOf(h.kaynak), h.emirId, h.miktar, h.eksi === true);
    if (h.hedef === null) continue;
    const s = satirOf(h.hedef);
    if (h.emirId !== null) { koy(s, h.emirId, h.miktar); continue; }
    let sahipsiz = h.miktar;
    for (const [sahip, m] of alinan) if (sahip !== null) { koy(s, sahip, m); sahipsiz -= m; }
    if (sahipsiz > 0n) koy(s, null, sahipsiz);
  }
  const duranlar = new Map([...satirlar].map(([a, s]) => [a, [...kapananlar, ...[...s.duran.keys()].filter((x): x is number => x !== null && !kapali.has(x)).sort((x, y) => x - y)]
    .flatMap((emirId) => { const miktar = s.duran.get(emirId) ?? 0n; return miktar > 0n ? [{ emirId, miktar }] : []; })]));
  // İşin aynı üründe ve operasyonda açık eksisi artanından önce gelir; önce eksinin durduğu satırdaki parça.
  for (const [a, s] of satirlar) {
    for (const e of kapananlar) {
      let borc = s.eksiler.get(e) ?? 0n;
      if (borc <= 0n) continue;
      for (const [b, y] of satirlar) if (b !== a && grup(b) === grup(a)) borc = al(y, e, borc, new Map());
    }
  }
  return new Map([...satirlar].map(([a, s]) => [a, {
    paylar: kapananlar.flatMap((emirId) => { const miktar = s.duran.get(emirId) ?? 0n; return miktar > 0n ? [{ emirId, miktar }] : []; }),
    eksiler: acikEksiler(s, ustleri), duranlar: duranlar.get(a)!,
  }]));
}

function acikEksiler(s: Satir, ustleri: (emir: number) => readonly number[]): ArtanPayi[] {
  const duran = new Map(s.duran);
  return [...s.eksiler].sort(([a], [b]) => a - b).flatMap(([emirId, eksi]) => {
    let kalan = eksi;
    for (const sahip of [...ustleri(emirId), null]) {
      const m = kucuk(duran.get(sahip) ?? 0n, kalan);
      if (m <= 0n) continue;
      duran.set(sahip, duran.get(sahip)! - m);
      kalan -= m;
    }
    return kalan > 0n ? [{ emirId, miktar: kalan }] : [];
  });
}

// Orada duran, hiçbir açık işe ayrılmamış kadarı aşmayan artan; önce kapanan işin.
export function durandanArtan(ayrilmamis: bigint, paylar: readonly ArtanPayi[]): ArtanPayi[] {
  let kalan = ayrilmamis;
  return paylar.flatMap(({ emirId, miktar }) => {
    const m = kucuk(miktar, kalan);
    if (m <= 0n) return [];
    kalan -= m;
    return [{ emirId, miktar: m }];
  });
}

// ---- Onayla başka işe verme ----
// revizyon: işe sabitlenen çizim; 'cizimsiz': kartın çizimi yok; null: çizim var ama işe seçilmemiş.
export interface DevirIsi { emirNo: string; acik: boolean; ustKayit: boolean; malzemeNo: number | null; rotaRevizyonuId: number | null; revizyon: string | null }
export const CIZIMSIZ = 'cizimsiz';
// Verilecek parça. bekliyor: yeni iş bu hâldeki parçayı bekliyor; hâl rota revizyonunu da taşır, o yüzden iki işin revizyonu karşılaştırılmaz.
// lot: yalnız numaralı üretim lotunda. Lotun son operasyonu numarasıyla okunur ve numara rota revizyonundan bağımsızdır: araya operasyon giren rota
// güncellenen işte 10, 40, 20, yeni açılan işte 10, 20, 30 numaralıdır. Parçayı çıkaran operasyonun numarası iki işte aynı olmalıdır (hedefDevirEngeli).
export interface VerilecekHal { bekliyor: boolean; lot?: { revizyon: number | null; ayniNumara: boolean } }
export const BASKA_NUMARA = 'Parçayı çıkaran operasyonun numarası bu işte farklı.';
// null: kolun önündeki operasyon işte yoktur, numarası aranmaz. undefined: iş bu hâli tanımıyor; bilinmeyen numara eşit sayılmaz.
export const ayniNumara = (eski: number | null | undefined, yeni: number | null | undefined): boolean =>
  eski !== undefined && yeni !== undefined && (eski === null || yeni === null || eski === yeni);
export const beklemiyorIletisi = (emirNo: string): string => `${emirNo} bu operasyondan çıkan parçayı beklemiyor.`;
// Bilinmeyen revizyon eşit sayılmaz. Çizimi hiç olmayan üründe ayrılacak revizyon yoktur. hal null: parçanın hâlini bildirmeyen eski istemci.
export function artanDevirEngeli(eski: DevirIsi, yeni: DevirIsi, hal: VerilecekHal | null): string | null {
  if (!yeni.acik) return `${yeni.emirNo} açık değil.`;
  if (yeni.ustKayit) return `${yeni.emirNo} partilere bölünmüş; partisini seçin.`;
  if (yeni.malzemeNo === null || yeni.malzemeNo !== eski.malzemeNo) return `${yeni.emirNo} başka ürünün işi.`;
  if (yeni.rotaRevizyonuId === null || eski.rotaRevizyonuId === null) return 'Rota revizyonu bilinmiyor.';
  if (hal?.lot?.revizyon === null) return 'Lotun rota revizyonu bilinmiyor.';
  if (hal === null && eski.rotaRevizyonuId !== yeni.rotaRevizyonuId) return 'Rota revizyonu farklı.';
  if (hal?.bekliyor === false) return beklemiyorIletisi(yeni.emirNo);
  if (hal?.lot?.ayniNumara === false) return BASKA_NUMARA;
  if (yeni.revizyon === null || eski.revizyon === null) return `${eski.revizyon === null ? eski.emirNo : yeni.emirNo} işinin çizim revizyonu bilinmiyor.`;
  if (yeni.revizyon !== eski.revizyon) return 'Çizim revizyonu farklı.';
  return null;
}
// Ayrılanın artışı: ayrılan, işin parçasından eksisi çıkınca kalandır. Eksisi olan ve ayrılanı kalmamış işe gelen parça önce eksiyi karşılar.
export function devirdeAyrilacak(miktar: bigint, g: { ayrilan: bigint; pay: bigint; eksi: bigint }): bigint {
  if (g.ayrilan > 0n || g.eksi <= g.pay) return miktar;
  const eksik = g.eksi - g.pay;
  return miktar > eksik ? miktar - eksik : 0n;
}
// Parçanın durduğu yer onayla vermeye uymuyorsa nedeni; konum türü bilinmeyen değilse verilir.
const VERILMEZ: Readonly<Record<string, string>> = {
  fason: 'Parça fasonda; dönünce verilir.', yolda: 'Parça yolda; yerine varınca verilir.', sevkiyat: 'Parça sevk alanında; rafa dönünce verilir.',
  hurda: 'Parça hurda alanında.', karantina: 'Parça karantinada; kalite kararından sonra verilir.',
};
export const artanYeriEngeli = (konumTuru: string): string | null => VERILMEZ[konumTuru] ?? null;
