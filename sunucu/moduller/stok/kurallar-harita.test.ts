import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { depoKoduOner, haritaPlani } from './kurallar.ts';

describe('stok kuralları (saf)', () => {

  test('harita eşlemesi (#686): depo kodu bölüm kodundan, doluysa sıralı', () => {
    assert.equal(depoKoduOner('hb-1', new Set()), 'HB1');
    assert.equal(depoKoduOner('ANA', new Set(['ANA', 'ANA2'])), 'ANA3');
    assert.equal(depoKoduOner('ABCDEFGHIJK', new Set(['ABCDEFGHIJ'])), 'ABCDEFGHI2');
    assert.equal(depoKoduOner('._', new Set()), 'DEPO');
  });

  test('harita eşlemesi (#686): kod çakışan göz atlanır, stok rafından gelen konumun kodu kalır, stoklu kopuk konum kapanmaz', () => {
    const goz = (id: number, adres: string, rafAktif = true) => ({ id, adres, salonId: 1, salonKodu: 'ANA', bolme: 1, kat: 1, rafAktif });
    const konum = (id: number, kod: string, o: { rafId?: number; gozId?: number; alanId?: number; satir?: number; aktif?: boolean } = {}) =>
      ({ id, kod, tur: 'raf_gozu', depoId: 5, aktif: o.aktif ?? true, rafId: o.rafId ?? null, gozId: o.gozId ?? null, alanId: o.alanId ?? null, satirSayisi: o.satir ?? 0 });
    const plan = haritaPlani({
      gozler: [goz(1, 'A1-01-1-1'), goz(2, 'A1-02-1-1', false), goz(3, 'A1-03-1-1'), goz(4, 'A1-04-1-1')],
      alanlar: [{ id: 9, salonId: 1, tur: 'yuruyus_yolu', ad: 'x' }],
      depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }],
      konumlar: [konum(10, '12-01-01', { rafId: 7, gozId: 2 }), konum(11, 'ESKI-ADRES', { gozId: 3 }), konum(12, 'B9-01-1-1', { satir: 2 }), konum(13, 'B9-02-1-1')],
      kodlar: new Set(['A1-01-1-1', '12-01-01', 'ESKI-ADRES', 'B9-01-1-1', 'B9-02-1-1']),
    });
    assert.deepEqual(plan.ekle.map((k) => k.kod), ['A1-04-1-1']);
    assert.deepEqual(plan.guncelle, [{ id: 10, kod: '12-01-01', aktif: false }, { id: 11, kod: 'A1-03-1-1', aktif: true }]);
    assert.deepEqual(plan.kapat, [13]);
    assert.deepEqual(plan.atlanan, ['A1-01-1-1', 'B9-01-1-1']);
  });

  test('harita eşlemesi (3171 R1): zincirleme ve yer değiştiren kodlar tek eşlemede değişir; dışarıdan tutulan kod zinciri durdurur', () => {
    const goz = (id: number, adres: string) => ({ id, adres, salonId: 1, salonKodu: 'ANA', bolme: 1, kat: 1, rafAktif: true });
    const konum = (id: number, kod: string, gozId: number) => ({ id, kod, tur: 'raf_gozu', depoId: 5, aktif: true, rafId: null, gozId, alanId: null, satirSayisi: 0 });
    const depolar = [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }];
    // Yeniden numaralama: A7 -> A5, A8 -> A6; A5 ve A6 başka gözlerde ama onlar da kayıyor (A5 -> A7, A6 -> A8: yer değişimi).
    const takas = haritaPlani({
      gozler: [goz(1, 'A5'), goz(2, 'A6'), goz(3, 'A7'), goz(4, 'A8')], alanlar: [], depolar,
      konumlar: [konum(10, 'A7', 1), konum(11, 'A8', 2), konum(12, 'A5', 3), konum(13, 'A6', 4)], kodlar: new Set(['A5', 'A6', 'A7', 'A8']),
    });
    assert.deepEqual(takas.guncelle.map((k) => [k.id, k.kod]), [[10, 'A5'], [11, 'A6'], [12, 'A7'], [13, 'A8']]);
    assert.deepEqual(takas.atlanan, []);
    // Zincir: A1 -> A2 -> A3 -> A4 (yeni). Hepsi bir kerede.
    const zincir = haritaPlani({
      gozler: [goz(1, 'A2'), goz(2, 'A3'), goz(3, 'A4')], alanlar: [], depolar,
      konumlar: [konum(10, 'A1', 1), konum(11, 'A2', 2), konum(12, 'A3', 3)], kodlar: new Set(['A1', 'A2', 'A3']),
    });
    assert.deepEqual(zincir.guncelle.map((k) => k.kod), ['A2', 'A3', 'A4']);
    assert.deepEqual(zincir.atlanan, []);
    // Zincirin sonundaki kod elle açılmış başka konumdaysa (A4) o adım ve ona bağlı bütün adımlar durur, bildirilir; yeni göz eski kodu almaz.
    const engel = haritaPlani({
      gozler: [goz(1, 'A2'), goz(2, 'A3'), goz(3, 'A4'), goz(4, 'A1')], alanlar: [], depolar,
      konumlar: [konum(10, 'A1', 1), konum(11, 'A2', 2), konum(12, 'A3', 3), { ...konum(20, 'A4', 99), gozId: null, alanId: null, rafId: 7 }],
      kodlar: new Set(['A1', 'A2', 'A3', 'A4']),
    });
    assert.deepEqual(engel.guncelle, []);
    assert.deepEqual(engel.atlanan, ['A2', 'A3', 'A4', 'A1']);
    assert.deepEqual([engel.koduGecemeyen, engel.pasifStoklu], [['A2', 'A3', 'A4', 'A1'], []]);
    assert.deepEqual(engel.ekle, []);
  });

  test('harita eşlemesi (#711): depo olmayan bölümün gözü konum olmaz; bağlı stoksuz konumu kapanır, stoklusu bildirilir', () => {
    const goz = (id: number, salonId: number) => ({ id, adres: `U${id}-01-1-1`, salonId, salonKodu: salonId === 1 ? 'ANA' : 'URETIM', bolme: 1, kat: 1, rafAktif: true });
    const konum = (id: number, gozId: number, satir: number) => ({ id, kod: `U${gozId}-01-1-1`, tur: 'raf_gozu', depoId: 6, aktif: true, rafId: null, gozId, alanId: null, satirSayisi: satir });
    const plan = haritaPlani({
      gozler: [goz(1, 1), goz(2, 2), goz(3, 2), goz(4, 2)],
      alanlar: [{ id: 7, salonId: 2, tur: 'kabul', ad: 'Üretim kabul' }],
      depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }, { id: 6, kod: 'URETIM', salonId: 2, aktif: false }],
      konumlar: [konum(20, 3, 0), konum(21, 4, 1)],
      kodlar: new Set(['U3-01-1-1', 'U4-01-1-1']),
    });
    assert.deepEqual(plan.ekle.map((k) => k.kod), ['U1-01-1-1']);
    assert.deepEqual(plan.kapat, [20]);
    assert.deepEqual(plan.atlanan, ['U4-01-1-1']);
    assert.deepEqual([plan.koduGecemeyen, plan.pasifStoklu], [[], []]);
  });

  test('harita eşlemesi (KD-042): pasif rafın stoklu gözü kapatılmaz, bildirilir; stoksuzu kapanır', () => {
    const goz = (id: number) => ({ id, adres: `P1-0${id}-1-1`, salonId: 1, salonKodu: 'ANA', bolme: id, kat: 1, rafAktif: false });
    const konum = (id: number, gozId: number, satir: number) => ({ id, kod: `P1-0${gozId}-1-1`, tur: 'raf_gozu', depoId: 5, aktif: true, rafId: null, gozId, alanId: null, satirSayisi: satir });
    const plan = haritaPlani({
      gozler: [goz(1), goz(2)], alanlar: [], depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }],
      konumlar: [konum(10, 1, 2), konum(11, 2, 0)], kodlar: new Set(['P1-01-1-1', 'P1-02-1-1']),
    });
    assert.deepEqual(plan.guncelle, [{ id: 11, kod: 'P1-02-1-1', aktif: false }]);
    assert.deepEqual(plan.atlanan, ['P1-01-1-1']);
    assert.deepEqual([plan.pasifStoklu, plan.koduGecemeyen], [['P1-01-1-1'], []]);
  });

  test('harita eşlemesi (3230 a): silinip aynı adresle yeniden çizilen göz yalnız bağsız, kapalı ve bakiyesiz eski konuma bağlanır', () => {
    const goz = (id: number, adres: string) => ({ id, adres, salonId: 1, salonKodu: 'ANA', bolme: id, kat: 1, rafAktif: true });
    const konum = (id: number, kod: string, ek: Record<string, unknown> = {}) =>
      ({ id, kod, tur: 'raf_gozu', depoId: 9, aktif: false, rafId: null, gozId: null as number | null, alanId: null, satirSayisi: 0, ...ek });
    const plan = haritaPlani({
      gozler: [goz(1, 'C-01-1-1'), goz(2, 'C-02-1-1'), goz(3, 'C-03-1-1'), goz(4, 'C-04-1-1'), goz(5, 'C-05-1-1'), goz(6, 'C-06-1-1'), goz(7, 'C-07-1-1')],
      alanlar: [], depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }],
      konumlar: [
        konum(10, 'C-01-1-1'),
        // Dokunulmayanlar: bağsız ama açık ve bakiyeli; stok rafına bağlı; başka türde; kapalı ama bakiye satırlı; açık ama bakiyesiz.
        konum(11, 'C-02-1-1', { aktif: true, satirSayisi: 1 }), konum(12, 'C-03-1-1', { rafId: 7 }), konum(13, 'C-04-1-1', { tur: 'kabul' }),
        konum(14, 'C-06-1-1', { satirSayisi: 1 }), konum(15, 'C-07-1-1', { aktif: true }),
      ],
      kodlar: new Set(['C-01-1-1', 'C-02-1-1', 'C-03-1-1', 'C-04-1-1', 'C-06-1-1', 'C-07-1-1']),
    });
    assert.deepEqual(plan.yenidenBagla, [{ id: 10, gozId: 1, depoId: 5, bolme: 1, kat: 1, aktif: true }]);
    assert.deepEqual(plan.koduGecemeyen, ['C-02-1-1', 'C-03-1-1', 'C-04-1-1', 'C-06-1-1', 'C-07-1-1']);
    assert.deepEqual(plan.ekle.map((k) => k.kod), ['C-05-1-1']);
    assert.deepEqual(plan.kapat, [15]);
  });

  test('harita eşlemesi (#1304): fason, ara alan ve hurda depo olmayan bölümde ANA depoya konum olur; kabul olmaz', () => {
    const plan = haritaPlani({
      gozler: [],
      alanlar: [{ id: 1, salonId: 2, tur: 'hurda', ad: 'Hurda' }, { id: 2, salonId: 2, tur: 'ara_alan', ad: 'B-4' }, { id: 3, salonId: 2, tur: 'fason', ad: 'Fason' },
        { id: 4, salonId: 2, tur: 'kabul', ad: 'Kabul' }, { id: 5, salonId: 1, tur: 'hurda', ad: 'Depo hurda' }],
      depolar: [{ id: 5, kod: 'ANA', salonId: null, aktif: true }, { id: 6, kod: 'D1', salonId: 1, aktif: true }],
      konumlar: [], kodlar: new Set(),
    });
    assert.deepEqual(plan.ekle.map((k) => [k.kod, k.tur, k.depoId]), [['ALAN-1', 'hurda', 5], ['ALAN-2', 'ara_alan', 5], ['ALAN-3', 'fason', 5], ['ALAN-5', 'hurda', 6]]);
  });

  test('harita eşlemesi (karar 97): haritanın bütün kutuları türüyle konum olur, depo olmayan bölümde ANA depoya; yürüyüş yolu olmaz', () => {
    const turler = ['oda', 'cam_oda', 'bolge', 'karantina', 'sevkiyat', 'palet', 'yuruyus_yolu'];
    const plan = haritaPlani({
      gozler: [],
      alanlar: turler.map((tur, i) => ({ id: i + 1, salonId: 2, tur, ad: tur })),
      depolar: [{ id: 5, kod: 'ANA', salonId: null, aktif: true }],
      konumlar: [], kodlar: new Set(),
    });
    assert.deepEqual(plan.ekle.map((k) => [k.kod, k.tur, k.depoId]), turler.slice(0, 6).map((tur, i) => [`ALAN-${i + 1}`, tur, 5]));
  });

  test('harita eşlemesi (#1304): alanın türü değişince stoksuz konum izler, stoklusu kalır ve bildirilir; stok dışı türe dönen kapanır', () => {
    const konum = (id: number, alanId: number, tur: string, satir: number) => ({ id, kod: `ALAN-${alanId}`, tur, depoId: 5, aktif: true, rafId: null, gozId: null, alanId, satirSayisi: satir });
    const plan = haritaPlani({
      gozler: [],
      alanlar: [{ id: 1, salonId: 1, tur: 'hurda', ad: 'a' }, { id: 2, salonId: 1, tur: 'hurda', ad: 'b' }, { id: 3, salonId: 1, tur: 'yuruyus_yolu', ad: 'c' }, { id: 4, salonId: 1, tur: 'depo_zemini', ad: 'd' }],
      depolar: [{ id: 5, kod: 'ANA', salonId: 1, aktif: true }],
      konumlar: [konum(10, 1, 'depo_zemini', 0), konum(11, 2, 'depo_zemini', 3), konum(12, 3, 'kabul', 0), konum(13, 4, 'depo_zemini', 0)],
      kodlar: new Set(['ALAN-1', 'ALAN-2', 'ALAN-3', 'ALAN-4']),
    });
    assert.deepEqual(plan.turDegisimi, [{ id: 10, tur: 'hurda', depoId: 5 }]);
    assert.deepEqual(plan.atlanan, ['ALAN-2']);
    assert.deepEqual(plan.kapat, [12]);
    assert.deepEqual(plan.guncelle, []);
  });
});
