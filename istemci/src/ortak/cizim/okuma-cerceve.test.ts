import { describe, expect, it } from 'vitest';
import { notMaddeleri, olcuOnerileri, satirBirlestir, satirlaDegistir, yenidenOkunacaklar, yenidenOkunmali, type MetinOgesi, type OlcuOnerisi } from './okuma.ts';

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
  it('kutulu ölçünün güveni çerçevesiz aynı ölçüden düşüktür (Test önerisi)', () => {
    const ink = new Uint8Array(W * H), yansiz = new Uint8Array(W * H), a = yazi('18.5', 300, 300), b = yazi('Ø30 ±0.1', 600, 300);
    cerceve(ink, a, 'kutu');
    // Karşılaştırma: aynı üst ve alt kenar, yan kenarlar yok (çerçeve değil; kenarlar iki okumada da ölçü çizgisi sayılır).
    cizgi(yansiz, a.x - 3, Math.round(a.y - 0.9 * Y), a.x + a.w + 3, Math.round(a.y - 0.9 * Y));
    cizgi(yansiz, a.x - 3, Math.round(a.y + 0.2 * Y), a.x + a.w + 3, Math.round(a.y + 0.2 * Y));
    const kutulu = bul(oku([a, b], ink), '18.5'), duz = bul(oku([a, b], yansiz), '18.5');
    expect(kutulu.why).toContain('temel ölçü (kutulu)');
    expect(duz.conf - kutulu.conf).toBeCloseTo(0.25, 2);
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
  it('altı yazı boyundan uzaktaki ölçüye sınıf notu eklenmez (Test önerisi)', () => {
    const ink = new Uint8Array(W * H), s = yazi('(105)', 300 + 4 * 0.6 * Y + 7 * Y, 300);
    cerceve(ink, s, 'altigen');
    const l = oku([yazi('39.5', 300, 300), s], ink);
    expect(bul(l, '39.5').note).not.toContain('Sınıf');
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
  it('altıgene benzer çerçevedeki ayraçlı ondalık sayı sınıf işareti değil, referans ölçüdür (4346)', () => {
    const ink = new Uint8Array(W * H), s = yazi('(3.5)', 420, 300);
    cerceve(ink, s, 'altigen');
    const l = oku([yazi('39 ±0.1', 300, 300), s], ink, true);
    expect(bul(l, '39').note).not.toContain('Sınıf');
    expect(l.stats?.sinif ?? 0).toBe(0);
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

describe('± yeniden okuma', () => {
  const s = (t: string, x: number, y = 300, a = 0): MetinOgesi => ({ s: t, x, y, h: Y, a, w: t.length * Y * 0.6, conf: 90, font: 'ocr' });
  it('+, £ ya da sayıya katılmış ± yeniden okunur; düzgün ölçü ve dik olmayan açı okunmaz', () => {
    expect(['20.5202', '8.3+03', '£0.2', '19 ±0.1'].map((t) => yenidenOkunmali(s(t, 0)))).toEqual([true, true, true, true]);
    expect([yenidenOkunmali(s('20.5', 0)), yenidenOkunmali(s('M3x0.5', 0)), yenidenOkunmali(s('8.3+03', 0, 300, 0.5))]).toEqual([false, false, false]);
  });
  it('± kaybolup sapması ayrı okunan sayı da yeniden okunur; uzaktaki ya da başka satırdaki sayı okunmaz', () => {
    const l = [s('6', 300), s('0.3', 330), s('40', 600), s('0.2', 700), s('12', 300, 340)];
    expect(yenidenOkunacaklar(l).map((o) => o.s)).toEqual(['6']);
  });
  it('yeniden okunan satır ölçü ve sapmayı birleştirir, + ve £ ± olur; komşu yazı satıra girmez', () => {
    const asil = s('20.5202', 300);
    const y = satirBirlestir([s('A', 120), s('20.5', 300), s('£0.2', 360), s('B', 600)], asil);
    expect(y?.s).toBe('20.5 ±0.2');
    expect(satirBirlestir([s('20.5', 300), s('KAPLAMA', 360)], asil)).toBeNull();
    const dik = s('19.9+0.1', 300, 400, -Math.PI / 2);
    expect(satirBirlestir([s('19.9', 300, 400, -Math.PI / 2), s('+0.1', 300, 340, -Math.PI / 2)], dik)?.s).toBe('19.9 ±0.1');
  });
  it('"6 ±0.3" bozuk okunuşu ("§:03") yeniden okunur; ok uçlarının küçük "2" okunuşu satıra girmez, "Ø.1" ±0.1 olur', () => {
    expect(yenidenOkunmali(s('§:03', 0))).toBe(true);
    const asil = { ...s('§:03', 300), h: Y * 1.5 };
    const kucuk = (t: string, x: number): MetinOgesi => ({ ...s(t, x, 305), h: Y * 0.35 });
    expect(satirBirlestir([kucuk('2', 296), s('6+', 300), s('0.3', 330), kucuk('2.', 345)], asil)?.s).toBe('6 ±0.3');
    expect(satirBirlestir([s('19', 300), s('Ø.1', 330)], s('19', 300))?.s).toBe('19 ±0.1');
  });
  it('birleşen satır ilk okumanın o yerdeki sözcüklerinin yerine geçer, başka satırdakiler kalır', () => {
    const l = satirlaDegistir([s('20.5202', 300), s('+0.2', 360), s('40', 300, 400)], { ...s('20.5 ±0.2', 300), w: 140 });
    expect(l.map((o) => o.s).sort()).toEqual(['20.5 ±0.2', '40']);
  });
});

describe('not maddeleri', () => {
  const satir = (t: string, x: number, y: number, h = Y): MetinOgesi => ({ s: t, x, y, h, a: 0, w: t.length * h * 0.6, conf: 90, font: 'ocr' });
  const notlar = (l: readonly OlcuOnerisi[]) => l.filter((x) => x.kind === 'note');
  it('numaralı madde devam satırlarıyla tek öğe olur, sırayla gelir; içindeki sayılar ayrı ölçü önerilmez', () => {
    // OCR satırı boşluklarından parçalara böler: radyus ayrı sözcük gelir.
    // Alt alta maddeler aynı okuma bandında: sola kaymış alttaki madde öne geçmez.
    const l = oku([
      satir('1- HAM MALZEME ORN-STANDART PLAKADAN', 104, 500),
      satir('2- ORN KAPLAMA UYGULANACAKTIR.', 100, 520),
      satir('3- IC KOSE RADYUSLARI', 96, 540), satir('R0.3', 640, 540), satir('OLACAKTIR.', 900, 540),
      satir('ISLENECEKTIR, KALINLIK 12 MM.', 130, 560),
    ], null, true);
    expect(notlar(l).map((x) => x.nom)).toEqual([
      'Not 1 · HAM MALZEME ORN-STANDART PLAKADAN',
      'Not 2 · ORN KAPLAMA UYGULANACAKTIR.',
      'Not 3 · IC KOSE RADYUSLARI R0.3 OLACAKTIR. ISLENECEKTIR, KALINLIK 12 MM.',
    ]);
    expect(notlar(l).map((x) => [x.l, x.on, x.gauge, x.why])).toEqual([
      ['Not', false, true, 'not maddesi'], ['Not', false, true, 'not maddesi'], ['Not', false, true, 'not maddesi · 2 satır'],
    ]);
    expect(l.filter((x) => x.kind !== 'note').map((x) => x.raw)).toEqual([]);
  });
  it('çerçeveli numara ("[8]") satırdan büyük okunsa da maddeyi açar; önceki madde onun satırlarını almaz', () => {
    const l = notMaddeleri([
      { txt: '7- AKSI BELIRTILMEDIKCE KOSE PAHI OLACAKTIR.', u0: 100, u1: 700, cy: 500, h: 20 },
      { txt: '[8]', u0: 100, u1: 130, cy: 545, h: 36 },
      { txt: 'KAPLAMA ONCESINDE BOLGEYE YAZILACAKTIR.', u0: 140, u1: 700, cy: 545, h: 20 },
      { txt: 'BUTUN MARKALAMA METNI ARIAL YAZILACAKTIR.', u0: 130, u1: 700, cy: 580, h: 20 },
      { txt: '9- SEMBOLUNDEKI SAYILAR SINIFI BELIRTIR.', u0: 100, u1: 700, cy: 615, h: 20 },
      { txt: 'SINIFINI BELIRTIR.', u0: 130, u1: 400, cy: 650, h: 20 },
    ]);
    expect(l.map((m) => [m.no, m.satirlar.length])).toEqual([['7', 1], ['8', 2], ['9', 2]]);
    expect(l[1]!.metin).toBe('KAPLAMA ONCESINDE BOLGEYE YAZILACAKTIR. BUTUN MARKALAMA METNI ARIAL YAZILACAKTIR.');
  });
  it('devam satırı bir sonraki maddenin altındaki satıra atlamaz', () => {
    const l = notMaddeleri([
      { txt: '10- AKSI BELIRTILMEDIKCE YUZEY PURUZLULUGU OLACAKTIR.', u0: 100, u1: 900, cy: 500, h: 20 },
      { txt: '11- BU BELGE KATI MODEL ILE BIRLIKTE GECERLIDIR.', u0: 100, u1: 900, cy: 518, h: 20 },
      { txt: 'MODEL UZERINDEN ALINACAK VERILER KULLANILACAKTIR.', u0: 130, u1: 900, cy: 536, h: 20 },
    ]);
    expect(l.map((m) => [m.no, m.satirlar.length])).toEqual([['10', 1], ['11', 2]]);
  });
  it('maddenin hemen altındaki tek başına ölçü devam satırı sayılmaz', () => {
    const l = notMaddeleri([
      { txt: '1- HAM MALZEME PLAKADAN ISLENECEKTIR.', u0: 100, u1: 700, cy: 500, h: 20 },
      { txt: '2- ORN KAPLAMA UYGULANACAKTIR.', u0: 100, u1: 700, cy: 530, h: 20 },
      { txt: '40 ±0.15', u0: 200, u1: 300, cy: 560, h: 20 },
    ]);
    expect(l.map((m) => [m.no, m.satirlar.length])).toEqual([['1', 1], ['2', 1]]);
  });
  it('tek başına numaralı satır ve düz yazı olmayan numaralı satır not sayılmaz', () => {
    expect(notMaddeleri([{ txt: '1- HAM MALZEME PLAKADAN ISLENECEKTIR.', u0: 100, u1: 700, cy: 500, h: 20 }])).toEqual([]);
    expect(notMaddeleri([
      { txt: '1 ±0.1', u0: 100, u1: 200, cy: 500, h: 20 }, { txt: '2 ±0.2', u0: 100, u1: 200, cy: 530, h: 20 },
    ])).toEqual([]);
  });
  it('uzun madde 80 harfte kesilir; yanındaki sınıf işareti maddeye eklenir', () => {
    const ink = new Uint8Array(W * H), k = satir('(106)', 40, 500);
    cerceve(ink, k, 'altigen');
    const uzun = '1- ' + 'HAM MALZEME ORN-STANDART PLAKADAN ISLENECEKTIR '.repeat(3);
    const l = oku([k, satir(uzun, 120, 500, 14), satir('2- ORN KAPLAMA UYGULANACAKTIR.', 120, 530, 14)], ink, true);
    const n = notlar(l);
    expect(n[0]!.nom).toHaveLength(80);
    expect(n[0]!.nom.endsWith('…')).toBe(true);
    expect(n[0]!.note).toBe('Sınıf 106');
    expect(l.some((x) => x.raw.includes('106'))).toBe(false);
  });
  it('sınıf işareti uzun maddenin sağ ucunda da maddeye eklenir', () => {
    const ink = new Uint8Array(W * H), m = satir('2- ORN KAPLAMA SONRASI YUZEYLER KONTROL EDILECEKTIR.', 100, 540);
    const k = satir('(107)', m.x + m.w + 20, 540);
    cerceve(ink, k, 'altigen');
    const l = oku([satir('1- HAM MALZEME ORN-STANDART PLAKADAN ISLENECEKTIR.', 100, 500), m, k], ink, true);
    expect(notlar(l).map((x) => x.note)).toEqual(['', 'Sınıf 107']);
  });
});

describe('sınıf işaretinin bozuk OCR kutusu', () => {
  it('kutu yalnız son karakteri kapsasa da altıgen bulunur, sayı ölçü önerilmez', () => {
    const ink = new Uint8Array(W * H), tam = yazi('(104)', 300, 300);
    cerceve(ink, tam, 'altigen');
    const bozuk = { ...tam, x: tam.x + tam.w - 4, w: 10, conf: 80, font: 'ocr' };
    const l = oku([bozuk, yazi('32 ±0.3', 420, 300)], ink, true);
    expect(l.some((x) => x.raw.includes('104'))).toBe(false);
    expect(bul(l, '32').note).toBe('Sınıf 104');
  });
  it('altıgenin kenarı kısa bir boşluktan sonra başka çizgiyle sürse de altıgen sayılır', () => {
    const ink = new Uint8Array(W * H), k = yazi('(107)', 300, 300);
    cerceve(ink, k, 'altigen');
    for (const y of [Math.round(k.y - 0.9 * Y), Math.round(k.y + 0.2 * Y)]) { cizgi(ink, 60, y, k.x - 14, y); cizgi(ink, k.x + k.w + 14, y, 1100, y); }
    const l = oku([k, yazi('39 ±0.1', 420, 340)], ink, true);
    expect(l.some((x) => x.raw.includes('107'))).toBe(false);
    expect(l.stats?.sinif).toBe(1);
  });
});
