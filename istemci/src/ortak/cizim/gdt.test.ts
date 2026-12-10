import { describe, expect, it } from 'vitest';
import { gdtCerceveleri, gdtDatum, gdtSembolu, gdtTolerans } from './gdt.ts';

// Sentetik mürekkep: kalınlıklı çizgi, dikdörtgen kenarı, çember.
class Tuval {
  readonly b: Uint8Array; readonly w: number; readonly h: number;
  constructor(w: number, h: number) { this.w = w; this.h = h; this.b = new Uint8Array(w * h); }
  nokta(x: number, y: number, k = 1): void {
    for (let j = -Math.floor(k / 2); j < k - Math.floor(k / 2); j++) for (let i = -Math.floor(k / 2); i < k - Math.floor(k / 2); i++) {
      const X = Math.round(x) + i, Y = Math.round(y) + j; if (X >= 0 && Y >= 0 && X < this.w && Y < this.h) this.b[Y * this.w + X] = 1;
    }
  }
  cizgi(x0: number, y0: number, x1: number, y1: number, k = 2): this {
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let t = 0; t <= n; t++) this.nokta(x0 + (x1 - x0) * t / n, y0 + (y1 - y0) * t / n, k);
    return this;
  }
  kutu(x0: number, y0: number, x1: number, y1: number, k = 2): this {
    return this.cizgi(x0, y0, x1, y0, k).cizgi(x0, y1, x1, y1, k).cizgi(x0, y0, x0, y1, k).cizgi(x1, y0, x1, y1, k);
  }
  cember(cx: number, cy: number, r: number, k = 2, ry = r): this {
    const n = Math.ceil(2 * Math.PI * Math.max(r, ry) * 2);
    for (let t = 0; t < n; t++) this.nokta(cx + r * Math.cos(2 * Math.PI * t / n), cy + ry * Math.sin(2 * Math.PI * t / n), k);
    return this;
  }
}

// Çerçeve: yükseklik 40, hücreler 40 (sembol), 90 (tolerans), 40, 40 (datum).
function cerceve(t: Tuval, x: number, y: number, hucre = [40, 90, 40, 40], g = 40): void {
  const x1 = x + hucre.reduce((a, b) => a + b, 0);
  t.kutu(x, y, x1, y + g);
  let k = x; for (const w of hucre.slice(0, -1)) { k += w; t.cizgi(k, y, k, y + g); }
  // Hücre içi yazı benzeri leke (tolerans ve datum).
  t.cizgi(x + 50, y + 12, x + 60, y + 28, 3).cizgi(x + 140, y + 12, x + 145, y + 28, 3);
}

describe('GD&T çerçevesi bulma (4346 D4)', () => {
  it('dört hücreli çerçeve bulunur; hücre sınırları ayraçlardan', () => {
    const t = new Tuval(400, 200); cerceve(t, 50, 60);
    const c = gdtCerceveleri(t.b, t.w, t.h);
    expect(c).toHaveLength(1);
    const gen = c[0]!.hucreler.map(([a, b]) => b - a);
    [40, 90, 40, 40].forEach((g, i) => expect(Math.abs(gen[i]! - g)).toBeLessThanOrEqual(2));
    expect(gen).toHaveLength(4);
    expect(c[0]!.x0).toBeLessThanOrEqual(51); expect(c[0]!.x1).toBeGreaterThanOrEqual(259);
  });
  it('iki satırlı çerçevede her satır ayrı bulunur, dış kutu çerçeve sayılmaz', () => {
    // Satır 30, dış kutu 60 yüksek: ilk hücre (40) dış kutu için de kareye yakın sayılırdı; ortadaki çizgi onu eler.
    const t = new Tuval(400, 200); cerceve(t, 50, 40, [40, 90, 40, 40], 30); cerceve(t, 50, 70, [40, 90, 40, 40], 30);
    const c = gdtCerceveleri(t.b, t.w, t.h);
    expect(c.map((q) => q.y0)).toEqual([39, 69]);
  });
  it('ayracı olmayan kutu (temel ölçü), ilk hücresi kare olmayan kutu ve tek çizgi çerçeve değildir', () => {
    const t = new Tuval(500, 300);
    t.kutu(20, 20, 140, 60);
    t.kutu(20, 120, 300, 160).cizgi(220, 120, 220, 160);
    t.cizgi(20, 240, 400, 240);
    // Yanları açık: üst ve alt çizgi arasında yalnız iç ayraçlar.
    t.cizgi(200, 20, 420, 20).cizgi(200, 60, 420, 60).cizgi(240, 20, 240, 60).cizgi(330, 20, 330, 60);
    expect(gdtCerceveleri(t.b, t.w, t.h)).toEqual([]);
  });
  it('dar hücreli, çok alçak ve kareye yakın kutu çerçeve değildir', () => {
    const t = new Tuval(500, 300);
    t.kutu(20, 20, 220, 60).cizgi(60, 20, 60, 60).cizgi(70, 20, 70, 60);
    t.kutu(20, 100, 60, 106).cizgi(28, 100, 28, 106);
    t.kutu(300, 100, 380, 150).cizgi(350, 100, 350, 150);
    expect(gdtCerceveleri(t.b, t.w, t.h)).toEqual([]);
  });
  it('sekiz hücreli satır (tablo satırı) çerçeve değildir', () => {
    const t = new Tuval(500, 200); cerceve(t, 20, 60, [40, 50, 50, 50, 50, 50, 50, 50]);
    expect(gdtCerceveleri(t.b, t.w, t.h)).toEqual([]);
  });
  it('bölge verilince yalnız bölgedeki çerçeve', () => {
    const t = new Tuval(600, 200); cerceve(t, 20, 60); cerceve(t, 320, 60);
    const c = gdtCerceveleri(t.b, t.w, t.h, [300, 0, 600, 200]);
    expect(c).toHaveLength(1); expect(c[0]!.x0).toBeGreaterThan(300);
  });
  it('mürekkep yoksa boş', () => {
    expect(gdtCerceveleri(null, 10, 10)).toEqual([]);
  });
});

