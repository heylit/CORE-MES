import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer, hataliKaydiKilitle, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

const duz = (ham = '5', ...oplar: number[]): DalAdimi[] => [{ op: 10, ham }, ...oplar.map((op) => ({ op }))];

// 5198: parça üretilmeden ayrılan partinin payı ana işten sonradan geçer. Pay, partinin içinden ayrılacak partininkini de taşır; kalite kararında
// hatalının ayrıldığı partinin adımından aranır.
describe('5198 partinin payı önceki adımdan tam gelir (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_parti_payi');
  const DALLI: DalAdimi[] = [
    { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 15, dal: 'B', oncul: [], ikinci: '2' }, { op: 20, oncul: [10, 15] }, { op: 30, oncul: [20] }, { op: 40, oncul: [30] }, { op: 50, oncul: [40] },
  ];
  const acik = async (e: number): Promise<boolean> => (await t.o().sahip.sorgu("SELECT 1 FROM uretim_emri WHERE id = $1 AND durum IN ('planli', 'basladi')", [e])).length > 0;
  const uyarisiz = (): void => assert.deepEqual(t.uyarilar.splice(0), []);
  const hal = async (x: { ham: number }): Promise<unknown> => [await t.stok(x.ham), await t.o().sahip.sorgu('SELECT uretim_emri_id::int AS e, statu_id::int AS s, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1, 2', [x.ham])];
  // Karantinaya giren kabulün partide bekleyen sayımını açar.
  const onayla = (e: number): Promise<unknown> => t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
  // Adımı açar, sayım yazmaz.
  const ac = async (e: number): Promise<void> => { await t.makineVer(e); await t.yolla((db) => emirBaslat(db, t.kim('operator'), e)); };
  const kararli = async (h: Ayrilan, k: 'kabul' | 'hurda' | 'rework'): Promise<void> => { assert.equal((await t.karar(h, k)).uyari, null); };
  const kolunDurumu = (h: Ayrilan) => t.o().sahip.tek<{ ust: number; adet: number; carpan: number | null }>('SELECT ust_emir_id AS ust, adet, parca_carpani AS carpan FROM uretim_emri WHERE id = $1', [h.kol]);
  // Partide 1 parça ayrılmış adımın kalanı: ilk sayım bekleyen kararı açar.
  const kalaniSay = async (p: number, adet: number): Promise<void> => { await t.sayimYaz(p, 1); await onayla(p); if (adet > 1) await t.sayimYaz(p, adet - 1); await t.bitir(p); };

  for (const [ad, adimlar, ilkler] of [['düz', duz('5', 20, 30, 40, 50), [10]], ['dallı', DALLI, [10, 15]]] as const) for (const hatali of [false, true])
    test(`iç içe parti, ${ad} rota${hatali ? ', partide 1 hatalı kabul' : ''}: 8 ürün, artan ve eksik yok`, async () => {
      const x = await t.kur({ adet: 8, stok: '40', adimlar: [...adimlar] });
      const p = await t.kolAyir(x.id, ilkler.length + 1, 5, 50);
      const ic = await t.kolAyir(p, ad === 'düz' ? 3 : 4, 2, 40);
      for (const op of ilkler) await t.say(x.id, 8, 0, op);
      if (hatali) { await ac(p); await kararli(await t.hatali(p, 1), 'kabul'); await kalaniSay(p, 4); } else await t.say(p, 5);
      await t.kalaniSay(ic, 2);
      await t.say(p, 3);
      while (await acik(p)) await t.say(p, 5);
      for (const n of [3, 3, 3, 8]) await t.say(x.id, n);
      await t.denkMi(x);
    });

  // Hatanın yeri: partinin ortasında ayrılanın kolu partiye, son adımında ayrılanınki ana işe bağlanır.
  for (const kanal of ['ret', 'terminal'] as const) for (const yer of ['ortada', 'sonda'] as const) for (const k of ['kabul', 'hurda', 'rework'] as const) for (const once of [true, false])
    test(`partide 1 hatalı ${k}, hata ${yer}, karar parti sayımından ${once ? 'önce' : 'sonra'}, ${kanal} kanalı`, async (c) => {
      t.kanalSec(kanal);
      c.after(() => { t.kanalSec('ret'); });
      const x = await t.kur({ adet: 8, stok: '40', adimlar: yer === 'ortada' ? duz('5', 20, 30, 40) : duz('5', 20, 30) });
      const p = await t.kolAyir(x.id, 2, 5, yer === 'ortada' ? 40 : 30);
      await t.say(x.id, 8);
      await ac(p);
      const h = await t.hatali(p, 1);
      assert.equal((await kolunDurumu(h))!.ust, yer === 'ortada' ? p : x.id);
      if (once) await kararli(h, k);
      await kalaniSay(p, 4);
      if (!once) await kararli(h, k);
      if (k === 'rework') await t.kalaniSay(h.kol, 1);
      const kalan = k === 'hurda' ? 4 : 5;
      if (yer === 'ortada') await t.say(p, kalan);
      await t.say(x.id, 3);
      if (yer === 'ortada') await t.say(x.id, 3);
      await t.say(x.id, 3 + kalan);
      await t.denkMi(x);
    });

  test('kısmi karar: 3 hatalının 1i kabul, 1i hurda, 1i sonradan kabul', async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40) });
    const p = await t.kolAyir(x.id, 2, 5, 40);
    await t.say(x.id, 8);
    await ac(p);
    const h = await t.hatali(p, 3);
    const kismi = (karar: 'kabul' | 'hurda', beklenenAdet: number) => t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.kayit, { karar, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(beklenenAdet > 1 ? { adet: 1 } : {}) }));
    assert.equal((await kismi('kabul', 3)).uyari, null);
    assert.equal((await kismi('hurda', 2)).uyari, null);
    await kalaniSay(p, 2);
    assert.equal((await kismi('kabul', 1)).uyari, null);
    await t.say(p, 4);
    for (const n of [3, 3, 7]) await t.say(x.id, n);
    await t.denkMi(x);
  });

  for (const kanal of ['ret', 'terminal'] as const) test(`pay sınırı, ${kanal} kanalı: parti payından fazla sayarsa ana işin parçası alınmaz`, async (c) => {
    t.kanalSec(kanal);
    c.after(() => { t.kanalSec('ret'); });
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40, 50) });
    const p = await t.kolAyir(x.id, 2, 5, 50);
    await t.kolAyir(p, 3, 2, 40);
    await t.say(x.id, 8);
    await ac(p);
    await t.sayimYaz(p, 1);
    await onayla(p);
    await t.sayimYaz(p, 4);
    const ayrilan = (): Promise<unknown[]> => t.o().sahip.sorgu('SELECT uretim_emri_id::int AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1', [x.ham]);
    const once = await ayrilan();
    assert.deepEqual(once, [{ e: x.id, m: 15 }, { e: p, m: 25 }]);
    if (kanal === 'ret') await assert.rejects(t.sayimYaz(p, 1));
    else {
      t.uyarilar.splice(0);
      await t.sayimYaz(p, 1);
      assert.equal(t.uyarilar.splice(0).length, 1);
    }
    // Terminalde fazla sayılan parça partinin kendi eksisidir.
    assert.deepEqual(await ayrilan(), kanal === 'ret' ? once : [{ e: x.id, m: 15 }, { e: p, m: 30 }]);
  });

  // 10 adet, iki ayrı parti (4 ve 3), 4'lüğün içinde 2'lik parti. İlk adımda parça az sayılmışken biri ötekinin payını almaz.
  for (const icliOnce of [true, false]) test(`kardeş partiler, parça parti parti geliyor, ${icliOnce ? 'içinde parti olan' : 'öteki'} önce sayar`, async () => {
    const x = await t.kur({ adet: 10, stok: '50', adimlar: duz('5', 20, 30, 40, 50) });
    const a = await t.kolAyir(x.id, 2, 4, 50);
    const b = await t.kolAyir(x.id, 2, 3, 50);
    const ic = await t.kolAyir(a, 3, 2, 40);
    await t.basla(x.id);
    await t.sayimYaz(x.id, 4);
    await t.sayimYaz(x.id, 5);
    await t.bitir(x.id);
    const sayA = async (): Promise<void> => { await t.say(a, 4); };
    const sayB = async (): Promise<void> => { await t.say(b, 3); };
    if (icliOnce) { await sayA(); await sayB(); } else { await sayB(); await sayA(); }
    await t.kalaniSay(ic, 2);
    await t.say(a, 2);
    while (await acik(a)) await t.say(a, 4);
    while (await acik(b)) await t.say(b, 3);
    for (const n of [3, 3, 3, 10]) await t.say(x.id, n);
    await t.denkMi(x);
  });

  test('üç kat iç içe parti: ilk partinin payı içindeki iki kat için de gelir', async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40, 50, 60) });
    const p = await t.kolAyir(x.id, 2, 6, 60);
    const q = await t.kolAyir(p, 3, 4, 50);
    const r = await t.kolAyir(q, 3, 2, 40);
    await t.say(x.id, 8);
    await t.say(p, 6);
    assert.ok(r > q);
    const ayrilan = await t.o().sahip.sorgu('SELECT uretim_emri_id::int AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1', [x.ham]);
    assert.deepEqual([Object.values(await t.stok(x.ham)), ayrilan], [[10, 30], [{ e: x.id, m: 10 }, { e: p, m: 30 }]]);
  });

  for (const elle of ['10', '40'] as const) for (const k of ['kabul', 'hurda'] as const) test(`malzemenin ${elle} kg'ı elle verilmiş işte partide 1 hatalı ${k}`, async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40) });
    await t.verildi(x, elle);
    const p = await t.kolAyir(x.id, 2, 5, 40);
    await t.say(x.id, 8);
    await ac(p);
    await kararli(await t.hatali(p, 1), k);
    await kalaniSay(p, 4);
    const kalan = k === 'kabul' ? 5 : 4;
    await t.say(p, kalan);
    for (const n of [3, 3, 3 + kalan]) await t.say(x.id, n);
    await t.denkMi(x);
  });

  for (const tur of ['saglam', 'hurda'] as const) test(`${tur === 'saglam' ? 'sağlam' : 'hurda'} sayımı geri alınıp yeniden yazılır: pay ikinci kez geçmez`, async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40, 50) });
    const p = await t.kolAyir(x.id, 2, 5, 50);
    const ic = await t.kolAyir(p, 3, 2, 40);
    await t.say(x.id, 8);
    await t.basla(p);
    await t.sayimYaz(p, 2);
    await t.sayimYaz(p, 2, tur);
    const once = await hal(x);
    await t.sayimYaz(p, -2, tur);
    await t.sayimYaz(p, 2, tur);
    assert.deepEqual(await hal(x), once);
    await t.bitir(p);
    void ic;
  });

  test('hatalı kaydı karardan önce iptal edilir: stok ve ayrılanlar eski hâlindedir, parti payını yine tam alır', async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40) });
    const p = await t.kolAyir(x.id, 2, 5, 40);
    await t.say(x.id, 8);
    await t.basla(p);
    const once = await hal(x);
    const h = await t.hatali(p, 1);
    const c = await t.istek('operator', 'POST', `/uretim-emirleri/${p}/hatali-kayitlari/${h.kayit}/iptal`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await hal(x), once);
    await t.sayimYaz(p, 4);
    await t.bitir(p);
    await t.say(p, 5);
    for (const n of [3, 3, 8]) await t.say(x.id, n);
    await t.denkMi(x);
  });

  test('içteki parti iptal edilince pay küçülür: parti yalnız kendi parçasını alır', async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40, 50) });
    const p = await t.kolAyir(x.id, 2, 5, 50);
    const ic = await t.kolAyir(p, 3, 2, 40);
    assert.equal((await t.istek('yonetici', 'POST', `/adimli-emirler/${ic}/iptal`, { surum: await t.surum(ic) })).durum, 200);
    // İptal edilen parti 2 parçasıyla işten çıkar: partide 3, bütünde 6 kalır.
    await t.say(x.id, 6);
    while (await acik(p)) await t.say(p, 3);
    for (const n of [3, 3, 3, 6]) await t.say(x.id, n);
    await t.denkMi(x, 10);
  });

  test('parça üretildikten sonra ayrılan parti payını ayrılırken alır, sayım bir daha almaz', async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40) });
    await t.say(x.id, 8);
    const p = await t.kolAyir(x.id, 2, 5, 40);
    await ac(p);
    await kararli(await t.hatali(p, 1), 'kabul');
    await kalaniSay(p, 4);
    await t.say(p, 5);
    for (const n of [3, 3, 8]) await t.say(x.id, n);
    await t.denkMi(x);
  });

  test('kesirli kilo, hatalı kabul: gram eksiği çıkmaz', async () => {
    const x = await t.kur({ adet: 8, birAdet: '1.6666', stok: '13.333', adimlar: duz('1.6666', 20, 30, 40, 50) });
    const p = await t.kolAyir(x.id, 2, 5, 50);
    const ic = await t.kolAyir(p, 3, 2, 40);
    await t.say(x.id, 8);
    await ac(p);
    await kararli(await t.hatali(p, 1), 'kabul');
    await kalaniSay(p, 4);
    await t.kalaniSay(ic, 2);
    await t.say(p, 3);
    while (await acik(p)) await t.say(p, 5);
    for (const n of [3, 3, 3, 8]) await t.say(x.id, n);
    uyarisiz();
    const eksi = await t.stok(x.ham);
    assert.ok(Object.values(eksi).every((m) => m >= 0 && m <= 0.002), JSON.stringify(eksi));
  });

  // Mamul başına 3 parça: dalın içinden ayrılan parti ve hatalısı parça sayar, pay çarpanla büyümez.
  for (const k of ['kabul', 'hurda'] as const) test(`mamul başına 3 parça, partide hatalı ${k}: pay parça sayısı kadardır`, async () => {
    const x = await t.kur({ adet: 4, stok: '30', adimlar: [
      { op: 10, dal: 'A', oncul: [], ham: '5', carpan: 3 }, { op: 20, dal: 'A', oncul: [10], carpan: 3 }, { op: 30, dal: 'A', oncul: [20], carpan: 3 }, { op: 35, dal: 'B', oncul: [], ikinci: '2' }, { op: 40, oncul: [30, 35] },
    ] });
    const p = await t.kolAyir(x.id, 2, 2, 40);
    await t.say(x.id, 12, 0, 10);
    await ac(p);
    await kararli(await t.hatali(p, 3), k);
    await kalaniSay(p, 3);
    const kalan = k === 'hurda' ? 3 : 6;
    await t.say(p, kalan);
    await t.say(x.id, 6, 0, 20); await t.say(x.id, 6, 0, 30);
    const mamul = k === 'hurda' ? 3 : 4;
    await t.say(x.id, mamul, 0, 35); await t.say(x.id, mamul, 0, 40);
    uyarisiz();
    assert.deepEqual(await t.stok(x.ham), { null: 10 });
    assert.equal(await acik(x.id), false);
  });

  test('ana işin kendi hatalısı: parti yokken karar kimseden pay istemez', async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: duz('5', 20, 30) });
    await t.say(x.id, 4);
    await ac(x.id);
    const h = await t.hatali(x.id, 1);
    await kararli(h, 'kabul');
    await t.sayimYaz(x.id, 3);
    await t.bitir(x.id);
    await t.say(x.id, 4);
    await t.denkMi(x);
  });

  // Bölme ve birleştirme önce ana işi, sonra partiyi kilitler; karar da aynı sırayı izler, ikisi birbirini beklemez.
  // Kurul imzası da son imzada kararı uygular; kilitleri baştan aynı sırayla alır (4877).
  for (const k of ['kabul', 'hurda', 'imza'] as const) test(`${k === 'imza' ? 'kurul imzası' : `karar (${k})`} ana işi değiştiren işlemle aynı anda gelir: ikisi de biter`, { timeout: 60_000 }, async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40) });
    const p = await t.kolAyir(x.id, 2, 5, 40);
    await t.say(x.id, 8);
    await ac(p);
    const h = await t.hatali(p, 1);
    let karar: Promise<unknown> = Promise.resolve();
    await t.tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [x.id]);
      let bitti = false;
      karar = (k === 'imza' ? t.tx((d) => hataliKaydiKilitle(d, h.kayit)) : kararli(h, k)).finally(() => { bitti = true; });
      karar.catch(() => undefined);
      await new Promise((r) => setTimeout(r, 1500));
      assert.equal(bitti, false);
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [p]);
    });
    await karar;
  });
  test('aynı partinin iki hatalı kararı aynı anda gelir: ikisi de biter', { timeout: 60_000 }, async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40) });
    const p = await t.kolAyir(x.id, 2, 5, 40);
    await t.say(x.id, 8);
    await ac(p);
    const [a, b] = [await t.hatali(p, 1), await t.hatali(p, 1)];
    await Promise.all([kararli(a, 'kabul'), kararli(b, 'kabul')]);
    await kalaniSay(p, 3);
    await t.say(p, 5);
    for (const n of [3, 3, 8]) await t.say(x.id, n);
    await t.denkMi(x);
  });
});

