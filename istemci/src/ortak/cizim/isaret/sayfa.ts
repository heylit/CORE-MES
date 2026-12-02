// PDF sayfası üstündeki katmanların koordinatı. Öğeler sayfanın görünüm noktasında (pdf.js ölçek 1, sol üst köşe başlangıç, sayfanın
// /Rotate değeri uygulanmış) tutulur; PDF'e yazarken sayfanın kendi koordinatına çevrilir. Çizim Merkezi düzenleyicisi ve toplantı
// işaretleri aynı dönüşümü kullanır: ikisinin PDF'e yazdığı yer ekranda görülen yerle aynı olsun.

export interface Kutu { x: number; y: number; g: number; y2: number }

// pdf.js'in `page.view` (görünür kutu: x1, y1, x2, y2) ve `page.rotate` değeri.
export interface SayfaKutusu { kutu: readonly [number, number, number, number]; donme: number }

export const donmeSapla = (d: number): 0 | 90 | 180 | 270 => {
  const k = ((Math.round(d / 90) * 90) % 360 + 360) % 360;
  return k as 0 | 90 | 180 | 270;
};

// pdf.js PageViewport dönüşümünün (ölçek 1) aynısı: görünüm = M · pdf + t.
function donusum(s: SayfaKutusu): { a: number; b: number; c: number; d: number; e: number; f: number; en: number; boy: number } {
  const [x1, y1, x2, y2] = s.kutu;
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
  const [a, b, c, d] = ({ 0: [1, 0, 0, -1], 90: [0, 1, 1, 0], 180: [-1, 0, 0, 1], 270: [0, -1, -1, 0] } as const)[donmeSapla(s.donme)];
  const yan = a === 0;
  const ox = yan ? Math.abs(cy - y1) : Math.abs(cx - x1);
  const oy = yan ? Math.abs(cx - x1) : Math.abs(cy - y1);
  const en = yan ? Math.abs(y2 - y1) : Math.abs(x2 - x1);
  const boy = yan ? Math.abs(x2 - x1) : Math.abs(y2 - y1);
  return { a, b, c, d, e: ox - a * cx - c * cy, f: oy - b * cx - d * cy, en, boy };
}

export function gorunumOlcusu(s: SayfaKutusu): { en: number; boy: number } {
  const { en, boy } = donusum(s);
  return { en, boy };
}

export function pdfNoktasi(s: SayfaKutusu, vx: number, vy: number): [number, number] {
  const { a, b, c, d, e, f } = donusum(s);
  // M ortogonal ve ±1 öğeli; tersi devriğidir.
  const u = vx - e, w = vy - f;
  return [a * u + b * w, c * u + d * w];
}

export function gorunumNoktasi(s: SayfaKutusu, px: number, py: number): [number, number] {
  const { a, b, c, d, e, f } = donusum(s);
  return [a * px + c * py + e, b * px + d * py + f];
}

// Görünümdeki eksene paralel kutu PDF'te de eksene paraleldir (dönme 90'ın katı).
export function pdfKutusu(s: SayfaKutusu, k: Kutu): { x: number; y: number; en: number; boy: number } {
  const [ax, ay] = pdfNoktasi(s, k.x, k.y);
  const [bx, by] = pdfNoktasi(s, k.x + k.g, k.y + k.y2);
  return { x: Math.min(ax, bx), y: Math.min(ay, by), en: Math.abs(bx - ax), boy: Math.abs(by - ay) };
}

// Resim görünümde dik dursun diye sayfanın dönmesi kadar saat yönünün tersine döndürülür; dayanak görünümdeki sol alt köşedir.
export function resimYerlesimi(s: SayfaKutusu, k: Kutu): { x: number; y: number; en: number; boy: number; donme: number } {
  const [x, y] = pdfNoktasi(s, k.x, k.y + k.y2);
  return { x, y, en: k.g, boy: k.y2, donme: donmeSapla(s.donme) };
}

export function kutuNormalle(x0: number, y0: number, x1: number, y1: number): Kutu {
  return { x: Math.min(x0, x1), y: Math.min(y0, y1), g: Math.abs(x1 - x0), y2: Math.abs(y1 - y0) };
}
