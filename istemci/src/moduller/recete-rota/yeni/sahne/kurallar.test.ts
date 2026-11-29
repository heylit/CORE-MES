import { describe, expect, it } from 'vitest';
import type { SahneAdimi } from '#paylasilan/sozlesme/rota.ts';
import { adimlariYenidenSirala, hareketYaz, kaydedilecekler, kaymaEkle, kaymaOzeti, kaymaYaz, parcaParcaMi, tekYoneDon, sablonHareketiUygula, parcaDegistir, sahneEksigi, sahneOner, VARSAYILAN_HAREKET, yonOner, type ParcaKutusu } from './kurallar.ts';

const adim = (sira: number, parcalar: number[], ek: Partial<SahneAdimi['hareket']> = {}): SahneAdimi => ({ sira, hareket: { ...VARSAYILAN_HAREKET, parcalar, ...ek } });
const kutu = (en: [number, number, number], ust: [number, number, number]): ParcaKutusu => ({ en, ust });

describe('talimat sahnesi kuralları (3209 a)', () => {
  it('öneri: en büyük parça gövde kalır, kalanlar büyükten küçüğe adımlara dağılır, yön merkezden dışarıdır', () => {
    const kutular = [
      kutu([0, 0, 0], [100, 100, 20]),
      kutu([40, 40, 20], [60, 60, 60]),
      kutu([0, 45, 5], [5, 55, 15]),
      kutu([95, 45, 5], [100, 55, 15]),
    ];
    const o = sahneOner(kutular, [1, 2]);
    expect(o.map((a) => a.hareket.parcalar)).toEqual([[1], [2, 3]]);
    expect(o[0]?.hareket.yon).toBe('+Z');
    expect(o[1]?.hareket.sirali).toBe(true);
    expect(yonOner(kutular[2]!, kutu([0, 0, 0], [100, 100, 60]))).toBe('-X');
    expect(sahneOner([], [1])).toEqual([]);
  });

  it('parça tek adımda girer: başka adıma eklenen parça eskisinden çıkar; ikinci tıklama çıkarır', () => {
    let a = parcaDegistir([adim(1, [5])], 2, 5);
    expect(a.map((x) => x.hareket.parcalar)).toEqual([[], [5]]);
    a = parcaDegistir(a, 2, 5);
    expect(a.map((x) => x.hareket.parcalar)).toEqual([[], []]);
    expect(kaydedilecekler(a)).toEqual([]);
    expect(sahneEksigi([adim(1, [5]), adim(2, [5])])).toBe('6. parça hem 1. hem 2. adımda giriyor; parça tek adımda takılır.');
    expect(hareketYaz([], 3, { yon: '-Y' })).toEqual([adim(3, [], { yon: '-Y' })]);
  });

  it('şablon hareketi adımlara sırayla uygulanır; var olan parça ve kamera kalır, eksik parça sayısı bildirilir (3646)', () => {
    const kamera = { yatay: 1, dikey: 0.5, uzaklik: 300 };
    const mevcut = [adim(1, [2], { kamera })];
    const s = { yon: '-Y' as const, mesafeMm: 60, sureSn: 2.4, sirali: true };
    const r = sablonHareketiUygula(mevcut, [1, 2], [{ sahneHareketi: { ...s, parcaSayisi: 1 } }, { sahneHareketi: { ...s, parcaSayisi: 4 } }, { sahneHareketi: { ...s, parcaSayisi: 9 } }]);
    expect(r.uygulanan).toBe(2);
    expect(r.adimlar.find((a) => a.sira === 1)?.hareket).toMatchObject({ ...s, parcalar: [2], kamera });
    expect(r.adimlar.find((a) => a.sira === 2)?.hareket).toMatchObject({ ...s, parcalar: [], kamera: null });
    expect([...r.beklenen]).toEqual([[2, 4]]);
    expect(kaydedilecekler(r.adimlar).map((a) => a.sira)).toEqual([1]);
    expect(sablonHareketiUygula(mevcut, [1], [{ sahneHareketi: null }]).uygulanan).toBe(0);
    // Yalnız "sıralı" farkı da ezilecek değer sayılır; aynı değerler fark sayılmaz.
    const ayni = { ...s, sirali: false };
    const m2 = [adim(1, [2], { ...ayni })];
    expect(sablonHareketiUygula(m2, [1], [{ sahneHareketi: { ...ayni, parcaSayisi: 1 } }]).degisen).toEqual([]);
    expect(sablonHareketiUygula(m2, [1], [{ sahneHareketi: { ...ayni, sirali: true, parcaSayisi: 1 } }]).degisen).toEqual([1]);
  });
});

