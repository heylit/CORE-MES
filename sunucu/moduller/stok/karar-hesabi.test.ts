import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { emirlerinIsEmriIdleri, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { hurdaSayimiYansitUyarili, uretimSayimiYansitUyarili } from './disari.ts';
import { cozumKapsaminda, emirOzeti, emirOzetiniTazele, hesapKapsaminda } from './servis/adim-okumasi.ts';
import { adimBilgileri, adimBilgisi } from './servis/adim-plani.ts';

// 5300: bölünmüş işte hatalıya hurda kararı, eksiği kardeşin fazlasına bakarak bulur. Aynı adımlar hesap boyunca bir kez okunur; yoksa karar üç bin
// sorguyu aşar ve onu bekleyen sayım yoğun saatte sorgu süre sınırına takılırdı.
describe('5300 kararın hesabı adımları bir kez okur (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = hataliElleOrtami('stok_karar_hesabi');
  before(() => t.kanalSec('terminal'));
  // İşlemin nesnesi değişmez, kayıt noktası ve bellek ona bağlıdır: sorgusu yerinde sayılır.
  const sayilan = (db: Db): string[] => {
    const sorgular: string[] = [];
    for (const ad of ['sorgu', 'tek'] as const) {
      const asil = db[ad].bind(db) as (...x: unknown[]) => Promise<unknown>;
      Object.defineProperty(db, ad, { configurable: true, value: (...x: unknown[]) => { sorgular.push(String(x[0])); return asil(...x); } });
    }
    return sorgular;
  };
  const say = async (e: number, n: number, op: number): Promise<void> => { await t.basla(e, op); if (n > 1) await t.sayimYaz(e, n - 1); await t.bitir(e); };

  test('iki parti de fazla saymışken hurda kararı', async (c) => {
    const k = await t.kur({ adimlar: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10] }, { op: 30, oncul: [20], ikinci: '2' }], adet: 5, stok: '35' });
    await t.verildi(k, '10');
    await t.say(k.id, 5, 0, 10);
    const [a, b] = await t.dagit(k.id, [3, 2]) as [number, number];
    await say(a, 3, 20);
    await say(b, 2, 20);
    await t.basla(a, 30);
    await t.basla(b, 30);
    const h = await t.hatali(a, 1);
    for (const e of [b, a, a]) await t.sayimYaz(e, 1);
    const sorgu = await t.tx(async (db) => {
      const sorgular = sayilan(db);
      await hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar: 'hurda', not: 'ORN not', ncrKimlik: null, adet: 1, beklenenAdet: 1 });
      return sorgular.length;
    });
    c.diagnostic(`${String(sorgu)} sorgu`);
    assert.ok(sorgu < 2600, `${String(sorgu)} sorgu`);
  });

  test('hesapta ikinci okuma sorgu açmaz, aynı sonucu ve sırayı verir; hesap bitince yeniden okunur', async () => {
    const k = await t.kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }], adet: 2, stok: '10' });
    await t.tx(async (db) => {
      const idler = (await emirlerinIsEmriIdleri(db, [k.id])).get(k.id)!, ters = [...idler].reverse(), dogru = await adimBilgileri(db, idler);
      const sorgular = sayilan(db);
      const adimOkuyan = (): number => sorgular.filter((x) => x.includes('i.operasyon_tipi_id')).length;
      await hesapKapsaminda(db, async () => {
        assert.deepEqual(await adimBilgisi(db, idler[1]!), dogru.get(idler[1]!));
        assert.deepEqual([...await adimBilgileri(db, ters)], [...dogru], 'biri bellekte, ikisi yeni okunur');
        const n = adimOkuyan();
        assert.ok(n > 0);
        await hesapKapsaminda(db, async () => assert.deepEqual([...await adimBilgileri(db, ters)], [...dogru]));
        assert.deepEqual([(await adimBilgisi(db, idler[2]!))?.sonAdim, adimOkuyan()], [true, n], 'içteki hesap dıştakinin belleğini düşürmez');
      });
      await db.sorgu('UPDATE uretim_emirleri_is_emri SET op_no = 15 WHERE id = $1', [idler[1]]);
      assert.equal((await adimBilgisi(db, idler[1]!))?.opNo, 15);
    });
  });

  // 5309, 5334: hurdanın yeri her sayımda denetlenir; o denetim emri yeniden okutmaz.
  const emirOkuyan = (sorgular: readonly string[]): number => sorgular.filter((x) => /^SELECT e\.id, e\.emir_no .*WHERE e\.id = \$1/su.test(x.trim())).length;
  test('sayımın stoğa yansımasında emri stok bir kez, rota bir kez okur; hurdası olan işte de', async (c) => {
    const k = await t.kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }], adet: 5, stok: '25' });
    await t.verildi(k, '25');
    await t.basla(k.id, 10);
    await t.sayimYaz(k.id, 2);
    await t.sayimYaz(k.id, 1, 'hurda');
    const satir = (await t.tx((db) => db.tek<{ isEmriId: number; istasyonId: number; kisiId: number; hurdaNedeniId: number }>(
      'SELECT is_emri_id AS "isEmriId", istasyon_id AS "istasyonId", kisi_id AS "kisiId", hurda_nedeni_id AS "hurdaNedeniId" FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id DESC LIMIT 1', [k.id])))!;
    for (const yansit of [uretimSayimiYansitUyarili, hurdaSayimiYansitUyarili]) {
      const sorgular = await t.tx(async (db) => {
        const l = sayilan(db);
        await yansit(db, { uretimEmriId: k.id, ...satir, fark: '1' });
        return l;
      });
      c.diagnostic(`${String(sorgular.length)} sorgu`);
      assert.equal(emirOkuyan(sorgular), 2);
    }
  });
  test('sayım, dıştaki kapsamda önceden okunmuş emri değil güncelini kullanır', async () => {
    const k = await t.kur({ adimlar: [{ op: 10, ham: '5' }], adet: 2, stok: '10' });
    await t.tx((db) => cozumKapsaminda(db, async () => {
      assert.equal((await emirOzeti(db, k.id))?.adet, 2);
      await db.sorgu('UPDATE uretim_emri SET adet = 3 WHERE id = $1', [k.id]);
      assert.equal((await emirOzeti(db, k.id))?.adet, 2);
      await emirOzetiniTazele(db, k.id);
      assert.equal((await emirOzeti(db, k.id))?.adet, 3);
    }));
  });
  test('dıştaki kapsamda okunduktan sonra değişen emri sayımın yansıması başta yeniden okur', async () => {
    const k = await t.kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }], adet: 5, stok: '60' });
    await t.verildi(k, '60');
    await t.basla(k.id, 10);
    await t.sayimYaz(k.id, 2);
    await t.sayimYaz(k.id, 1, 'hurda');
    const satir = (await t.tx((db) => db.tek<{ isEmriId: number; istasyonId: number; kisiId: number; hurdaNedeniId: number }>(
      'SELECT is_emri_id AS "isEmriId", istasyon_id AS "istasyonId", kisi_id AS "kisiId", hurda_nedeni_id AS "hurdaNedeniId" FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id DESC LIMIT 1', [k.id])))!;
    for (const yansit of [uretimSayimiYansitUyarili, hurdaSayimiYansitUyarili]) await t.tx((db) => cozumKapsaminda(db, async () => {
      const adet = (await emirOzeti(db, k.id))!.adet;
      await db.sorgu('UPDATE uretim_emri SET adet = adet + 1 WHERE id = $1', [k.id]);
      await yansit(db, { uretimEmriId: k.id, ...satir, fark: '1' });
      assert.equal((await emirOzeti(db, k.id))?.adet, adet + 1);
    }));
  });
});