describe('sembol hücresi şekli (4346 D4)', () => {
  const S = 40, ciz = (f: (t: Tuval) => void) => { const t = new Tuval(S, S); f(t); return gdtSembolu(t.b, S, S); };
  it('konum: çember ve artı', () => expect(ciz((t) => t.cember(20, 20, 11).cizgi(4, 20, 36, 20).cizgi(20, 4, 20, 36))).toBe('⌖'));
  it('diklik: ortada dik, altta yatay', () => expect(ciz((t) => t.cizgi(20, 6, 20, 32).cizgi(6, 32, 34, 32))).toBe('⟂'));
  it('paralellik: iki eğik çizgi', () => expect(ciz((t) => t.cizgi(8, 32, 18, 8).cizgi(20, 32, 30, 8))).toBe('∥'));
  it('düzlemsellik: paralelkenar', () => expect(ciz((t) => t.cizgi(12, 12, 36, 12).cizgi(4, 28, 28, 28).cizgi(12, 12, 4, 28).cizgi(36, 12, 28, 28))).toBe('⏥'));
  it('yuvarlaklık: tek çember', () => expect(ciz((t) => t.cember(20, 20, 12))).toBe('○'));
  it('eş merkezlilik: iç içe iki çember', () => expect(ciz((t) => t.cember(20, 20, 13).cember(20, 20, 6))).toBe('◎'));
  it('doğrusallık: tek yatay çizgi', () => expect(ciz((t) => t.cizgi(6, 20, 34, 20))).toBe('⏤'));
  it('simetri: üç yatay çizgi', () => expect(ciz((t) => t.cizgi(12, 12, 28, 12).cizgi(6, 20, 34, 20).cizgi(12, 28, 28, 28))).toBe('⌯'));
  it('eğim: altta yatay, sol alttan eğik', () => expect(ciz((t) => t.cizgi(6, 32, 34, 32).cizgi(6, 32, 32, 10))).toBe('∠'));
  it('tanınmayan şekil (harf benzeri) ve boş hücre null', () => {
    expect(ciz((t) => t.cizgi(6, 32, 20, 6).cizgi(20, 6, 34, 32).cizgi(12, 22, 28, 22))).toBeNull();
    expect(ciz(() => undefined)).toBeNull();
  });
  it('dikliği eğimden ayıran orta çizgi; yassı paralelkenarı çemberden ayıran üst ve alt kenar', () => {
    expect(ciz((t) => t.cizgi(6, 32, 34, 32).cizgi(6, 32, 6, 8))).toBeNull();
    expect(ciz((t) => t.cember(14, 20, 8).cember(26, 20, 8))).toBeNull();
  });
  it('benzer ama sembol olmayan şekiller null', () => {
    expect(ciz((t) => t.cember(10, 20, 6).cember(30, 20, 6)), 'yan yana iki çember').toBeNull();
    expect(ciz((t) => t.cizgi(6, 32, 34, 32).cizgi(34, 32, 8, 10)), 'ters eğim').toBeNull();
    expect(ciz((t) => t.cember(20, 20, 16, 2, 8)), 'yassı elips').toBeNull();
    expect(ciz((t) => t.cizgi(14, 8, 14, 32).cizgi(26, 8, 26, 32)), 'iki dik çizgi').toBeNull();
    expect(ciz((t) => t.cizgi(10, 12, 10, 28).cizgi(20, 12, 20, 28).cizgi(30, 12, 30, 28)), 'üç dik çizgi').toBeNull();
    expect(ciz((t) => t.kutu(2, 12, 38, 28).cizgi(2, 20, 38, 20).cizgi(20, 12, 20, 28)), 'yassı artılı kutu').toBeNull();
  });
});

describe('hücre yazıları (4346 D4)', () => {
  it('tolerans: çap, sayı, malzeme koşulu', () => {
    expect(gdtTolerans('0.05')).toBe('0.05');
    expect(gdtTolerans('Ø0,1')).toBe('Ø0.1');
    expect(gdtTolerans('@0.1 (M)')).toBe('Ø0.1 Ⓜ');
    expect(gdtTolerans('0.2L')).toBe('0.2 Ⓛ');
    expect(gdtTolerans('A')).toBeNull();
  });
  it('datum: tek harf, ortak datum, 8 → B; I ve O datum değildir', () => {
    expect(gdtDatum('A')).toBe('A');
    expect(gdtDatum('8')).toBe('B');
    expect(gdtDatum('a-b')).toBe('A-B');
    expect(gdtDatum('O')).toBeNull();
    expect(gdtDatum('0.1')).toBeNull();
  });
});
