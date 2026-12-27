import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IsKatilimi, IsKullanimi } from '../uretim-emirleri/disari.ts';
import type { AndakiVardiya } from '../vardiya/disari.ts';
import { haberAni, isinKisileri, kisininMakineleri, kisiSatirlari, makinedekiKisiler, sayimsizBeri, sessizIstasyonlar, type KisiGirdisi } from './uretim-panosu-saha-kurallar.ts';

const SIMDI = Date.parse('2026-11-10T09:00:00.000Z');
const once = (dk: number): string => new Date(SIMDI - dk * 60_000).toISOString();

describe('sayım gecikti uyarısı (5338)', () => {
  const girdi = { baslama: once(600), sonSayim: null, ayarDk: null, cevrimDk: null, planliDuruslar: [], simdi: SIMDI };
  const beri = (ek: Partial<Parameters<typeof sayimsizBeri>[0]>): string | null => sayimsizBeri({ ...girdi, ...ek });

  test('sınır 90 dakikadır ve sınır dakikası uyarıya girer', () => {
    assert.deepEqual([89, 90, 91].map((dk) => beri({ sonSayim: once(dk) })), [null, once(90), once(91)]);
  });

  test('duraklatılıp yeni devam eden ya da yeni başlayan iş eski sayımıyla uyarılmaz; süre çalışmanın başından sayılır', () => {
    assert.equal(beri({ baslama: once(10), sonSayim: once(180) }), null);
    assert.equal(beri({ baslama: once(95), sonSayim: once(180) }), once(95));
  });

  test('ilk sayıma kadar ayar ve bir çevrim beklenir; ilk sayımdan sonra ayar beklenmez', () => {
    const uzunAyar = { ayarDk: 180, cevrimDk: 5 };
    assert.equal(beri({ ...uzunAyar, baslama: once(184) }), null);
    assert.equal(beri({ ...uzunAyar, baslama: once(185) }), once(185));
    assert.equal(beri({ ...uzunAyar, sonSayim: once(90) }), once(90));
  });

  test('uzun çevrimde bir çevrimin dörtte bir fazlası beklenir', () => {
    assert.equal(beri({ cevrimDk: 120, sonSayim: once(149) }), null);
    assert.equal(beri({ cevrimDk: 120, sonSayim: once(150) }), once(150));
  });

  test('planlı duruş dakikaları düşülür; üst üste binen iki duruş bir kez, sayımdan önceki kısım hiç düşülmez', () => {
    const durus = (bas: number, bit: number) => ({ bas: SIMDI - bas * 60_000, bit: SIMDI - bit * 60_000 });
    assert.equal(beri({ sonSayim: once(119), planliDuruslar: [durus(60, 30), durus(50, 40)] }), null);
    assert.equal(beri({ sonSayim: once(120), planliDuruslar: [durus(60, 30), durus(50, 40)] }), once(120));
    assert.equal(beri({ sonSayim: once(100), planliDuruslar: [durus(130, 90)] }), once(100));
  });
});

const VARDIYADA: AndakiVardiya = { tanimli: true, suruyor: true, molada: false, izinli: false, basladi: null, molalar: [] };
const katilim = (isEmriId: number, kisiId: number, ek: Partial<IsKatilimi> = {}): IsKatilimi => ({ isEmriId, kisiId, istasyonId: 1, cikis: null, kapanis: null, ...ek });
const kapanan = (isEmriId: number, kisiId: number, kapanis: IsKatilimi['kapanis'], cikis = once(20)): IsKatilimi => katilim(isEmriId, kisiId, { kapanis, cikis });
const kullanim = (isEmriId: number, makineId: number | null, kisiId = 1, ek: Partial<IsKullanimi> = {}): IsKullanimi => ({ isEmriId, makineId, kisiId, baslama: once(60), bitis: null, ...ek });
// İstasyon 1'de makine 11 ve 12, istasyon 2'de makine 21; iş 100 süren, iş 200 duran.
const temel: KisiGirdisi = {
  isler: new Map([[100, { istasyonId: 1, durum: 'calisiyor' }], [200, { istasyonId: 2, durum: 'durdu' }]]), makineler: new Set([11, 12, 21]), istasyonlar: new Set([1, 2]),
  katilimlar: [], kullanimlar: [kullanim(100, 11), kullanim(200, 21, 1, { bitis: once(20) })], makinedeki: new Map([[11, 100]]), vardiyalar: new Map(), atamalar: new Map(),
};

