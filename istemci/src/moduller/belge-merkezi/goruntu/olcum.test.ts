// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { ayniSecim, ikiliOlcu, kenarlariBul, olcuMetni, secimAdi, tekOlcu, yuzeyTani } from './olcum.ts';
import { agOku, ax, dondur, kes, oc, silindir, ureticiAc } from './olcum-parcalari.ts';
import type { Kenar, OlcumAgi, OlcuSonucu, Secim, V3, Yuzey } from './olcum.ts';

beforeAll(ureticiAc, 60_000);

const yuzeyler = (ag: OlcumAgi): Yuzey[] => Array.from({ length: ag.yuzler.length / 2 }, (_x, i) => yuzeyTani(ag, i));
const turunden = <T extends Yuzey['tur']>(l: readonly Yuzey[], tur: T) => l.filter((y): y is Extract<Yuzey, { tur: T }> => y.tur === tur);
const yuz = (yuzey: Yuzey, nokta?: V3, no = 0): Secim => ({ tur: 'yuz', ag: 0, yuz: no, yuzey, nokta: nokta ?? ('nokta' in yuzey ? yuzey.nokta : [0, 0, 0]) });
const kenar = (k: Kenar): Secim => ({ tur: 'kenar', kenar: k });
const kose = (nokta: V3): Secim => ({ tur: 'kose', nokta });
const ana = (s: OlcuSonucu) => s.satirlar.find((x) => x.ana);

describe('yüz tanıma (kart 4855)', () => {
  it('delik, mil, havşa: çap, boy ve açı 0,001 içinde; üçgen kirişi değil', () => {
    const s = kes(new oc.BRepPrimAPI_MakeBox(100, 60, 20).Shape(), silindir(20, 30, -1, 5, 22), silindir(70, 30, 12, 12.5, 9),
      new oc.BRepPrimAPI_MakeCone(ax(20, 30, 17), 5, 8, 3).Shape());
    const l = yuzeyler(agOku(s));
    const sil = turunden(l, 'silindir').sort((a, b) => a.yaricap - b.yaricap);
    expect(sil.map((x) => x.ic)).toEqual([true, true]);
    expect(sil[0]!.yaricap).toBeCloseTo(5, 3);
    expect(sil[0]!.boy).toBeCloseTo(17, 3);
    expect(sil[1]!.yaricap).toBeCloseTo(12.5, 3);
    expect(sil[1]!.boy).toBeCloseTo(8, 3);
    const [k] = turunden(l, 'koni');
    expect(k!.tepeDerece).toBeCloseTo(90, 2);
    expect(k!.buyukCap).toBeCloseTo(16, 3);
    expect(k!.kucukCap).toBeCloseTo(10, 3);
    expect(secimAdi(yuz(sil[0]!))).toBe('Delik');
    expect(turunden(l, 'egri')).toHaveLength(0);
  });

  it('eğik duran ve sıfırdan uzaktaki mil: çap ve boy aynı, dış yüz mil adıyla', () => {
    const l = yuzeyler(agOku(dondur(silindir(0, 0, 0, 7.5, 60), 37, [900, -450, 1200])));
    const [m] = turunden(l, 'silindir');
    expect(m!.yaricap).toBeCloseTo(7.5, 3);
    expect(m!.boy).toBeCloseTo(60, 2);
    expect(m!.ic).toBe(false);
    expect(secimAdi(yuz(m!))).toBe('Silindir');
    expect(ana(tekOlcu(yuz(m!)))!.yaklasik).toBeUndefined();
  });

  it('başka delikle kesilen deliğin çapı değişmez', () => {
    const l = yuzeyler(agOku(kes(new oc.BRepPrimAPI_MakeBox(40, 40, 40).Shape(), silindir(20, 20, -1, 6, 42), silindir(-1, 20, 20, 4, 42, [1, 0, 0]))));
    const r = turunden(l, 'silindir').map((x) => x.yaricap).sort((a, b) => a - b);
    expect(r).toHaveLength(3);
    [4, 4, 6].forEach((x, i) => { expect(r[i]).toBeCloseTo(x, 3); });
  });

  it('yarım silindir yine Ø, çeyrek silindir R yazılır', () => {
    // Dikiş +X'tedir: -X yarısı tek yüz kalır.
    const yarim = new oc.BRepAlgoAPI_Common(silindir(0, 0, 0, 5, 10), dondur(new oc.BRepPrimAPI_MakeBox(40, 40, 40).Shape(), 0, [-40, -20, -10]), new oc.Message_ProgressRange()).Shape();
    const ceyrek = new oc.BRepAlgoAPI_Common(silindir(0, 0, 0, 5, 10), dondur(new oc.BRepPrimAPI_MakeBox(40, 40, 40).Shape(), 0, [0, 0, -10]), new oc.Message_ProgressRange()).Shape();
    expect(olcuMetni(ana(tekOlcu(yuz(turunden(yuzeyler(agOku(yarim)), 'silindir')[0]!)))!)).toBe('Ø10,00 mm');
    const c = yuz(turunden(yuzeyler(agOku(ceyrek)), 'silindir')[0]!);
    expect(olcuMetni(ana(tekOlcu(c))!)).toBe('R5,00 mm');
    expect(secimAdi(c)).toBe('Radyüs');
  });

  it('küre ve torus silindir ya da koni sanılmaz: eğri yüzey kalır, ölçü uydurulmaz', () => {
    for (const s of [new oc.BRepPrimAPI_MakeSphere(20).Shape(), new oc.BRepPrimAPI_MakeTorus(30, 6).Shape()]) {
      const l = yuzeyler(agOku(s));
      expect(l.map((x) => x.tur)).toEqual(['egri']);
      expect(tekOlcu(yuz(l[0]!)).satirlar).toEqual([]);
    }
  });

  it('köşeleri oturmayan yüz tanınmaz: 0,01 mm şişen silindir eğridir', () => {
    const ag = agOku(silindir(0, 0, 0, 10, 20));
    const no = yuzeyler(ag).findIndex((x) => x.tur === 'silindir');
    const konum = Float32Array.from(ag.konum);
    const ucgen = ag.yuzler[2 * no]!;
    const i = ag.dizin[3 * ucgen]!;
    konum[3 * i]! += 0.01 * Math.sign(konum[3 * i]!); konum[3 * i + 1]! += 0.01 * Math.sign(konum[3 * i + 1]!);
    expect(yuzeyTani({ ...ag, konum }, no).tur).toBe('egri');
  });
});

