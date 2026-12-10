import { murekkepParcalari } from './yigin.ts';

// Geometrik tolerans çerçevesi (4346 D4): mürekkepte yatay kutu ve dikey ayraçlarla bölünmüş hücreler. Yazısı eğriye çevrilmiş ya da
// taranmış resimde OCR sembolü okuyamaz, hücreleri tek satır sanıp karıştırır; çerçeve bulunur, sembol hücresi şeklinden tanınır,
// tolerans ve datum hücreleri ayrı okunur (ocr.ts gdtOku).

export interface GdtCercevesi { x0: number; y0: number; x1: number; y1: number; hucreler: [number, number][] }
interface Yatay { x0: number; x1: number; y0: number; y1: number }

// Yatay çizgiler: en az enAz piksel uzun koşular, alt alta satırlar (kalın çizgi) tek çizgi olur.
function yatayCizgiler(ink: Uint8Array, W: number, bx: readonly number[], enAz: number): Yatay[] {
  const [X0, Y0, X1, Y1] = bx as [number, number, number, number], out: Yatay[] = [];
  for (let y = Y0; y < Y1; y++) {
    let run = 0, x0 = 0;
    for (let x = X0; x <= X1; x++) {
      if (x < X1 && ink[y * W + x]) { if (!run) x0 = x; run++; continue; }
      if (run >= enAz) {
        const l = out.find((q) => q.y1 >= y - 1 && Math.abs(q.x0 - x0) <= 2 && Math.abs(q.x1 - (x - 1)) <= 2);
        if (l) l.y1 = y; else out.push({ x0, x1: x - 1, y0: y, y1: y });
      }
      run = 0;
    }
  }
  return out;
}

// Dikey kapsama: x sütununda (±1) y0..y1 arasında mürekkepli satırların oranı.
function dikeyKapsama(ink: Uint8Array, W: number, x: number, y0: number, y1: number): number {
  let hit = 0;
  for (let y = y0; y <= y1; y++) { const o = y * W + x; if (ink[o] || ink[o - 1] || ink[o + 1]) hit++; }
  return hit / Math.max(1, y1 - y0 + 1);
}

// Çerçeveler: üst ve alt kenarı aynı uçlarda biten, iki yanı dik kapalı kutu; içinde dikey ayraçlarla en az iki hücre, ilk hücre (sembol)
// kareye yakın. İçinde yatay çizgi olan kutu (iki satırlı çerçevenin dışı, tablo) alınmaz; her satır kendi çerçevesidir.
// alan: [x0, y0, x1, y1] sayfa pikseli (bölge okuması), verilmezse bütün sayfa.
export function gdtCerceveleri(ink: Uint8Array | null | undefined, W: number, H: number, alan?: readonly number[]): GdtCercevesi[] {
  if (!ink) return [];
  const bx = alan ? [Math.max(1, Math.floor(alan[0]!)), Math.max(0, Math.floor(alan[1]!)), Math.min(W - 1, Math.ceil(alan[2]!)), Math.min(H, Math.ceil(alan[3]!))] : [1, 0, W - 1, H];
  const cizgiler = yatayCizgiler(ink, W, bx, 24), out: GdtCercevesi[] = [];
  for (const a of cizgiler) {
    for (const b of cizgiler) {
      const g = b.y0 - a.y1, w = a.x1 - a.x0;
      if (b === a || g < 10 || g > 220 || Math.abs(a.x0 - b.x0) > 3 || Math.abs(a.x1 - b.x1) > 3 || w < 1.8 * g || w > 14 * g) continue;
      const x0 = Math.max(a.x0, b.x0), x1 = Math.min(a.x1, b.x1), iy0 = a.y1 + 1, iy1 = b.y0 - 1;
      const yan = (x: number) => [x, x + 1, x + 2, x - 1, x - 2].some((k) => dikeyKapsama(ink, W, k, iy0, iy1) >= 0.9);
      if (!yan(x0) || !yan(x1)) continue;
      if (cizgiler.some((c) => c !== a && c !== b && c.y0 > a.y1 && c.y1 < b.y0 && c.x1 - c.x0 >= 0.8 * w && c.x0 >= x0 - 3 && c.x1 <= x1 + 3)) continue;
      const ayrac: number[] = [];
      let bas = -1;
      for (let x = x0 + 4; x <= x1 - 4; x++) {
        const var_ = dikeyKapsama(ink, W, x, iy0, iy1) >= 0.9;
        if (var_ && bas < 0) bas = x;
        if (!var_ && bas >= 0) { ayrac.push((bas + x - 1) / 2); bas = -1; }
      }
      if (bas >= 0) ayrac.push((bas + x1 - 4) / 2);
      const sinir = [x0, ...ayrac, x1], hucreler: [number, number][] = [];
      for (let i = 1; i < sinir.length; i++) hucreler.push([sinir[i - 1]!, sinir[i]!]);
      // Tek hücreli kutu ilk hücre koşulunu geçemez (genişlik en az 1.8 g); çok hücreli satır tablo satırıdır.
      if (hucreler.length > 7 || hucreler.some(([p, q]) => q - p < 0.45 * g)) continue;
      const ilk = hucreler[0]![1] - hucreler[0]![0];
      if (ilk < 0.6 * g || ilk > 1.8 * g) continue;
      out.push({ x0, y0: a.y0, x1, y1: b.y1, hucreler });
    }
  }
  return out.sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0);
}

