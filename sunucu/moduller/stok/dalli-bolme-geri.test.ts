import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';

// 5019: dallı rotada bölünen işin geri dönüşleri: azaltma, bitişi geri alma, iptal, birleşme, hurda ve aynı anda iki parti. K ve A numaraları kabul
// maddeleridir. 9 parça; parça başına OP 10 parçası 5 kg, OP 20 parçası 2 kg.
const IKI_DAL: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'B', oncul: [], ikinci: '2' }, { op: 30, oncul: [10, 20] }];

describe('5019 dallı rotada bölünen işin geri dönüşleri (gerçek PostgreSQL)', () => {
  const { kanalSec, o, istek, surum, kur, verildi, dagit, uyarilar, sayimYaz, basla, bitir, say, stok, toplam, denkMi } = ellePayiOrtami('stok_dalli_bolme_geri');
  const bitti = async (k: Dizi): Promise<void> => { await denkMi(k); await denkMi(k, 0, k.ikinci); };
  const eldeki = async (k: Dizi): Promise<number[]> => [await toplam(k.ham), await toplam(k.ikinci)];
  const kurVeDagit = async (): Promise<{ k: Dizi; a: number; b: number }> => {
    const k = await kur({ adimlar: IKI_DAL });
    await say(k.id, 9); await say(k.id, 9);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    return { k, a, b };
  };
  const bitisiGeriAl = async (e: number, op: number): Promise<void> => {
    const ie = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]))!.id;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${e}/is-emirleri/${ie}/bitisi-geri-al`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // Düzeltmeden önceki sayım dalların parçasını düşmezdi: parça sayım boyunca görünmez, sonra yerine konur.
  const eskiKodla = async (k: Dizi, is: () => Promise<void>): Promise<void> => {
    const l = [k.ham, k.ikinci];
    const kaldir = async (tablo: string): Promise<string> => (await o().sahip.tek<{ j: string }>(
      `WITH s AS (DELETE FROM ${tablo} WHERE malzeme_id = ANY($1::int[]) RETURNING *) SELECT COALESCE(json_agg(s), '[]')::text AS j FROM s`, [l]))!.j;
    const koy = (tablo: string, j: string) => o().sahip.sorgu(`INSERT INTO ${tablo} OVERRIDING SYSTEM VALUE SELECT * FROM json_populate_recordset(NULL::${tablo}, $1::json)`, [j]);
    const ayrilan = await kaldir('stok_rezerve'), bakiye = await kaldir('stok_bakiye');
    await is();
    assert.deepEqual(await eldeki(k), [0, 0]);
    await koy('stok_bakiye', bakiye); await koy('stok_rezerve', ayrilan);
    uyarilar.splice(0);
  };

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K14: birleşme sayımı azaltılır, bitiş geri alınır, yeniden sayılır; iki dalın parçası da aynı yere döner', async () => {
      const { k, a, b } = await kurVeDagit();
      await basla(a); await sayimYaz(a, 4);
      assert.deepEqual(await eldeki(k), [20, 8]);
      await sayimYaz(a, -2);
      assert.deepEqual(await eldeki(k), [30, 12]);
      await sayimYaz(a, 2); await bitir(a);
      await say(b, 3);
      await bitisiGeriAl(b, 30);
      assert.deepEqual(await eldeki(k), [5, 2]);
      await sayimYaz(b, -1); await sayimYaz(b, 2); await bitir(b);
      await bitti(k);
    });

    test('K15, A1: ikisi düzeltmeden önce, üçü sonra sayılmış birleşme; azaltmada yalnız düşülmüş olan geri verilir', async () => {
      const { k, a } = await kurVeDagit();
      await eskiKodla(k, async () => { await basla(a); await sayimYaz(a, 1); });
      await sayimYaz(a, 3);
      assert.deepEqual(await eldeki(k), [30, 12]);
      await sayimYaz(a, -1);
      assert.deepEqual(await eldeki(k), [35, 14]);
      await sayimYaz(a, -3);
      assert.deepEqual(await eldeki(k), [45, 18], 'dördüncü parça için stok uydurulmaz');
    });

    test('K15, Risk 5: sayılanı düzeltmeden önce yazılmış birleşme; bitiş, bitişi geri alma ve azaltma stoğa dokunmaz', async () => {
      const { k, a } = await kurVeDagit();
      await eskiKodla(k, async () => { await basla(a); await sayimYaz(a, 3); });
      await bitir(a);
      assert.deepEqual(await eldeki(k), [45, 18]);
      await bitisiGeriAl(a, 30);
      assert.deepEqual(await eldeki(k), [45, 18]);
      await sayimYaz(a, -1);
      assert.deepEqual(await eldeki(k), [45, 18]);
      await sayimYaz(a, 1); await bitir(a);
      assert.deepEqual(await eldeki(k), [40, 16], 'yeniden sayılan parçanınki düşer');
    });

    test('K16: birleşmede hurda; iki dalın parçası da düşer, hurda geri alınınca döner', async () => {
      const { k, a, b } = await kurVeDagit();
      await basla(a); await sayimYaz(a, 3); await sayimYaz(a, 1, 'hurda');
      assert.deepEqual(await eldeki(k), [20, 8]);
      await sayimYaz(a, -1, 'hurda');
      assert.deepEqual(await eldeki(k), [25, 10]);
      await sayimYaz(a, 1, 'hurda'); await bitir(a);
      await say(b, 4);
      await bitti(k);
    });

    test('K14: iki dal aynı karttan, üst dalın parçası stokta yok; azaltmada yalnız düşülmüş dalınki döner', async () => {
      const k = await kur({ adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '4' }, { op: 20, dal: 'B', oncul: [], ham: '1' }, { op: 30, oncul: [10, 20] }] });
      await say(k.id, 9); await say(k.id, 9);
      const [a] = await dagit(k.id, [5, 4]) as [number, number];
      const [hal10, hal20] = Object.keys(await stok(k.ham)) as [string, string];
      for (const tablo of ['stok_rezerve', 'stok_bakiye']) await o().sahip.sorgu(`DELETE FROM ${tablo} WHERE malzeme_id = $1 AND statu_id = $2`, [k.ham, Number(hal10)]);
      await basla(a); await sayimYaz(a, 3);
      assert.deepEqual(await stok(k.ham), { [hal20]: 5 });
      await sayimYaz(a, -2);
      assert.deepEqual(await stok(k.ham), { [hal20]: 7 });
      uyarilar.splice(0);
    });

    test('K16: birleşmede hurda, üst dalın parçası stokta yok; sayım geçer, eksi yazılmaz, uyarı miktarı söyler', async () => {
      const { k, a } = await kurVeDagit();
      for (const tablo of ['stok_rezerve', 'stok_bakiye']) await o().sahip.sorgu(`DELETE FROM ${tablo} WHERE malzeme_id = $1`, [k.ham]);
      await basla(a);
      uyarilar.splice(0);
      await sayimYaz(a, 1, 'hurda');
      assert.match(uyarilar.splice(0).join(' '), /OP 10 parçasının 5 kg/);
      assert.deepEqual(await eldeki(k), [0, 14]);
    });

    test('A3: başlamamış parti ana işe ya da kardeşine katılır; dokuz parçanın payı bir kez düşer', async () => {
      for (const hedef of ['ana', 'kardes'] as const) {
        const { k, a, b } = await kurVeDagit();
        const h = hedef === 'ana' ? k.id : a;
        for (const kaynak of hedef === 'ana' ? [a, b] : [b]) {
          const c = await istek('planlama', 'POST', `/adimli-emirler/${h}/birlestir`, { kaynakEmirId: kaynak, surum: await surum(h), kaynakSurum: await surum(kaynak) });
          assert.equal(c.durum, 200, JSON.stringify(c.govde));
        }
        await say(h, 9);
        await bitti(k);
      }
    });

    test('A3: parti biter, öteki iptal olur; kalan dört parçanın payı ana işe ayrılmış kalır', async () => {
      const { k, a, b } = await kurVeDagit();
      await say(a, 5);
      const c = await istek('yonetici', 'POST', `/adimli-emirler/${b}/iptal`, { surum: await surum(b) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual(await eldeki(k), [20, 8]);
      assert.deepEqual(await o().sahip.sorgu('SELECT uretim_emri_id AS e, sum(miktar)::float8 AS m FROM stok_rezerve WHERE malzeme_id = ANY($1::int[]) GROUP BY malzeme_id, 1 ORDER BY malzeme_id', [[k.ham, k.ikinci]]),
        [{ e: k.id, m: 20 }, { e: k.id, m: 8 }]);
    });

    test('Risk 1: iki dal aynı karttan, malzemesi elle verilmiş; OP 10 sayılıp ya da ikisi sayılıp dağıtılır, birleşme durmaz, stok biter', async () => {
      for (const elle of ['41', '30', '19']) for (const sayilan of [1, 2]) {
        const k = await kur({ adimlar: [{ op: 10, dal: 'A', oncul: [], ham: '4' }, { op: 20, dal: 'B', oncul: [], ham: '1', ikinci: '2' }, { op: 30, oncul: [10, 20] }] });
        await verildi(k, elle);
        for (let i = 0; i < sayilan; i += 1) await say(k.id, 9);
        const [a, b] = await dagit(k.id, [7, 2]) as [number, number];
        for (let i = sayilan; i < 3; i += 1) { await say(a, 7); await say(b, 2); }
        await bitti(k);
      }
    });

    test('Risk 1: elle 10 kg verilmiş dallı iş dağıtılır; ret ve eksi olmaz, stok biter', async () => {
      for (const sayilan of [1, 2]) {
        const k = await kur({ adimlar: IKI_DAL });
        await verildi(k, '10');
        for (let i = 0; i < sayilan; i += 1) await say(k.id, 9);
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        for (let i = sayilan; i < 3; i += 1) { await say(a, 5); await say(b, 4); }
        await bitti(k);
      }
    });
  });

  test('K17: iki parti birleşmeyi aynı anda sayar; toplam düşüm 45 ve 18 kg', async () => {
    kanalSec('ret');
    const { k, a, b } = await kurVeDagit();
    await basla(a); await basla(b);
    await Promise.all([sayimYaz(a, 4), sayimYaz(b, 3)]);
    await bitir(a); await bitir(b);
    await bitti(k);
  });
});
