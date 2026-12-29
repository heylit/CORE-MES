import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import type { Koku } from './aile-payi-kurallar.ts';
import { binde, bindenMetin, kararPayi, type KararNeti, type KararSatiri, type KararTasimasi } from './kurallar.ts';
import { ayniLot, type LotPayi, type LotYeri } from './red-paylari-kurallar.ts';

// 5383: uygunsuzluk kapanırken kararını beklerken alınmış parçadan ne kadarı yeniden karar bekler (saf). İşin karar bekleyen adedi sayımdadır; stokta
// bulunamayan bölümü uygunsuzluktadır. Bekleyene dönen bunu geçmez: geçen kadarının kararı uygunsuzluk sürerken verilmiştir.
export type BekleyenSatiri = KararSatiri & { partiEmriId: number | null };

const enAz = (a: bigint, b: bigint): bigint => (a < b ? a : b);
const sifirdan = (x: bigint): bigint => (x > 0n ? x : 0n);
const topla = <T>(l: readonly T[], f: (x: T) => bigint): bigint => l.reduce((t, x) => t + f(x), 0n);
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

// İşlerin kalite kalite neti. Kalitesi işin adı yazılmadan değişen parçanınki önceki kalitesinde kalır; toplamı, işin orada duran adedidir.
export type KaliteliNet = KararNeti & { kalite: KaliteDurumu };
const orada = (netler: readonly KararNeti[], yer: LotYeri, is: number): bigint => netler.reduce((t, n) => (n.uretimEmriId === is && ayniLot(n, yer) ? t + binde(n.net) : t), 0n);

// Payları işlerin hakkına böler. Önce işin adıyla alınmış pay; sonra işi yazılmadan alınmış olup durduğu yerde işin neti bulunan; sonra lotu o işin
// olan ya da lotunda işin neti bulunan. is: payın karşıladığı iş; payın kendi işi (uretimEmriId) değişmez, koku ile karşılaştırılır. kirinti: parça
// başına yuvarlamadan doğan fark; payın o kadarı ayrı bırakılmaz.
export function islereBol<P extends LotPayi>(
  paylar: readonly P[], haklar: ReadonlyMap<number, bigint>, netler: readonly KararNeti[], lotunIsi: ReadonlyMap<number, number | null>,
  kirinti = 0n, koku: Koku = (is) => is,
): { verilen: (P & { is: number })[]; kalan: P[] } {
  const hak = new Map(haklar);
  const kalan = paylar.map((p) => ({ ...p }));
  const verilen: (P & { is: number })[] = [];
  const netiVar = (is: number, uyar: (n: KararNeti) => boolean): boolean => netler.some((n) => n.uretimEmriId === is && binde(n.net) > 0n && uyar(n));
  const sira: ((p: P, is: number) => boolean)[] = [
    (p, is) => p.uretimEmriId !== null && koku(p.uretimEmriId) === is,
    (p, is) => p.uretimEmriId === null && netiVar(is, (n) => ayniLot(n, p)),
    (p, is) => lotunIsi.get(p.partiId) === is || netiVar(is, (n) => n.partiId === p.partiId),
  ];
  for (const uyar of sira) {
    for (const p of kalan) {
      for (const [is, h] of hak) {
        const miktar = h > 0n && p.miktar <= h + kirinti ? p.miktar : enAz(p.miktar, h);
        if (miktar <= 0n || !uyar(p, is)) continue;
        verilen.push({ ...p, miktar, is });
        p.miktar -= miktar;
        ekle(hak, is, -miktar);
      }
    }
  }
  return { verilen, kalan: kalan.filter((p) => p.miktar > 0n) };
}