describe('işin ve makinenin kişileri (5338)', () => {
  const kisiler = (isEmriId: number, ek: Partial<KisiGirdisi>) => isinKisileri(isEmriId, { ...temel, ...ek });

  test('süren iş: açık katılımlar; hepsi ayrıldıysa "yok", bu çalışmada katılım hiç yoksa "bilinmiyor"', () => {
    assert.deepEqual(kisiler(100, { katilimlar: [katilim(100, 1), katilim(100, 2)] }), { kisiler: [1, 2], hal: 'belli' });
    assert.deepEqual(kisiler(100, { katilimlar: [kapanan(100, 1, 'ayril')] }), { kisiler: [], hal: 'yok' });
    assert.deepEqual(kisiler(100, {}), { kisiler: [], hal: 'bilinmiyor' });
    assert.deepEqual(kisiler(100, { katilimlar: [kapanan(100, 1, 'emir', once(300))] }), { kisiler: [], hal: 'bilinmiyor' }, 'dünkü çalışmanın kişisi bugünkünü söylemez');
  });

  test('duran iş: durduğunda işte olan kişinindir, vardiyası sürdükçe; önceden ayrılan ve vardiyası biten yazılmaz', () => {
    assert.deepEqual(kisiler(200, { katilimlar: [kapanan(200, 1, 'emir')] }), { kisiler: [1], hal: 'belli' });
    assert.deepEqual(kisiler(200, { katilimlar: [kapanan(200, 1, 'ayril')] }), { kisiler: [], hal: null });
    const bitmis = { katilimlar: [kapanan(200, 1, 'emir')], vardiyalar: new Map([[1, { ...VARDIYADA, suruyor: false }]]) };
    assert.deepEqual(kisiler(200, bitmis), { kisiler: [], hal: null });
    assert.deepEqual(kisiler(200, { ...bitmis, vardiyalar: new Map([[1, { ...VARDIYADA, tanimli: false, suruyor: false }]]) }).kisiler, [1], 'vardiyası bilinmeyen "gitti" sayılmaz');
  });

  test('iki makineye bölünmüş işte makine uydurulmaz: yalnız kullanımı açanın makinesi bilinir', () => {
    const iki = [kullanim(100, 11, 1), kullanim(100, 12, 2)];
    assert.deepEqual([kisininMakineleri(100, 1, 2, iki), kisininMakineleri(100, 2, 2, iki), kisininMakineleri(100, 3, 3, iki)], [[11], [12], []]);
    assert.deepEqual(kisininMakineleri(100, 3, 1, iki), [11, 12], 'tek kişi iki makinededir');
    const makinede = (m: number, l: number[]) => makinedekiKisiler(m, 100, { ...temel, kullanimlar: iki, katilimlar: l.map((k) => katilim(100, k)) });
    assert.deepEqual([makinede(11, [1, 2]), makinede(12, [1, 2])], [{ kisiler: [1], hal: 'belli' }, { kisiler: [2], hal: 'belli' }]);
    assert.deepEqual([makinede(11, [1, 3]), makinede(12, [1, 3])], [{ kisiler: [1, 3], hal: 'belirsiz' }, { kisiler: [1, 3], hal: 'belirsiz' }]);
    const birinin = makinedekiKisiler(12, 100, { ...temel, kullanimlar: [kullanim(100, 11, 1), kullanim(100, 12, 1)], katilimlar: [katilim(100, 1), katilim(100, 3)] });
    assert.deepEqual(birinin, { kisiler: [1, 3], hal: 'belirsiz' });
  });
});

