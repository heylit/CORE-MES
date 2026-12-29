// İki planın iş iş farkı (499 a, 506 a). Sunucudaki canlı farkı ile onay bekleyen planı canlıyla karşılaştıran ekran aynı kuralı okur:
// aynı plan gönderilmeden önce ve sonra aynı sayıyı verir (4949).
export interface FarkYeri { kaynak: string; an: number }
export interface FarkIsi extends FarkYeri { kimlik: string; anahtar: string }
export type YerFarkiTuru = 'yeni' | 'tezgah' | 'sira';

// yeni: eskide yeri yok; tezgah: eskideki hiçbir parçası o kaynakta değil; sira: aynı kaynaktaki ortak işlerin sırasında yeri değişen (ortak
// sıranın dışında kalan, en az iş). Başlangıcı da değişmeyen iş yerinde sayılır: taşınan onun arkasına geçmiştir. an: ms. eski: anahtar -> eskideki parçalar (bölünmemiş işte tek).
export function yerFarki<T extends FarkIsi>(isler: readonly T[], eski: ReadonlyMap<string, readonly FarkYeri[]>): { is: T; tur: YerFarkiTuru }[] {
  const y: { is: T; tur: YerFarkiTuru }[] = [];
  const kaynakta = new Map<string, { i: T; eskiAn: number }[]>();
  for (const i of isler) {
    const parcalar = eski.get(i.anahtar);
    if (parcalar === undefined || parcalar.length === 0) { y.push({ is: i, tur: 'yeni' }); continue; }
    const ayni = parcalar.filter((p) => p.kaynak === i.kaynak);
    if (ayni.length === 0) { y.push({ is: i, tur: 'tezgah' }); continue; }
    const l = kaynakta.get(i.kaynak) ?? [];
    l.push({ i, eskiAn: Math.min(...ayni.map((p) => p.an)) });
    kaynakta.set(i.kaynak, l);
  }
  for (const l of kaynakta.values()) {
    // Yeni planda aynı anda başlayan işlerin (aynı kişide) kendi sırası yoktur; canlı onları art arda dizer, o diziliş fark değildir.
    const eskiSirasi = new Map([...l].sort((p, q) => p.eskiAn - q.eskiAn || p.i.an - q.i.an || p.i.kimlik.localeCompare(q.i.kimlik)).map((x, n) => [x.i.kimlik, n]));
    const yeniSirasi = [...l].sort((p, q) => p.i.an - q.i.an || eskiSirasi.get(p.i.kimlik)! - eskiSirasi.get(q.i.kimlik)!);
    const yerinde = yerindeKalanlar(yeniSirasi.map((x) => eskiSirasi.get(x.i.kimlik)!), yeniSirasi.map((x) => Math.abs(x.eskiAn - x.i.an) < KAYMA_PAYI_MS));
    yeniSirasi.forEach((x, n) => { if (!yerinde.has(n)) y.push({ is: x.i, tur: 'sira' }); });
  }
  return y;
}

// Tezgâhı ve sırası aynı kalıp başlangıcı değişen iş. Canlıya alma, saati gelen işi yazıldığı ana koyar ve arkasındakileri iter: iki plan,
// değişiklik olmadan da bir dizme adımı kadar ayrılır. Kişinin elle yerleştirdiği işte dakikası, ötekilerde yarım saat aranır.
const KAYMA_PAYI_MS = 30 * 60_000, ELLE_PAY_MS = 60_000;
export const saatFarkli = (eski: number, yeni: number, simdi: number, elle: boolean): boolean =>
  Math.abs(Math.max(simdi, eski) - Math.max(simdi, yeni)) >= (elle ? ELLE_PAY_MS : KAYMA_PAYI_MS);

// Artan alt dizinin konumları (O(n log n)): önce en çok başlangıcı değişmeyen işi, sonra en çok işi tutan; eşitlikte son bulunan.
// a: 0..n-1 sıra numaraları, her biri bir kez.
function yerindeKalanlar(a: readonly number[], ayniSaat: readonly boolean[]): Set<number> {
  const n = a.length, onceki = new Array<number>(n).fill(-1), toplam = new Array<number>(n).fill(0);
  // Önek en büyüğü ağacı (Fenwick): sırası küçük olanların en ağır dizisinin son konumu.
  const agac = new Array<number>(n + 1).fill(-1);
  const agir = (x: number, y: number): number => (x < 0 ? y : y < 0 ? x : toplam[x]! > toplam[y]! || (toplam[x] === toplam[y] && x > y) ? x : y);
  let son = -1;
  for (let k = 0; k < n; k++) {
    let e = -1;
    for (let s = a[k]!; s > 0; s -= s & -s) e = agir(e, agac[s]!);
    onceki[k] = e;
    toplam[k] = (e < 0 ? 0 : toplam[e]!) + (ayniSaat[k] === true ? n + 1 : 1);
    for (let s = a[k]! + 1; s <= n; s += s & -s) agac[s] = agir(agac[s]!, k);
    son = agir(son, k);
  }
  const y = new Set<number>();
  for (let k = son; k >= 0; k = onceki[k]!) y.add(k);
  return y;
}
