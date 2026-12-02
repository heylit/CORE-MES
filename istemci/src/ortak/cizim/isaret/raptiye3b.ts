// 3B modelde yüzeye konan raptiyenin saf modeli (toplantı, 4129). Nokta ve normal modelin kendi koordinatındadır (STEP birimi);
// kamera, not açılınca modelin o açıya dönmesi için notla saklanır.

export type Vektor3 = readonly [number, number, number];
export interface Kamera3B { konum: Vektor3; hedef: Vektor3 }
export interface Raptiye3B { id: string | number; nokta: Vektor3; normal: Vektor3; kamera: Kamera3B; no: number; kapali?: boolean }
export interface Kutu3B { mn: readonly number[]; mx: readonly number[] }

const sonlu = (v: readonly number[]): boolean => v.length === 3 && v.every((n) => Number.isFinite(n));

// Nokta modelin kutusunun içinde (köşegenin binde biri payla) olmalı; normal sıfır olmamalı; kamera hedefin üstünde durmamalı.
export function raptiye3BReddi(r: Pick<Raptiye3B, 'nokta' | 'normal' | 'kamera'>, kutu: Kutu3B): string | null {
  if (![r.nokta, r.normal, r.kamera.konum, r.kamera.hedef].every(sonlu)) return 'Yer geçersiz.';
  const kosegen = Math.hypot(...[0, 1, 2].map((k) => (kutu.mx[k] ?? 0) - (kutu.mn[k] ?? 0)));
  const pay = kosegen / 1000;
  if (![0, 1, 2].every((k) => r.nokta[k]! >= (kutu.mn[k] ?? 0) - pay && r.nokta[k]! <= (kutu.mx[k] ?? 0) + pay)) return 'Nokta modelin dışında.';
  if (Math.hypot(...r.normal) < 1e-9) return 'Yüzey yönü geçersiz.';
  if (Math.hypot(...[0, 1, 2].map((k) => r.kamera.konum[k]! - r.kamera.hedef[k]!)) < 1e-9) return 'Görüş açısı geçersiz.';
  return null;
}

export const birimVektor = (v: Vektor3): Vektor3 => {
  const u = Math.hypot(...v);
  return u > 0 ? [v[0] / u, v[1] / u, v[2] / u] : v;
};

// three'nin `project` sonucu (normalleştirilmiş aygıt koordinatı, -1..1) ekran pikseline çevrilir. Kameranın arkasındaki ya da
// kesit düzleminin kestiği tarafta kalan nokta gizlenir.
export function ekranKonumu(ndc: Vektor3, en: number, boy: number): { x: number; y: number; gorunur: boolean } {
  const [x, y, z] = ndc;
  const gorunur = z > -1 && z < 1 && x >= -1 && x <= 1 && y >= -1 && y <= 1;
  return { x: ((x + 1) / 2) * en, y: ((1 - y) / 2) * boy, gorunur };
}

// Yüzü kameraya dönük raptiye tam, arkada kalan soluk gösterilir (model saydam değil; arkadaki nokta yine de bulunabilsin).
export function kamerayaDonuk(normal: Vektor3, nokta: Vektor3, kamera: Vektor3): boolean {
  const bakis: Vektor3 = [kamera[0] - nokta[0], kamera[1] - nokta[1], kamera[2] - nokta[2]];
  return normal[0] * bakis[0] + normal[1] * bakis[1] + normal[2] * bakis[2] >= 0;
}
