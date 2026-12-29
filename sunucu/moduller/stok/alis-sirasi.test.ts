// 5511: sayımın ve hurdanın girdisi, birlikte duran parçalardan önce sağlam olandır; sonra kararı beklenen, en son reddedilen alınır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alisSirasiOrtami, DUZENLER, type Uclu } from './alis-sirasi-ortak.test.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';

// Olaylar (yurut), sonra beklenen OP 10, OP 20 ve ürün; ölçü parçadır. Hiçbir karar ekrana uyarı yazmaz.
interface Sira { ad: string; is?: BasIsi; adimlar: readonly (readonly [string, Uclu, Uclu, Uclu])[] }
const YOK: Uclu = [0, 0, 0];
const SIRALAR: readonly Sira[] = [
  { ad: 'S1: reddedilen ilk parça geride kalır, ürünün hepsi serbesttir', adimlar: [['10?1 10ret 10?1 10onay 10+18 20+19 30+19', [0, 0, 1], YOK, [19, 0, 0]]] },
  { ad: 'S2: ara operasyonun reddedilen parçası da geride kalır', adimlar: [['10+20 20?1 20ret 20+19 30+19', YOK, [0, 0, 1], [19, 0, 0]]] },
  { ad: 'S3, S4: hurda sağlam parçadan düşer; geri alınıp sayılınca sağlam ilerler', adimlar: [
    ['10?4 10ret 10+16 20h2', [14, 0, 4], YOK, YOK],
    ['20y2 20+16', [0, 0, 4], [16, 0, 0], YOK],
  ] },
  { ad: 'S5: bekleyen parça geride kalır, ret onu olduğu yerde bulur', adimlar: [['10?4 10+16 20+10', [6, 4, 0], [10, 0, 0], YOK], ['10ret', [6, 0, 4], [10, 0, 0], YOK]] },
  { ad: 'S5: bekleyen parça geride kalır, onay onu serbest bırakır', adimlar: [['10?4 10+16 20+10 10onay', [10, 0, 0], [10, 0, 0], YOK]] },
  { ad: 'S6: sağlamlar ürün olduktan sonra reddedilen parça ürüne dokunmaz', adimlar: [['10?1 10+19 20+19 30+19 10ret', [0, 0, 1], YOK, [19, 0, 0]]] },
  { ad: 'S7: sağlam yetmezse önce bekleyen, en son reddedilen girer', adimlar: [['10?4 10ret 10?4 10+12 20+14', [0, 2, 4], [12, 2, 0], YOK]] },
  { ad: 'S8: sağlam bitene kadar kırmızı girmez, sonra eksik kadarı girer', adimlar: [
    ['10?4 10ret 10+16 20+10', [6, 0, 4], [10, 0, 0], YOK],
    ['20+6', [0, 0, 4], [16, 0, 0], YOK],
    ['20+1', [0, 0, 3], [16, 0, 1], YOK],
    ['20+1', [0, 0, 2], [16, 0, 2], YOK],
  ] },
  { ad: 'S8, S9: tek sayım da aynıdır; sayım azaltılıp yeniden girilince yalnız sağlam ilerler', adimlar: [
    ['10?4 10ret 10+16 20+18', [0, 0, 2], [16, 0, 2], YOK],
    ['20-18', [16, 0, 4], YOK, YOK],
    ['20+16', [0, 0, 4], [16, 0, 0], YOK],
  ] },
  { ad: 'S10: iki operasyonlu işte ürün de aynıdır', is: { adimlar: 2 }, adimlar: [['10?1 10ret 10?1 10onay 10+18 20+19', [0, 0, 1], YOK, [19, 0, 0]]] },
  { ad: 'S10: iki operasyonlu işte sağlam yetmezse eksik kadarı kırmızı ürün olur', is: { adimlar: 2 }, adimlar: [['10?4 10ret 10+16 20+18', [0, 0, 2], YOK, [16, 0, 2]]] },
  { ad: 'S11: parça başına 0,4 kg; ürün adedi bütündür, küsurat kalmaz', is: { birim: '0.4' }, adimlar: [
    ['10?4 10ret 10+16 20h2', [14, 0, 4], YOK, YOK],
    ['20y2 20+18', [0, 0, 2], [16, 0, 2], YOK],
    ['20-18 20+16 30+16', [0, 0, 4], YOK, [16, 0, 0]],
  ] },
];

describe('5511 sayımın girdisi önce sağlam parçadır (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi');
  for (const duzen of DUZENLER) for (const { ad, is, adimlar } of SIRALAR) test(`${ad} (${duzen.ad})`, async () => {
    const e = await t.isAc(duzen, is), birim = Number(is?.birim ?? 1), parca = (l: readonly number[]): number[] => l.map((m) => Math.round((m / birim) * 1000) / 1000);
    for (const [olaylar, op10, op20, urun] of adimlar) {
      assert.deepEqual(await t.yurut(e, olaylar), [], olaylar);
      assert.deepEqual([parca(await t.op10()), parca(await t.op20()), await t.urun(e)], [op10, op20, urun], olaylar);
    }
  });
  test('S27: defter, parça geçişi ve gece karşılaştırması tutar', () => t.tutarli());
});
