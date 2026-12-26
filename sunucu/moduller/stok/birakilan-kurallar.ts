// 5218: bir lot satırında (yer, hâl, kalite) işin kendi bıraktığı parça. Saf hesap; miktarlar binde.
// Hareketler sırayla okunur: satırdan çıkan parça, o anda satıra bırakılmış olandan alınır, yetmezse ortak stoktandır. Toplam net, önce ortak
// stoktan kullanılanı sonradan iş adına gelenden düşerdi.
// birim: iş ve ona katılmış kollar. Birim önce kendi bıraktığını, sonra ailenin öteki birimlerinin bıraktığını (en eskisinden) kullanır (4728).
// miktar: giren artı, çıkan eksi. geriAlinan: geri alınan hareketin kimliği. karsi: aynı yerde hâl ya da kalite değiştirdiyse öteki satır.
export interface SatirHareketi { id: string | null; birim: number; miktar: bigint; geriAlma: boolean; geriAlinan: string | null; karsi: string | null }

interface Pay { birim: number; miktar: bigint }
interface Cikis { id: string | null; karsi: string | null; birim: number; ortak: bigint; paylar: { pay: Pay; miktar: bigint }[] }
const enAzi = (a: bigint, b: bigint): bigint => (a < b ? a : b);

export function birimlerinBiraktigi(hareketler: readonly SatirHareketi[]): Map<number, bigint> {
  const duran: Pay[] = [];
  const cikislar: Cikis[] = [];
  const al = (c: Cikis, miktar: bigint, uygun: (p: Pay) => boolean): bigint => {
    let kalan = miktar;
    for (const p of duran.filter(uygun)) {
      const m = enAzi(p.miktar, kalan);
      if (m <= 0n) continue;
      p.miktar -= m;
      kalan -= m;
      c.paylar.push({ pay: p, miktar: m });
    }
    return kalan;
  };
  // Geri gelen, çıkışın alış sırasının tersiyle yerine döner: önce ortak stoktan alınan. Alındığı paya
  // eklenir: sayılıp azaltılan parça, ailenin sırasındaki yerini korur.
  const geriVer = (c: Cikis, miktar: bigint): bigint => {
    const ortak = enAzi(c.ortak, miktar);
    c.ortak -= ortak;
    let kalan = miktar - ortak;
    while (kalan > 0n && c.paylar.length > 0) {
      const p = c.paylar.at(-1)!;
      const m = enAzi(p.miktar, kalan);
      p.pay.miktar += m;
      p.miktar -= m;
      kalan -= m;
      if (p.miktar === 0n) c.paylar.pop();
    }
    return kalan;
  };
  for (const h of hareketler) {
    if (h.miktar < 0n) {
      const c: Cikis = { id: h.id, karsi: h.karsi, birim: h.birim, ortak: 0n, paylar: [] };
      c.ortak = al(c, al(c, -h.miktar, (p) => p.birim === h.birim), (p) => p.birim !== h.birim);
      cikislar.push(c);
      continue;
    }
    const bagli = h.geriAlinan === null ? undefined : cikislar.find((c) => c.id === h.geriAlinan);
    // Bağsız geri dönüş (sayım azaltma) aynı birimin aynı öteki satıra yaptığı son çıkıştan başlar; öyle bir çıkış yoksa parça üretimle girmiştir.
    const donulen = bagli ? [bagli] : h.geriAlma || h.karsi !== null ? cikislar.filter((c) => c.birim === h.birim && (h.geriAlma || c.karsi === h.karsi)).reverse() : [];
    let kalan = h.miktar;
    for (const c of donulen) kalan = geriVer(c, kalan);
    if (kalan > 0n) duran.push({ birim: h.birim, miktar: kalan });
  }
  const sonuc = new Map<number, bigint>();
  for (const p of duran) if (p.miktar > 0n) sonuc.set(p.birim, (sonuc.get(p.birim) ?? 0n) + p.miktar);
  return sonuc;
}
