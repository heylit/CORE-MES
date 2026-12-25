import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5118: rework'e giden parça ara adımda ya da tekrar adımında yeniden hatalı ayrılır; ikinci kez de parçanın geldiği hâlden düşülür, iş durmaz.
describe('5118 ikinci kez hatalı ayrılan parçanın hurdası (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_ikinci_rework');
  const yap = async (g: { yer: 'ara' | 'tekrar'; ayrilan: number; hurda: number; elle?: string; karar?: true }): Promise<{ hurdadan: number; son: number[] }> => {
    const x = await t.kur({ birAdet: '5', stok: '45' });
    const toplam = async (): Promise<number> => Object.values(await t.stok(x.ham)).reduce((a, m) => a + Number(m), 0);
    if (g.elle !== undefined) await t.verildi(x, g.elle);
    await t.say(x.id, 9);
    const [ilk] = await t.hataliylaBitir(x.id, 9 - g.ayrilan, g.ayrilan) as [Ayrilan];
    await t.karar(ilk, 'rework');
    const basla = async (e: number): Promise<void> => { await t.makineVer(e); await t.yolla((db) => emirBaslat(db, t.kim('operator'), e)); };
    const adim = async (e: number, saglam: number, hurda = 0): Promise<void> => {
      await basla(e);
      if (hurda > 0) await t.sayimYaz(e, hurda, 'hurda');
      if (saglam > 0) await t.sayimYaz(e, saglam);
      await t.bitir(e);
    };
    if (g.yer === 'tekrar') await adim(ilk.kol, g.ayrilan);
    await basla(ilk.kol);
    const iki = await t.hatali(ilk.kol, g.ayrilan);
    await t.karar(iki, g.karar ? 'hurda' : 'rework');
    const kalan = g.ayrilan - g.hurda;
    if (!g.karar) await adim(iki.kol, kalan, g.hurda);
    const hurdadan = await toplam();
    const acik = async (e: number): Promise<boolean> => (await t.o().sahip.sorgu("SELECT 1 FROM uretim_emri WHERE id = $1 AND durum IN ('planli', 'basladi')", [e])).length > 0;
    for (const e of new Set([iki.kol, ilk.kol])) while (!g.karar && await acik(e)) await adim(e, kalan);
    await t.say(x.id, 9 - g.hurda);
    assert.deepEqual(t.uyarilar.splice(0), []);
    return { hurdadan, son: Object.values(await t.stok(x.ham)).map(Number) };
  };
  for (const yer of ['ara', 'tekrar'] as const) for (const [ayrilan, hurda, elle, hurdadan] of [
    [1, 1, undefined, 40], [2, 1, undefined, 40], [1, 1, '5', 40], [2, 1, '5', 35], [2, 2, '45', 0],
  ] as const) test(`${yer === 'ara' ? 'ara' : 'tekrar'} adımından ayrılan ${String(ayrilan)} parçadan ${String(hurda)} hurda, elle ${elle ?? '0'} kg`, async () => {
    assert.deepEqual(await yap({ yer, ayrilan, hurda, ...(elle === undefined ? {} : { elle }) }), { hurdadan, son: [] });
  });
  // Malzemenin tamamı elle verilmişken hurda, hatalı adımın payıdır; sonraki adım eksik kalmaz.
  test('tekrar adımından ayrılan parça kalite kararıyla hurda, malzemenin tamamı elle verilmiş', async () => {
    assert.deepEqual(await yap({ yer: 'tekrar', ayrilan: 1, hurda: 1, elle: '45', karar: true }), { hurdadan: 0, son: [] });
  });
  // Partinin adımı kopyadır, hatalı kaydı üst emirdedir (5103); dallı rotada hurdanın yeri yine oradan bulunur.
  for (const [ad, ikinci, elle] of [['rework', false, undefined], ['ikinci rework', true, undefined], ['ikinci rework', true, '20']] as const)
    test(`dallı işte ${ad} partilere dağıtılır, her partide 1 hurda, elle ${elle ?? '0'} kg: hurdanın malzemesi düşer`, async () => {
      const x = await t.kur({ adimlar: [{ op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, { op: 850, dal: 'B', oncul: [], ikinci: '2' }, { op: 900, oncul: [200, 850] }] });
      if (elle !== undefined) await t.verildi(x, elle);
      const toplam = async (): Promise<number> => Object.values(await t.stok(x.ham)).reduce((a, m) => a + Number(m), 0);
      await t.say(x.id, 9);
      await t.karar(await t.hataliylaKolsuz(x.id, 9), 'rework');
      if (ikinci) { await t.say(x.id, 9); await t.karar(await t.hataliylaKolsuz(x.id, 9), 'rework'); }
      const once = await toplam();
      const [bes] = await t.dagit(x.id, [5, 4]) as [number, number];
      await t.say(bes, 4, 1);
      assert.equal(await toplam(), once - 5);
      assert.deepEqual(t.uyarilar.splice(0), []);
    });
  // Ara adımın tekrarı da stok zincirinin dışındadır: oradaki hurda, hatalı adıma gelen hâlden düşer.
  for (const [elle, gecince, hurdadan] of [[undefined, 45, 40], ['5', 40, 35]] as const) test(`dallı rotada ara adımdan ayrılan 2 parça, ara adımın tekrarında 1 hurda, elle ${elle ?? '0'} kg`, async () => {
    const x = await t.kur({ adimlar: [{ op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, { op: 850, dal: 'B', oncul: [], ikinci: '2' }, { op: 900, oncul: [200, 850] }] });
    if (elle !== undefined) await t.verildi(x, elle);
    const toplam = async (): Promise<number> => Object.values(await t.stok(x.ham)).reduce((a, m) => a + Number(m), 0);
    const basla = async (e: number): Promise<void> => { await t.makineVer(e); await t.yolla((db) => emirBaslat(db, t.kim('operator'), e)); };
    await t.say(x.id, 9);
    const [ilk] = await t.hataliylaBitir(x.id, 7, 2) as [Ayrilan];
    await t.karar(ilk, 'rework');
    await basla(ilk.kol);
    const iki = await t.hatali(ilk.kol, 2);
    await t.karar(iki, 'rework');
    await basla(iki.kol); await t.sayimYaz(iki.kol, 2); await t.bitir(iki.kol);
    assert.equal(await toplam(), gecince);
    await basla(iki.kol); await t.sayimYaz(iki.kol, 1, 'hurda');
    assert.equal(await toplam(), hurdadan);
    assert.deepEqual(t.uyarilar.splice(0), []);
  });
});
