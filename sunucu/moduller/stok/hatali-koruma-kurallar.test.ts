import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliEngeli, hataliLotEngeli, type HataliEngelBilgisi } from './hatali-koruma-kurallar.ts';

// 5427: ret iletisi hatalıyı, sınırı ve ne yapılacağını söyler. Veriler uydurmadır.
describe('5427 hatalı parça iletileri', () => {
  const ileti = (g: Partial<HataliEngelBilgisi>): string => hataliEngeli({ hatalilar: [{ lotNo: 'ORN-A-H05', adet: 1, karar: null, yer: 'burada' }, { lotNo: 'ORN-A-H06', adet: 1, karar: null, yer: 'burada' }], enCok: '3', eylem: 'gönderilemez', yoldaki: null, cikan: null, ...g });
  const tek = (karar: string | null, yer: 'burada' | 'istasyonsuz' | { istasyon: string }) => [{ lotNo: 'ORN-A-H05', adet: 2, karar, yer }];

  test('kalan varsa en çok kaç, yoksa hiç', () => {
    assert.equal(ileti({}), 'Burada 2 hatalı parça var (ORN-A-H05, ORN-A-H06), kalite kararı bekliyor. En çok 3 gönderilir; hatalı için "Kaliteye teslim et"e basın.');
    assert.equal(ileti({ enCok: null }), 'Burada 2 hatalı parça var (ORN-A-H05, ORN-A-H06), kalite kararı bekliyor. Gönderilemez; hatalı için "Kaliteye teslim et"e basın.');
  });
  test('karar ve parçanın yeri ne yapılacağını değiştirir', () => {
    assert.equal(ileti({ hatalilar: tek('red', 'burada'), eylem: 'taşınamaz' }), 'Burada 2 hatalı parça var (ORN-A-H05), red kararı verildi. En çok 3 taşınır; hatalı için "Kaliteye teslim et"e basın.');
    assert.equal(ileti({ hatalilar: tek(null, { istasyon: 'ORN Freze' }) }), 'Burada 2 hatalı parça var (ORN-A-H05), kalite kararı bekliyor. En çok 3 gönderilir; hatalıyı önce ORN Freze istasyonuna geri gönderin, orada kaliteye teslim edin.');
    assert.equal(ileti({ hatalilar: tek(null, 'istasyonsuz') }), 'Burada 2 hatalı parça var (ORN-A-H05), kalite kararı bekliyor. En çok 3 gönderilir; kararı Kalite Merkezi verir.');
    assert.match(ileti({ hatalilar: [...tek(null, 'burada'), ...tek('red', 'burada')] }), /4 hatalı parça var .*, kalite kararı bekliyor ya da red\./u);
  });
  test('hatalı yoldaki teslimdeyse önce o geri çekilir; sayılmamış ya da elle çıkarılmışsa o söylenir', () => {
    assert.equal(ileti({ yoldaki: 'ORN-TS-1' }), 'Yoldaki teslimde (ORN-TS-1) 2 hatalı parça var (ORN-A-H05, ORN-A-H06), kalite kararı bekliyor. Önce teslimi geri çekin, sonra hatalı için "Kaliteye teslim et"e basın.');
    assert.match(ileti({ cikan: 'sayim' }), / Hatalılar sayımda sayılmadıysa sayımı onlarla birlikte düzeltin\.$/u);
    assert.match(ileti({ cikan: 'cikis' }), / Hatalı stoktan elle çıkarıldıysa önce o çıkışı geri alın\.$/u);
  });
  test('hatalının kendi lotu elle yola çıkmaz; sağlam lot ve kararla dönen lot engellenmez', () => {
    const lot = (lotNo: string, kaliteKarari: string | null, kayitli = true) => hataliLotEngeli({ lotNo, kaliteKarari, kayitli });
    assert.equal(lot('UL-2600001-H', null), 'UL-2600001-H hatalı parçanın lotu, kalite kararı bekliyor; "Kaliteye teslim et"e basın.');
    assert.equal(lot('UL-2600001-H', null, false), 'UL-2600001-H hatalı parçanın lotu, kalite kararı bekliyor; kararı Kalite Merkezi verir.');
    assert.equal(lot('UL-2600001-H', 'red'), 'UL-2600001-H hatalı parçanın lotu, red kararı verildi; "Kaliteye teslim et"e basın.');
    assert.match(lot('UL-2600001-H', 'hurda') ?? '', /^UL-2600001-H: /u);
    assert.deepEqual([lot('UL-2600001-A', null), lot('UL-2600001', null)], [null, null]);
  });
});
