import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { planAni } from './planlama-kurallar.ts';
import { ortam } from './bolunmus-oncul-ortak.test.ts';

describe('plan (gerçek PostgreSQL): bölünmüş öncülde Kokpit ve canlıya alma yerleşimi aynı (3793)', () => {
  const { calismaOku, bolVeUygula, kur, canliyaAl, onizle, taslakYaz, ilkPayiBitir, parcaYeri, yeri, farkDk } = ortam();
  test('akışlı bağ: öncülün ilk payı bitmiş, ikinci payı geç; ardılın ardılı elle iki parçaya bölünmüş. Kokpit ile yazım 15 dk içinde aynı, sıra ihlali yok', async () => {
    const k = await kur('BOA', { bagimlilik: 'akisli', devirAdedi: 5 });
    await canliyaAl((await bolVeUygula(k.bol10)).surum);
    await ilkPayiBitir(k);
    const { surum, plan } = await bolVeUygula({ ...k.bol10, [k.k30]: [{ adet: 15, m: String(k.e1) }, { adet: 15, m: String(k.e2) }] });
    const { calisma } = await calismaOku();
    const an = (S: number) => planAni(calisma.D.meta.baslangic, S);
    const ops = plan.ops;
    assert.ok(ops[`${k.k10}~2`]!.S > ops[k.k10]!.C + 24, 'Kokpit\'te 2. pay günlerce sonra');
    const oz = await onizle(surum);
    assert.deepEqual(oz.ihlaller, []);
    assert.equal(oz.itilen, undefined, 'Kokpit sınırı sunucununkiyle aynı: itilen pay yok');
    const t = await taslakYaz(surum);
    const p30 = [parcaYeri(t, k.op30, 1)!, parcaYeri(t, k.op30, 2)!];
    const k30 = [ops[k.k30]!, ops[`${k.k30}~2`]!];
    const kaynaklar = p30.map((p) => String(p.kaynak.id));
    for (const [n, p] of p30.entries()) {
      const o = k30.find((x) => x.m === kaynaklar[n])!;
      assert.ok(farkDk(p.baslangic, an(o.S)) < 15 && farkDk(p.bitis, an(o.C)) < 15, `OP30 parça ${String(p.no)}: ${String(p.baslangic)} / Kokpit ${an(o.S)}`);
    }
    const y20 = yeri(t, k.op20);
    assert.ok(farkDk(y20.baslangic, an(ops[k.k20]!.S)) < 15 && farkDk(y20.bitis, an(ops[k.k20]!.C)) < 15, `OP20: ${String(y20.baslangic)} / Kokpit ${an(ops[k.k20]!.S)}`);
    const pay2 = parcaYeri(t, k.op10, 2)!;
    assert.ok(farkDk(pay2.baslangic, an(ops[`${k.k10}~2`]!.S)) < 15, `OP10 2. pay: ${String(pay2.baslangic)} / Kokpit ${an(ops[`${k.k10}~2`]!.S)}`);
  });

});

describe('plan (gerçek PostgreSQL): ilk canlıya almada sabit paylı öncül (3793)', () => {
  const { calismaOku, bolVeUygula, kur, canliyaAl, onizle, taslakYaz, yeri, farkDk } = ortam();
  test('ilk canlıya almada akışlı ardıl, saati geçmiş sabit paylı öncülün her payının ilk partisini bekler (sunucu motoru Kokpit gibi)', async () => {
    const k = await kur('BOB', { bagimlilik: 'akisli', devirAdedi: 5 });
    const { surum, plan } = await bolVeUygula(k.bol10);
    const { calisma } = await calismaOku();
    const an = (S: number) => planAni(calisma.D.meta.baslangic, S);
    const oz = await onizle(surum);
    assert.deepEqual(oz.ihlaller, []);
    const t = await taslakYaz(surum);
    const y20 = yeri(t, k.op20);
    assert.ok(farkDk(y20.baslangic, an(plan.ops[k.k20]!.S)) < 15, `OP20: ${String(y20.baslangic)} / Kokpit ${an(plan.ops[k.k20]!.S)}`);
    await canliyaAl(surum);
  });

});

describe('plan (gerçek PostgreSQL): elle bölünmüş parça öncülün arkasına itilir (3793)', () => {
  const { DK, planiKaydet, bolVeUygula, kur, canliyaAl, onizle, taslakYaz, parcaYeri, yeri } = ortam();
  test('öncül sunucuda Kokpit\'ten geç bitiyorsa elle bölünmüş parça öncülün arkasına itilir, "itildi" döner ve sıra ihlali kalmaz', async () => {
    const k = await kur('BOC', { bagimlilik: 'bekleyen', devirAdedi: null });
    await canliyaAl((await bolVeUygula(k.bol10)).surum);
    const { plan } = await bolVeUygula({ ...k.bol10, [k.k30]: [{ adet: 15, m: String(k.e1) }, { adet: 15, m: String(k.e2) }] });
    // Kokpit'te OP30'un parçaları OP20'den 3 saat önceye çekilmiş (sunucunun öncül bitişinden önce): çalışma eski ya da elle taşınmış olabilir.
    const ops = { ...plan.ops };
    for (const id of [k.k30, `${k.k30}~2`]) ops[id] = { ...ops[id]!, S: ops[id]!.S - 3, C: ops[id]!.C - 3 };
    const surum = await planiKaydet({ ...plan, ops }, { elleBol: { ...k.bol10, [k.k30]: [{ adet: 15, m: String(k.e1) }, { adet: 15, m: String(k.e2) }] } });
    const oz = await onizle(surum);
    assert.deepEqual(oz.ihlaller, []);
    assert.deepEqual(oz.itilen?.map((x) => [x.opNo, x.parca, x.k]).sort(), [[30, 1, k.k30], [30, 2, k.k30]]);
    for (const x of oz.itilen ?? []) assert.ok(Date.parse(x.yeni) > Date.parse(x.onizleme), 'itilen pay geç yazılır');
    const t = await taslakYaz(surum);
    const bitis20 = new Date(yeri(t, k.op20).bitis).getTime();
    for (const no of [1, 2]) assert.ok(new Date(parcaYeri(t, k.op30, no)!.baslangic).getTime() >= bitis20 - DK, `OP30 parça ${String(no)} OP20 bitince başlar`);
  });
});
