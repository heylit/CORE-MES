import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

describe('stok: yeniden işleme adımında şartlı kabul edilen parça fasona gider (5714; gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_rework_sartli_fason', { lotlu: true });
  test('firmaya şartlı gider, şartlı döner; ürün 2 şartlı, 7 serbest', async () => {
    const x = await t.isKur({ stok: '45' });
    const ayir = async (e: number): Promise<{ kayitId: number; hedefEmir: { id: number } }> => {
      const h = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2 });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      return h.govde;
    };
    const karar = (kayit: number, k: 'rework' | 'sartli_kabul') => t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar: k, not: 'ORN not', ncrKimlik: null }));
    const hal = async (): Promise<unknown[]> => (await t.stokOzeti(x)).map(([, ...satir]) => satir);
    await t.basla(x.k.id);
    await t.sayimYaz(x.k.id, 6);
    const h = await ayir(x.k.id);
    await t.bitir(x.k.id);
    await karar(h.kayitId, 'rework');
    const kol = h.hedefEmir.id;
    await t.makineVer(kol);
    await t.tx((db) => emirBaslat(db, t.kim('operator'), kol));
    await karar((await ayir(kol)).kayitId, 'sartli_kabul');
    await t.say(kol, 2);
    assert.deepEqual(await hal(), [[10, 'sartli', 10], [10, 'serbest', 35]]);
    await t.gidis(x, 9);
    assert.deepEqual(await hal(), [[10, 'sartli', 10], [10, 'serbest', 35]], 'firmada');
    await t.donusYazildi(x, 9);
    assert.deepEqual(await hal(), [[20, 'sartli', 10], [20, 'serbest', 35]], 'dönüşte');
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 9);
    assert.deepEqual(await t.o().sahip.sorgu(
      'SELECT b.kalite_durumu AS k, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1 GROUP BY 1 ORDER BY 2', [x.k.id]), [{ k: 'sartli', m: 2 }, { k: 'serbest', m: 7 }]);
    await t.denkMi(x.k);
  });
});
