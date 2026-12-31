import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { reworkSartliOrtami } from './rework-sartli-kabul-ortak.test.ts';
import { TAKMA } from './takilan-malzeme-ortak.test.ts';

// 5714: takılan, parçanın kendi malzemesinden ama işlenmemiş hâldedir: yalnız işlenmiş parça şartlı olur.
describe('stok: yeniden işleme adımında şartlı kabul, takılan aynı malzemeden (gerçek PostgreSQL)', { timeout: 200_000 }, () => {
  const t = reworkSartliOrtami('stok_rework_sartli_ayni');
  test('düz (takmalı), OP 200', async () => {
    t.kanalSec('ret');
    const rota: Rota = { ...TAKMA, adimlar: TAKMA.adimlar.map((a) => (a.op === 200 ? { op: 200, ham: '2' } : a)) };
    const x = await t.miktarlaAc(rota, '45');
    await t.lotluVer(x.id, x.ham, '18');
    await t.say(x.id, 100, 9);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const lot = (await t.o().sahip.tek<{ id: number }>('SELECT p.refakat_partisi_id AS id FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.statu_id IS NOT NULL AND b.miktar > 0 ORDER BY b.miktar DESC LIMIT 1', [x.ham]))!.id;
    const c = await t.istekle(x.id, 2, { refakatPartisiId: lot });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.bitir(x.id);
    const h = { kayit: c.govde.kayitId, kol: c.govde.hedefEmir.id, kolAcildi: c.govde.kolAcildi };
    await t.kararVer(h, 'rework');
    await t.kararVer(await t.hataliylaKolsuz(h.kol, 2), 'sartli_kabul');
    const sartli = await t.o().sahip.sorgu("SELECT statu_id IS NULL AS ham, sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'sartli' AND miktar <> 0 GROUP BY 1", [x.ham]);
    assert.deepEqual(sartli, [{ ham: false, m: 10 }]);
    await t.defterTutar(x);
    await t.uruneKadar(x, h);
    await t.urunMu(x, 2, 7);
  });
});
