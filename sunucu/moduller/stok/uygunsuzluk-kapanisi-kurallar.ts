import { binde, bindenMetin, kararPayi, type KararNeti, type KararSatiri, type KararTasimasi } from './kurallar.ts';
import { ayniLot, type LotPayi } from './red-paylari-kurallar.ts';

// 5383: uygunsuzluk kapanırken kararını beklerken alınmış parçadan ne kadarı yeniden karar bekler (saf). İşin karar bekleyen adedi sayımdadır; stokta
// bulunamayan bölümü uygunsuzluktadır. Bekleyene dönen bunu geçmez: geçen kadarının kararı uygunsuzluk sürerken verilmiştir.
export type BekleyenSatiri = KararSatiri & { partiEmriId: number | null };

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const ekle = (m: Map<number, bigint>, is: number, miktar: bigint): void => { m.set(is, (m.get(is) ?? 0n) + miktar); };

// 5398: parçaya işlenmemiş ret, lotta duran parçada aranır; reddedildikten sonra hurdaya çıkmış olan artık aranmaz. Dönen, rette düşülecek miktardır.
// Çıkış yalnız kendinden önce verilmiş ve parçaya işlenmemiş retten düşer; işlenmiş olan ilk retlerindir. Bilinmeyen parça kırmızı kalır.
export function retSonrasiCikan(retler: readonly { an: bigint; miktar: bigint }[], islenmis: bigint, cikanlar: readonly { an: bigint; miktar: bigint }[]): bigint {
  const olaylar = [...retler.map((r) => ({ ...r, ret: true })), ...cikanlar.map((c) => ({ ...c, ret: false }))].sort((a, b) => (a.an < b.an ? -1 : a.an > b.an ? 1 : Number(b.ret) - Number(a.ret)));
  let islenen = islenmis, aranan = 0n, dusulen = 0n;
  for (const o of olaylar) {
    if (o.ret) {
      const m = enAz(islenen, o.miktar);
      islenen -= m;
      aranan += o.miktar - m;
    } else {
      const m = enAz(aranan, o.miktar);
      aranan -= m;
      dusulen += m;
    }
  }
  return dusulen;
}

// İşlerin (iş -> karar bekleyen miktar) stokta karşılığı olmayan bekleyeni. Stoktaki, kararın bulacağı gibi (kararPayi) işlere sırayla dağıtılır; aynı parça
// iki işe sayılmaz. Yoldaki teslim bulunmuş sayılır.
export function stoktaBulunamayan(
  satirlar: readonly BekleyenSatiri[], netler: readonly KararNeti[], tasimalar: readonly KararTasimasi[], isler: ReadonlyMap<number, bigint>,
): Map<number, bigint> {
  const duran = satirlar.map((s) => ({ ...s }));
  const net = netler.map((n) => ({ ...n }));
  const sonuc = new Map<number, bigint>();
  for (const [is, bekleyen] of [...isler].sort(([a], [b]) => a - b)) {
    let kalan = netler.filter((n) => n.uretimEmriId === is).reduce((t, n) => t - binde(n.yolda), bekleyen);
    const kendiLotuOnce = [...duran].sort((a, b) => Number(b.partiEmriId === is) - Number(a.partiEmriId === is));
    for (const { konumId, partiId, alinan } of kararPayi(kendiLotuOnce, net, tasimalar, is, kalan)) {
      const s = duran.find((x) => ayniLot(x, { konumId, partiId }))!;
      s.miktar = bindenMetin(binde(s.miktar) - alinan);
      s.serbest = bindenMetin(binde(s.serbest) - alinan);
      const n = net.find((x) => x.uretimEmriId === is && ayniLot(x, s));
      if (n === undefined) net.push({ konumId, partiId, uretimEmriId: is, net: bindenMetin(-alinan), yurutulen: '0', yolda: '0', yerinde: false });
      else n.net = bindenMetin(binde(n.net) - alinan);
      kalan -= alinan;
    }
    if (kalan > 0n) sonuc.set(is, kalan);
  }
  return sonuc;
}

// Payları işlerin hakkına böler. Önce işin adıyla alınmış pay; sonra işi yazılmadan alınmış olup durduğu yerde işin neti bulunan; sonra lotu o işin
// olan ya da lotunda işin neti bulunan. is: payın karşıladığı iş; payın kendi işi (uretimEmriId) değişmez.
export function islereBol<P extends LotPayi>(
  paylar: readonly P[], haklar: ReadonlyMap<number, bigint>, netler: readonly KararNeti[], lotunIsi: ReadonlyMap<number, number | null>,
): { verilen: (P & { is: number })[]; kalan: P[] } {
  const hak = new Map(haklar);
  const kalan = paylar.map((p) => ({ ...p }));
  const verilen: (P & { is: number })[] = [];
  const netiVar = (is: number, uyar: (n: KararNeti) => boolean): boolean => netler.some((n) => n.uretimEmriId === is && binde(n.net) > 0n && uyar(n));
  const sira: ((p: P, is: number) => boolean)[] = [
    (p, is) => p.uretimEmriId === is,
    (p, is) => p.uretimEmriId === null && netiVar(is, (n) => ayniLot(n, p)),
    (p, is) => lotunIsi.get(p.partiId) === is || netiVar(is, (n) => n.partiId === p.partiId),
  ];
  for (const uyar of sira) {
    for (const p of kalan) {
      for (const [is, h] of hak) {
        const miktar = enAz(p.miktar, h);
        if (miktar <= 0n || !uyar(p, is)) continue;
        verilen.push({ ...p, miktar, is });
        p.miktar -= miktar;
        ekle(hak, is, -miktar);
      }
    }
  }
  return { verilen, kalan: kalan.filter((p) => p.miktar > 0n) };
}

// Karantinada fason adımlarının dönüşünden duran. Girişinde hatalı bulunan (gkkRed) uygunsuzluğun parçası değildir, kırmızı kalır.
export const gkkRediHaric = <A extends { miktar: bigint; gkkRed: bigint; redDuran: bigint }>(adimlar: readonly A[]): A[] =>
  adimlar.map((a) => ({ ...a, miktar: sifirdan(a.miktar - a.gkkRed), redDuran: sifirdan(a.redDuran - a.gkkRed) }));
// Bunun kırmızı bölümü; bekleyen: aynı satırda giriş kontrolünü bekleyen.
export const fasondanKirmizi = (adimlar: readonly { miktar: bigint; gkkRed: bigint; redDuran: bigint }[], bekleyen: bigint): bigint =>
  sifirdan(gkkRediHaric(adimlar).reduce((t, a) => t + a.miktar, -bekleyen));
