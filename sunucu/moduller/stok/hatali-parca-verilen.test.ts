import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { canliPlanIhtiyaclari } from '../plan/disari.ts';
import { emirBaslat, hataliAdimlarinAsilOpNosu, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';
import { kartKalanlari } from './servis/kart-payi.ts';
import { hamBekleyenler, ihtiyacaVerilen } from './servis/verilen.ts';
import * as sorgular from './sorgular.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5199: hatalı ayrılan parçanın malzemesi, ayrıldığı adımın ihtiyacından bir kez düşülür. 9 adet; aynı ham malzeme OP 10'da 5 kg, OP 20'de
// 2 kg. Ölçü üç sayıdır: emre verilen, içindeki kapanan (artık istenmeyen) ve serbest stoktan ayrılacak kg. Veriler uydurmadır.
describe('5199 hatalı parçanın malzemesi (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { kur, ver, basla, bitir, sayimYaz, say, dagit, makineVer, istek, o, tx, kim, yonetici, satirlar } = verilenOrtami(ellePayiOrtami('hatali_parca_verilen'));
  type Olcu = [verilen: number, kapanan: number, bekleyen: number];
  const ortak = async (fire = 0, stok = '80'): Promise<Dizi> => {
    const k = await kur({ ikinciOp: 20, stok });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $1 WHERE malzeme_no = $2', [k.ham, k.ikinci]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni b SET fire_yuzde = $2 FROM uretim_emirleri_is_emri i WHERE i.id = b.is_emri_id AND i.op_no = 10 AND malzeme_no = $1', [k.ham, fire]);
    return k;
  };
  const olc = (k: Dizi, id = k.id): Promise<Olcu> => tx(async (db) => {
    const v = (await ihtiyacaVerilen(db, [id])).find((x) => x.malzemeId === k.ham);
    return [Number(v?.miktar ?? 0), Number(v?.kapanan ?? 0), Number((await hamBekleyenler(db, [id], k.ham)).get(k.ham)?.get(id) ?? 0n) / 1000];
  });
  const hatali = async (id: number, adet = 1): Promise<number> => {
    const c = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.kayitId;
  };
  type Karar = 'hurda' | 'kabul' | 'sartli_kabul' | 'rework';
  const karar = (h: number, ne: Karar, kismi: { adet?: number; beklenenAdet?: number } = {}) =>
    tx((db) => hataliKarariVer(db, kim('yonetici'), h, { karar: ne, not: 'ORN not', ncrKimlik: null, ...kismi }));
  const kolu = async (h: number): Promise<number> => (await o().sahip.tek<{ id: number }>('SELECT hedef_emir_id AS id FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [h]))!.id;
  const bitisiGeriAl = async (id: number, op: number): Promise<void> => {
    const ie = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, op]))!.id;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie}/bitisi-geri-al`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  // OP 10'da 8 sağlam ve hurda kararı verilmiş 1 parça; adım biter.
  const hurdali = async (k: Dizi, elle?: string): Promise<void> => {
    if (elle !== undefined) await ver(k, elle);
    await basla(k.id); await sayimYaz(k.id, 7);
    await karar(await hatali(k.id), 'hurda');
    await bitir(k.id);
  };

  test('OP 10\'da hurda kararı doğrudan sayılan hurdayla aynıdır; fire payı bir kez kapanır', async () => {
    for (const [fire, beklenen] of [[0, [45, 0, 18]], [10, [49.5, 4.5, 18]]] as const) for (const yol of ['doğrudan', 'bitmeden', 'bittikten sonra']) {
      const k = await ortak(fire);
      await basla(k.id); await sayimYaz(k.id, 7);
      if (yol === 'doğrudan') await sayimYaz(k.id, 1, 'hurda');
      else {
        const h = await hatali(k.id);
        if (yol === 'bittikten sonra') await bitir(k.id);
        await karar(h, 'hurda');
      }
      if (yol !== 'bittikten sonra') await bitir(k.id);
      assert.deepEqual(await olc(k), beklenen, `yüzde ${String(fire)}, ${yol}`);
    }
    const elleli = await ortak();
    await hurdali(elleli, '10');
    const dogrudan = await ortak();
    await ver(dogrudan, '10');
    await basla(dogrudan.id); await sayimYaz(dogrudan.id, 7); await sayimYaz(dogrudan.id, 1, 'hurda'); await bitir(dogrudan.id);
    assert.deepEqual(await olc(elleli), await olc(dogrudan), 'elle malzeme verilmiş iş');
  });
  test('kabul, şartlı kabul ve kısmi karar', async () => {
    for (const yol of ['kabul', 'sartli_kabul'] as const) {
      const k = await ortak();
      await basla(k.id); await sayimYaz(k.id, 7);
      await karar(await hatali(k.id), yol);
      await bitir(k.id);
      assert.deepEqual(await olc(k), [45, 0, 18], yol);
    }
    const k = await ortak();
    await basla(k.id); await sayimYaz(k.id, 5);
    const ilk = await karar(await hatali(k.id, 3), 'hurda', { adet: 1, beklenenAdet: 3 });
    const kalan = await karar(ilk.kalan!.kayitId, 'kabul', { adet: 1, beklenenAdet: 2 });
    await bitir(k.id);
    assert.deepEqual(await olc(k), [40, 0, 18], 'kararı bekleyen parça malzemesini çekmemiştir');
    await karar(kalan.kalan!.kayitId, 'hurda', { beklenenAdet: 1 });
    assert.deepEqual(await olc(k), [45, 0, 18]);
  });
  test('rework\'ten dönen ve orada yeniden hatalı çıkan parça', async () => {
    for (const son of ['sağlam', 'hurda', 'kabul'] as const) {
      const k = await ortak(10);
      await basla(k.id); await sayimYaz(k.id, 7);
      const h = await hatali(k.id);
      await karar(h, 'rework');
      await bitir(k.id);
      const kol = await kolu(h);
      await basla(kol); await bitir(kol);
      if (son === 'sağlam') { await basla(kol); await bitir(kol); } else {
        await makineVer(kol);
        await tx((db) => emirBaslat(db, kim('operator'), kol));
        await karar(await hatali(kol), son);
      }
      assert.deepEqual(await olc(k), [49.5, 4.5, 18], son);
      // Kalite ve rework adımı, ikinci hatada da en baştaki adımın parçasını taşır.
      const adimlar = (await o().sahip.sorgu<{ id: number }>(
        `SELECT DISTINCT x::int AS id FROM uretim_emirleri_hatali_kaydi h CROSS JOIN LATERAL unnest(ARRAY[h.kalite_is_emri_id, h.rework_is_emri_id, h.tekrar_is_emri_id]) x
          WHERE h.uretim_emri_id = ANY($1::int[]) AND x IS NOT NULL ORDER BY 1`, [[k.id, kol]])).map((x) => x.id);
      assert.equal(adimlar.length, son === 'sağlam' ? 2 : 3);
      assert.deepEqual((await tx((db) => hataliAdimlarinAsilOpNosu(db, adimlar))).map((x) => x.opNo), adimlar.map(() => 10), son);
    }
  });
  test('OP 20\'de hatalı ayrılan, OP 10\'un kapanan fire payını değiştirmez', async () => {
    // Hurda parça OP 20'nin malzemesini çekmez (doğrudan sayılanda da öyle); payı adım bitince kapanır.
    for (const [fire, yol, ara, son] of [
      [0, 'kabul', [55, 0, 8], [63, 0, 0]], [0, 'hurda', [53, 0, 10], [63, 2, 0]],
      [10, 'kabul', [59.5, 4.5, 8], [67.5, 4.5, 0]], [10, 'hurda', [57.5, 4.5, 10], [67.5, 6.5, 0]],
    ] as const) {
      const k = await ortak(fire);
      await say(k.id, 9);
      await basla(k.id); await sayimYaz(k.id, 3);
      await karar(await hatali(k.id), yol);
      assert.deepEqual(await olc(k), ara, `yüzde ${String(fire)}, ${yol}, sürerken`);
      await sayimYaz(k.id, 4); await bitir(k.id);
      assert.deepEqual(await olc(k), son, `yüzde ${String(fire)}, ${yol}, bitince`);
    }
  });
  test('bitiş geri alınınca kapanan pay yeniden istenir, bitince yine kapanır', async () => {
    const k = await ortak();
    await basla(k.id); await sayimYaz(k.id, 6);
    await karar(await hatali(k.id), 'hurda');
    await bitir(k.id);
    assert.deepEqual(await olc(k), [45, 5, 18], 'bir parça eksik');
    await bitisiGeriAl(k.id, 10);
    assert.deepEqual(await olc(k), [40, 0, 23]);
    await bitir(k.id);
    assert.deepEqual(await olc(k), [45, 5, 18]);
  });
  test('partide hatalı ayrılan, ana işin sayısını değiştirmez', async () => {
    const k = await ortak();
    await say(k.id, 9);
    const [a, b] = await dagit(k.id, [6, 3]) as [number, number];
    await basla(b); await sayimYaz(b, 1);
    await karar(await hatali(b), 'hurda');
    await bitir(b);
    assert.deepEqual([await olc(k), await olc(k, a), await olc(k, b)], [[45, 0, 0], [0, 0, 12], [6, 2, 0]]);
  });
  test('dağıtılmış işte ayrılanı kaldırılan partinin malzemesi tam istenir', async () => {
    const k = await kur({ ikinciOp: 20 });
    await hurdali(k);
    const [, b] = await dagit(k.id, [5, 3]) as [number, number];
    assert.deepEqual(await satirlar(k.ham, [k.id]), { [k.id]: [45, 45, 0, 0] });
    const statuId = (await o().sahip.tek<{ id: number }>('SELECT statu_id AS id FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [b, k.ham]))!.id;
    const c = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: k.ham, statuId, uretimEmriId: b, neden: 'Deneme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await satirlar(k.ham, [k.id]), { [k.id]: [45, 30, 0, 15] });
  });
  test('Reçete ve Rota, MRP, canlı plan ve refakat kartı aynı 18 kg\'yi ister; mal kabul onu ayırır', async () => {
    const k = await ortak(0, '45');
    await tx((db) => sorgular.emirRezerveIstegiYaz(db, k.id, yonetici()));
    await hurdali(k);
    assert.deepEqual(await satirlar(k.ham, [k.id]), { [k.id]: [63, 45, 0, 18] });
    await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id)
      SELECT id, makine_id, now(), now() + interval '1 hour', $2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND makine_id IS NOT NULL`, [k.id, yonetici()]);
    assert.equal((await tx((db) => canliPlanIhtiyaclari(db))).find((x) => x.malzemeNo === k.ham)?.miktar, 18, 'canlı plan');
    const kart = {
      id: 1, uretimEmriId: k.id, sira: 1, malzemeId: k.ham, partiId: 1, lotNo: null, tedarikciPartiNo: null, dokumNo: null, sertifikaNo: null, durum: 'acik' as const, surum: 1, kayitZamani: '',
      verilen: '0', adet: null, ustRefakatPartisiId: null, birlestigiRefakatPartisiId: null, birlesmeZamani: null, lotaBaglanmaZamani: null, uretimLotNo: null, kaliteKarari: null, bolunenler: null,
    };
    assert.equal((await o().vt.okumaTx((db) => kartKalanlari(db, [kart]))).get(1)?.kalan, 18_000n, 'refakat kartı');
    const kabul = async (): Promise<string[]> => {
      const c = await istek<{ rezerveFisi: { satirlar: { uretimEmriId: number; miktar: string }[] } | null }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k.ham, miktar: '20' }] });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return (c.govde.rezerveFisi?.satirlar ?? []).map((x) => x.miktar);
    };
    assert.deepEqual([await kabul(), await kabul()], [['18'], []]);
  });
});
