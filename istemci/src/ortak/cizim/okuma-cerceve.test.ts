import { describe, expect, it } from 'vitest';
import { olcuOnerileri, type MetinOgesi, type OlcuOnerisi } from './okuma.ts';

// Çerçeveli yazılar (4342): kutulu temel ölçü, altıgen sınıf işareti, yer sayısı ve OCR'ın tek sözcüklü not satırı. Yazılar ve çizgiler
// uydurmadır; mürekkep haritası yalnız çerçeve kenarlarını taşır.
const W = 1200, H = 800, Y = 20;
const yazi = (s: string, x: number, y: number): MetinOgesi => ({ s, x, y, h: Y, a: 0, w: s.length * Y * 0.6 });
const cizgi = (ink: Uint8Array, x0: number, y0: number, x1: number, y1: number) => {
  const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) * 2;
  for (let k = 0; k <= n; k++) {
    const x = Math.round(x0 + (x1 - x0) * k / n), y = Math.round(y0 + (y1 - y0) * k / n);
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1]] as const) ink[(y + dy) * W + x + dx] = 1;
  }
};
// Yazının çevresine kutu ya da altıgen: üst kenar taban çizgisinin 0.9 yazı boyu üstünde, alt kenar 0.2 altında.
const cerceve = (ink: Uint8Array, o: MetinOgesi, tur: 'kutu' | 'altigen') => {
  const x0 = o.x - 3, x1 = o.x + o.w + 3, ust = Math.round(o.y - 0.9 * Y), alt = Math.round(o.y + 0.2 * Y), orta = (ust + alt) / 2;
  if (tur === 'kutu') { cizgi(ink, x0, ust, x1, ust); cizgi(ink, x0, alt, x1, alt); cizgi(ink, x0, ust, x0, alt); cizgi(ink, x1, ust, x1, alt); return; }
  const a0 = o.x + 0.3 * Y, a1 = o.x + o.w - 0.3 * Y;
  cizgi(ink, a0, ust, a1, ust); cizgi(ink, a0, alt, a1, alt);
  cizgi(ink, a0, ust, x0, orta); cizgi(ink, x0, orta, a0, alt); cizgi(ink, a1, ust, x1, orta); cizgi(ink, x1, orta, a1, alt);
};
const oku = (items: MetinOgesi[], ink: Uint8Array | null, ocr = false) => olcuOnerileri(items, 'm', { w: W, h: H, ink, ocr, auto: 'low', diag: true });
const bul = (l: readonly OlcuOnerisi[], parca: string): OlcuOnerisi => {
  const o = l.find((x) => x.raw.includes(parca)); if (!o) throw new Error(parca + ' önerilmedi: ' + l.map((x) => x.raw).join(' ; ')); return o;
};

describe('kutulu temel ölçü', () => {
  it('köşeli ayraçlı yazı temel ölçü olarak gelir: referans gibi seçilmemiş, toleransı çerçevede', () => {
    const l = oku([yazi('[16.5]', 300, 300), yazi('2x[7.4]', 600, 300)], null);
    const o = bul(l, '[16.5]');
    expect([o.nom, o.ref, o.on, o.lvl]).toEqual(['16.5', true, false, 'low']);
    expect(o.l).toContain('(temel)');
    expect(o.tol).toContain('Temel ölçü');
    expect(bul(l, '[7.4]').nom).toBe('2× 7.4');
  });
  it('ayraçsız okunsa da mürekkepteki kutu temel ölçü yapar; kutudaki tek hane not bayrağıdır, ölçü değil', () => {
    const ink = new Uint8Array(W * H), a = yazi('18.5', 300, 300), b = yazi('8', 600, 300);
    cerceve(ink, a, 'kutu'); cerceve(ink, b, 'kutu');
    const l = oku([a, b], ink);
    expect(bul(l, '18.5').l).toContain('(temel)');
    expect(l.some((x) => x.raw === '8')).toBe(false);
  });
});

describe('altıgen sınıf işareti', () => {
  it('altıgen içindeki sayı ölçü sayılmaz, yanındaki ölçüye sınıf notu olur', () => {
    const ink = new Uint8Array(W * H), s = yazi('(103)', 420, 300);
    cerceve(ink, s, 'altigen');
    const l = oku([yazi('39 ±0.1', 300, 300), s], ink);
    expect(l.some((x) => x.raw.includes('103'))).toBe(false);
    expect(bul(l, '39').note).toContain('Sınıf 103');
    expect(l.diag?.segs.find((q) => q.t.includes('103'))?.z).toBe('sinif');
    expect(l.stats?.sinif).toBe(1);
  });
  it('OCR sınıf işaretini komşu yazıyla tek sözcük okusa da ayrılır; geometrik tolerans çerçevesine bitişik altıgen de bulunur', async () => {
    const ink = new Uint8Array(W * H), t = yazi('(101 )R75', 300, 300), u = yazi('(102)', 300, 500);
    cerceve(ink, { ...t, w: 6 * Y * 0.6 }, 'altigen');
    cerceve(ink, u, 'altigen');
    // Çerçevenin üst ve alt kenarı altıgenin sağ ucundan devam eder.
    cizgi(ink, u.x + u.w + 3, Math.round(u.y - 0.9 * Y), u.x + u.w + 200, Math.round(u.y - 0.9 * Y));
    cizgi(ink, u.x + u.w + 3, Math.round(u.y + 0.2 * Y), u.x + u.w + 200, Math.round(u.y + 0.2 * Y));
    const l = oku([t, u, yazi('19 ±0.1', 380, 500)], ink, true);
    const r = bul(l, 'R75');
    expect([r.raw, r.note]).toEqual(['R75', 'Sınıf 101']);
    expect(l.some((x) => x.raw.includes('102'))).toBe(false);
    expect(l.stats?.sinif).toBe(2);
  });
  it('çerçevesiz ayraçlı sayı referans ölçü kalır; altındaki uzun ölçü çizgisi çerçeve sayılmaz', () => {
    const ink = new Uint8Array(W * H), s = yazi('(3.5)', 400, 300);
    cizgi(ink, 100, 305, 1000, 305);
    const o = bul(oku([s], ink), '(3.5)');
    expect([o.ref, o.note]).toEqual([true, '']);
  });
});

describe('ölçü olmayan yazılar', () => {
  it('"(2 YERDE)" görünüşün yer sayısıdır, ölçü önerilmez', () => {
    expect(oku([yazi('(2 YERDE)', 300, 300)], null)).toHaveLength(0);
  });
  it('OCR\'da notun tek sözcüklü son satırı ölçü sayılmaz', () => {
    expect(oku([yazi('±0.2 KULLANILACAKTIR.', 300, 300)], null, true)).toHaveLength(0);
  });
  it('OCR\'da + okunan ± düzelir; sıfırı noktasız okunan sapma da', () => {
    const l = oku([yazi('3.5+0.3', 300, 300), yazi('8.3+03', 600, 300)], null, true);
    expect([bul(l, '3.5').min, bul(l, '3.5').max]).toEqual([3.2, 3.8]);
    expect(bul(l, '8.3').tol).toBe('±0.3');
  });
});
