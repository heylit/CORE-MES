import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { depoGonderimOrtami, type Yuk } from './depo-gonderim-ortak.test.ts';
import { uygunsuzlukLotuKilidi } from './sorgular.ts';

// 5495: müşteriye depodan çıkan mal, "Geri al" ile lotun açık uygunsuzluğuna katılarak döner. Veriler uydurmadır.
const BIRAK = 'Olduğu gibi kullan (müşteri onaylı)';
interface Lot { id: number; no: string }
describe('depo çıkışının geri alınması ve uygunsuzluk (gerçek PostgreSQL)', () => {
  const t = depoGonderimOrtami();
  const { o, istek, tamam, gonder, birak } = t;
  let sira = 0;
  const cikar = async (kur: (adet: number) => Promise<Yuk>): Promise<{ y: Yuk; kalemId: number; lot: Lot }> => {
    const y = await kur(5);
    const { kalemId, hareketIdler } = tamam(await gonder({ kalemId: await birak(y.birak, 'firma'), tasima: 'firma', adet: 5 }));
    const lot = await o().sahip.tek<Lot>('SELECT p.id::int AS id, p.lot_no AS no FROM stok_hareketi h JOIN stok_parti p ON p.id = h.parti_id WHERE h.id = $1', [hareketIdler[0]!]);
    return { y, kalemId, lot: lot! };
  };
  const ac = async (lot: Lot) => {
    sira += 1;
    const kimlik = `ncr-dc-${String(sira)}`, govde = { no: `ORN-DC-${String(sira)}`, durum: 'Açık', lot: lot.no, emir: '' };
    return { kimlik, govde, surum: tamam(await istek<{ surum: number }>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null })).surum };
  };
  type Kayit = Awaited<ReturnType<typeof ac>>;
  const sorulan = async (k: Kayit) => (await istek<{ partiler: { partiId: number; redMiktar: string }[] }>('yonetici', 'GET', `/kalite-merkezi/ncr/${k.kimlik}/karantina-partileri`)).govde.partiler;
  const kapat = async (k: Kayit, mrb: string) => {
    const serbestMiktarlar = mrb === BIRAK ? (await sorulan(k)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })) : [];
    tamam(await istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${k.kimlik}/onayla`, { govde: { ...k.govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN not' }, surum: k.surum, serbestMiktarlar }));
  };
  const geriAl = async (kalemId: number) => tamam(await istek<{ kalemId: number; hareketIdler: number[]; uyarilar?: string[] }>('yonetici', 'POST', `/stok/depo-sevk/${String(kalemId)}/geri-al`));
  const hal = async (lot: Lot) => Object.fromEntries((await o().sahip.sorgu<{ q: string; m: number }>(
    'SELECT kalite_durumu AS q, sum(miktar)::float8 AS m FROM stok_bakiye WHERE parti_id = $1 AND miktar <> 0 GROUP BY 1', [lot.id])).map((r) => [r.q, r.m]));

  for (const [ad, yuk] of [['ürün', t.urunYuku], ['sipariş kalemi', t.kalemYuku]] as const) {
    test(`${ad}: açık uygunsuzluk varken dönen mal kırmızı girer, söylenir, yeniden gönderilemez; kapanışta sorulur ve gönderilir`, async () => {
      const { y, kalemId, lot } = await cikar((adet) => yuk(adet));
      assert.deepEqual(await hal(lot), {});
      const k = await ac(lot);
      const c = await geriAl(kalemId);
      assert.equal(c.hareketIdler.length, 1);
      assert.equal(c.uyarilar?.length, 1);
      assert.match(c.uyarilar[0]!, new RegExp(`${k.govde.no}`));
      assert.deepEqual(await hal(lot), { red: 5 });
      assert.equal(await y.giden(), 0);
      const yine = await gonder({ kalemId, tasima: 'firma', adet: 5 });
      assert.equal(yine.durum, 409, JSON.stringify(yine.govde));
      assert.deepEqual(await hal(lot), { red: 5 });
      assert.deepEqual((await sorulan(k)).map((p) => Number(p.redMiktar)), [5]);
      await kapat(k, BIRAK);
      assert.deepEqual(await hal(lot), { serbest: 5 });
      tamam(await gonder({ kalemId, tasima: 'firma', adet: 5 }));
      assert.equal(await y.giden(), 5);
    });
    test(`${ad}: uygunsuzluk yoksa mal serbest döner, uyarı yazılmaz`, async () => {
      const { kalemId, lot } = await cikar((adet) => yuk(adet));
      assert.deepEqual([(await geriAl(kalemId)).uyarilar, await hal(lot)], [undefined, { serbest: 5 }]);
    });
    for (const once of ['geri al', 'uygunsuzluk'] as const) test(`${ad}, aynı anda, önce ${once}: serbest kalmaz`, async () => {
      const { kalemId, lot } = await cikar((adet) => yuk(adet));
      const isler = [() => geriAl(kalemId), () => ac(lot)] as const;
      const baslayan: Promise<unknown>[] = [];
      await o().vt.tx(async (db) => {
        await uygunsuzlukLotuKilidi(db, [lot.id]);
        const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
        for (const [n, is] of (once === 'geri al' ? isler : isler.toReversed()).entries()) {
          const p = is();
          p.catch(() => undefined);
          baslayan.push(p);
          await kilitteBekleyenler(o().sahip, pid, n + 1);
        }
      });
      await Promise.all(baslayan);
      assert.deepEqual(await hal(lot), { red: 5 });
    });
  }

  test('uygunsuzluk Hurda ile kapandıysa dönen mal serbest girer ve bu söylenir', async () => {
    const { kalemId, lot } = await cikar((adet) => t.kalemYuku(adet));
    await kapat(await ac(lot), 'Hurda');
    const c = await geriAl(kalemId);
    assert.deepEqual([c.uyarilar?.length, await hal(lot)], [1, { serbest: 5 }]);
  });
});
