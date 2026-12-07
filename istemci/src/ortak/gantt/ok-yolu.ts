// Gantt bağ oku: öncül ile ardıl arasındaki okun yolu. Kokpit ve APQP Gantt'ı ortak kullanır.
// Bağ türü: b öncül bitince başlar, o örtüşmeli (öncül bitmeden başlayabilir).
export type BagTuru = 'b' | 'o';
// Bağ okunun yolu (px). Kutu: işin sol ve sağ kenarı, orta yüksekliği, yüksekliği ve satırının yüksekliği. Ok başka işlerin yazısının
// üstünden geçmesin diye yatayda yalnız satır aralarından (iki satırın sınırı) yürür: öncülden çıkar, kendi satırının ardıla bakan sınırına
// iner, aradaki satırlarda boş bir hizadan ardılın satır sınırına geçer ve ardılın sol kenarının ortasına soldan girer. Bitince: öncülün
// sağ kenarından; örtüşmeli: öncülün ardıla bakan kenarından, ardılın başlangıç hizasında. Köşeler yuvarlaktır.
// Dikey geçiş öncülün çıkışı ile ardılın girişi arasındaki pencerede aranır: dolu satırlarda pencerenin dışına (ardılın ötesine) gidip geri
// dönen ok adımı takip etmeyi zorlaştırır; boş hiza yoksa ok en az işin üstünden geçen hizadan iner.
export interface OkKutusu { x1: number; x2: number; y: number; h: number; satir: number }
export interface OkEngeli { x1: number; x2: number; y: number }
const OK_PAYI = 8, OK_KOSE = 12;
const yuvarla = (n: number): number => Math.round(n * 10) / 10;
type Nokta = readonly [number, number];
function yuvarlakYol(noktalar: readonly Nokta[]): string {
  // Üst üste ve aynı doğrultudaki ara noktalar düşer.
  const l: Nokta[] = [];
  for (const n of noktalar) {
    const son = l.at(-1), onceki = l.at(-2);
    if (son && Math.abs(son[0] - n[0]) < 0.05 && Math.abs(son[1] - n[1]) < 0.05) continue;
    if (son && onceki && ((Math.abs(onceki[0] - son[0]) < 0.05 && Math.abs(son[0] - n[0]) < 0.05) || (Math.abs(onceki[1] - son[1]) < 0.05 && Math.abs(son[1] - n[1]) < 0.05))) l.pop();
    l.push(n);
  }
  const uz = (a: Nokta, b: Nokta): number => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
  const yaklas = (a: Nokta, b: Nokta, r: number): Nokta => { const u = uz(a, b) || 1; return [a[0] + (b[0] - a[0]) * r / u, a[1] + (b[1] - a[1]) * r / u]; };
  const yaz = (n: Nokta): string => `${String(yuvarla(n[0]))},${String(yuvarla(n[1]))}`;
  let d = `M${yaz(l[0]!)}`;
  for (let i = 1; i < l.length - 1; i++) {
    const r = Math.min(OK_KOSE, uz(l[i - 1]!, l[i]!) / 2, uz(l[i]!, l[i + 1]!) / 2);
    d += ` L${yaz(yaklas(l[i]!, l[i - 1]!, r))} Q${yaz(l[i]!)} ${yaz(yaklas(l[i]!, l[i + 1]!, r))}`;
  }
  return `${d} L${yaz(l.at(-1)!)}`;
}
// Dikey geçişin hizası: [bas, son] penceresinde aradaki satırların işine denk gelmeyen, bas'a en yakın hiza; yoksa en az işe denk gelen.
function gecisHizasi(bas: number, son: number, arada: readonly OkEngeli[]): number {
  const alt = Math.min(bas, son), ust = Math.max(bas, son);
  const denk = (x: number): number => arada.filter((g) => x > g.x1 - OK_PAYI && x < g.x2 + OK_PAYI).length;
  const adaylar = [bas, son, ...arada.flatMap((g) => [g.x1 - OK_PAYI, g.x2 + OK_PAYI])]
    .filter((x) => x >= alt && x <= ust)
    .sort((p, q) => Math.abs(p - bas) - Math.abs(q - bas));
  let x = bas, en = denk(bas);
  for (const y of adaylar) { if (en === 0) break; const n = denk(y); if (n < en) { x = y; en = n; } }
  return x;
}
export function okYolu(a: OkKutusu, b: OkKutusu, tur: BagTuru, engeller: readonly OkEngeli[] = []): string {
  const ex = b.x1, ey = b.y, ayniSatir = Math.abs(ey - a.y) < 1;
  // Aynı satırda ardıl öncülden sonra başlıyorsa ve aralarında iş yoksa ok düz gider.
  if (ayniSatir && tur === 'b' && ex >= a.x2 && !engeller.some((g) => Math.abs(g.y - a.y) < 1 && g.x1 < ex && g.x2 > a.x2)) return yuvarlakYol([[a.x2, a.y], [ex, ey]]);
  const yon = ayniSatir || ey > a.y ? 1 : -1;
  const sinirA = a.y + yon * a.satir / 2, sinirB = ayniSatir ? sinirA : ey - yon * b.satir / 2;
  const bas: Nokta[] = tur === 'o'
    ? [[Math.min(Math.max(ex, a.x1 + 4), a.x2 - 4), a.y + yon * a.h / 2]]
    : [[a.x2, a.y], [a.x2 + OK_PAYI, a.y]];
  // Aradaki satırlarda dikey geçişin denk geldiği iş varsa geçiş pencere içinde boş hizaya kayar.
  const arada = engeller.filter((g) => (g.y - sinirA) * (g.y - sinirB) < 0);
  const x = gecisHizasi(bas.at(-1)![0], ex - OK_PAYI, arada);
  // Geçiş çıkış payının içinde kaldıysa ok doğrudan o hizaya çıkar; satır sınırında birkaç piksellik kırık kalmaz.
  if (tur === 'b' && x >= a.x2 + 2 && x < a.x2 + OK_PAYI) bas[1] = [x, a.y];
  return yuvarlakYol([...bas, [bas.at(-1)![0], sinirA], [x, sinirA], [x, sinirB], [ex - OK_PAYI, sinirB], [ex - OK_PAYI, ey], [ex, ey]]);
}
export const okUcu = (b: OkKutusu): string => `M${yuvarla(b.x1)},${yuvarla(b.y)} l-6,-3.5 v7 z`;
