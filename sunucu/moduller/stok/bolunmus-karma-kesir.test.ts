import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { karmaKesirOrtami } from './bolunmus-karma-kesir-ortak.test.ts';

describe('5753: bölünmüş işin kesirli kilolu parçası hatalı ayrılır', { timeout: 280_000 }, () => {
  const { t, ayir, birimiDene, kalan, kur } = karmaKesirOrtami('stok_bolunmus_karma_kesir');
  for (const birim of ['1.3333', '0.0143']) birimiDene(birim);
  // Dört parçanın payı 5,334; ilk parça sayılmıştır.
  for (const [gram, bekleyen] of [[3, 5331], [4, 0]] as const) test(`kırmızıdan ${String(gram)} gram fire düşülmüş: ${bekleyen > 0 ? 'eksik yuvarlama sınırındadır, kalan ayrılır' : 'eksik gerçektir, pay ayrılmaz ve söylenir'}`, async () => {
    const x = await kur('1.3333', 4);
    const s = (await t.o().sahip.tek<{ p: number; k: number; h: number }>("SELECT parti_id::int AS p, konum_id::int AS k, statu_id::int AS h FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ham]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ham, konumId: s.k, partiId: s.p, statuId: s.h, kaliteDurumu: 'red', miktar: (gram / 1000).toFixed(3), cikisNedeni: 'fire', aciklama: 'ORN', uretimEmriId: x.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.basla(x.id);
    const once = await kalan(x.ham), uyari = await ayir(x.id, 4), son = await kalan(x.ham);
    assert.equal(son['karar_bekliyor'] ?? 0, bekleyen, JSON.stringify(son));
    assert.deepEqual([son['serbest'], (son['red'] ?? 0) + bekleyen], [once['serbest'], once['red']]);
    assert.equal(uyari.includes('stoksuz doğdu'), bekleyen === 0, uyari);
  });
});
