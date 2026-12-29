import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';
import { donenlerinEksisiniKapat } from './servis/teslim.ts';

// Öncülü yazılmış rotalar: önceki operasyonun 9 parçası (parça başına 5 kg) yolda, sonraki istasyonda 7,5 kg sahipsiz hammadde var.
const ROTALAR = {
  'dallı': { adim: 20, adimlar: [{ op: 10, ham: '5', dal: 'A', oncul: [] }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, oncul: [20] }] },
  'öncüllü': { adim: 20, adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }] },
  'birleşen': { adim: 30, adimlar: [{ op: 10, ham: '5', dal: 'A', oncul: [] }, { op: 20, ikinci: '2', dal: 'B', oncul: [] }, { op: 30, oncul: [10, 20] }] },
};
describe('stok: dallı rotada işin parçası yoldayken hurda hammaddeden düşmez (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const t = kararBekleyenOrtami('stok_hurda_yoldaki_dalli');
  const { o } = t;
  const gecer = async (c: Promise<{ durum: number; govde: unknown }>): Promise<void> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); };
  for (const [ad, { adim, adimlar }] of Object.entries(ROTALAR)) for (const yol of ['doğrudan', 'kalite kararıyla'] as const) test(`${ad} rota, ${yol} hurda`, async () => {
    const k = await t.kur({ adet: 9, stok: '55', adimlar });
    const opu = (n: number) => t.adim(k.id, (a) => a.op === n);
    for (const n of adimlar.map((a) => a.op).filter((n) => n < adim)) {
      const a = await opu(n);
      await t.makineliBaslat(k.id, a.id);
      await t.sayAdim(k.id, a.id, 9);
      await t.bitirAdim(k.id, a.id);
    }
    await t.baskaIstasyona(k.id);
    const hedef = await opu(adim);
    const yer = (await o().sahip.tek<{ y: number }>("SELECT k.id AS y FROM uretim_emirleri_is_emri i JOIN stok_konum k ON k.istasyon_id = i.istasyon_id AND k.tur = 'istasyon' WHERE i.id = $1", [hedef.id]))!.y;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 7.5, now())", [k.ham, yer]);
    // Hedef istasyonda duran: [hammadde, önceki operasyonun parçası].
    const duran = async (): Promise<number[]> => {
      const r = (await o().sahip.tek<{ ham: number; onceki: number }>(
        'SELECT COALESCE(sum(miktar) FILTER (WHERE statu_id IS NULL), 0)::float8 AS ham, COALESCE(sum(miktar) FILTER (WHERE statu_id = $3), 0)::float8 AS onceki FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [k.ham, yer, parca.s]))!;
      return [r.ham, r.onceki];
    };
    const parca = (await o().sahip.tek<{ p: number | null; s: number; m: string }>('SELECT parti_id AS p, statu_id AS s, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0', [k.ham]))!;
    await gecer(t.istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: k.ham, miktar: parca.m, statuId: parca.s, partiId: parca.p, kaynak: { konumId: k.konum }, hedef: { konumId: yer }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, hedef.id));

    if (yol === 'doğrudan') await t.sayAdim(k.id, hedef.id, 2, 'hurda');
    else {
      await gecer(t.istek('operator', 'POST', `/uretim-emirleri/${String(k.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2, isEmriId: hedef.id, sayilmayanNedeni: 'ORN deneme nedeni' }));
      const h = (await o().sahip.tek<{ kayit: number; kol: number }>('SELECT id AS kayit, hedef_emir_id AS kol FROM uretim_emirleri_hatali_kaydi WHERE karar IS NULL AND iptal_zamani IS NULL ORDER BY id DESC LIMIT 1'))!;
      await t.karar({ ...h, kolAcildi: true }, 'hurda');
    }
    assert.deepEqual(await duran(), [7.5, -10]);

    const teslim = (await o().sahip.tek<{ id: number; surum: number }>("SELECT id, surum FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'yolda'", [k.ham]))!;
    await gecer(t.istek('yonetici', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '45' }));
    await o().vt.tx((db) => donenlerinEksisiniKapat(db));
    await t.sayAdim(k.id, hedef.id, 7);
    assert.deepEqual(await duran(), [7.5, 0]);
  });
  test('öncüllü rotada rework sonrası fazla hurda azaltılınca önce hammadde döner', async () => {
    const k = await t.kur({ adet: 9, stok: '45', adimlar: ROTALAR['öncüllü'].adimlar });
    const a10 = await t.adim(k.id, (a) => a.op === 10);
    await t.makineliBaslat(k.id, a10.id);
    await t.sayAdim(k.id, a10.id, 9);
    await t.bitirAdim(k.id, a10.id);
    await t.baskaIstasyona(k.id);
    const a20 = await t.adim(k.id, (a) => a.op === 20);
    const yer = (await o().sahip.tek<{ y: number }>("SELECT k.id AS y FROM uretim_emirleri_is_emri i JOIN stok_konum k ON k.istasyon_id = i.istasyon_id AND k.tur = 'istasyon' WHERE i.id = $1", [a20.id]))!.y;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 7.5, now())", [k.ham, yer]);
    const parca = (await o().sahip.tek<{ p: number | null; s: number; m: string }>('SELECT parti_id AS p, statu_id AS s, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0', [k.ham]))!;
    await gecer(t.istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: k.ham, miktar: parca.m, statuId: parca.s, partiId: parca.p, kaynak: { konumId: k.konum }, hedef: { konumId: yer }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() }));
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, a20.id));
    await gecer(t.istek('operator', 'POST', `/uretim-emirleri/${String(k.id)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 2, isEmriId: a20.id, sayilmayanNedeni: 'ORN deneme nedeni' }));
    const h = { ...(await o().sahip.tek<{ kayit: number; kol: number }>('SELECT id AS kayit, hedef_emir_id AS kol FROM uretim_emirleri_hatali_kaydi WHERE karar IS NULL AND iptal_zamani IS NULL ORDER BY id DESC LIMIT 1'))!, kolAcildi: true };
    await t.karar(h, 'rework');
    const [rework, tekrar] = [await t.rework(h), await t.tekrar(h)];
    await t.makineliBaslat(h.kol, rework.id);
    await t.sayAdim(h.kol, rework.id, 2);
    await t.bitirAdim(h.kol, rework.id);
    await t.makineliBaslat(h.kol, tekrar.id);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE id = $2) WHERE id = $1', [tekrar.id, a20.id]);
    const ham = async () => (await o().sahip.tek<{ m: number }>('SELECT sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL', [k.ham, yer]))!.m;
    await t.sayAdim(h.kol, tekrar.id, 3, 'hurda');
    assert.equal(await ham(), 2.5);
    await t.sayAdim(h.kol, tekrar.id, -1, 'hurda');
    assert.equal(await ham(), 7.5);
  });
});
