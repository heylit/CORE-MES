import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5505: kararı geç gelen parçanın sıradaki operasyonu fasonsa parti firmaya tek başına, kendi lotuyla gider.
describe('stok: geç kabul edilen parçanın sıradaki operasyonu fason, lot akışı açık (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_gec_karar_fason', { lotlu: true });
  for (const [karar, kalite] of [['kabul', 'serbest'], ['sartli_kabul', 'sartli']] as const) test(`${karar}: parti gider, döner, ürün kararın kalitesiyle girer`, async () => {
    const x = await t.isKur({ stok: '45' });
    await t.basla(x.k.id);
    await t.sayimYaz(x.k.id, 6);
    const h = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${x.k.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2 });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.bitir(x.k.id);
    await t.gidis(x, 7);
    await t.donusYazildi(x, 7);
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 7);

    const c = await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar, not: 'ORN not', ncrKimlik: null }));
    assert.match(c.uyari ?? '', /^Sıradaki adım OP 20 Adım 2 fason; parça istasyonda bekliyor\. · lot \S+ kartı basılsın$/);
    const kol = h.govde.hedefEmir.id, y = { ...x, isEmriId: await t.adimi(kol, 20) };
    const hal = async (): Promise<unknown[]> => (await t.stokOzeti(x)).map(([, ...satir]) => satir);
    assert.deepEqual(await hal(), [[10, kalite, 10]]);
    assert.equal(await t.gidis(y, 2), 0);
    assert.deepEqual(await hal(), [[10, kalite, 10]]);
    await t.donusYazildi(y, 2);
    assert.deepEqual(await hal(), [[20, kalite, 10]]);
    assert.equal(await t.tamamla(y), 200);
    await t.istasyonaAl(y);
    await t.say(kol, 2);
    assert.deepEqual(await t.o().sahip.sorgu(
      'SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1 GROUP BY 1 ORDER BY 2', [x.k.id]),
    kalite === 'serbest' ? [{ k: 'serbest', m: 9 }] : [{ k: 'sartli', m: 2 }, { k: 'serbest', m: 7 }]);
    await t.denkMi(x.k);
  });
});
