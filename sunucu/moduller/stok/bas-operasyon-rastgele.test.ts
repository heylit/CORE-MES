// 5487 K30: rastgele üretilmiş sabit diziler. Aynı olaylar malzemesi OP 10'da olmayan işe ve malzemesi OP 10'da olan eş işe sırayla uygulanır; parçanın
// stokta başladığı operasyonun ve ürünün hâlleri ile iletiler her olaydan sonra aynıdır. Olayların yazılışı bas-operasyon-ortak.test.ts'tedir.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type BasIsi, basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';

const DIZILER = {
  bir: [
    '10?5 20h1 20?1 20+1 20onay 20+1 10?4 30+1 10+3 30+2 10x3 10ret',
    '20?1 10h1 30+1 10?8 10ret 10+4 10?1 20ret 30-1 30h1 10h1 20h1',
    '10?2 30+1 20+1 10+5 10ret 10+6 20+11 20+1 10?3 10h1 10onay 20-7',
    '10?18 30+1 10h1 10onay 10?1 10ret 20h1 30+1 20+4 30+1 20+9 30-1',
    '10+11 10?7 10h1 10?1 20h1 10ret 20+3 20+12 30+4 20?2 30+6 30-9',
    '10?17 10onay 20?14 20onay 10?2 10ret 20+3 30+7 10?1 20h1 30+10 30+1',
    '30+2 10h1 10h1 30-1 10?3 20h1 20+2 30+1 10ret 30-1 10+11 10+2',
    '10+11 20+11 10?8 30+6 10h1 10x1 20-5 30+1 10onay 10h1 20h1 20+5',
    '10+17 10?3 10x3 10?3 10ret 20+11 30+1 20+2 30+5 20h1 20-4 20+5',
    '10h1 10?15 20+3 10x9 10+6 30+3 10+2 20?5 10?2 20+9 10+1 20ret',
    '10?3 10ret 10+2 10?1 20h1 10ret 20+4 30h1 30+1 20+4 30+5 30-5',
    '10+15 10+2 10?3 10ret 30+3 20+16 20+1 30+1 20?2 20+4 30+3 30h1',
    '10h1 10?10 20+3 10ret 10+5 10+3 30+3 30-1 20+13 20+2 10?1 30+11',
    '10?13 20+9 10ret 20+3 20+1 20+3 10h1 30+10 30h1 30+1 10+3 10?3',
  ],
  iki: [
    '10?7 20h1 20+6 30h1 30?2 30+2 20+1 30+2 40+5 10ret 10+11 40+1',
    '40+3 10+7 20?4 10?1 20onay 30+2 20+1 30h1 10?2 20?5 20x1 10?5',
    '10+18 30?3 40+1 40+1 10h1 40+3 10?1 20h1 40+3 20+3 20?15 10onay',
    '10+1 20?1 30+1 10+3 40h1 20onay 20+1 20h1 20?1 30+1 30?1 40+1',
    '10h1 10+11 10?4 20+15 30?18 30onay 10h1 40+14 40+3 40+1 10+3 20h1',
  ],
};
const SINIRLI_DIZILER = {
  bir: [
    '10?5 20+2 10h1 20+2 30+4 10?11 10ret 20+8 20+6 30h1 30-4 30+11',
    '10+11 20+10 20+1 30+3 30+4 10h1 30h1 30+3 10+3 30+2 10?2 10ret',
    '10+13 10?2 10onay 20+5 30h1 20h1 30h1 20+6 30+8 10h1 30+1 10+2',
    '10+9 10?2 30+2 10ret 30-2 10+3 10+2 20h1 10+2 20+5 30+2 30+3',
    '10?18 20?1 10onay 20onay 10+2 20+15 30+10 30+4 30+1 30+1 20+3 20h1',
    '10+1 20+1 30+1 20+2 20-1 20-1 20+1 30+1 10?5 30-2 10ret 20+4',
    '10h1 10+11 10?5 10+2 10+1 10onay 20+7 30+1 20+4 20h1 30h1 20+4',
  ],
  iki: [
    '30+3 10?5 10onay 10+10 20?1 10?3 10+2 40+2 20+19 40h1 20ret 30?4',
    '10?15 30+2 10?1 20?11 20h1 30+7 10?3 10onay 20ret 40+5 20+10 10?1',
    '10+9 20+3 10?2 30h1 10x1 20h1 10?10 30h1 30h1 10onay 20?16 30+3',
  ],
};
const topla = (l: readonly number[]): number => Math.round(l.reduce((a, b) => a + b, 0) * 1000) / 1000;

