import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ortam, calisanPayItmesi } from './bolunmus-oncul-ortak.test.ts';

// 3793: ardılın payları öncülün geç payının arkasına itilir. Kurulum bolunmus-oncul-ortak içindedir.

describe('plan (gerçek PostgreSQL): akışlı bağda bölünmüş ardıl öncülün geç payının ilk partisini bekler (3793)', () => {
  const { DK, planiKaydet, bolVeUygula, kur, canliyaAl, onizle, taslakYaz, kaydir, parcaYeri } = ortam();
  test('ardılın parçaları öncülün ikinci payının ilk partisinden önceye çekilmişse (ilk paydan sonra olsa da) itilir; sınır pay başınadır, zarfın başı değil', async () => {
    const k = await kur('BOD', { bagimlilik: 'akisli', devirAdedi: 5 });
    await canliyaAl((await bolVeUygula(k.bol10)).surum);
    const bol20 = { [k.k20]: [{ adet: 15, m: String(k.d1) }, { adet: 15, m: String(k.d2) }] };
    const { plan } = await bolVeUygula({ ...k.bol10, ...bol20 });
    // OP10'un 1. payı günlerce önce biter; OP20'nin parçaları 2. payın başından 3 saat önceye, yani 1. paydan çok sonraya çekilir.
    const pay2S = plan.ops[`${k.k10}~2`]!.S;
    const kayma = pay2S - 3 - Math.min(plan.ops[k.k20]!.S, plan.ops[`${k.k20}~2`]!.S);
    assert.ok(pay2S - 3 > plan.ops[k.k10]!.C + 24, 'çekilen parçalar 1. paydan günlerce sonra');
    const surum = await planiKaydet(kaydir(plan, [k.k20, `${k.k20}~2`], kayma), { elleBol: { ...k.bol10, ...bol20 } });
    const oz = await onizle(surum);
    assert.deepEqual(oz.ihlaller, []);
    assert.deepEqual(oz.itilen?.map((x) => [x.opNo, x.parca, x.k]).sort(), [[20, 1, k.k20], [20, 2, k.k20]]);
    const t = await taslakYaz(surum);
    const pay2 = new Date(parcaYeri(t, k.op10, 2)!.baslangic).getTime();
    for (const no of [1, 2]) assert.ok(new Date(parcaYeri(t, k.op20, no)!.baslangic).getTime() > pay2 - DK, `OP20 parça ${String(no)} OP10 2. payı başladıktan sonra başlar`);
  });
});
describe('plan (gerçek PostgreSQL): çalışan bölünmüş işin başlamamış payı öncülün arkasına itilir (3793)', () => {
  const o = ortam();
  test('OP30 bölünmüş ve 1. payı sahada çalışıyor; 2. payı Kokpit\'te OP20 bitmeden önceye çekilmişse yerinde kalan pay oynamaz, 2. pay motorun koyduğu OP20\'nin arkasına itilir', async () => {
    await calisanPayItmesi(o, 'BOE', [15, 15], () => -3);
  });
});
