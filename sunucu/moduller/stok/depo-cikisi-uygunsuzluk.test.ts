import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { depoGonderimOrtami } from './depo-gonderim-ortak.test.ts';
import { uygunsuzlukLotuKilidi } from './sorgular.ts';

// 5496: satış siparişi kalemi depodan çıkarken lotuna aynı anda uygunsuzluk yazılır. Veriler uydurmadır.
describe('satış siparişi kaleminin depo çıkışı ve aynı anda yazılan uygunsuzluk (gerçek PostgreSQL)', () => {
  const t = depoGonderimOrtami();
  const { o, istek, tamam, gonder, birak } = t;
  let sira = 0;
  const kur = async () => {
    const y = await t.kalemYuku(5);
    const kalemId = await birak(y.birak, 'firma');
    const lot = await o().sahip.tek<{ id: number; no: string }>(
      `SELECT p.id::int AS id, p.lot_no AS no FROM sevkiyat_bekleyen k JOIN stok_bakiye b ON b.malzeme_id = k.malzeme_no AND b.miktar > 0 JOIN stok_parti p ON p.id = b.parti_id WHERE k.id = $1`, [kalemId]);
    return { y, kalemId, lot: lot! };
  };
  const ac = async (lotNo: string) => {
    sira += 1;
    tamam(await istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/ncr-dcu-${String(sira)}/yaz`, { govde: { no: `ORN-DCU-${String(sira)}`, durum: 'Açık', lot: lotNo, emir: '' }, surum: null }));
  };
  const hal = async (lotId: number) => Object.fromEntries((await o().sahip.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND miktar <> 0 GROUP BY 1', [lotId])).map((r) => [r.q, r.m]));
  // İkisi de lotun kilidini bekler; kilit geliş sırasıyla verilir.
  const sirayla = async (lotId: number, isler: readonly (() => Promise<unknown>)[]): Promise<void> => {
    const baslayan: Promise<unknown>[] = [];
    await o().vt.tx(async (db) => {
      await uygunsuzlukLotuKilidi(db, [lotId]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (const [n, is] of isler.entries()) {
        const p = is();
        p.catch(() => undefined);
        baslayan.push(p);
        await kilitteBekleyenler(o().sahip, pid, n + 1);
      }
    });
    await Promise.all(baslayan);
  };

  test('uygunsuzluk önceyse kırmızı lot gitmez, stok eksiye inmez', async () => {
    const { y, kalemId, lot } = await kur();
    let cikis: Awaited<ReturnType<typeof gonder>> | undefined;
    await sirayla(lot.id, [() => ac(lot.no), async () => { cikis = await gonder({ kalemId, tasima: 'firma', adet: 5 }); }]);
    assert.equal(cikis?.durum, 409, JSON.stringify(cikis?.govde));
    assert.deepEqual([await hal(lot.id), await y.giden()], [{ red: 5 }, 0]);
  });
  test('çıkış önceyse yazılan adet gider, uygunsuzluk lotta kalanı kırmızı yapar', async () => {
    const { y, kalemId, lot } = await kur();
    await sirayla(lot.id, [async () => tamam(await gonder({ kalemId, tasima: 'firma', adet: 3 })), () => ac(lot.no)]);
    assert.deepEqual([await hal(lot.id), await y.giden()], [{ red: 2 }, 3]);
  });
});