describe('5198 partinin payı fasona giderken ve istasyondan alınırken de tam gelir (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_parti_payi_fason');
  const acik = async (e: number): Promise<boolean> => (await t.o().sahip.sorgu("SELECT 1 FROM uretim_emri WHERE id = $1 AND durum IN ('planli', 'basladi')", [e])).length > 0;
  const bitir = async (x: { id: number; ham: number }, p: number, ic: number): Promise<void> => {
    while (await acik(ic)) await t.say(ic, 2);
    await t.say(p, 3);
    while (await acik(p)) await t.say(p, 5);
  };
  for (const parcalar of [[5], [3, 2]] as const) test(`partinin ilk adımı fason, gidiş ${parcalar.join(' + ')}: içindeki partinin parçası da gider`, async () => {
    const x = await t.isKur({ adet: 8, stok: '40', adimlar: duz('5', 20, 30, 40, 50), fasonOp: 20 });
    const p = await t.kolAyir(x.k.id, 2, 5, 50);
    const ic = await t.kolAyir(p, 3, 2, 40);
    await t.say(x.k.id, 8);
    const gonder = async (e: number, adetler: readonly number[]): Promise<void> => {
      const f: FasonIsi = { ...x, isEmriId: await t.adimi(e, 20) };
      for (const n of adetler) assert.equal(await t.gidis(f, n), 0, 'bütün parça taşınır');
      await t.donusYazildi(f, adetler.reduce((a, n) => a + n, 0));
      assert.equal(await t.tamamla(f), 200);
      await t.istasyonaAl(x);
    };
    await gonder(p, parcalar);
    await bitir(x.k, p, ic);
    await gonder(x.k.id, [3]);
    for (const n of [3, 3, 8]) await t.say(x.k.id, n);
    await t.denkMi(x.k);
  });

  test('parti parçayı başka istasyondan teslim alır: içindeki partininkiyle birlikte 5 adetlik', async () => {
    const x = await t.kur({ adet: 8, stok: '40', adimlar: [{ op: 10, ham: '5' }, { op: 20, ayriIstasyon: true }, { op: 30 }, { op: 40 }, { op: 50 }] });
    const p = await t.kolAyir(x.id, 2, 5, 50);
    await t.kolAyir(p, 3, 2, 40);
    const asil = (await t.o().sahip.tek<{ m: number; i: number }>('SELECT makine_id AS m, istasyon_id AS i FROM uretim_emirleri_is_emri WHERE id = $1', [await t.adimi(x.id, 20)]))!;
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE id = $1', [await t.adimi(p, 20), asil.m, asil.i]);
    await t.o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [p, asil.i]);
    await t.say(x.id, 8);
    const c = await t.istek('operator', 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste', {
      istasyonId: asil.i, uretimEmriId: p, opNo: 20, malzemeId: x.ham, kaynakKonumId: x.konum, buEmrin: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const alinan = await t.o().sahip.tek<{ m: number }>('SELECT sum(miktar)::float8 AS m FROM stok_teslim WHERE uretim_emri_id = $1', [p]);
    const ayrilan = await t.o().sahip.sorgu('SELECT uretim_emri_id::int AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY 1', [x.ham]);
    assert.deepEqual([alinan!.m, ayrilan], [25, [{ e: x.id, m: 15 }, { e: p, m: 25 }]]);
    await t.say(p, 5);
  });
});