describe('kenar ve köşe (kart 4855)', () => {
  it('kutuda 12 düz kenar ve 8 köşe; delik ağzı tek yuvarlak kenar', () => {
    const d = kenarlariBul(agOku(kes(new oc.BRepPrimAPI_MakeBox(50, 30, 10).Shape(), silindir(25, 15, -1, 4, 12))));
    const duz = d.kenarlar.filter((k) => k.sekil.tur === 'dogru'), yuvarlak = d.kenarlar.filter((k) => k.sekil.tur === 'cember');
    expect(duz.map((k) => Math.round((k.sekil as { boy: number }).boy * 1000) / 1000).sort((a, b) => a - b)).toEqual([10, 10, 10, 10, 30, 30, 30, 30, 50, 50, 50, 50]);
    expect(d.koseler).toHaveLength(8);
    expect(yuvarlak).toHaveLength(2);
    for (const k of yuvarlak) expect(olcuMetni(ana(tekOlcu(kenar(k)))!)).toBe('Ø8,00 mm');
  });

  it('eğri kenar (iki deliğin kesişimi) yaklaşık işaretlenir; boyu kiriş toplamından gerçeğe yakındır', () => {
    // Eşit çaplı iki dik deliğin kesişimi iki elipstir: yarı eksenler r ve r√2.
    const r = 3, a = r * Math.SQRT2, h = ((a - r) / (a + r)) ** 2;
    const elips = Math.PI * (a + r) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    const d = kenarlariBul(agOku(kes(new oc.BRepPrimAPI_MakeBox(40, 40, 40).Shape(), silindir(20, 20, -1, r, 42), silindir(-1, 20, 20, r, 42, [1, 0, 0]))));
    const egri = d.kenarlar.filter((k) => k.sekil.tur === 'egri-kenar');
    expect(egri.length).toBeGreaterThan(0);
    const toplam = egri.reduce((t, k) => t + (k.sekil as { boy: number }).boy, 0);
    expect(Math.abs(toplam - 2 * elips) / (2 * elips)).toBeLessThan(3e-4);
    expect(ana(tekOlcu(kenar(egri[0]!)))!.yaklasik).toBe(true);
  });
});

