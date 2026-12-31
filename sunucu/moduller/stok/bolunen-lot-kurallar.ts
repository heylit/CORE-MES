import { rezervePaylari } from './kurallar.ts';

const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);

// Bölünmeyen parça: `adet` parçanın miktarı. Adetle tutulan malzemede birimin kendisidir; işlenmiş parça kiloyla tutulsa da bir ürünün payıdır.
export interface BolunmezParca { miktar: bigint; adet: number }
const YUVARLAMA = 10n;
// Partilerin, işin lotunda boşta duran parçadan alacağı pay. kalan: partinin ihtiyacından lotuna bugüne dek geçen düşülmüş; işlediği ve hurdaya
// ayırdığı düşülmez, yoksa parti işledikçe yeni pay alırdı. hepsi: iş bütünüyle dağıtılmıştır, artan ana işte kalmaz; paylarını almış partilere
// adetleriyle bölünür.
export function partiPaylari(bosta: bigint, partiler: readonly { kalan: bigint; adet: number }[], g: { hepsi: boolean; parca: BolunmezParca | null }): bigint[] {
  const kalanlar = partiler.map((p) => sifirdan(p.kalan));
  const istenen = kalanlar.reduce((t, x) => t + x, 0n);
  if (bosta <= 0n) return partiler.map(() => 0n);
  if (!g.hepsi && istenen <= bosta) return kalanlar;
  const adetler = partiler.map((p) => p.adet);
  if (g.parca === null || g.parca.miktar <= 0n) return istenen > bosta ? yetmeyenPaylar(bosta, kalanlar, istenen) : rezervePaylari(bosta, istenen > 0n ? kalanlar.map(Number) : adetler, false);
  return tamParcalar(bosta, kalanlar, adetler, istenen > bosta, g.parca);
}
// Yetmeyen miktar kalanla oranlı bölünür, küsurat sondan başa birer binde dağılır: kalanını aşan pay, malzemenin gerisi gelince ötekini eksik bırakırdı.
function yetmeyenPaylar(bosta: bigint, kalanlar: readonly bigint[], istenen: bigint): bigint[] {
  const paylar = kalanlar.map((k) => (bosta * k) / istenen);
  let artan = bosta - paylar.reduce((t, x) => t + x, 0n);
  for (let i = paylar.length - 1; i >= 0 && artan > 0n; i -= 1) if (paylar[i]! < kalanlar[i]!) { paylar[i]! += 1n; artan -= 1n; }
  return paylar;
}
// Reddedilmiş lot bölünürse her iş kendi parçasının kararını ayrı verir: kabul edilen önce kabul edenin payıdır, lotta kalan kırmızı kararı
// verilmemiş partilerin payı sayılır. Partiler ancak bekledikleri kırmızıdan çoksa serbest parça alır.
export function kirmiziylaPaylar(
  bosta: bigint, partiler: readonly { kalan: bigint; adet: number }[],
  g: { hepsi: boolean; parca: BolunmezParca | null; kirmizi: bigint; kabul: { parti: number; adet: number } | null },
): bigint[] {
  const ilk = g.kabul === null || g.parca === null ? 0n : ((n: bigint, kalan: bigint) => [n + YUVARLAMA < kalan ? n : kalan, sifirdan(bosta)].reduce((a, b) => (b < a ? b : a)))(
    (g.parca.miktar * BigInt(g.kabul.adet)) / BigInt(g.parca.adet), sifirdan(partiler[g.kabul.parti]!.kalan));
  const oteki = partiler.map((p, i) => (i === g.kabul?.parti ? { ...p, kalan: p.kalan - ilk } : p)), kalan = bosta - ilk;
  const enCok = sifirdan(oteki.reduce((t, p) => t + sifirdan(p.kalan), 0n) - g.kirmizi);
  const paylar = partiPaylari(g.kirmizi > 0n && enCok < kalan ? enCok : kalan, oteki, g);
  return paylar.map((n, i) => (i === g.kabul?.parti ? n + ilk : n));
}
// İş yeniden bölünürken önceki partilerin lotta karar bekleyen kırmızısı kendi paylarıdır; kabul edilen parçadan ancak artan eksikleri kadar alırlar.
export function kirmizisiDusulenler<T extends { kalan: bigint; eski: boolean }>(partiler: readonly T[], kirmizi: bigint): T[] {
  let bekleyen = sifirdan(kirmizi);
  return partiler.map((p) => {
    const n = !p.eski || p.kalan <= 0n ? 0n : p.kalan < bekleyen ? p.kalan : bekleyen;
    bekleyen -= n;
    return { ...p, kalan: p.kalan - n };
  });
}
function tamParcalar(bosta: bigint, kalanlar: readonly bigint[], adetler: readonly number[], yetmiyor: boolean, parca: BolunmezParca): bigint[] {
  const kac = (m: bigint): number => Math.floor((Number(m) * parca.adet) / Number(parca.miktar) + 0.1);
  const istenenler = kalanlar.map(kac), agirliklar = istenenler.some((n) => n > 0) ? istenenler : adetler;
  const paylar = rezervePaylari(BigInt(kac(bosta)) * 1000n, agirliklar, true).map((x) => Number(x / 1000n));
  const son = agirliklar.findLastIndex((a) => a > 0);
  // Yetmeyen parçada küsuratın kaldığı son parti payından çok almaz.
  if (yetmiyor && agirliklar === istenenler) {
    for (let i = 0; i < son && paylar[son]! > istenenler[son]!; i += 1) {
      const n = Math.min(istenenler[i]! - paylar[i]!, paylar[son]! - istenenler[son]!);
      paylar[i]! += n;
      paylar[son]! -= n;
    }
  }
  const miktarlar = paylar.map((n, i) => {
    const m = (BigInt(n) * parca.miktar) / BigInt(parca.adet), fark = kalanlar[i]! - m;
    return n > 0 && fark <= YUVARLAMA && fark >= -YUVARLAMA ? kalanlar[i]! : m;
  });
  miktarlar[son] = bosta - miktarlar.reduce((t, x, i) => (i === son ? t : t + x), 0n);
  return miktarlar;
}

