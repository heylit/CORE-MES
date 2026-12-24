import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { acikAdimKalanlari, bitmisAdimHedefleri, emirlerinMalzemeIhtiyaci, partiKomutuReddi, planlanacakIsEmirleri } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5021: ana işe katılacak kol partilere dağıtılmaz; "Ayrı ilerler" denirse kalan adımları kendisi yapar ve dağıtılır. Bugüne dek dağıtılmış
// kollar ana işi kilitlemez, gelmeyecek parçayı hedefe ve malzemeye saydırmaz. 9 adet; OP10 hammadde (5 kg), OP30 ikinci malzeme (2 kg).
describe('ana işe katılacak kolun partilere dağıtılması (gerçek PostgreSQL)', () => {
  const t = ellePayiOrtami('stok_kol_dagitimi');
  const { kanalSec, o, tx, istek, surum, kur, dagit, kolAyir, sayimYaz, basla, bitir, say, denkMi } = t;
  const yol = (id: number, ne: string) => `/adimli-emirler/${id}/${ne}`;
  const dagitimIste = async (id: number, adetler: number[]) =>
    istek<{ mesaj: string }>('planlama', 'POST', yol(id, 'partilere-dagit'), { surum: await surum(id), partiler: adetler.map((adet) => ({ adet })) });
  const planIste = async (id: number, birlesmeOpNo: number | null) => istek<{ mesaj: string }>('planlama', 'POST', yol(id, 'birlesme-plani'), { birlesmeOpNo, surum: await surum(id) });
  const ayriIlerler = async (id: number): Promise<void> => {
    const c = await planIste(id, null);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.makineVer(id);
  };
  // Eskiden dağıtma birleşme planına bakmıyordu: plan yalnız dağıtma sırasında yok sayılarak aynı veri kurulur.
  const eskiDagit = async (kol: number, adetler: number[]): Promise<number[]> => {
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = NULL WHERE id = $1', [kol]);
    const partiler = await dagit(kol, adetler);
    await o().sahip.sorgu('UPDATE uretim_emri SET birlesme_op_no = 30 WHERE id = $1', [kol]);
    return partiler;
  };
  const emir = async (id: number) => (await o().sahip.tek<{ adet: number; durum: string; ustKayit: boolean; surum: number }>('SELECT adet, durum, ust_kayit AS "ustKayit", surum FROM uretim_emri WHERE id = $1', [id]))!;
  const adimlar = async (id: number) => (await o().sahip.sorgu<{ a: string }>("SELECT op_no || ':' || durum AS a FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira", [id])).map((x) => x.a);
  const isEmri = async (id: number, opNo: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, opNo]))!.id;
  const aile = async (id: number) => (await o().sahip.sorgu<{ id: number }>('WITH RECURSIVE a AS (SELECT id FROM uretim_emri WHERE id = $1 UNION SELECT e.id FROM uretim_emri e JOIN a ON e.ust_emir_id = a.id) SELECT id FROM a ORDER BY id', [id])).map((x) => x.id);
  const iz = async (k: Dizi) => [
    await o().sahip.sorgu('SELECT id, adet, durum, surum, birlesme_op_no FROM uretim_emri WHERE id = ANY($1::int[]) ORDER BY id', [await aile(k.id)]),
    await o().sahip.sorgu('SELECT malzeme_id, statu_id, miktar FROM stok_bakiye WHERE malzeme_id = ANY($1::int[]) ORDER BY 1, 2', [[k.ham, k.ikinci]]),
    await o().sahip.sorgu('SELECT malzeme_id, statu_id, uretim_emri_id, miktar FROM stok_rezerve WHERE malzeme_id = ANY($1::int[]) ORDER BY 1, 2, 3', [[k.ham, k.ikinci]]),
  ];
  // Ana işin adımının işleyeceği adet, kalanı ve malzemesi; aile birlikte okununca da aynıdır.
  const sayilar = async (k: Dizi, opNo: number) => {
    const isId = await isEmri(k.id, opNo);
    const oku = async (emirler: number[]) => tx(async (db) => ({
      biten: (await bitmisAdimHedefleri(db, emirler)).get(isId) ?? null, kalan: (await acikAdimKalanlari(db, emirler)).get(isId)?.kalan ?? null,
      malzeme: ((await emirlerinMalzemeIhtiyaci(db, emirler)).get(k.id) ?? []).filter((m) => m.opNo === opNo).map((m) => Number(m.brut)),
      plan: (await planlanacakIsEmirleri(db)).find((i) => i.id === isId)?.adimAdedi ?? null,
    }));
    const tek = await oku([k.id]);
    assert.deepEqual(await oku(await aile(k.id)), tek, 'tek ve toplu okuma aynı');
    return tek;
  };
  const mrp = async (malzemeId: number) => {
    const c = await istek<MrpIhtiyaciCevabi>('yonetici', 'GET', '/plan/mrp-ihtiyaci');
    assert.equal(c.durum, 200);
    return c.govde.satirlar.filter((s) => s.malzeme.id === malzemeId).map((s) => s.brut);
  };
  const urun = async (k: Dizi) => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1 AND b.miktar > 0', [k.id]))!.m;

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K1, K2: katılacak kol dağıtılmaz, hiçbir şey yazılmaz; ileti yolu söyler', async () => {
      const k = await kur({ ikinciOp: 30 });
      const kol = await kolAyir(k.id, 1, 5);
      for (const calisan of [false, true]) {
        if (calisan) { await basla(kol); await sayimYaz(kol, 2); }
        const once = await iz(k);
        const c = await dagitimIste(kol, calisan ? [1, 1] : [3, 2]);
        assert.equal(c.durum, 409);
        assert.match(c.govde.mesaj, /OP 30 adımında katılacak.*"Ayrı ilerler"/);
        assert.deepEqual(await iz(k), once);
      }
      await sayimYaz(kol, 2); await bitir(kol); await say(kol, 5); await say(k.id, 4); await say(k.id, 4);
      assert.equal((await emir(k.id)).adet, 9, 'K7: dağıtılmamış kol bugünkü gibi katılır');
      await say(k.id, 9);
      assert.equal(await urun(k), 9);
      for (const m of [k.ham, k.ikinci]) await denkMi(k, 0, m);
    });

    for (const once of ['partiler', 'ana'] as const) test(`K3: "Ayrı ilerler" denen kol dağıtılır, partiler OP30'dan geçer (önce ${once})`, async () => {
      const k = await kur({ ikinciOp: 30 });
      // Ana işe ayrılmış OP30 malzemesi "Ayrı ilerler"de kola geçmez; ana iş önce bitince kalanı serbest kalır.
      if (once === 'ana') await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 18)', [k.ikinci, k.id]);
      const kol = await kolAyir(k.id, 1, 5);
      await ayriIlerler(kol);
      const partiler = await dagit(kol, [3, 2]);
      assert.deepEqual(await adimlar(partiler[0]!), ['10:bekliyor', '20:bekliyor', '30:bekliyor']);
      const isler = [[partiler[0]!, 3], [partiler[1]!, 2]] as [number, number][];
      for (const [e, n] of once === 'ana' ? [[k.id, 4] as [number, number], ...isler] : [...isler, [k.id, 4] as [number, number]]) for (let i = 0; i < 3; i += 1) await say(e, n);
      assert.deepEqual([(await emir(k.id)).durum, (await emir(kol)).durum, await urun(k)], ['bitti', 'bitti', 9]);
      for (const m of [k.ham, k.ikinci]) await denkMi(k, 0, m);
    });

    test('K4: çalışan kol ayrı ilerler, kalanı dağıtılır; sayılanı kolda kalır', async () => {
      const k = await kur({ ikinciOp: 30 });
      const kol = await kolAyir(k.id, 1, 5);
      await basla(kol); await sayimYaz(kol, 2);
      await ayriIlerler(kol);
      const partiler = await dagit(kol, [1, 1]);
      assert.equal((await emir(kol)).adet, 3);
      await bitir(kol); await say(kol, 3); await say(kol, 3);
      for (const e of partiler) for (let i = 0; i < 3; i += 1) await say(e, 1);
      for (let i = 0; i < 3; i += 1) await say(k.id, 4);
      assert.equal(await urun(k), 9);
      for (const m of [k.ham, k.ikinci]) await denkMi(k, 0, m);
    });

    test('K5: dağıtılmış kolun partileri bitince ana iş kendi adediyle biter; hedef, malzeme ve MRP ona göredir', async () => {
      const k = await kur({ ikinciOp: 30 });
      await say(k.id, 9);
      const kol = await kolAyir(k.id, 2, 5);
      assert.equal((await sayilar(k, 10)).biten, 9, 'OP10 bölünmeden önce hepsi için yapıldı');
      const partiler = await eskiDagit(kol, [3, 2]);
      await say(k.id, 4);
      assert.deepEqual(await sayilar(k, 30), { biten: null, kalan: 4, malzeme: [8], plan: 4 }, 'partiler sürerken');
      assert.notEqual(await tx(async (db) => partiKomutuReddi(db, await isEmri(k.id, 30), 'baslat')), null, 'K6: parti sürüyor');
      await say(partiler[0]!, 3);
      await assert.rejects(basla(k.id), /henüz gelmedi/);
      await say(partiler[1]!, 2);
      assert.equal((await emir(kol)).durum, 'bitti');
      assert.equal((await sayilar(k, 10)).biten, 9);
      assert.equal((await sayilar(k, 20)).biten, 4);
      assert.deepEqual([await sayilar(k, 30), await mrp(k.ikinci)], [{ biten: null, kalan: 4, malzeme: [8], plan: 4 }, [8]]);
      assert.equal(await tx(async (db) => partiKomutuReddi(db, await isEmri(k.id, 30), 'baslat')), null);
      await say(k.id, 4);
      assert.deepEqual([(await emir(k.id)).durum, (await sayilar(k, 30)).biten], ['bitti', 4]);
      await denkMi(k); await denkMi(k, 10, k.ikinci);
    });

    test('K5b: kısmen dağıtılmış kol yalnız kendinde kalanla katılır; partiler ana işi tutmaz', async () => {
      const k = await kur({ ikinciOp: 30 });
      await say(k.id, 9);
      const kol = await kolAyir(k.id, 2, 5);
      await basla(kol); await sayimYaz(kol, 2);
      const partiler = await eskiDagit(kol, [1, 1]);
      assert.deepEqual(await sayilar(k, 30), { biten: null, kalan: 7, malzeme: [14], plan: 7 }, 'kol katılmadan');
      assert.equal((await sayilar(k, 10)).biten, 9, 'dağıtılan parti de OP10 dan geçmiştir');
      await bitir(kol);
      assert.equal((await emir(k.id)).adet, 7);
      assert.deepEqual([(await sayilar(k, 10)).biten, (await sayilar(k, 20)).kalan], [9, 4], 'katıldıktan sonra');
      await say(k.id, 4);
      assert.deepEqual(await sayilar(k, 30), { biten: null, kalan: 7, malzeme: [14], plan: 7 });
      await say(k.id, 7);
      assert.equal((await emir(k.id)).durum, 'bitti');
      for (const e of partiler) await say(e, 1);
      await denkMi(k); await denkMi(k, 4, k.ikinci);
    });
  });

  test('K5c: dağıtılıp kapanmış kol yanında katılacak ikinci kol beklenir', async () => {
    const k = await kur();
    const kol = await kolAyir(k.id, 1, 3), ikinci = await kolAyir(k.id, 1, 2);
    const partiler = await eskiDagit(kol, [2, 1]);
    for (const [i, e] of partiler.entries()) { await say(e, 2 - i); await say(e, 2 - i); }
    await say(k.id, 4); await say(k.id, 4);
    await assert.rejects(basla(k.id), /henüz gelmedi/);
    await say(ikinci, 2); await say(ikinci, 2);
    assert.equal((await sayilar(k, 30)).kalan, 6);
    await say(k.id, 6);
    await denkMi(k);
  });

  test('K5d: dağıtılmış kolun partileri iptal edilince ana iş açılır', async () => {
    const k = await kur({ ikinciOp: 30 });
    const kol = await kolAyir(k.id, 1, 5);
    for (const e of await eskiDagit(kol, [3, 2])) {
      const c = await istek('planlama', 'POST', yol(e, 'iptal'), { surum: await surum(e) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    assert.equal((await emir(kol)).durum, 'iptal');
    await say(k.id, 4); await say(k.id, 4);
    assert.deepEqual(await sayilar(k, 30), { biten: null, kalan: 4, malzeme: [8], plan: 4 });
    await say(k.id, 4);
    assert.equal((await emir(k.id)).durum, 'bitti');
    await denkMi(k, 25); await denkMi(k, 10, k.ikinci);
  });

  test('T6: kapanmış kol "Ayrı ilerler"e yönlendirilmez', async () => {
    const k = await kur();
    const kol = await kolAyir(k.id, 1, 5);
    await say(kol, 5); await say(kol, 5);
    const c = await dagitimIste(kol, [3, 2]);
    assert.equal(c.durum, 409);
    assert.doesNotMatch(c.govde.mesaj, /Ayrı ilerler/);
  });

  test('K8: planı olmayan parti yeniden dağıtılır', async () => {
    const k = await kur();
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    const [c, d] = await dagit(a, [3, 2]) as [number, number];
    for (const [e, n] of [[b, 4], [c, 3], [d, 2]] as const) for (let i = 0; i < 3; i += 1) await say(e, n);
    assert.equal(await urun(k), 9);
    await denkMi(k);
  });

  test('T2: ana iş OP30 dayken ya da bittikten sonra partinin bitişi geri alınır; hedef yine ana işin kendi adedidir', async () => {
    for (const bitmis of [false, true]) {
      const k = await kur({ ikinciOp: 30 });
      const kol = await kolAyir(k.id, 1, 5);
      const [a, b] = await eskiDagit(kol, [3, 2]) as [number, number];
      for (let i = 0; i < 2; i += 1) { await say(k.id, 4); await say(a, 3); }
      await say(b, 2); await say(b, 1);
      assert.equal((await emir(kol)).durum, 'bitti');
      await basla(k.id); await sayimYaz(k.id, 3);
      if (bitmis) await bitir(k.id);
      const g = await istek('yonetici', 'POST', `${yol(b, 'is-emirleri')}/${await isEmri(b, 20)}/bitisi-geri-al`);
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.equal((await emir(kol)).durum, 'planli', 'üst kayıt yeniden açık');
      const s = await sayilar(k, 30);
      assert.deepEqual([s.biten, s.kalan, s.malzeme], bitmis ? [4, null, [8]] : [null, 0, [8]]);
      if (!bitmis) await assert.rejects(bitir(k.id), /parti gelmeden bitirilemez/, 'parti sürerken ana iş bekler (K6)');
      await sayimYaz(b, 1); await bitir(b);
      if (!bitmis) await bitir(k.id);
      assert.deepEqual([(await emir(k.id)).durum, (await emir(kol)).durum], ['bitti', 'bitti']);
      await denkMi(k); await denkMi(k, 10, k.ikinci);
    }
  });

  test('T1: kapanmış dağıtılmış kolu olan ana iş dağıtılabilir; açık kolu olan dağıtılmaz', async () => {
    const k = await kur({ ikinciOp: 30 });
    const kol = await kolAyir(k.id, 1, 5);
    const partiler = await eskiDagit(kol, [3, 2]);
    assert.match((await dagitimIste(k.id, [2, 2])).govde.mesaj, /açık kolu var/);
    for (const [i, e] of partiler.entries()) { await say(e, 3 - i); await say(e, 3 - i); }
    const anaPartileri = await dagit(k.id, [2, 2]);
    for (const e of anaPartileri) for (let i = 0; i < 3; i += 1) await say(e, 2);
    assert.equal((await emir(k.id)).durum, 'bitti');
    await denkMi(k); await denkMi(k, 10, k.ikinci);
  });

  // OP10 bittikten sonra dağıtılan partide menü katılma adımı sorar; ana emir artık üretmediği için parti kalan adımları görmeden kapanırdı.
  for (const [ad, koldan] of [['ana iş', false], ['ayrı ilerleyen kol', true]] as const) test(`dağıtılmış ${ad}: parti ona katılma planı alamaz, kendi adımlarını bitirir`, async () => {
    const k = await kur({ ikinciOp: 30 });
    const ana = koldan ? await kolAyir(k.id, 1, 5) : k.id;
    if (koldan) await ayriIlerler(ana); else await say(ana, 9);
    const [a, b] = await dagit(ana, koldan ? [3, 2] : [5, 4]) as [number, number];
    const once = await iz(k);
    const c = await planIste(a, 30);
    assert.equal(c.durum, 409);
    assert.match(c.govde.mesaj, /Ana emir partilere dağıtıldı/);
    assert.deepEqual(await iz(k), once);
    const adet = { [a]: koldan ? 3 : 5, [b]: koldan ? 2 : 4 };
    for (const e of [a, b]) for (let i = koldan ? 0 : 1; i < 3; i += 1) await say(e, adet[e]!);
    if (koldan) for (const n of [4, 4, 4]) await say(k.id, n);
    assert.equal((await emir(ana)).durum, 'bitti');
    assert.equal(await urun(k), 9);
    for (const m of [k.ham, k.ikinci]) await denkMi(k, 0, m);
  });

  test('kolun kendi açık kolu varken ileti onu söyler; o katılınca "Ayrı ilerler" ve dağıtma yolu açılır', async () => {
    const k = await kur({ ikinciOp: 30 });
    const kol = await kolAyir(k.id, 1, 5);
    const c = await istek<{ altEmirId: number }>('planlama', 'POST', yol(kol, 'bol'), { adimSira: 1, adet: 2, birlesmeOpNo: 20, surum: await surum(kol) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.makineVer(c.govde.altEmirId);
    assert.deepEqual(await sayilar(k, 30), { biten: null, kalan: 9, malzeme: [18], plan: 9 }, 'kola katılacak kol da ana işe gelir');
    assert.match((await dagitimIste(kol, [2, 1])).govde.mesaj, /açık kolu var; kol katıldıktan sonra/);
    await say(c.govde.altEmirId, 2);
    assert.match((await dagitimIste(kol, [3, 2])).govde.mesaj, /"Ayrı ilerler"/);
    await ayriIlerler(kol);
    assert.equal((await dagit(kol, [2, 1])).length, 2);
  });

  test('ana iş OP30 a kısmen girmişken "Ayrı ilerler": kolun OP30 u bekler, ana işin sayılanı değişmez', async () => {
    const k = await kur({ ikinciOp: 30 });
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [k.id]);
    const kol = await kolAyir(k.id, 1, 5);
    await say(k.id, 4); await say(k.id, 4); await basla(k.id); await sayimYaz(k.id, 1);
    await ayriIlerler(kol);
    assert.deepEqual([await adimlar(k.id), await adimlar(kol)], [['10:tamam', '20:tamam', '30:calisiyor'], ['10:bekliyor', '20:bekliyor', '30:bekliyor']]);
    assert.equal((await sayilar(k, 30)).kalan, 2);
    await sayimYaz(k.id, 2); await bitir(k.id);
    for (const e of await dagit(kol, [3, 2])) { const n = (await emir(e)).adet; for (let i = 0; i < 3; i += 1) await say(e, n); }
    assert.equal(await urun(k), 9);
    for (const m of [k.ham, k.ikinci]) await denkMi(k, 0, m);
  });

  test('yarış: dağıtma ile "Ayrı ilerler" aynı anda; biri yazar, öteki reddedilir', async () => {
    const k = await kur();
    const kol = await kolAyir(k.id, 1, 5);
    const sonuc = await Promise.all([dagitimIste(kol, [3, 2]), planIste(kol, null)]);
    assert.deepEqual(sonuc.map((c) => c.durum), [409, 200]);
    assert.deepEqual([(await emir(kol)).ustKayit, await adimlar(kol)], [false, ['10:bekliyor', '20:bekliyor', '30:bekliyor']]);
  });

  test('yarış: son partinin bitişi ile ana işin OP30 başlatması; kilitlenme yok, ana iş biter', async () => {
    const k = await kur();
    const kol = await kolAyir(k.id, 1, 5);
    const [a, b] = await eskiDagit(kol, [3, 2]) as [number, number];
    await say(k.id, 4); await say(k.id, 4); await say(a, 3); await say(a, 3); await say(b, 2);
    await basla(b); await sayimYaz(b, 1);
    const [biten, baslayan] = await Promise.allSettled([bitir(b), basla(k.id)]);
    assert.equal(biten.status, 'fulfilled');
    if (baslayan.status === 'rejected') { assert.match((baslayan.reason as Error).message, /henüz gelmedi/); await basla(k.id); }
    await sayimYaz(k.id, 3); await bitir(k.id);
    assert.equal((await emir(k.id)).durum, 'bitti');
    await denkMi(k);
  });
});
