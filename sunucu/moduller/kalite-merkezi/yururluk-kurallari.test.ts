import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kontrolPlaniIcerigi, type KontrolPlaniKaynagi } from './kurallar.ts';
import { kontrolPlaniFarki } from './yururluk-kurallari.ts';

const BALON = { no: 1, nominal: 'Ø10', tolerans: null, alt: '9.90', ust: '10.10', alet: null, siklik: null, kritik: false, yontem: null, tur: null, sinif: null, olusturanOperasyonId: null, tepkiPlani: null };
const PROSES = { opNo: 10, operasyonId: 101, kayitliOpNo: 10, karakteristik: 'Soğutma basıncı', spesifikasyon: '60 bar', olcum: 'Gösterge', numune: '1', siklik: 'Vardiya', tepki: 'Durdur', zincirNo: null };
const KURAL = { kimlik: 'k1', ne: 'her', n: 5, kim: ['operator'], balonlar: 'hepsi' };
const OPERASYONLAR = [{ operasyonId: 101, opNo: 10, ad: 'Torna' }, { operasyonId: 102, opNo: 20, ad: 'Freze' }];
const KAYNAK: KontrolPlaniKaynagi = {
  ad: 'ORN- resim', revizyon: 'A', kontrolAsamasi: 'on_seri', balonlar: [BALON], gruplar: [{ ad: 'Çaplar', balonlar: [1], operasyonlar: [{ opNo: 10 }] }], prosesKarakteristikleri: [PROSES],
};
const icerik = (r: Partial<KontrolPlaniKaynagi> = {}, kurallar: object[] = [KURAL], operasyonlar = OPERASYONLAR) =>
  kontrolPlaniIcerigi({ ...KAYNAK, ...r }, kurallar.length === 0 ? [] : [{ opNo: 10, kurallar }], operasyonlar);
const fark = (...y: Parameters<typeof icerik>) => kontrolPlaniFarki(icerik(), icerik(...y)).map((s) => [s.yer, s.alan, s.eski, s.yeni]);

describe('yayınlanan kontrol planı öncekinden neyle ayrılıyor (4952)', () => {
  test('balonun her alanı görünen adıyla yazılır; yeni ve kalkan balon tek satırdır', () => {
    const degisenler: [object, unknown[]][] = [
      [{ nominal: 'Ø11' }, ['Ölçü', 'Ø10', 'Ø11']], [{ tolerans: 'h7' }, ['Tolerans', null, 'h7']], [{ alt: '9.80' }, ['Alt sınır', '9,9', '9,8']], [{ ust: '10.20' }, ['Üst sınır', '10,1', '10,2']],
      [{ alet: 'Mikrometre' }, ['Ölçü aleti', null, 'Mikrometre']], [{ siklik: '5 parçada 1' }, ['Sıklık', null, '5 parçada 1']], [{ kritik: true }, ['Kritik', 'Hayır', 'Evet']],
      [{ yontem: 'cmm' }, ['Ölçüm yöntemi', null, 'CMM']], [{ tur: 'cap' }, ['Tür', null, 'cap']], [{ sinif: 'CC' }, ['Sınıf', null, 'CC']], [{ tepkiPlani: 'Ayır' }, ['Tepki planı', null, 'Ayır']],
      [{ olusturanOperasyonId: 102 }, ['Oluşturan operasyon', null, 'OP 20 Freze']], [{ olusturanOperasyonId: 999 }, ['Oluşturan operasyon', null, 'Rotada yok']],
    ];
    for (const [b, beklenen] of degisenler) assert.deepEqual(fark({ balonlar: [{ ...BALON, ...b }] }), [['Balon 1', ...beklenen]], JSON.stringify(b));
    assert.deepEqual(fark({ balonlar: [{ ...BALON, no: 2 }] }), [['Balon 2', 'Satır', null, 'Eklendi'], ['Balon 1', 'Satır', null, 'Çıkarıldı']]);
    assert.deepEqual(fark(), []);
  });

  test('resim, aşama, grup, proses satırı ve numune kuralı', () => {
    assert.deepEqual(fark({ ad: 'ORN- başka', revizyon: 'B', kontrolAsamasi: 'seri' }),
      [[null, 'Teknik resim', 'ORN- resim', 'ORN- başka'], [null, 'Resim revizyonu', 'A', 'B'], [null, 'Aşama', 'Ön seri', 'Seri']]);
    assert.deepEqual(fark({ gruplar: [{ ad: 'Çaplar', balonlar: [1, 2], operasyonlar: [{ opNo: 10 }, { opNo: 20 }] }] }),
      [['Balon grubu Çaplar', 'Balonlar', '1', '1, 2'], ['Balon grubu Çaplar', 'Kontrol eden operasyonlar', '10', '10, 20']]);
    for (const [p, beklenen] of [
      [{ spesifikasyon: '70 bar' }, ['Spesifikasyon', '60 bar', '70 bar']], [{ olcum: 'Göz' }, ['Ölçüm', 'Gösterge', 'Göz']], [{ numune: '2' }, ['Numune', '1', '2']], [{ zincirNo: 4 }, ['PFMEA zinciri', null, '4']],
    ] as const) assert.deepEqual(fark({ prosesKarakteristikleri: [{ ...PROSES, ...p }] }), [['OP 10: Soğutma basıncı', ...beklenen]]);
    // 4999: rota yeniden dizilince satır operasyonuyla kalır; operasyonu rotadan kalkan satır görünen adıyla yazılır.
    assert.deepEqual(fark({ prosesKarakteristikleri: [{ ...PROSES, kayitliOpNo: 30 }] }), []);
    assert.deepEqual(fark({ prosesKarakteristikleri: [{ ...PROSES, opNo: null }] }), [['OP 10: Soğutma basıncı', 'Operasyon', 'Rotada', 'Rotada yok']]);
    assert.deepEqual(fark({}, [{ ...KURAL, n: 3, kim: ['operator', 'kalite'], balonlar: [1, 4] }]),
      [['OP 10 numune planı: Her N parça', 'Numune kuralı', 'Her 5 parça; Operatör; bütün balonlar', 'Her 3 parça; Operatör ve Kalite; balon 1, 4']]);
    assert.deepEqual(fark({}, [{ kimlik: 'k1', ne: 'ilk', kim: ['kalite'], balonlar: 'kritik', kapi: true }])[0]?.[3], 'İlk parça; Kalite; kritik balonlar; kalite kararı beklenir');
    assert.deepEqual(fark({}, []), [['OP 10 numune planı: Her N parça', 'Satır', null, 'Çıkarıldı']]);
  });

  test('rotadaki operasyonun adı ve numarası operasyon listesinde görünür', () => {
    assert.deepEqual(fark({}, [KURAL], [OPERASYONLAR[0]!, { operasyonId: 102, opNo: 30, ad: 'Taşlama' }]), [[null, 'Operasyonlar', 'OP 10 Torna, OP 20 Freze', 'OP 10 Torna, OP 30 Taşlama']]);
  });
});
