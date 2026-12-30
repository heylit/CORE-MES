import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { adimGecisi, type AdimGecisi, karariBeklenenler, kararBekleyenAdimlariKilitle } from '../uretim-emirleri/disari.ts';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5386: sayım hesabının veritabanından kurulması: hangi emirler tek hesapta yürür, satırlar nereye kadar okunur.
describe('5386 işin ve kollarının tek hesabı (gerçek PostgreSQL)', () => {
  const { birlikte, emriTut, isEmriNo, katil, kolu, o, op10Bitmis, tx, yanYana, yurut } = kolKarariOrtami('stok_gecen_kol_hesap');
  const oku = (e: Emir, g = {}): Promise<AdimGecisi | null> => tx((db) => adimGecisi(db, e.id, g));
  const bekleyen = (g: AdimGecisi | null, adim: number): number => (g?.yerler() ?? []).reduce((t, y) => (y.adim === adim && y.hal === 'bekleyen' ? t + y.adet : t), 0);

  test('sayanın hesabı kendi son satırında biter: sonra yazan kolun bekleyeni okunmaz', async () => {
    const e = await op10Bitmis(), kol = await kolu(e, 8);
    await yanYana(e, 20);
    await yanYana(kol, 20);
    await yurut({ e, k: kol }, 'e20+12 k20?+3');
    assert.equal(await oku(e, { sayimda: true }), null);
    assert.equal(bekleyen(await oku(e), await isEmriNo(e.id, 20)), 3);
    assert.equal(bekleyen(await oku(kol, { sayimda: true }), await isEmriNo(e.id, 20)), 3);
  });
  test('hatalı parçanın kolu ana işin hesabında yürümez, planlamanın böldüğü yürür; katılmışsa kararı ikisinde de ana işi bekletir', async () => {
    const e = await op10Bitmis(), kol = await kolu(e, 8), bekletilen = async () => [...await tx((db) => karariBeklenenler(db, [e.id]))];
    await yurut({ k: kol }, 'k20bas k20+5 k20?+3');
    await katil(kol, 20);
    assert.deepEqual([(await oku(e))!.emirler(), await bekletilen()], [[e.id, kol.id], [e.id]]);
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_hatali_kaydi (is_emri_id, uretim_emri_id, hedef_emir_id, adet, kalite_is_emri_id, kisi_id, hurda_nedeni_id)
                           SELECT $1, $2, $3, 8, $4, (SELECT min(id) FROM kisi), (SELECT min(id) FROM hurda_nedeni)`, [await isEmriNo(e.id, 20), e.id, kol.id, await isEmriNo(kol.id, 20)]);
    assert.deepEqual([await oku(e), (await oku(kol))!.emirler(), await bekletilen()], [null, [kol.id], [e.id]]);
  });
  test('kola ayrılan parça hesapta kolun elindedir: kolun saydığı, işin bekleyeninden alınmaz', async () => {
    const e = await op10Bitmis({ bekleyen: 8 }), kol = await kolu(e, 8);
    await yanYana(kol, 20);
    await yurut({ k: kol }, 'k20+8');
    const g = await oku(e);
    assert.deepEqual([bekleyen(g, await isEmriNo(e.id, 10)), bekleyen(g, await isEmriNo(e.id, 20))], [8, 0]);
  });
  test('kilit beklenirken açılan kol da kilitlenir', async () => {
    const e = await op10Bitmis();
    await kolu(e, 4);
    let kilitsiz: unknown[] = ['okunmadı'];
    await birlikte(emriTut(e), () => kolu(e, 5), () => tx(async (db) => {
      await kararBekleyenAdimlariKilitle(db, e.id);
      kilitsiz = await o().sahip.sorgu('SELECT id FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1 FOR UPDATE SKIP LOCKED', [e.id]);
    }));
    assert.deepEqual([(await o().vt.sorgu('SELECT id FROM uretim_emri WHERE ust_emir_id = $1', [e.id])).length, kilitsiz], [2, []]);
  });
});
