import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { acikAdimKalanlari, emirBaslat, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { DalAdimi, Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5164: dalın içinden ayrılan kol (planlamanın kolu ya da hatalı parça) yalnız o dalın parçasını taşır; öteki dalın hedefi değişmez, birleşmede
// az gelen dal belirler, fazla sayım yine uyarır.
const DALLI: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [10, 30] }];
const DERIN: DalAdimi[] = [{ op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, { op: 300, dal: 'B', oncul: [], ikinci: '2' }, { op: 500, oncul: [200, 300] }, { op: 600, oncul: [500] }];

const DAL_UZUN: DalAdimi[] = [{ op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 25, dal: 'A', oncul: [20] }, { op: 30, dal: 'B', oncul: [], ikinci: '2' }, { op: 50, oncul: [25, 30] }];

describe('5164 dalın içinden ayrılan kol (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_dal_ici_kol');
  const sorgu = <T>(sql: string, p: unknown[]): Promise<T[]> => t.o().sahip.sorgu(sql, p) as Promise<T[]>;
  const adet = async (id: number): Promise<number> => (await sorgu<{ adet: number }>('SELECT adet FROM uretim_emri WHERE id = $1', [id]))[0]!.adet;
  const durum = async (id: number): Promise<string> => (await sorgu<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [id]))[0]!.durum;
  const urun = async (id: number): Promise<number> => (await sorgu<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [id]))[0]!.m;
  const ac = async (e: number, op: number): Promise<void> => {
    await t.makineVer(e);
    const [a] = await sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e, op]);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), e, undefined, undefined, a!.id));
  };
  const say = async (e: number, n: number): Promise<void> => {
    await t.sayimYaz(e, 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
    if (n > 1) await t.sayimYaz(e, n - 1);
  };
  // Adımdan h parça hatalı ayrılır, s sağlam sayılır, adım biter.
  const hataliyla = async (e: number, op: number, h: number, s: number): Promise<Ayrilan> => {
    await ac(e, op);
    const a = await t.hatali(e, h);
    if (s > 0) { await say(e, s); await t.bitir(e); }
    return a;
  };
  const son = async (x: Dizi, n: number): Promise<void> => {
    assert.equal(await durum(x.id), 'bitti');
    assert.equal(await urun(x.id), n);
    await t.denkMi(x);
  };

  for (const kanal of ['ret', 'terminal'] as const) for (const once of ['iş', 'kol'] as const) test(`${kanal}: B'den 1 parça planlamanın kolunda, önce ${once}: A tam adet sayılır, uyarı yok`, async () => {
    t.kanalSec(kanal);
    try {
      const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
      const kol = await t.kolAyir(x.id, 2, 1, 50);
      assert.deepEqual([await adet(x.id), await adet(kol)], [2, 1], 'mamul adedi düşmez');
      if (once === 'kol') await t.say(kol, 1);
      await t.say(x.id, 2, 0, 10);
      if (once === 'iş') await t.say(kol, 1);
      await t.say(x.id, 1, 0, 30);
      await t.say(x.id, 2);
      await son(x, 2);
    } finally { t.kanalSec('ret'); }
  });

  const iptalEt = async (kol: number): Promise<void> => {
    const c = await t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/iptal`, { surum: await t.surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const YOLLAR = {
    zincirle: async (kol: number): Promise<number> => (await t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/iptal`, { surum: await t.surum(kol), altlariyla: true, altEmirIdleri: [] })).durum,
    arşivle: async (kol: number): Promise<number> => { await t.makineVer(kol); await t.say(kol, 1); return (await t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol)}/arsive-al`, { surum: await t.surum(kol), onay: true })).durum; },
  };
  for (const [yol, kapat] of Object.entries(YOLLAR)) test(`dalın kolu ${yol} kapanınca da iş adedi düşer`, async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: DAL_UZUN });
    await t.say(x.id, 4, 0, 10);
    const k = await t.kolAyir(x.id, 2, 1, 50);
    assert.equal(await kapat(k), 200);
    assert.equal(await adet(x.id), 3);
    t.uyarilar.length = 0;
  });

  // Kol iki adım yaptı, parçası bu dağıtımdan önce işe döndü: hangi adımdan ayrılmış olursa olsun ana işte kalır.
  for (const adim of [1, 2]) test(`dalın ${String(adim)}. adımından ayrılıp dönen kol partilere dağıtımda kaybolmaz`, async () => {
    const x = await t.kur({ adet: 4, stok: '40', adimlar: [{ op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, { op: 300, dal: 'B', oncul: [], ikinci: '2' }, { op: 500, oncul: [200, 300] }] });
    const kol = await t.kolAyir(x.id, adim, 1, 500);
    await t.say(x.id, adim === 1 ? 3 : 4, 0, 100);
    if (adim === 1) await t.say(kol, 1);
    await t.say(kol, 1);
    const { durum } = await t.istek('planlama', 'POST', `/adimli-emirler/${String(x.id)}/partilere-dagit`, { surum: await t.surum(x.id), partiler: [{ adet: 2 }, { adet: 1 }] });
    assert.equal(durum, 200);
    assert.deepEqual(await t.o().sahip.sorgu('SELECT adet, ust_kayit FROM uretim_emri WHERE id = $1', [x.id]), [{ adet: 1, ust_kayit: false }]);
  });

  // Kollar: işin adım sırası ve mamul adedi. Ayrı dallarda eksilen aynı mamuldür, aynı daldakiler toplanır.
  for (const [ad, carpan, kollar, kalan] of [
    ['tek dal', 1, [[2, 1]], 3], ['iki dal', 1, [[1, 1], [2, 1]], 3], ['iki dal, ikincisi çok', 1, [[1, 1], [2, 2]], 2], ['aynı dal', 1, [[2, 1], [2, 1]], 2], ['mamul başına 3 parça', 3, [[2, 1]], 3],
  ] as const) test(`dalın kolu iptal edilir (${ad}): iş adedi vazgeçilen mamul kadar düşer, dallar o adede işler`, async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: DALLI.map((a) => (a.op === 30 && carpan > 1 ? { ...a, carpan } : a)) });
    const idler: number[] = [];
    for (const [sira, n] of kollar) idler.push(await t.kolAyir(x.id, sira, n, 50));
    assert.equal(await adet(x.id), 4);
    for (const k of idler) await iptalEt(k);
    assert.equal(await adet(x.id), kalan);
    await t.say(x.id, kalan, 0, 10); await t.say(x.id, kalan * carpan, 0, 30);
    await t.say(x.id, kalan);
    assert.deepEqual([await durum(x.id), await urun(x.id)], ['bitti', kalan]);
    assert.deepEqual(await t.stok(x.ham), { null: (4 - kalan) * 5 });
    assert.deepEqual(t.uyarilar.splice(0), []);
  });

  test('A dalında fazla sayılırsa uyarı yine çıkar', async () => {
    const x = await t.kur({ adet: 2, stok: '15', adimlar: DALLI });
    await t.kolAyir(x.id, 2, 1, 50);
    await ac(x.id, 10);
    await say(x.id, 3);
    assert.equal(t.uyarilar.length > 0, true);
    t.uyarilar.length = 0;
  });

  for (const [ka, kb, n] of [['kabul', 'kabul', 2], ['kabul', 'hurda', 1], ['hurda', 'kabul', 1], ['hurda', 'hurda', 1], ['rework', 'rework', 2]] as const) for (const elle of [undefined, '10'])
    test(`A'da 1 (${ka}) ve B'de 1 (${kb}) hatalı${elle === undefined ? '' : ', malzeme elle verilmiş'}: ${String(n)} ürün`, async () => {
      const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
      if (elle !== undefined) await t.verildi(x, elle);
      const a = await hataliyla(x.id, 10, 1, 1), b = await hataliyla(x.id, 30, 1, 1);
      assert.deepEqual([a.kolAcildi, b.kolAcildi, await adet(x.id)], [true, true, 2]);
      await t.karar(a, ka); await t.karar(b, kb);
      if (ka === 'rework') { await t.kalaniSay(a.kol, 1); await t.kalaniSay(b.kol, 1); }
      await t.say(x.id, n);
      assert.equal(await durum(x.id), 'bitti');
      assert.equal(await urun(x.id), n);
      if (ka === kb) await t.denkMi(x);
    });

  test("B bitmişken A'dan hatalı ayrılır", async () => {
    const x = await t.kur({ adet: 3, stok: '15', adimlar: DALLI });
    await t.say(x.id, 3, 0, 30);
    const a = await hataliyla(x.id, 10, 2, 1);
    await t.karar(a, 'kabul');
    await t.say(x.id, 3);
    await son(x, 3);
  });

  test("B başlamışken A'nın hepsi hatalı: iş adedi inmez, kabulde 2 ürün", async () => {
    const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
    const kol = await t.kolAyir(x.id, 2, 1, 50);
    await ac(x.id, 30);
    await say(x.id, 1); await t.bitir(x.id);
    const a = await hataliyla(x.id, 10, 2, 0);
    assert.deepEqual([a.kolAcildi, await adet(x.id)], [false, 2]);
    await t.karar(a, 'kabul');
    await t.say(kol, 1);
    await t.say(x.id, 2);
    await son(x, 2);
  });

  test('dalın iki adımını taşıyan kol: aradaki adımın ve birleşmenin hedefi doğru', async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: DERIN });
    const kol = await t.kolAyir(x.id, 1, 1, 500);
    await t.say(x.id, 3, 0, 100);
    await t.say(x.id, 3, 0, 200);
    await t.say(x.id, 4, 0, 300);
    await t.kalaniSay(kol, 1);
    await t.say(x.id, 4); await t.say(x.id, 4);
    await son(x, 4);
  });

  // Kolun içinden ayrılan parça ana işten kolla birlikte, kolun ayrıldığı adımda çıkmıştır.
  for (const [k, n] of [['kabul', 4], ['hurda', 3], ['rework', 4]] as const) test(`kolun ikinci adımında 1 hatalı (${k}): ana işin hedefleri değişmez, uyarısız biter`, async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: DERIN });
    const hedefler = async (ne: string): Promise<void> => {
      const adimlar = await sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no IN (100, 200) ORDER BY op_no', [x.id]);
      const kalan = await t.tx((db) => acikAdimKalanlari(db, [x.id]));
      assert.deepEqual(adimlar.map((a) => kalan.get(a.id)?.kalan), [2, 2], ne);
    };
    const kol = await t.kolAyir(x.id, 1, 2, 500);
    await t.say(kol, 2, 0, 100);
    await ac(kol, 200);
    const a = await t.hatali(kol, 1);
    await hedefler('kararsız');
    await t.karar(a, k);
    if (k === 'rework') await t.kalaniSay(a.kol, 1);
    await hedefler(k);
    await say(kol, 1); await t.bitir(kol);
    await hedefler('kol bitti');
    await t.say(x.id, 2, 0, 100);
    await t.say(x.id, 2, 0, 200);
    await t.say(x.id, 4, 0, 300);
    await t.say(x.id, n); await t.say(x.id, n);
    await son(x, n);
  });

  // Ana işin hatalı parçası için eklenen adımlar kolun işi değildir: kolun son adımı birleşme sanılıp parçanın malzemesini erken harcamaz.
  const UCLU: DalAdimi[] = [...DERIN.slice(0, 2), { op: 250, dal: 'A', oncul: [200] }, DERIN[2]!, { op: 500, oncul: [250, 300] }, DERIN[4]!];
  for (const [kolun, k, ne] of [[2, 'rework', 'önce'], [1, 'rework', 'önce'], [0, 'rework', 'önce'], [2, 'kabul', 'sonra'], [2, 'kabul', 'önce']] as const)
    test(`ana işte hatalı parça varken kol OP ${[100, 200, 250][kolun]}'den sürer (karar ${k}, sayımdan ${ne}): iş durmadan biter`, async () => {
      const x = await t.kur({ adet: 4, stok: '20', adimlar: UCLU });
      const kol = await t.kolAyir(x.id, 1, 2, 500);
      const oplar = [100, 200, 250];
      for (const op of oplar.slice(0, kolun)) await t.say(kol, 2, 0, op);
      await t.say(x.id, 2, 0, 100);
      const b = await t.hataliylaKolsuz(x.id, 2);
      if (ne === 'önce') await t.karar(b, k);
      for (const op of oplar.slice(kolun)) await t.say(kol, 2, 0, op);
      if (ne === 'sonra') await t.karar(b, k);
      if (k === 'rework') { await t.say(x.id, 2); await t.say(x.id, 2); }
      for (const [op, n] of [[250, 2], [300, 4], [500, 4], [600, 4]] as const) await t.say(x.id, n, 0, op);
      await son(x, 4);
    });
  for (const k of ['rework', 'kabul'] as const) for (const ne of ['önce', 'sonra'] as const)
    test(`kol ana işte hatalı bulunduktan sonra ayrılır (karar ${k}, ayrılmadan ${ne}): iş durmadan biter`, async () => {
      const x = await t.kur({ adet: 4, stok: '20', adimlar: UCLU });
      await t.say(x.id, 4, 0, 100);
      const [b] = await t.hataliylaBitir(x.id, 2, 2);
      if (ne === 'önce') await t.karar(b!, k);
      const [{ sira }] = await sorgu<{ sira: number }>('SELECT sira FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 250', [x.id]) as [{ sira: number }];
      const kol = await t.kolAyir(x.id, sira, 1, 500);
      if (ne === 'sonra') await t.karar(b!, k);
      if (k === 'rework') await t.kalaniSay(b!.kol, 2);
      await t.say(kol, 1, 0, 250);
      for (const [op, n] of [[250, 3], [300, 4], [500, 4], [600, 4]] as const) await t.say(x.id, n, 0, op);
      await son(x, 4);
    });
  test('kolda ve ana işte birer hatalı: ana işin rework adımı yalnız kendi 2 parçasını bekler, iş uyarısız biter', async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: UCLU });
    const kol = await t.kolAyir(x.id, 1, 2, 500);
    await t.say(kol, 2, 0, 100);
    await t.say(kol, 2, 0, 200);
    await ac(kol, 250);
    const a = await t.hatali(kol, 1);
    await t.say(x.id, 2, 0, 100);
    const b = await t.hataliylaKolsuz(x.id, 2);
    assert.equal(b.kolAcildi, false);
    await t.karar(b, 'rework');
    const adimlar = await sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur <> 'rota' AND durum = 'bekliyor'", [x.id]);
    const kalan = await t.tx((db) => acikAdimKalanlari(db, [x.id]));
    assert.deepEqual(adimlar.map((i) => kalan.get(i.id)?.kalan), [2, 2]);
    await t.karar(a, 'kabul');
    await say(kol, 1); await t.bitir(kol);
    for (const [op, n] of [[undefined, 2], [undefined, 2], [250, 2], [300, 4], [500, 4], [600, 4]] as const) await t.say(x.id, n, 0, op);
    await son(x, 4);
  });

  test('öteki dalın hurdası kolla örtülmez', async () => {
    const x = await t.kur({ adet: 3, stok: '15', adimlar: DALLI });
    const kol = await t.kolAyir(x.id, 2, 1, 50);
    await t.say(x.id, 2, 1, 10);
    await t.say(x.id, 2, 0, 30); await t.say(kol, 1);
    await t.say(x.id, 2);
    assert.deepEqual([await durum(x.id), await urun(x.id), t.uyarilar], ['bitti', 2, []]);
  });

  for (const isYapti of [false, true]) test(`kol ${isYapti ? 'bir adım yapıp' : 'başlamadan'} üst işe döner: adet değişmez`, async () => {
    const x = await t.kur({ adet: 4, stok: '20', adimlar: DERIN });
    const kol = await t.kolAyir(x.id, 1, 1, 500);
    if (isYapti) { await t.say(x.id, 3, 0, 100); await t.say(kol, 1, 0, 100); }
    const c = await t.istek('planlama', 'POST', `/adimli-emirler/${x.id}/birlestir`, { kaynakEmirId: kol, surum: await t.surum(x.id), kaynakSurum: await t.surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await adet(x.id), 4);
    if (!isYapti) await t.say(x.id, 4, 0, 100);
    await t.say(x.id, 4, 0, 200); await t.say(x.id, 4, 0, 300);
    await t.say(x.id, 4); await t.say(x.id, 4);
    await son(x, 4);
  });

  test('yanlış ayrılan hatalı parça iptal edilir: adet ve hedefler ayrılmadan önceki gibidir', async () => {
    const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
    await ac(x.id, 10);
    const a = await t.hatali(x.id, 1);
    const c = await t.istek('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${a.kayit}/iptal`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await adet(x.id), 2);
    await say(x.id, 2); await t.bitir(x.id);
    await t.say(x.id, 2, 0, 30); await t.say(x.id, 2);
    await son(x, 2);
  });

  test("B bitmişken A'nın hatalısına iki ayrı karar verilir: biri kabul, biri hurda", async () => {
    const x = await t.kur({ adet: 3, stok: '15', adimlar: DALLI });
    await t.say(x.id, 3, 0, 30);
    const a = await hataliyla(x.id, 10, 2, 1);
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), a.kayit, { karar: 'kabul', not: 'ORN not', ncrKimlik: null, adet: 1, beklenenAdet: 2 }));
    assert.equal(await adet(x.id), 3);
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), a.kayit, { karar: 'hurda', not: 'ORN not', ncrKimlik: null, beklenenAdet: 1 }));
    await t.say(x.id, 2);
    assert.deepEqual([await durum(x.id), await urun(x.id), t.uyarilar], ['bitti', 2, []]);
  });

  test('dalın kolu ayrı ilerler: mamul adedi bölünür, öteki dalın hedefi iki iş içindir', async () => {
    const x = await t.kur({ adet: 3, stok: '15', adimlar: DALLI });
    const kol = await t.kolAyir(x.id, 2, 1, 50);
    const c = await t.istek('planlama', 'POST', `/adimli-emirler/${kol}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await adet(x.id), await adet(kol)], [2, 1]);
    await t.say(x.id, 3, 0, 10); await t.say(x.id, 2, 0, 30);
    await t.say(kol, 1, 0, 30);
    await t.say(x.id, 2); await t.kalaniSay(kol, 1);
    await son(x, 3);
  });

  test('işin adedinin hepsi dalın kolundaysa kol ayrı ilerlemez', async () => {
    const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
    const kol = await t.kolAyir(x.id, 2, 1, 50), iki = await t.kolAyir(x.id, 1, 1, 50);
    const ayir = async (e: number) => t.istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${e}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surum(e) });
    assert.equal((await ayir(kol)).durum, 200);
    const c = await ayir(iki);
    assert.equal(c.durum, 409);
    assert.match(c.govde.mesaj ?? '', /ana işe katılması gerekir/);
  });

  test('güncellemeden önce açılmış dal içi kol eski sayılışıyla iki ürünle biter', async () => {
    const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
    const kol = await t.kolAyir(x.id, 2, 1, 50);
    await sorgu('UPDATE uretim_emri SET parca_emir_id = NULL, parca_carpani = NULL WHERE id = $1', [kol]);
    await sorgu('UPDATE uretim_emri SET adet = 1 WHERE id = $1', [x.id]);
    await t.say(x.id, 2, 0, 10); await t.say(x.id, 1, 0, 30); await t.say(kol, 1);
    await t.say(x.id, 2);
    await son(x, 2);
  });

  test('dalsız işte kol ileri adımdan önceden ayrılır: önceki adım kol için de yapılır, uyarı çıkmaz', async () => {
    const x = await t.kur({ adet: 2, stok: '10' });
    const kol = await t.kolAyir(x.id, 2, 1, 30);
    await t.say(x.id, 2);
    await t.say(x.id, 1); await t.say(kol, 1);
    await t.say(x.id, 2);
    await son(x, 2);
  });

  for (const once of ['A', 'B'] as const) test(`2 parçalık işte iki daldan da birer parça ayrılır, önce ${once}`, async () => {
    const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
    const sira = once === 'A' ? [1, 2] : [2, 1];
    const kollar = [await t.kolAyir(x.id, sira[0]!, 1, 50), await t.kolAyir(x.id, sira[1]!, 1, 50)];
    assert.equal(await adet(x.id), 2);
    for (const k of kollar) await t.say(k, 1);
    await t.say(x.id, 1, 0, 10); await t.say(x.id, 1, 0, 30);
    await t.say(x.id, 2);
    await son(x, 2);
  });

  test('kol açıkken iş adedi değişmez; ret nedeni söylenir', async () => {
    const x = await t.kur({ adet: 2, stok: '10', adimlar: DALLI });
    await t.kolAyir(x.id, 2, 1, 50);
    const c = await t.istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${x.id}/adet`, { adet: 4, neden: 'ORN neden', surum: await t.surum(x.id) });
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.equal(await adet(x.id), 2);
  });

  for (const k of ['kabul', 'hurda'] as const) test(`dağıtılmış partinin dalında 1 hatalı, ${k}: öteki dal ve öteki parti değişmez`, async () => {
    const x = await t.kur({ adet: 5, stok: '25', adimlar: DALLI });
    const [a, b] = await t.dagit(x.id, [3, 2]) as [number, number];
    const h = await hataliyla(a, 10, 1, 2);
    assert.deepEqual([await adet(a), await adet(b)], [3, 2]);
    await t.karar(h, k);
    await t.say(a, 3, 0, 30);
    await t.say(a, k === 'kabul' ? 3 : 2);
    await t.say(b, 2, 0, 10); await t.say(b, 2, 0, 30); await t.say(b, 2);
    if (k === 'kabul') await son(x, 5);
    else assert.equal(await urun(x.id), 4);
  });

  test('dalın içinden kısmi fasona ayrılan kol yalnız o dalı eksiltir', async () => {
    const x = await t.kur({ adet: 3, stok: '15', adimlar: DERIN });
    await t.say(x.id, 3, 0, 100);
    const firma = (await sorgu<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) SELECT 'Deneme Fason', 'tedarikci', id, true FROM kisi LIMIT 1 RETURNING id", []))[0]!.id;
    const [op] = await sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 200', [x.id]);
    const c = await t.istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${x.id}/is-emirleri/${op!.id}/kismi-fason`, { adet: 1, firmaId: firma, fasonIsaretle: true, surum: await t.surum(x.id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = c.govde.altEmirId;
    assert.deepEqual([await adet(x.id), await adet(kol)], [3, 1]);
    const k = await sorgu<{ op: number; hedef: number }>('SELECT op_no AS op, parca_carpani AS hedef FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id WHERE u.id = $1 ORDER BY op_no', [kol]);
    assert.deepEqual(k, [{ op: 200, hedef: 1 }]);
    await t.say(x.id, 3, 0, 300);
    await t.say(x.id, 2, 0, 200);
    assert.deepEqual(t.uyarilar, []);
  });
});
