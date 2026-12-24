import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { FIRMADAN_GELMEDI_KODU, FIRMADA_HURDA_KODU, SABIT_KOD_DEGISMEZ, adDenetlenirMi, ayniAdEngeli, cagriyiDuzenle, kodOner, sabitKodEngeli, yeniSira } from './kurallar.ts';

describe('çağrı kuralı', () => {
  test('DN-08 / DN-07: planlıya çevrilen nedenin çağrı ekibi ve gecikmesi silinir', () => {
    assert.deepEqual(
      cagriyiDuzenle({ kategori: 'planli', cagriEkibi: 'bakim', cagriGecikmeDk: 5 }),
      { cagriEkibi: null, cagriGecikmeDk: null },
    );
  });

  test('plansızda ekip ve gecikme birlikte korunur; tek başına verilen reddedilir', () => {
    assert.deepEqual(
      cagriyiDuzenle({ kategori: 'plansiz', cagriEkibi: 'amir', cagriGecikmeDk: 0 }),
      { cagriEkibi: 'amir', cagriGecikmeDk: 0 },
    );
    assert.deepEqual(
      cagriyiDuzenle({ kategori: 'plansiz', cagriEkibi: null, cagriGecikmeDk: null }),
      { cagriEkibi: null, cagriGecikmeDk: null },
    );
    assert.equal('hata' in cagriyiDuzenle({ kategori: 'plansiz', cagriEkibi: 'amir', cagriGecikmeDk: null }), true);
    assert.equal('hata' in cagriyiDuzenle({ kategori: 'plansiz', cagriEkibi: null, cagriGecikmeDk: 5 }), true);
  });
});

describe('kod önerisi (DN-09)', () => {
  test('önek artı en büyük sayının bir fazlası; boşluk doldurulmaz', () => {
    assert.equal(kodOner('D', ['D-01', 'D-02', 'D-07']), 'D-08');
  });

  test('kod yoksa ilk sayı; başka önekli ve biçimsiz kodlar sayılmaz', () => {
    assert.equal(kodOner('H', []), 'H-01');
    assert.equal(kodOner('H', ['D-09', 'H-ABC', 'X']), 'H-01');
  });

  test('iki haneyi aşan sayı da büyür', () => {
    assert.equal(kodOner('D', ['D-99']), 'D-100');
  });

  test('dokuz haneyi aşan var olan kod da sayılır; öneri onunla çakışmaz', () => {
    assert.equal(kodOner('D', ['D-999999999', 'D-1000000000']), 'D-1000000001');
  });
});

describe('sabit hatalı türleri (1207 c)', () => {
  test('fason türlerinin kodu değişmez; aynı kodla güncelleme ve başka nedenin kod değişimi serbest', () => {
    assert.equal(sabitKodEngeli(FIRMADA_HURDA_KODU, 'H-09'), SABIT_KOD_DEGISMEZ);
    assert.equal(sabitKodEngeli(FIRMADAN_GELMEDI_KODU, 'FSN-HURDA'), SABIT_KOD_DEGISMEZ);
    assert.equal(sabitKodEngeli(FIRMADA_HURDA_KODU, FIRMADA_HURDA_KODU), null);
    assert.equal(sabitKodEngeli('H-01', 'H-02'), null);
  });
});

describe('aynı ad (4967)', () => {
  const var_ = [{ id: 1, kod: 'D-01', ad: 'İş bekleme', aktif: true }, { id: 2, kod: 'D-02', ad: 'Mola', aktif: false }];

  test('büyük küçük harf ve boşluk farkı aynı addır; Türkçe harf kuralı geçerlidir', () => {
    assert.match(ayniAdEngeli({ id: null, ad: ' iş  BEKLEME ', aktif: true }, var_) ?? '', /D-01/);
    assert.equal(ayniAdEngeli({ id: null, ad: 'Iş bekleme', aktif: true }, var_), null, 'ı ile i ayrı harftir');
  });

  test('pasif neden, kendisi ve pasif kaydedilen engel değildir', () => {
    assert.equal(ayniAdEngeli({ id: null, ad: 'Mola', aktif: true }, var_), null);
    assert.equal(ayniAdEngeli({ id: 1, ad: 'İş bekleme', aktif: true }, var_), null);
    assert.equal(ayniAdEngeli({ id: 3, ad: 'İş bekleme', aktif: false }, var_), null);
  });

  test('ad yalnız değişince ya da neden aktifleşince denetlenir', () => {
    assert.equal(adDenetlenirMi({ ad: 'Mola', aktif: true }, { ad: 'Mola', aktif: true }), false);
    assert.equal(adDenetlenirMi({ ad: 'Mola', aktif: true }, { ad: 'Yemek', aktif: true }), true);
    assert.equal(adDenetlenirMi({ ad: 'Mola', aktif: false }, { ad: 'Mola', aktif: true }), true);
    assert.equal(adDenetlenirMi({ ad: 'Mola', aktif: true }, { ad: 'Yemek', aktif: false }), false);
  });
});

describe('sıra (4967)', () => {
  const n = [{ id: 1, aktif: true }, { id: 2, aktif: false }, { id: 3, aktif: true }, { id: 4, aktif: true }];
  test('aynı etkinlikteki komşunun yerine geçer; uçta ve olmayan nedende null', () => {
    assert.deepEqual(yeniSira(n, 3, 'yukari'), [3, 1, 2, 4]);
    assert.deepEqual(yeniSira(n, 1, 'asagi'), [2, 3, 1, 4]);
    assert.equal(yeniSira(n, 1, 'yukari'), null);
    assert.equal(yeniSira(n, 4, 'asagi'), null);
    assert.equal(yeniSira(n, 2, 'asagi'), null);
    assert.equal(yeniSira(n, 9, 'asagi'), null);
  });
});