// İşin kırmızı duran payı. kararli: kararla ya da girerken kırmızı olan, uygunsuzlukta olmayan. Onun içinde kararla: ilk parça ya da ölçüm kararıyla;
// girerken: hareketinde karar yazmayan. uygunsuzlukta: serbestken uygunsuzluğa alınmış.
export interface KirmiziNedenleri { kararli: bigint; kararla: bigint; girerken: bigint; uygunsuzlukta: bigint }
// adina: kırmızı kalitede işin adına bulunan. duran: orada işin serbest ve bekleyen (uygunsuzluğa beklerken alınmış da) bulunanı.
export interface KirmiziYeri extends LotYeri { adina: bigint; duran: bigint }
// netler: işlerin orada kalite kalite neti. bekleyen: uygunsuzluk hiç açılmamış gibi okunan bekleyen satırlar ve işlerin oradaki neti.
export function kirmiziNedenleri(
  yerler: readonly KirmiziYeri[], paylar: readonly LotPayi[], netler: readonly KaliteliNet[], bekleyen: { satirlar: readonly KararSatiri[]; netler: readonly KararNeti[] },
  uretimEmriId: number, lotunIsi: ReadonlyMap<number, number | null>,
): KirmiziNedenleri {
  const sonuc: KirmiziNedenleri = { kararli: 0n, kararla: 0n, girerken: 0n, uygunsuzlukta: 0n };
  for (const d of yerler) {
    // Uygunsuzluk lotla açılır: lotsuz duran kırmızı kararla kırmızıdır.
    if (d.partiId === null) { sonuc.kararli += d.adina; sonuc.kararla += d.adina; continue; }
    const buradaki = <T extends LotYeri>(l: readonly T[]): T[] => l.filter((x) => ayniLot(x, d));
    const miktari = (uyar: (p: LotPayi) => boolean): bigint => topla(buradaki(paylar), (p) => (uyar(p) ? p.miktar : 0n));
    const uygunsuz = (is: number | null, uyar: (p: LotPayi) => boolean = () => true): bigint => miktari((p) => p.tur === 'uygunsuzluk' && p.uretimEmriId === is && uyar(p));
    const serbestken = (p: LotPayi): boolean => p.onceki !== 'karar_bekliyor';
    const kararlar = miktari((p) => p.tur !== 'uygunsuzluk');
    const kararli = enAz(sifirdan(d.adina - uygunsuz(uretimEmriId)), kararlar), kararla = enAz(kararli, miktari((p) => p.neden === 'ilk_parca' || p.neden === 'olcum'));
    sonuc.kararli += kararli;
    sonuc.kararla += kararla;
    sonuc.girerken += enAz(kararli - kararla, miktari((p) => p.neden === 'diger'));
    const adiyla = uygunsuz(uretimEmriId, serbestken), adsiz = uygunsuz(null, serbestken);
    // İşi yazılmadan alınanın ne kadarı işindir: orada duran bütün payından bulunanlar düşülünce kalan. Kimin olduğu bilinmeyen bekleyen ve reddedilmiş
    // de düşülür; çok sayılırsa kararını bekleyen parça serbest sanılır.
    const sahipsizBekleyen = sifirdan(topla(buradaki(bekleyen.satirlar), (s) => binde(s.miktar)) - topla(buradaki(bekleyen.netler), (n) => sifirdan(binde(n.net))));
    const sahipsizKararli = sifirdan(kararlar - topla(buradaki(netler), (n) => (n.kalite === 'red' ? sifirdan(binde(n.net) - uygunsuz(n.uretimEmriId)) : 0n)));
    const kalan = orada(netler, d, uretimEmriId) - d.duran - adiyla - kararli - sahipsizBekleyen - sahipsizKararli;
    sonuc.uygunsuzlukta += adiyla + (lotunIsi.get(d.partiId) === uretimEmriId ? adsiz : enAz(adsiz, sifirdan(kalan)));
  }
  return sonuc;
}

// Karantinada fason adımlarının dönüşünden duran. Girişinde hatalı bulunan (gkkRed) uygunsuzluğun parçası değildir, kırmızı kalır.
export const gkkRediHaric = <A extends { miktar: bigint; gkkRed: bigint; redDuran: bigint }>(adimlar: readonly A[]): A[] =>
  adimlar.map((a) => ({ ...a, miktar: sifirdan(a.miktar - a.gkkRed), redDuran: sifirdan(a.redDuran - a.gkkRed) }));
// Bunun kırmızı bölümü; bekleyen: aynı satırda giriş kontrolünü bekleyen.
export const fasondanKirmizi = (adimlar: readonly { miktar: bigint; gkkRed: bigint; redDuran: bigint }[], bekleyen: bigint): bigint =>
  sifirdan(gkkRediHaric(adimlar).reduce((t, a) => t + a.miktar, -bekleyen));
