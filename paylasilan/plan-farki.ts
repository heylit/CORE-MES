// İki planın iş iş farkı (499 a, 506 a). Sunucudaki canlı farkı ile onay bekleyen planı canlıyla karşılaştıran ekran aynı kuralı okur:
// aynı plan gönderilmeden önce ve sonra aynı sayıyı verir (4949).
export interface FarkYeri { kaynak: string; an: number }
export interface FarkIsi extends FarkYeri { kimlik: string; anahtar: string }
export type YerFarkiTuru = 'yeni' | 'tezgah' | 'sira';

// yeni: eskide yeri yok; tezgah: eskideki hiçbir parçası o kaynakta değil; sira: aynı kaynaktaki ortak işlerin sırasında yeri değişen (en
// uzun ortak sıranın dışında kalan, en az iş). Saat burada kıyaslanmaz. eski: anahtar -> eskideki parçalar (bölünmemiş işte tek).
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
    const yerinde = enUzunArtan(yeniSirasi.map((x) => eskiSirasi.get(x.i.kimlik)!));
    yeniSirasi.forEach((x, n) => { if (!yerinde.has(n)) y.push({ is: x.i, tur: 'sira' }); });
  }
  return y;
}

// Tezgâhı ve sırası aynı kalıp başlangıcı değişen iş. Canlıya alma, saati gelen işi yazıldığı ana koyar ve arkasındakileri iter: iki plan,
// değişiklik olmadan da bir dizme adımı kadar ayrılır. Kişinin elle yerleştirdiği işte dakikası, ötekilerde yarım saat aranır.
const KAYMA_PAYI_MS = 30 * 60_000, ELLE_PAY_MS = 60_000;
export const saatFarkli = (eski: number, yeni: number, simdi: number, elle: boolean): boolean =>
  Math.abs(Math.max(simdi, eski) - Math.max(simdi, yeni)) >= (elle ? ELLE_PAY_MS : KAYMA_PAYI_MS);

// En uzun artan alt dizinin konumları (O(n log n)); eşitlikte ilk bulunan.
function enUzunArtan(a: readonly number[]): Set<number> {
  const uclar: number[] = [];
  const onceki = new Array<number>(a.length).fill(-1);
  for (let n = 0; n < a.length; n++) {
    let alt = 0;
    let ust = uclar.length;
    while (alt < ust) { const o = (alt + ust) >> 1; if (a[uclar[o]!]! < a[n]!) alt = o + 1; else ust = o; }
    if (alt > 0) onceki[n] = uclar[alt - 1]!;
    uclar[alt] = n;
  }
  const y = new Set<number>();
  for (let n = uclar.length > 0 ? uclar[uclar.length - 1]! : -1; n >= 0; n = onceki[n]!) y.add(n);
  return y;
}
