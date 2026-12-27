import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import { KARARLAR, katilanPartiOrtami } from './katilan-parti-ortak.test.ts';

for (const bolum of [0, 1]) describe(`5206 katılan partinin hatalısı, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 600_000 }, () => {
  const kos = bolumunTesti(bolum, 2);
  const { t, ADET, katilan, anaAdimlar, temiz, kararVer } = katilanPartiOrtami(`stok_katilan_hatali_${bolum}`);

  for (const rota of ['dallı', 'öncüllü', 'öncülsüz'] as const) for (const k of KARARLAR) for (const n of [1, 2]) {
    kos(`${rota}: parti katıldıktan sonra ${String(n)} hatalıya ${k}; iş durmadan biter`, async () => {
      t.uyarilar.splice(0);
      const { x, h } = await katilan(rota, 3, [n]);
      await kararVer(h[0]!, k, n);
      await anaAdimlar(x, rota, 3);
      await t.say(x.id, ADET - (k === 'hurda' ? n : 0));
      await temiz(x);
    });
  }
});

describe('5206 katılan partinin hatalısı, ana işin parçası fasondayken (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_katilan_hatali_fason');
  for (const k of ['kabul', 'hurda'] as const) test(`karar ${k}: fasondaki parça yerinde kalır, iş durmadan biter`, async () => {
    const x = await t.isKur({ adet: 6, stok: '30', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }], fasonOp: 30 });
    await t.say(x.k.id, 6);
    const p = await t.kolAyir(x.k.id, 2, 3, 30);
    await t.basla(p);
    await t.sayimYaz(p, 1);
    const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${p}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.bitir(p);
    await t.say(x.k.id, 3);
    assert.equal(await t.gidis(x, 5), 0, 'karar beklemeyen bütün parça gider');
    const giden = await t.firmada(x);
    const sonuc = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar: k, not: 'ORN not', ncrKimlik: null }));
    assert.equal(sonuc.uyari, null);
    assert.deepEqual(await t.firmada(x), giden);
    if (k === 'kabul') assert.equal(await t.gidis(x, 1), 0, 'kabul edilen de gider');
    const biten = k === 'kabul' ? 6 : 5;
    await t.donusYazildi(x, biten);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, biten);
    assert.deepEqual(await t.stok(x.k.ham), {});
    assert.deepEqual(t.uyarilar.splice(0), []);
  });
});