describe('ikili ölçü (kart 4855)', () => {
  const duzlem = (nokta: V3, normal: V3): Yuzey => ({ tur: 'duzlem', nokta, normal });
  const delik = (nokta: V3, eksen: V3 = [0, 0, 1]): Yuzey => ({ tur: 'silindir', nokta, eksen, yaricap: 5, boy: 10, yayDerece: 360, ic: true, hata: 0 });
  const duz = (a: V3, b: V3): Secim => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const, boy = Math.hypot(...d);
    return kenar({ noktalar: [a, b], kapali: false, yuzler: [0, 1], sekil: { tur: 'dogru', a, b, yon: [d[0] / boy, d[1] / boy, d[2] / boy], boy } });
  };
  const cember = (merkez: V3): Secim => kenar({ noktalar: [merkez], kapali: true, yuzler: [0, 1], sekil: { tur: 'cember', merkez, eksen: [0, 0, 1], yaricap: 4, yayDerece: 360, hata: 0 } });
  const oku = (s: OlcuSonucu): string => `${ana(s)!.ad}: ${olcuMetni(ana(s)!)}`;

  it.each<[string, Secim, Secim, string]>([
    ['paralel yüzeyler dik uzaklıktır, tıklanan yer değişse de', yuz(duzlem([0, 0, 0], [0, 0, 1]), [3, 4, 0]), yuz(duzlem([0, 0, 25], [0, 0, -1]), [80, 9, 25]), 'Yüzeyler arası: 25,00 mm'],
    ['paralel olmayan yüzeyler açı verir', yuz(duzlem([0, 0, 0], [0, 0, 1])), yuz(duzlem([0, 0, 0], [0, Math.SQRT1_2, Math.SQRT1_2])), 'Yüzeyler arası açı: 45°'],
    ['delikler eksenden eksene, boy farkı karışmaz', yuz(delik([10, 10, 0])), yuz(delik([40, 50, 7])), 'Eksenler arası: 50,00 mm'],
    ['delik ile yan yüz', yuz(delik([10, 10, 0])), yuz(duzlem([0, 0, 0], [-1, 0, 0])), 'Eksen ile yüzey arası: 10,00 mm'],
    ['eksen yüzeye dikse uzaklık değil açı', yuz(delik([10, 10, 0])), yuz(duzlem([0, 0, 0], [0, 0, 1])), 'Eksen ile yüzey arası açı: 90°'],
    ['yuvarlak kenar merkezleri', cember([0, 0, 0]), cember([3, 4, 12]), 'Merkezden merkeze: 13,00 mm'],
    ['yuvarlak kenar ile delik eksenden ölçülür', cember([0, 0, 30]), yuz(delik([0, 6, 0])), 'Eksenler arası: 6,00 mm'],
    ['yuvarlak kenar ile yüzey merkezden', yuz(duzlem([0, 0, 0], [0, 0, 1])), cember([5, 5, 12]), 'Merkez ile yüzey arası: 12,00 mm'],
    ['paralel kenarlar', duz([0, 0, 0], [10, 0, 0]), duz([20, 0, 8], [25, 0, 8]), 'Kenarlar arası: 8,00 mm'],
    ['köşe ile kenar dik uzaklıktır', kose([50, 3, 4]), duz([0, 0, 0], [10, 0, 0]), 'Köşe ile kenar arası: 5,00 mm'],
  ])('%s', (_ad, a, b, beklenen) => {
    expect(oku(ikiliOlcu(a, b))).toBe(beklenen);
    expect(ana(ikiliOlcu(b, a))!.deger).toBeCloseTo(ana(ikiliOlcu(a, b))!.deger, 9);
  });

  it('köşeden köşeye X, Y, Z farkını da verir', () => {
    expect(ikiliOlcu(kose([1, 2, 3]), kose([4, 6, 15])).satirlar.map((s) => olcuMetni(s))).toEqual(['13,00 mm', '3,00 mm', '4,00 mm', '12,00 mm']);
  });

  it('eğri yüzeyden alınan ölçü yaklaşık yazılır', () => {
    const s = ikiliOlcu(yuz({ tur: 'egri' }, [0, 0, 7.12345]), yuz(duzlem([0, 0, 0], [0, 0, 1])));
    expect(oku(s)).toBe('Nokta ile yüzey arası: ≈ 7,12 mm');
  });

  it('aynı yer ikinci seçim sayılmaz; aynı eğri yüzde iki ayrı nokta sayılır', () => {
    expect(ayniSecim(yuz(delik([0, 0, 0])), yuz(delik([0, 0, 0])))).toBe(true);
    expect(ayniSecim(yuz(delik([0, 0, 0])), yuz(delik([9, 0, 0]), undefined, 1))).toBe(false);
    expect(ayniSecim(kose([1, 1, 1]), kose([1, 1, 1]))).toBe(true);
    expect(ayniSecim(yuz({ tur: 'egri' }, [0, 0, 0]), yuz({ tur: 'egri' }, [5, 0, 0]))).toBe(false);
  });
});
