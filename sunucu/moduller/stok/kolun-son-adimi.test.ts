import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { carpanliHataliOrtami, rota } from './carpanli-hatali-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5225: kolun son adımından ayrılan hatalı parça kardeş kol olur; malzeme payını, ayrıldığı adımdan kolun ayrılanından alır.
const DUZ: DalAdimi[] = [{ op: 100, ham: '5' }, { op: 200 }, { op: 300, ikinci: '2' }, { op: 500 }];
const ONCUL: DalAdimi[] = [{ op: 100, oncul: [], ham: '5' }, { op: 200, oncul: [100] }, { op: 300, oncul: [200], ikinci: '2' }, { op: 500, oncul: [300] }];
const DALLI: DalAdimi[] = [{ op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, { op: 250, dal: 'B', oncul: [], ikinci: '2' }, { op: 300, oncul: [200, 250] }, { op: 500, oncul: [300] }];

describe('5225 kolun son adımında ayrılan hatalı parça (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_kolun_son_adimi');
  const kurulum = async (adimlar: DalAdimi[], h: number, elle?: string) => {
    const x = await t.kur({ adet: 5, stok: '25', adimlar });
    if (elle !== undefined) await t.verildi(x, elle);
    const kol = await t.kolAyir(x.id, 1, 3, 300);
    await t.say(kol, 3, 0, 100);
    await t.basla(kol, 200);
    return { x, kol, a: await t.hatali(kol, h) };
  };
  const sonuna = async (id: number, dalli: boolean, n: number): Promise<void> => {
    await t.say(id, 2, 0, 100);
    await t.say(id, 2, 0, 200);
    if (dalli) await t.say(id, 5, 0, 250);
    await t.say(id, n); await t.say(id, n);
  };
  const bitti = async (id: number): Promise<boolean> =>
    (await t.o().sahip.sorgu<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [id]))[0]!.durum === 'bitti';

  for (const [ad, adimlar] of [['düz', DUZ], ['öncüllü', ONCUL], ['dallı', DALLI]] as const) for (const k of ['kabul', 'hurda', 'rework'] as const) for (const ne of ['kol bitmeden', 'kol bitince'] as const)
    test(`${ad} rota, ${k}, karar ${ne}: iş durmadan biter, malzeme artmaz`, async () => {
      const { x, kol, a } = await kurulum(adimlar, 1);
      const karar = async (): Promise<void> => { await t.karar(a, k); if (k === 'rework') await t.kalaniSay(a.kol, 1); };
      if (ne === 'kol bitmeden') await karar();
      await t.sayimYaz(kol, 1); await t.bitir(kol);
      if (ne === 'kol bitince') await karar();
      await sonuna(x.id, ad === 'dallı', k === 'hurda' ? 4 : 5);
      assert.equal(await bitti(x.id), true);
      assert.deepEqual([await t.stok(x.ham), t.uyarilar], [{}, []]);
    });

  for (const [ad, adimlar] of [['düz', DUZ], ['öncüllü', ONCUL], ['dallı', DALLI]] as const) test(`${ad} rota: iki hatalının biri hurda, kalanı kabul`, async () => {
    const { x, kol, a } = await kurulum(adimlar, 2);
    const ver = (karar: 'hurda' | 'kabul', beklenenAdet: number): Promise<unknown> =>
      t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), a.kayit, { karar, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(beklenenAdet === 2 ? { adet: 1 } : {}) }));
    await ver('hurda', 2); await ver('kabul', 1);
    await t.bitir(kol);
    await sonuna(x.id, ad === 'dallı', 4);
    assert.equal(await bitti(x.id), true);
    assert.deepEqual([await t.stok(x.ham), t.uyarilar], [{}, []]);
  });

  // Pay kola ayrı yuvarlansaydı kolda kalan parçaya bir binde eksik kalır, sayımı dururdu.
  for (const [ad, adimlar] of [['düz', DUZ], ['öncüllü', ONCUL], ['dallı', DALLI]] as const) for (const k of ['kabul', 'hurda', 'rework'] as const)
    test(`${ad} rota, parça başına 0,3333 kg, ${k}: kolda kalan parça durmadan sayılır`, async () => {
      const x = await t.kur({ adet: 5, stok: '3', adimlar: adimlar.map((a) => (a.ham === undefined ? a : { ...a, ham: '0.3333' })) });
      const kol = await t.kolAyir(x.id, 1, 3, 300);
      await t.say(kol, 3, 0, 100);
      await t.basla(kol, 200);
      const a = await t.hatali(kol, 1);
      await t.sayimYaz(kol, 1); await t.bitir(kol);
      await t.karar(a, k);
      if (k === 'rework') await t.kalaniSay(a.kol, 1);
      await sonuna(x.id, ad === 'dallı', k === 'hurda' ? 4 : 5);
      assert.equal(await bitti(x.id), true);
      assert.deepEqual([Object.values(await t.stok(x.ham)), t.uyarilar], [[1.333], []]);
    });

  // Emre sonradan eklenen adım parçanın hâlini değiştirmez (4743): parça önceki adımın hâlindedir, pay yine ayrıldığı adımdan okunur.
  for (const k of ['kabul', 'hurda'] as const) test(`sonradan eklenmiş son adımda ayrılan parça, ${k}`, async () => {
    const x = await t.kur({ adet: 5, stok: '25', adimlar: ONCUL });
    await t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET tur = 'ek', ek_aciklama = 'ORN ek adım' WHERE uretim_emri_id = $1 AND op_no = 200", [x.id]);
    await t.o().sahip.sorgu('DELETE FROM recete_rota_statu WHERE kaynak_adim = (SELECT kaynak_adim FROM recete_rota_statu WHERE id = $1)', [x.statuler[1]]);
    const kol = await t.kolAyir(x.id, 1, 3, 300);
    await t.say(kol, 3, 0, 100);
    await t.basla(kol, 200);
    const a = await t.hatali(kol, 1);
    assert.deepEqual(await t.o().sahip.sorgu('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND miktar <> 0', [x.ham, a.kol]), [{ m: 5 }]);
    await t.sayimYaz(kol, 1); await t.bitir(kol);
    await t.karar(a, k);
    await sonuna(x.id, false, k === 'hurda' ? 4 : 5);
    assert.equal(await bitti(x.id), true);
    assert.deepEqual([await t.stok(x.ham), t.uyarilar], [{}, []]);
  });
  for (const k of ['kabul', 'hurda', 'rework'] as const) test(`malzemenin bir kısmı elle verilmiş, ${k}`, async () => {
    const { x, kol, a } = await kurulum(ONCUL, 1, '10');
    await t.sayimYaz(kol, 1); await t.bitir(kol);
    await t.karar(a, k);
    if (k === 'rework') await t.kalaniSay(a.kol, 1);
    await sonuna(x.id, false, k === 'hurda' ? 4 : 5);
    assert.equal(await bitti(x.id), true);
    assert.deepEqual([await t.stok(x.ham), t.uyarilar], [{}, []]);
  });

  test('yanlış ayrılan parça geri alınınca payı kola döner', async () => {
    const { x, kol, a } = await kurulum(ONCUL, 1);
    const ayrilan = (): Promise<{ e: number; m: number }[]> =>
      t.o().sahip.sorgu<{ e: number; m: number }>('SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY uretim_emri_id', [x.ham]);
    const ayri = await ayrilan();
    assert.deepEqual(ayri.filter((r) => r.e === a.kol).map((r) => r.m), [5]);
    const c = await t.istek('operator', 'POST', `/uretim-emirleri/${kol}/hatali-kayitlari/${a.kayit}/iptal`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await ayrilan()).reduce((n, r) => n + r.m, 0), ayri.reduce((n, r) => n + r.m, 0));
    assert.equal((await ayrilan()).some((r) => r.e === a.kol), false);
    await t.sayimYaz(kol, 2); await t.bitir(kol);
    await sonuna(x.id, false, 5);
    assert.deepEqual([await t.stok(x.ham), t.uyarilar], [{}, []]);
  });
});

