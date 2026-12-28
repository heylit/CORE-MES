import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliLotOrtami, kaliteOrtami, type Lot } from './hatali-lot-ortak.test.ts';
import { KARARLAR, sayimOrtami } from './hatali-lot-sayim-ortak.test.ts';

// 5395: sonraki sayımın düzelttiği ya da bölünen payın sayımı kararda ikinci kez kullanılmaz. Veriler uydurmadır.
describe('5395 kararı bekleyen parçanın yanlış sayımı sonradan düzeltildi (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const ortam = hataliLotOrtami('stok_hatali_sayim_duz');
  const { defterTutar, hatali, karar, say, stok, tasi } = ortam;
  const kalite = kaliteOrtami(ortam);
  const { al, hataliKur, kaliteye } = kalite;
  const { satirlari, sayGonder, onayla, sayVeOnayla, eksiYok } = sayimOrtami(ortam, kalite);

  for (const k of KARARLAR) {
    test(`yanlış sayım sonradan düzeltildi, sonra ${k}: ilk sayım karşılık sayılmaz; yeniden aynı yanlış yazıldıysa sayılır`, async () => {
      for (const [m, ...saglamlar] of [['0', '10', '9'], ['2', '8', '9'], ['0', '10', '9', '10'], ['2', '8', '9', '8']] as const) for (const kalitede of [false, true]) {
        const [{ x, h }, sade] = [await hataliKur(), await hataliKur()];
        await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, saglamlar[0]], [h.hLot!, m]]);
        for (const s of saglamlar.slice(1)) await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, s]]);
        for (const y of [h, sade.h]) {
          if (kalitede) for (const t of (await kaliteye(y.kayit)).teslimler) await al(t);
          await karar(y.kayit, k);
        }
        assert.equal(await stok(x), await stok(sade.x), `-H ${m}, sağlam ${saglamlar.join(', ')}${kalitede ? ', kaliteye götürüldü' : ''}`);
        await defterTutar(x);
        await eksiYok(x);
      }
    });
  }
  test('iki hatalı da sağlamda sayıldı, sonraki sayım yalnız birini düzeltti: karşılık bir kez kullanılır', async () => {
    const { x, h } = await hataliKur();
    const h2 = await hatali(x.e, 1, h.lot);
    await sayVeOnayla(x, x.ist[0]!.konum, [[h2.lot, '10'], [h.hLot!, '0'], [h2.hLot!, '0']]);
    await sayVeOnayla(x, x.ist[0]!.konum, [[h2.lot, '9']]);
    await karar(h.kayit, 'hurda');
    await karar(h2.kayit, 'hurda');
    const { x: sade, h: s1 } = await hataliKur();
    const s2 = await hatali(sade.e, 1, s1.lot);
    await karar(s1.kayit, 'hurda');
    await karar(s2.kayit, 'hurda');
    assert.equal(await stok(x), await stok(sade));
    await defterTutar(x);
    await eksiYok(x);
  });
  for (const k of KARARLAR) for (const adimda of [false, true]) {
    test(`yanlış sayılan parçalar ilerledi${adimda ? ', adımda sağlam yazıldı' : ''}, yanlış sonraki istasyonda düzeltildi, ${k}`, async () => {
      const [{ x, h }, sade] = [await hataliKur({ statulu: adimda }), await hataliKur({ statulu: adimda })];
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '10'], [h.hLot!, '0']]);
      for (const [y, n] of [[{ x, h }, 10], [sade, 9]] as const) {
        if (adimda) await say(y.x.e, n, y.h.lot.id);
        await tasi(y.x, y.h.lot, n, y.x.ist[0]!, y.x.ist[1]!, (await satirlari(y.x)).find((q) => q.lot === y.h.lot.id && q.konum === y.x.ist[0]!.konum)!.statu);
      }
      await sayVeOnayla(x, x.ist[1]!.konum, [[h.lot, '9']]);
      for (const y of [h, sade.h]) await karar(y.kayit, k);
      assert.equal(await stok(x), await stok(sade.x));
      await defterTutar(x);
      await eksiYok(x);
    });
  }
  test('başka istasyondaki eksik karşılığı geri almış sayılmaz', async () => {
    for (const k of ['hurda', 'kabul'] as const) {
      const kur2 = async () => { const y = await hataliKur(); await tasi(y.x, y.h.lot, 4, y.x.ist[0]!, y.x.ist[1]!, null); return y; };
      const [{ x, h }, sade] = [await kur2(), await kur2()];
      await sayVeOnayla(x, x.ist[0]!.konum, [[h.lot, '6'], [h.hLot!, '0']]);
      for (const y of [x, sade.x]) await sayVeOnayla(y, y.ist[1]!.konum, [[{ id: (await satirlari(y)).find((q) => q.konum === y.ist[1]!.konum)!.lot! } as Lot, '3']]);
      await karar(h.kayit, k); await karar(sade.h.kayit, k);
      assert.equal(await stok(x), await stok(sade.x), k);
    }
  });
  test('kardeş hatalının sayımı ötekinin karşılığını geri almış sayılmaz', async () => {
    const kur2 = async () => { const { x, h } = await hataliKur({ hataliAdet: 2 }); return { x, h, h2: await hatali(x.e, 1, h.lot) }; };
    const [a, sade] = [await kur2(), await kur2()];
    // Sağlam 7: ilk hatalının iki parçası sağlamda sayıldı; sonra sağlamdan bir parça ikinci hatalının yanında sayıldı.
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[a.h2.lot, '9'], [a.h.hLot!, '0']]);
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[a.h2.lot, '8'], [a.h2.hLot!, '2']]);
    for (const y of [a, sade]) { await karar(y.h.kayit, 'hurda'); await karar(y.h2.kayit, 'hurda'); }
    assert.equal(await stok(a.x), await stok(sade.x));
    await defterTutar(a.x);
    await eksiYok(a.x);
  });
  test('bölünen lotun bekleyen farkı sonradan onaylanmaz; düzeltme kısmi kararda ve kaliteye teslimde söylenir', async () => {
    const a = await hataliKur({ hataliAdet: 3 });
    await sayGonder(a.x, a.x.ist[0]!.konum, [[a.h.hLot!, '4']]);
    await karar(a.h.kayit, 'hurda', { adet: 1, beklenenAdet: 3 });
    const once = await stok(a.x);
    const c = await onayla(a.x.ist[0]!.konum);
    assert.deepEqual(c.map((y) => y.durum), [409]);
    assert.equal(await stok(a.x), once);

    const b = await hataliKur({ hataliAdet: 3 });
    await sayVeOnayla(b.x, b.x.ist[0]!.konum, [[b.h.hLot!, '2']]);
    assert.match((await karar(b.h.kayit, 'hurda', { adet: 1, beklenenAdet: 3 })).uyari ?? '', /sayımda 1 adet eksik yazılmıştı; stokta düzeltildi\./);

    const d = await hataliKur();
    await sayVeOnayla(d.x, d.x.ist[0]!.konum, [[d.h.hLot!, '0']]);
    assert.match((await kaliteye(d.h.kayit)).uyari ?? '', /sayımda 1 adet eksik yazılmıştı/);
  });
  test('A3: üç hatalıdan biri eksik sayıldı, 1 hurda ve 2 kabul', async () => {
    const [a, b] = [await hataliKur({ hataliAdet: 3 }), await hataliKur({ hataliAdet: 3 })];
    await sayVeOnayla(a.x, a.x.ist[0]!.konum, [[a.h.hLot!, '2']]);
    for (const { h } of [a, b]) { await karar(h.kayit, 'hurda', { adet: 1, beklenenAdet: 3 }); await karar(h.kayit, 'kabul', { adet: 2, beklenenAdet: 2 }); }
    assert.equal(await stok(a.x), await stok(b.x));
    await defterTutar(a.x);
  });
});