// Lot satırlarının bölünebilen kadarı: yoldaki, hazırlık yerindeki ve aynı yer ile hâldeki eksinin karşılığı işin lotunda bekler.
export interface LotSatiri { lotId: number; malzemeId: number; partiId: number; konumId: number; statuId: number | null; kalite: string; miktar: bigint; yolda: bigint; hazirlikta: boolean }
export function bolunebilenler<T extends LotSatiri>(satirlar: readonly T[]): (T & { bosta: bigint })[] {
  const yeri = (x: LotSatiri): string => [x.malzemeId, x.konumId, x.statuId].join('|');
  const eksi = new Map<string, bigint>();
  for (const x of satirlar) if (x.miktar < 0n) eksi.set(yeri(x), (eksi.get(yeri(x)) ?? 0n) - x.miktar);
  return satirlar.flatMap((x) => {
    if (x.miktar <= 0n || x.hazirlikta || (x.kalite !== 'serbest' && x.kalite !== 'sartli')) return [];
    const bos = sifirdan(x.miktar - x.yolda), acik = eksi.get(yeri(x)) ?? 0n, kapanan = acik < bos ? acik : bos;
    eksi.set(yeri(x), acik - kapanan);
    return bos > kapanan ? [{ ...x, bosta: bos - kapanan }] : [];
  });
}

// Seçim yapılmayınca partiler sırayla, en eski satırdan alır. Satır partinin, sütun lot satırınındır.
export function enEskiden(bostalar: readonly bigint[], paylar: readonly bigint[]): bigint[][] {
  const kalan = [...bostalar];
  return paylar.map((pay) => kalan.map((bosta, k) => {
    const n = pay < bosta ? pay : bosta;
    kalan[k] = bosta - n;
    pay -= n;
    return n;
  }));
}

// Planlamacının bölme penceresinde yazdığı: partinin o lottan alacağı.
export interface LotSecimi { emirId: number; lotId: number; malzemeId: number; statuId: number | null; miktar: bigint }
// Pencere açıldıktan sonra pay ya da lot değişmişse seçim tutmaz: her partinin seçtiği payı kadardır, lottan istenen boştakini aşmaz.
export function secimTutuyor(satirlar: readonly { lotId: number; bosta: bigint }[], paylar: readonly { emirId: number; pay: bigint }[], secim: readonly LotSecimi[]): boolean {
  const topla = (xs: readonly bigint[]): bigint => xs.reduce((t, x) => t + x, 0n);
  if (secim.some((x) => x.miktar <= 0n || !paylar.some((p) => p.emirId === x.emirId))) return false;
  return paylar.every((p) => topla(secim.filter((x) => x.emirId === p.emirId).map((x) => x.miktar)) === p.pay)
    && [...new Set(secim.map((x) => x.lotId))].every((l) => topla(secim.filter((x) => x.lotId === l).map((x) => x.miktar)) <= topla(satirlar.filter((x) => x.lotId === l).map((x) => x.bosta)));
}