describe('5487 malzemesiz operasyonun kararı, rastgele diziler (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const t = basOperasyonOrtami('stok_basop_rastgele');
  // iki: ham madde OP 30'da, önünde iki malzemesiz operasyon var; iki iş de dört adımlıdır.
  const yanYana = async (dizi: string, iki: boolean, bekleyenGorunur = true): Promise<void> => {
    const bas = iki ? 30 : 20, onler = iki ? [10, 20] : [10];
    const uygula = async (is: BasIsi) => {
      const e = await t.ac(is), iz: { olay: string; uyari: string[]; bas: number[]; urun: number[]; malzeme: number }[] = [], kirmizi: number[] = [];
      for (const olay of dizi.split(' ')) {
        const uyari = await t.yurut(e, olay), ham = await t.halde(null), ondeki = await Promise.all(onler.map((op) => t.halde(op)));
        iz.push({ olay, uyari, bas: await t.halde(bas), urun: await t.urunu(e), malzeme: topla([...ham, ...ondeki.flat()]) });
        kirmizi.push(topla([ham, ...ondeki].map((h) => h[2]!)));
        if (is.es === undefined) assert.deepEqual(ondeki.flat().filter((n) => n !== 0), [], `${dizi} | ${olay}: malzemesiz operasyonun stoku olmaz`);
      }
      return { iz, kirmizi };
    };
    const es = await uygula({ es: true, ...(iki ? { adimlar: 4 as const } : {}) }), is = await uygula(iki ? { adimdan: 30 } : {});
    const gorunen = (l: typeof is.iz): unknown => (bekleyenGorunur ? l : l.map(({ uyari: _, ...x }) => ({ ...x, bas: [x.bas[0]! + x.bas[1]!, ...x.bas.slice(2)], urun: [x.urun[0]! + x.urun[1]!, x.urun[2]] })));
    assert.deepEqual(gorunen(is.iz), gorunen(es.iz), dizi);
    assert.deepEqual({ ...is.iz.at(-1)!, uyari: [] }, { ...es.iz.at(-1)!, uyari: [] }, dizi);
    for (const [n, k] of is.kirmizi.entries()) assert.ok(k <= es.kirmizi[n]!, `${dizi} | ${is.iz[n]!.olay}: ham maddede fazla kırmızı`);
  };
  test('bir malzemesiz operasyon', async () => {
    for (const d of DIZILER.bir) await yanYana(d, false);
    await t.defter();
  });
  test('iki malzemesiz operasyon', async () => {
    for (const d of DIZILER.iki) await yanYana(d, true);
    await t.defter();
  });
  // Malzemesiz operasyonun stoğu yoktur: parçası ileri geçtikten sonra girilen bekleyen sayımı, geçmiş parçayı eş işteki gibi (5612) beklere almaz. Kararı işler.
  test('bekleyen, parça ileri geçtikten sonra girilirse karardan sonra eş işle aynıdır', async () => {
    await yanYana('30+3 40+2 30-1 20?3 10h1 30h1 10+8 20+3 40-2 40h1 30h1 20onay', true, false);
    await yanYana('30+3 40+2 20?3 10+8 20ret', true, false);
    await t.defter();
  });
  test('"Stoğa girişi sınırlar" ayarında', async () => {
    await t.ayarla('uretim-emirleri.fazla-sayim-stogu', 'sinirla');
    try {
      for (const d of SINIRLI_DIZILER.bir) await yanYana(d, false);
      for (const d of SINIRLI_DIZILER.iki) await yanYana(d, true);
    } finally { await t.ayarla('uretim-emirleri.fazla-sayim-stogu', null); }
    await t.defter();
  });
});