// Mamul başına 3 parça: kolun adedi zaten parçadır, pay çarpanla bir daha çarpılmaz. 9 mamul, 45 kg.
describe('5225 mamul başına üç parça işleyen dalda ayrılan kolun payı (gerçek PostgreSQL)', () => {
  const t = carpanliHataliOrtami('stok_kolun_son_adimi_carpan');
  const ayrilan = async (ham: number, emir: number): Promise<number> =>
    (await t.o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [ham, emir]))!.m;

  for (const kanal of ['ret', 'terminal'] as const) for (const [k, mamul, kalan] of [['kabul', 9, {}], ['hurda', 7, 3.334], ['rework', 9, {}]] as const)
    test(`${kanal}: 6 hatalının önce 2'si rework, sonra 4'ü ${k}`, async () => {
      t.kanalSec(kanal); t.uyarilar.splice(0);
      const x = await t.kur({ adimlar: rota(3), stok: '45' });
      await t.say(x.id, 27, 0, 10); await t.basla(x.id, 20); await t.sayimYaz(x.id, 20);
      const a = await t.hatali(x.id, 6);
      const ver = (karar: typeof k, beklenenAdet: number, adet?: number): Promise<unknown> =>
        t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), a.kayit, { karar, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(adet === undefined ? {} : { adet }) }));
      await ver('rework', 6, 2);
      const yeni = (await t.o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_emri', []))!.id;
      assert.deepEqual([await ayrilan(x.ham, a.kol), await ayrilan(x.ham, yeni)], [6.666, 3.334]);
      await ver(k, 4);
      if (k === 'rework') { await t.say(a.kol, 4); await t.say(a.kol, 4); }
      await t.say(yeni, 2); await t.say(yeni, 2); await t.bitir(x.id);
      await t.say(x.id, 9, 0, 40); await t.say(x.id, mamul, 0, 60);
      const stok = await t.stok(x.ham);
      assert.deepEqual(typeof kalan === 'number' ? Object.values(stok) : stok, typeof kalan === 'number' ? [kalan] : kalan);
      assert.deepEqual(t.uyarilar, []);
    });

  for (const k of ['kabul', 'rework'] as const) test(`ayrılan 2 mamullük partinin son adımında 2 hatalı parça, ${k}`, async () => {
    t.kanalSec('ret'); t.uyarilar.splice(0);
    const x = await t.kur({ adimlar: rota(3), stok: '45' });
    const kol = await t.kolAyir(x.id, 1, 2, 60);
    await t.say(kol, 6, 0, 10); await t.basla(kol, 20);
    const a = await t.hatali(kol, 2);
    assert.equal(await ayrilan(x.ham, a.kol), 3.333);
    await t.karar(a, k);
    if (k === 'rework') await t.kalaniSay(a.kol, 2);
    await t.sayimYaz(kol, 3); await t.bitir(kol);
    await t.say(x.id, 21, 0, 10); await t.say(x.id, 21, 0, 20); await t.say(x.id, 9, 0, 40); await t.say(x.id, 9, 0, 60);
    await t.bitti(x);
    assert.deepEqual(t.uyarilar, []);
  });
});
