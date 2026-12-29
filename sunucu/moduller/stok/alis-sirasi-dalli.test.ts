// 5511, S35: birleşme operasyonu iki kolun parçasını da önce sağlamdan alır; bir kolda reddedilen parça o kolda kalır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { kismiKararOrtami } from './kismi-karar-dalli-ortak.test.ts';

describe('5511 dallı rotada girdinin sırası (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = kismiKararOrtami('stok_alis_sirasi_dalli');
  const ROTA: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }, { op: 60, oncul: [50] }];
  // Sayım; karar verilirse parçalar ilk parça kararını bekler ve onu alır.
  const say = async (x: Dizi, op: number, adet: number, karar?: 'ret', tur: 'saglam' | 'hurda' = 'saglam'): Promise<void> => {
    const a = (await t.adimlar(x.id)).find((y) => y.op === op)!, operator = t.kim('operator');
    if (a.durum === 'bekliyor') await t.tx((db) => emirBaslat(db, operator, x.id, undefined, undefined, a.id));
    const hurda = tur === 'hurda' ? { hurdaNedeniId: (await t.sorgu<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'EP-H'", []))[0]!.id } : {};
    await t.tx((db) => emirSayim(db, operator, x.id, { tur, adet, ...hurda }, { isEmriId: a.id, ...(karar === undefined ? { ilkParca: 'gerekmez' as const } : { kararBekliyor: true }) }));
    if (karar !== undefined) await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.id, karar, a.id));
  };
  const bitir = async (x: Dizi, op: number): Promise<unknown> => { const { id } = (await t.adimlar(x.id)).find((y) => y.op === op)!; return t.tx((db) => emirBitir(db, t.kim('operator'), x.id, undefined, undefined, id)); };
  // Malzemenin işlenmiş parçası, adet: [serbest, bekleyen, red]. Kolun parçası kendi malzemesiyle, birleşen parça ürünün adıyla durur.
  const islenmis = async (malzemeId: number, birim: number): Promise<number[]> => {
    const s = await t.sorgu<{ q: string; m: number }>('SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL GROUP BY 1', [malzemeId]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => (s.find((x) => x.q === q)?.m ?? 0) / birim);
  };

  for (const ayri of [false, true]) for (const kirmizi of [10, 30] as const) test(`S35: OP ${String(kirmizi)} kolunda 2 ret (birleşme ${ayri ? 'başka' : 'aynı'} istasyonda)`, async () => {
    const x = await t.kur({ adet: 9, adimlar: ROTA }), urunId = (await t.sorgu<{ id: number }>('SELECT malzeme_no::int AS id FROM uretim_emri WHERE id = $1', [x.id]))[0]!.id;
    await t.makineVer(x.id, true);
    for (const op of [10, 30]) {
      if (op === kirmizi) await say(x, op, 2, 'ret');
      await say(x, op, 7);
      await bitir(x, op);
    }
    if (ayri) await t.baskaIstasyona(x.id);
    const gorunen = async (): Promise<number[][]> => [await islenmis(x.ham, 5), await islenmis(x.ikinci, 2), await islenmis(urunId, 1)];
    const red = (op: number, adet: number): number => (op === kirmizi ? adet : 0);
    await say(x, 50, 4);
    await say(x, 50, 1, undefined, 'hurda');
    assert.deepEqual(await gorunen(), [[2, 0, red(10, 2)], [2, 0, red(30, 2)], [4, 0, 0]]);
    await say(x, 50, 2);
    assert.deepEqual(await gorunen(), [[0, 0, red(10, 2)], [0, 0, red(30, 2)], [6, 0, 0]]);
  });
});