describe('parça başına kayma (3846)', () => {
  const ilk = [adim(1, [0, 1], { yon: '+Z', mesafeMm: 80 }), adim(2, [2])];

  it('kayması olmayan parça adımın yön ve mesafesinden başlar; eksen yazımı yalnız seçili parçaya gider, sınırda kesilir', () => {
    const y = kaymaYaz(ilk, 1, [1], 'x', 25.04);
    expect(y[0]?.hareket.kaymalar).toEqual([{ parca: 1, x: 25, y: 0, z: 80 }]);
    expect(parcaParcaMi(y[0]!.hareket)).toBe(true);
    expect(kaymaYaz(ilk, 1, [0], 'z', 9999)[0]?.hareket.kaymalar).toEqual([{ parca: 0, x: 0, y: 0, z: 2000 }]);
    expect(kaymaYaz(ilk, 1, [2], 'x', 5)).toEqual(ilk);
  });

  it('komut vektörü eklenir; başka adımdaki parça bu adıma alınır ve oradan çıkar', () => {
    const y = kaymaEkle(ilk, 1, [1, 2], [0, 0, 20]);
    expect(y[0]?.hareket.parcalar).toEqual([0, 1, 2]);
    expect(y[1]?.hareket.parcalar).toEqual([]);
    expect(y[0]?.hareket.kaymalar).toEqual([{ parca: 1, x: 0, y: 0, z: 100 }, { parca: 2, x: 0, y: 0, z: 100 }]);
    expect(kaymaEkle(y, 1, [1], [-10, 0, 0])[0]?.hareket.kaymalar?.[0]).toEqual({ parca: 1, x: -10, y: 0, z: 100 });
  });

  it('özet seçili parçaların ortak değerini, farklıysa null (karışık) verir', () => {
    const y = kaymaYaz(kaymaYaz(ilk, 1, [0, 1], 'x', 10), 1, [1], 'y', 5);
    expect(kaymaOzeti(y[0]!.hareket, [0, 1])).toEqual({ x: 10, y: null, z: 80 });
    expect(kaymaOzeti(y[0]!.hareket, [])).toEqual({ x: null, y: null, z: null });
  });

  it('tek yöne dönüş ve parça çıkarma kaymayı temizler; kayıtta boş kayma alanı yazılmaz', () => {
    const y = kaymaYaz(ilk, 1, [1], 'x', 25);
    expect('kaymalar' in tekYoneDon(y, 1)[0]!.hareket).toBe(false);
    expect('kaymalar' in parcaDegistir(y, 1, 1)[0]!.hareket).toBe(false);
    const kayit = kaydedilecekler(y);
    expect(kayit[0]?.hareket.kaymalar).toEqual([{ parca: 1, x: 25, y: 0, z: 80 }]);
    expect('kaymalar' in kayit[1]!.hareket).toBe(false);
  });
});

describe('taslak adımlarıyla sahne (3846 1b)', () => {
  it('adım taşınınca hareket adımla gider; silinen adımın hareketi düşer ve sayılır; yeni adım hareketsizdir', () => {
    const sahne = [adim(1, [0]), adim(2, [1]), adim(3, [])];
    const r = adimlariYenidenSirala(sahne, ['a', 'b', 'c'], ['b', 'yeni', 'a']);
    expect(r.adimlar.map((a) => [a.sira, a.hareket.parcalar])).toEqual([[1, [1]], [3, [0]]]);
    expect(r.dusen).toBe(0);
    const s = adimlariYenidenSirala(sahne, ['a', 'b', 'c'], ['a']);
    expect(s.adimlar.map((a) => a.sira)).toEqual([1]);
    expect(s.dusen).toBe(1);
  });
});
