// İstifli tolerans (4346 D3b): bölge okumasında ölçü sayısı ile sağındaki üst üste iki küçük sapma ("20" ve "+0.1" üstte, "-0.05" altta)
// mürekkepten ayrılır; üç parça ayrı kırpılıp ayrı okunur. OCR bütün bölgede satırları boyları farklı diye karıştırır ya da küçük satırı atar.

export type Kutu = [x: number, y: number, w: number, h: number];
export interface YiginBolmesi { sayi: Kutu; ust: Kutu; alt: Kutu }
interface Parca { x0: number; y0: number; x1: number; y1: number; n: number }

// 8 komşulu bağlı mürekkep parçaları (kutuları).
export function murekkepParcalari(bin: Uint8Array, w: number, h: number): Parca[] {
  const gor = new Uint8Array(w * h), yigit = new Int32Array(w * h), out: Parca[] = [];
  for (let i = 0; i < w * h; i++) {
    if (!bin[i] || gor[i]) continue;
    let ust = 0; yigit[ust++] = i; gor[i] = 1;
    const p: Parca = { x0: w, y0: h, x1: -1, y1: -1, n: 0 };
    while (ust) {
      const j = yigit[--ust]!, x = j % w, y = (j - x) / w;
      p.n++; if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x; if (y < p.y0) p.y0 = y; if (y > p.y1) p.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy; if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx; if (xx < 0 || xx >= w) continue;
          const k = yy * w + xx; if (bin[k] && !gor[k]) { gor[k] = 1; yigit[ust++] = k; }
        }
      }
    }
    out.push(p);
  }
  return out;
}

// Yatay yazılı ikili görüntüde istifli tolerans: büyük rakamların (ölçü) hemen sağında, yükseklikleri ölçünün %85'inden küçük, aralarında
// boşluk olan iki satır. Bulunamazsa ya da düzen belirsizse null (bölge okuması olduğu gibi kalır). Kutular görüntü pikselidir, paylıdır.
export function yiginBolmesi(bin: Uint8Array, w: number, h: number): YiginBolmesi | null {
  const yuk = (p: Parca) => p.y1 - p.y0 + 1, gen = (p: Parca) => p.x1 - p.x0 + 1;
  // Ölçü ve uzatma çizgileri, ok uçlu çizgiler, çerçeve: yazı değil.
  const parca = murekkepParcalari(bin, w, h).filter((p) => gen(p) < 0.5 * w && yuk(p) < 0.8 * h && !(gen(p) > 6 * yuk(p) && gen(p) > 30));
  const H = parca.reduce((m, p) => Math.max(m, yuk(p)), 0);
  if (H < 6) return null;
  const buyuk = parca.filter((p) => yuk(p) >= 0.8 * H).sort((p, q) => p.x0 - q.x0);
  // Ölçü tek sözcüktür: büyük rakamlar arası boşluk yazı boyundan küçük.
  for (let i = 1; i < buyuk.length; i++) if (buyuk[i]!.x0 - buyuk[i - 1]!.x1 > 1.2 * H) return null;
  const bx0 = buyuk[0]!.x0, bx1 = Math.max(...buyuk.map((p) => p.x1));
  const by0 = Math.min(...buyuk.map((p) => p.y0)), by1 = Math.max(...buyuk.map((p) => p.y1));
  // Sağdaki küçük parçalar zincir halinde (aralık yazı boyundan küçük); ilki ölçünün bitişiğinde.
  const sag = parca.filter((p) => p.x0 > bx1 - 0.2 * H && yuk(p) < 0.85 * H && p.y1 >= by0 - 0.8 * H && p.y0 <= by1 + 0.8 * H)
    .sort((p, q) => p.x0 - q.x0);
  const yigin: Parca[] = [];
  let sinir = bx1 + 1.2 * H;
  for (const p of sag) { if (p.x0 > sinir) break; yigin.push(p); sinir = Math.max(sinir, p.x1 + 1.2 * H); }
  // Dikeyde ayrık şeritler; rakam boyunda parça taşımayan şerit (eksi, nokta) en yakın şeride katılır.
  const seritler: { y0: number; y1: number; p: Parca[] }[] = [];
  for (const p of [...yigin].sort((a, b) => a.y0 - b.y0)) {
    const s = seritler[seritler.length - 1];
    if (s && p.y0 <= s.y1) { s.y1 = Math.max(s.y1, p.y1); s.p.push(p); } else seritler.push({ y0: p.y0, y1: p.y1, p: [p] });
  }
  const rakamli = (s: { p: Parca[] }) => s.p.some((p) => yuk(p) >= 0.35 * H);
  const ana = seritler.filter(rakamli);
  if (ana.length !== 2) return null;
  for (const s of seritler) {
    if (rakamli(s)) continue;
    const m = (s.y0 + s.y1) / 2, hedef = ana.reduce((a, b) => Math.abs((a.y0 + a.y1) / 2 - m) <= Math.abs((b.y0 + b.y1) / 2 - m) ? a : b);
    hedef.y0 = Math.min(hedef.y0, s.y0); hedef.y1 = Math.max(hedef.y1, s.y1); hedef.p.push(...s.p);
  }
  const [u, a] = ana as [typeof ana[0], typeof ana[0]];
  const kutu = (x0: number, y0: number, x1: number, y1: number, pay: number): Kutu => {
    const X0 = Math.max(0, Math.floor(x0 - pay)), Y0 = Math.max(0, Math.floor(y0 - pay));
    return [X0, Y0, Math.min(w, Math.ceil(x1 + pay + 1)) - X0, Math.min(h, Math.ceil(y1 + pay + 1)) - Y0];
  };
  const sx0 = Math.min(...yigin.map((p) => p.x0)), sx1 = Math.max(...yigin.map((p) => p.x1));
  // Ölçünün solundaki küçük işaretler (Ø'nin parçası, nokta) sayı kutusunda kalır; kutu yığına taşmaz.
  const solx = Math.min(bx0, ...parca.filter((p) => p.x1 < bx0 && p.x1 > bx0 - 1.2 * H && p.y0 >= by0 - 0.2 * H && p.y1 <= by1 + 0.2 * H).map((p) => p.x0));
  const pay = 0.3 * H, sayi = kutu(solx, by0, Math.min(bx1 + pay, sx0 - 1 - pay), by1, pay);
  const orta = (u.y1 + a.y0) / 2, pu = Math.min(0.3 * (u.y1 - u.y0 + 1), orta - u.y1 - 0.5), pa = Math.min(0.3 * (a.y1 - a.y0 + 1), a.y0 - orta - 0.5);
  return {
    sayi,
    ust: kutu(sx0, u.y0, sx1, u.y1, Math.max(0, Math.min(pay, pu))),
    alt: kutu(sx0, a.y0, sx1, a.y1, Math.max(0, Math.min(pay, pa))),
  };
}

// Dikey yazı (aşağıdan yukarı) için görüntü saat yönünde 90° döndürülür; döndürülmüş görüntüdeki kutu asıl görüntüye geri çevrilir.
export function saatYonunde(bin: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + (h - 1 - y)] = bin[y * w + x]!;
  return out;
}
export function donukKutuGeri(k: Kutu, h: number): Kutu {
  return [k[1], h - k[0] - k[2], k[3], k[2]];
}