// Arka planda kenara değmeyen bölgeler (delikler), 4 komşulu; en az 4 piksel.
function delikler(bin: Uint8Array, w: number, h: number): number[] {
  const gor = new Uint8Array(w * h), yigit = new Int32Array(w * h), out: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (bin[i] || gor[i]) continue;
    let ust = 0, n = 0, kenar = false; yigit[ust++] = i; gor[i] = 1;
    while (ust) {
      const j = yigit[--ust]!, x = j % w, y = (j - x) / w; n++;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) kenar = true;
      for (const k of [x > 0 ? j - 1 : -1, x < w - 1 ? j + 1 : -1, y > 0 ? j - w : -1, y < h - 1 ? j + w : -1]) {
        if (k >= 0 && !bin[k] && !gor[k]) { gor[k] = 1; yigit[ust++] = k; }
      }
    }
    if (!kenar && n >= 4) out.push(n);
  }
  return out;
}

// Sembol hücresinin mürekkebinden geometrik tolerans sembolü (çerçeve kenarları kırpılmış hücre içi). Tanınmayan şekil null: o çerçeve
// OCR okumasıyla kalır. Tanınanlar: konum, diklik, paralellik, düzlemsellik, yuvarlaklık, eş merkezlilik, doğrusallık, simetri, eğim.
export function gdtSembolu(bin: Uint8Array, w: number, h: number): string | null {
  const parca = murekkepParcalari(bin, w, h).filter((p) => p.n >= 3);
  if (!parca.length) return null;
  const X0 = Math.min(...parca.map((p) => p.x0)), X1 = Math.max(...parca.map((p) => p.x1));
  const Y0 = Math.min(...parca.map((p) => p.y0)), Y1 = Math.max(...parca.map((p) => p.y1));
  const bw = X1 - X0 + 1, bh = Y1 - Y0 + 1;
  if (bw < 4 && bh < 4) return null;
  const d = delikler(bin, w, h), yassi = (p: { x0: number; x1: number; y0: number; y1: number }) => p.y1 - p.y0 + 1 <= 0.3 * (p.x1 - p.x0 + 1);
  const satir = (y: number) => { let n = 0; for (let x = X0; x <= X1; x++) if (bin[y * w + x]) n++; return n / bw; };
  const sutun = (x: number) => { let n = 0; for (let y = Y0; y <= Y1; y++) if (bin[y * w + x]) n++; return n / bh; };
  const enSatir = (y0: number, y1: number) => { let m = 0; for (let y = Math.max(Y0, y0); y <= Math.min(Y1, y1); y++) m = Math.max(m, satir(y)); return m; };
  const enSutun = (x0: number, x1: number) => { let m = 0; for (let x = Math.max(X0, x0); x <= Math.min(X1, x1); x++) m = Math.max(m, sutun(x)); return m; };
  const kalin = Math.max(1, Math.round(Math.min(bw, bh) * 0.15));
  if (parca.length === 1 && !d.length) {
    if (bh <= 0.25 * bw) return '⏤';
    const altta = enSatir(Y1 - kalin, Y1) >= 0.8, orta = enSutun(Math.round((X0 + X1) / 2 - bw * 0.12), Math.round((X0 + X1) / 2 + bw * 0.12)) >= 0.85;
    if (altta && orta) return '⟂';
    // Eğim: altta yatay kenar, sol alttan sağ üste eğik kenar (sol kenarda dik çizgi yok).
    if (altta && !orta && enSutun(X0, X0 + kalin) < 0.6 && sutun(X1) < 0.6) {
      let ust = -1; for (let x = X0; x <= X1; x++) if (bin[Y0 * w + x]) { ust = x; break; }
      if (ust > X0 + bw * 0.5) return '∠';
    }
    return null;
  }
  if (!d.length && parca.length === 2) {
    const [p, q] = parca as [typeof parca[0], typeof parca[0]];
    const ph = p.y1 - p.y0 + 1, qh = q.y1 - q.y0 + 1;
    if (!yassi(p) && !yassi(q) && Math.min(ph, qh) >= 0.8 * Math.max(ph, qh) && (p.x1 < q.x0 || q.x1 < p.x0 || Math.abs(p.x0 - q.x0) >= 0.2 * bw)) {
      // Eğik: üst ucun x'i alt ucunkinden farklı.
      const egik = (r: typeof p) => { let u = 0, a = 0, nu = 0, na = 0; for (let x = r.x0; x <= r.x1; x++) { if (bin[r.y0 * w + x]) { u += x; nu++; } if (bin[r.y1 * w + x]) { a += x; na++; } } return nu && na ? Math.abs(u / nu - a / na) >= 0.25 * (r.y1 - r.y0 + 1) : false; };
      if (egik(p) && egik(q)) return '∥';
    }
    return null;
  }
  if (!d.length && parca.length === 3 && parca.every(yassi)) return '⌯';
  const alan = bw * bh;
  if (parca.length === 1 && d.length === 1) {
    if (bw > 1.35 * bh && satir(Y0) >= 0.45 && satir(Y1) >= 0.45) return '⏥';
    if (bw <= 1.33 * bh && bh <= 1.33 * bw && d[0]! >= 0.35 * alan) return '○';
    return null;
  }
  if (parca.length === 2 && d.length === 2) {
    const [p, q] = [...parca].sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0)) as [typeof parca[0], typeof parca[0]];
    if (q.x0 > p.x0 && q.x1 < p.x1 && q.y0 > p.y0 && q.y1 < p.y1) return '◎';
    return null;
  }
  if (parca.length === 1 && d.length === 4 && bw <= 1.4 * bh && bh <= 1.4 * bw) return '⌖';
  return null;
}

// Tolerans hücresi okuması: çap işareti, sayı, malzeme koşulu (OCR "(M)", "M" ya da "Ⓜ" okur). Okunamazsa null.
export function gdtTolerans(s: string): string | null {
  const t = s.replace(/\s+/g, '').replace(',', '.').replace(/^[@⌀øΦ∅]/, 'Ø');
  const m = /^(Ø)?(\d*\.?\d+)(\(?[MLⓂⓁ]\)?)?$/.exec(t);
  if (!m) return null;
  const k = m[3] ? (/[MⓂ]/.test(m[3]) ? ' Ⓜ' : ' Ⓛ') : '';
  return (m[1] ?? '') + m[2]! + k;
}

// Datum hücresi: tek büyük harf ya da ortak datum ("A-B"); OCR'ın rakama benzettiği harfler ("8" → B) düzeltilir.
export function gdtDatum(s: string): string | null {
  const t = s.replace(/\s+/g, '').toUpperCase().replace(/8/g, 'B').replace(/^[|[(]+|[|\])]+$/g, '');
  return /^[A-HJ-NP-Z](?:-[A-HJ-NP-Z])?$/.test(t) ? t : null;
}