describe('kişi satırları (5338)', () => {
  const satir = (kisiId: number, ek: Partial<KisiGirdisi>) => kisiSatirlari({ ...temel, ...ek }).find((k) => k.id === kisiId);
  const atanmis = (kisiId: number, vardiya: Partial<AndakiVardiya> = {}, ek: Partial<KisiGirdisi> = {}): Partial<KisiGirdisi> =>
    ({ katilimlar: [katilim(100, 9)], atamalar: new Map([[kisiId, { makineler: [11], istasyonlar: [] }]]), vardiyalar: new Map([[kisiId, { ...VARDIYADA, ...vardiya }]]), ...ek });

  test('açık işi olan kişi tek satırdır; süren işi önce gelir, atanmamış olması gerekmez', () => {
    const k = satir(1, { katilimlar: [katilim(100, 1), kapanan(200, 1, 'emir')] });
    assert.deepEqual(k, { id: 1, hal: 'iste', isler: [{ isEmriId: 100, makineId: 11, istasyonId: 1, suruyor: true }, { isEmriId: 200, makineId: 21, istasyonId: 2, suruyor: false }] });
  });

  test('duran işin makinesine başka iş geçtiyse kişi o makinede gösterilmez', () => {
    const k = satir(1, { katilimlar: [kapanan(200, 1, 'emir')], makinedeki: new Map([[21, 300]]) });
    assert.deepEqual(k?.isler, [{ isEmriId: 200, makineId: null, istasyonId: 2, suruyor: false }]);
  });

  test('kapsamdaki işin kapsam dışı makinesi kişide yazılmaz', () => {
    const iki = [kullanim(100, 11, 1), kullanim(100, 99, 1)];
    assert.deepEqual(satir(1, { katilimlar: [katilim(100, 1)], kullanimlar: iki })?.isler.map((i) => i.makineId), [11]);
  });

  test('kapsam dışındaki açık iş: yalnız "başka iş merkezinde"; iş ve makine gelmez, yeri de kapsam dışındaysa kişi hiç gelmez', () => {
    const disarida = [katilim(900, 5, { istasyonId: 99 })];
    assert.deepEqual(satir(5, atanmis(5, {}, { katilimlar: disarida })), { id: 5, hal: 'baska-merkez', isler: [] });
    assert.equal(satir(5, { katilimlar: disarida }), undefined);
    // Kapsamdaki istasyonda ama listede olmayan (ör. kapanmış emrin) işi açıksa kişi boşta sayılmaz.
    assert.deepEqual(satir(5, { katilimlar: [katilim(900, 5, { istasyonId: 1 })] }), { id: 5, hal: 'iste', isler: [] });
  });

  test('açık işi olmayan atanmış kişinin hâli', () => {
    assert.equal(satir(5, atanmis(5))?.hal, 'acik-is-yok');
    assert.equal(satir(5, atanmis(5, { izinli: true }))?.hal, 'bugun-yok');
    assert.equal(satir(5, atanmis(5, { tanimli: false, suruyor: false }))?.hal, 'vardiya-yok');
    assert.equal(satir(5, atanmis(5, { suruyor: false })), undefined, 'vardiyası sürmüyor');
    assert.equal(satir(5, atanmis(5, { molada: true })), undefined, 'molada uyarı yok');
    assert.equal(satir(5, atanmis(5, { izinli: true, suruyor: false })), undefined, 'vardiyası olmayan izinli yazılmaz');
    assert.equal(satir(5, atanmis(5, { izinli: true, molada: true }))?.hal, 'bugun-yok');
  });

  test('izinliyken ya da vardiya dışında işi açık olan işte görünür', () => {
    for (const v of [{ izinli: true }, { suruyor: false }, { molada: true }]) assert.equal(satir(5, atanmis(5, v, { katilimlar: [katilim(100, 5)] }))?.hal, 'iste');
  });

  test('atandığı makinede ya da istasyonda iş kişisiz başladıysa "bilinmiyor"; iş kişiliyse açık işi yoktur', () => {
    assert.equal(satir(5, atanmis(5, {}, { katilimlar: [] }))?.hal, 'bilinmiyor');
    assert.equal(satir(5, atanmis(5, {}, { katilimlar: [], atamalar: new Map([[5, { makineler: [], istasyonlar: [1] }]]) }))?.hal, 'bilinmiyor');
    assert.equal(satir(5, atanmis(5, {}, { katilimlar: [], atamalar: new Map([[5, { makineler: [12], istasyonlar: [] }]]) }))?.hal, 'acik-is-yok');
  });
});

describe('terminalden haber yok (5338)', () => {
  const dk = 60_000;
  // Haber verildiği anda yuvarlanır; istasyon 1'de iş açıktır.
  const sessiz = (haberler: readonly [istasyonId: number, once: number][], acik = [1]): number[] =>
    sessizIstasyonlar(new Map(acik.map((id) => [id, 0])), haberler.map(([istasyonId, o]) => ({ istasyonId, sonGorulme: haberAni(SIMDI - o * dk).getTime() })), SIMDI);

  test('saat beş dakikaya aşağı yuvarlanır; yuvarlak saatte 20 dakika sınırdır', () => {
    assert.equal(haberAni(SIMDI + 4 * dk + 59_000).getTime(), SIMDI);
    assert.equal(haberAni(SIMDI).getTime(), SIMDI);
    assert.deepEqual([sessiz([[1, 15]]), sessiz([[1, 16]]), sessiz([[1, 20]])], [[], [1], [1]]);
    // On dakikalık sessizlik hiçbir dakikada yazıya dönmez.
    for (let kayma = 0; kayma < 5; kayma += 1) assert.deepEqual(sessizIstasyonlar(new Map([[1, 0]]), [{ istasyonId: 1, sonGorulme: haberAni(SIMDI + (kayma - 10) * dk).getTime() }], SIMDI + kayma * dk), []);
  });

  test('biri konuşan istasyon, işi olmayan istasyon ve hiç haber vermeyen istasyon yazılmaz', () => {
    assert.deepEqual(sessiz([[1, 60], [1, 5]]), []);
    assert.deepEqual(sessiz([[1, 5], [1, 60]]), []);
    assert.deepEqual(sessiz([[2, 60]]), []);
    assert.deepEqual(sessiz([]), []);
  });

  test('yedi gündür susan eski kimlik hesaba girmez', () => {
    assert.deepEqual([sessiz([[1, 7 * 24 * 60]]), sessiz([[1, 7 * 24 * 60 + 5]])], [[1], []]);
  });
});
