import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';

// 5022: "Ayrı ilerler" deyince ana işin kalan adımları kola kopyalanır; o adımların malzemesi de (ayrılan ve elle verilen) kola geçer. 9 adet;
// OP10 hammadde (5 kg), OP30 ikinci malzeme (2 kg, stok 18). Kol 5 adetle OP20'de ayrılır, OP30'da katılacaktır. K numaraları kabul maddeleridir.
describe('ayrı ilerleyen kolun sonraki adımlarının malzemesi (gerçek PostgreSQL)', () => {
  const f = fasonOrtami('stok_kol_adimlari');
  const t = f;
  const { kanalSec, o, istek, surum, kur, dagit, kolAyir, say, basla, sayimYaz, bitir, verildi, stok, denkMi, toplam } = t;
  const plan = async (kol: number, birlesmeOpNo: number | null) => istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${kol}/birlesme-plani`, { birlesmeOpNo, surum: await surum(kol) });
  const planla = async (kol: number, birlesmeOpNo: number | null): Promise<void> => {
    const c = await plan(kol, birlesmeOpNo);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.makineVer(kol);
  };
  const ayir = async (emir: number, malzemeId: number, miktar: string): Promise<void> => { await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, $3)', [malzemeId, emir, miktar]); };
  // Ayrılan ve elle verilenin net payı, iş başına.
  const ayrili = async (malzemeId: number, ...emirler: number[]): Promise<number[]> => {
    const l = new Map((await o().sahip.sorgu<{ e: number; m: number }>('SELECT uretim_emri_id AS e, miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND statu_id IS NULL', [malzemeId])).map((x) => [x.e, x.m]));
    return emirler.map((e) => l.get(e) ?? 0);
  };
  const kayitSayisi = async (malzemeId: number): Promise<number[]> => {
    const x = await o().sahip.tek<{ r: number; p: number }>('SELECT (SELECT count(*)::int FROM stok_rezerve_kaydi WHERE malzeme_id = $1) AS r, (SELECT count(*)::int FROM stok_elle_payi WHERE malzeme_id = $1) AS p', [malzemeId]);
    return [x!.r, x!.p];
  };
  const kalanlariSay = async (e: number, adet: number, kac = 3): Promise<void> => { for (let i = 0; i < kac; i += 1) await say(e, adet); };
  const hazirla = async (k: Dizi, nasil: 'ayrili' | 'elle' | 'karisik'): Promise<void> => {
    if (nasil !== 'ayrili') await verildi(k, nasil === 'elle' ? '18' : '8', k.id, k.ikinci);
    if (nasil !== 'elle') await ayir(k.id, k.ikinci, nasil === 'ayrili' ? '18' : '10');
  };
  const ikisiDenk = async (k: Dizi): Promise<void> => { await denkMi(k, 0, k.ikinci); await denkMi(k); };

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    for (const nasil of ['ayrili', 'elle', 'karisik'] as const) for (const once of ['kol', 'ana'] as const) test(`K1, K2, K3: malzeme ${nasil}, önce ${once} biter; stok 0`, async () => {
      const k = await kur({ ikinciOp: 30 });
      await hazirla(k, nasil);
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      if (nasil === 'ayrili') assert.deepEqual(await ayrili(k.ikinci, k.id, kol), [8, 10]);
      if (nasil === 'elle') assert.equal(await t.pay(kol, k.ikinci), 10);
      if (nasil === 'karisik') assert.deepEqual([await ayrili(k.ikinci, k.id, kol), await t.pay(kol, k.ikinci)], [[0, 10], 0], 'bölmedeki gibi: stoktan beklenen önce kola');
      if (once === 'ana') await kalanlariSay(k.id, 4);
      await kalanlariSay(kol, 5);
      if (once === 'kol') await kalanlariSay(k.id, 4);
      await ikisiDenk(k);
    });

    for (const nasil of ['ayrili', 'elle'] as const) for (const sira of ['partiler', 'ana', 'karisik'] as const) test(`K4: kol partilere dağıtılmış, malzeme ${nasil}, sıra ${sira}`, async () => {
      const k = await kur({ ikinciOp: 30 });
      await hazirla(k, nasil);
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      const [a, b] = await dagit(kol, [3, 2]) as [number, number];
      const isler: [number, number][] = sira === 'partiler' ? [[a, 3], [b, 2], [k.id, 4]] : sira === 'ana' ? [[k.id, 4], [b, 2], [a, 3]] : [[a, 3], [k.id, 4], [b, 2]];
      for (const [e, n] of isler) await kalanlariSay(e, n);
      await ikisiDenk(k);
    });

    test('K5: yeniden katılacak denince ayrılan ve pay eski hâline döner; iki kez yinelenir, kol katılır', async () => {
      for (const nasil of ['ayrili', 'elle', 'karisik'] as const) {
        const k = await kur({ ikinciOp: 30 });
        await hazirla(k, nasil);
        const kol = await kolAyir(k.id, 1, 5);
        const once = [await ayrili(k.ikinci, k.id, kol), await t.pay(kol, k.ikinci), await ayrili(k.ham, k.id, kol), await t.pay(kol, k.ham)];
        for (let i = 0; i < 2; i += 1) {
          await planla(kol, null);
          await planla(kol, 30);
          assert.deepEqual([await ayrili(k.ikinci, k.id, kol), await t.pay(kol, k.ikinci), await ayrili(k.ham, k.id, kol), await t.pay(kol, k.ham)], once, nasil);
        }
        await kalanlariSay(k.id, 4, 2);
        await kalanlariSay(kol, 5, 2);
        await say(k.id, 9);
        await ikisiDenk(k);
      }
    });

    test('K5a: aynı malzeme kolda kalan OP20 adımında da girer; geri dönüşte o adımın payı kolda kalır', async () => {
      for (const elle of [false, true]) {
        const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20, ikinci: '1' }, { op: 30, ikinci: '1' }] });
        await (elle ? verildi(k, '18', k.id, k.ikinci) : ayir(k.id, k.ikinci, '18'));
        await say(k.id, 9);
        const kol = await kolAyir(k.id, 2, 5);
        const oku = async () => (elle ? t.pay(kol, k.ikinci) : (await ayrili(k.ikinci, kol))[0]);
        assert.equal(await oku(), 5);
        await planla(kol, null);
        assert.equal(await oku(), 10);
        await planla(kol, 30);
        assert.equal(await oku(), 5);
        await say(kol, 5); await say(k.id, 4); await say(k.id, 9);
        await ikisiDenk(k);
      }
    });

    test('K5b: kola doğrudan verilen ve ayrılan, geri dönüşte kolda kalır', async () => {
      for (const elle of [false, true]) {
        const k = await kur({ ikinciOp: 30 });
        const kol = await kolAyir(k.id, 1, 5);
        await planla(kol, null);
        await (elle ? verildi(k, '10', kol, k.ikinci) : ayir(kol, k.ikinci, '10'));
        const once = await kayitSayisi(k.ikinci);
        await planla(kol, 30);
        assert.deepEqual([await ayrili(k.ikinci, k.id, kol), await kayitSayisi(k.ikinci)], [[0, elle ? 0 : 10], once]);
      }
    });

    test('K5c: elle verilende dönen, üstten geçen kadardır; kola doğrudan verilen kolda kalır', async () => {
      const k = await kur({ ikinciOp: 30 });
      await verildi(k, '14', k.id, k.ikinci);
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      assert.equal(await t.pay(kol, k.ikinci), 6);
      await verildi(k, '4', kol, k.ikinci);
      await planla(kol, 30);
      assert.equal(await t.pay(kol, k.ikinci), 0);
      await planla(kol, null);
      assert.equal(await t.pay(kol, k.ikinci), 6);
      await kalanlariSay(kol, 5); await kalanlariSay(k.id, 4);
      await ikisiDenk(k);
    });

    test('K6: yetmeyen malzeme: kola payı, ana işe kalanı; toplam değişmez', async () => {
      const k = await kur({ ikinciOp: 30 });
      await ayir(k.id, k.ikinci, '12');
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      assert.deepEqual(await ayrili(k.ikinci, k.id, kol), [2, 10]);
      await planla(kol, 30);
      assert.deepEqual(await ayrili(k.ikinci, k.id, kol), [12, 0]);
    });

    test('K7: aynı malzeme iki devam adımında; ikisinin toplamı geçer, bir adım bırakılınca yalnız onunki döner', async () => {
      for (const elle of [false, true]) {
        const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30, ikinci: '1' }, { op: 40, ikinci: '1' }] });
        await (elle ? verildi(k, '18', k.id, k.ikinci) : ayir(k.id, k.ikinci, '18'));
        const kol = await kolAyir(k.id, 1, 5);
        const oku = async () => (elle ? t.pay(kol, k.ikinci) : (await ayrili(k.ikinci, kol))[0]);
        await planla(kol, null);
        assert.equal(await oku(), 10);
        await planla(kol, 40);
        assert.equal(await oku(), 5);
        await planla(kol, null);
        assert.equal(await oku(), 10);
        await kalanlariSay(kol, 5, 4); await kalanlariSay(k.id, 4, 4);
        await ikisiDenk(k);
      }
    });

    for (const statusuz of [false, true]) test(`K8, K8a: hammaddenin payı ikinci kez geçmez (${statusuz ? 'adım hâli açılmamış' : 'hâlli'} rota)`, async () => {
      const k = await kur({ ikinciOp: 30, statusuz });
      await verildi(k, '45');
      await ayir(k.id, k.ikinci, '18');
      const kol = await kolAyir(k.id, 1, 5);
      assert.equal(await t.pay(kol, k.ham), 25);
      await planla(kol, null);
      assert.equal(await t.pay(kol, k.ham), 25);
      await kalanlariSay(kol, 5); await kalanlariSay(k.id, 4);
      await ikisiDenk(k);
    });

    test('K8b: hammadde OP30 adımında ikinci kez girer; yalnız o adımın girdisi geçer', async () => {
      const k = await kur({ adimlar: [{ op: 10, ham: '3' }, { op: 20 }, { op: 30, ham: '2' }] });
      await verildi(k, '45');
      const kol = await kolAyir(k.id, 1, 5);
      assert.equal(await t.pay(kol, k.ham), 15);
      await planla(kol, null);
      assert.equal(await t.pay(kol, k.ham), 25);
      await planla(kol, 30);
      assert.equal(await t.pay(kol, k.ham), 15);
      await planla(kol, null);
      await kalanlariSay(k.id, 4); await kalanlariSay(kol, 5);
      await denkMi(k);
    });

    test('K12: devam adımında malzeme yoksa kayıt yazılmaz', async () => {
      const k = await kur();
      await ayir(k.id, k.ham, '45');
      const kol = await kolAyir(k.id, 1, 5);
      const once = await kayitSayisi(k.ham);
      await planla(kol, null); await planla(kol, 30);
      assert.deepEqual(await kayitSayisi(k.ham), once);
    });

    test('K18: iki kol ve kolun kolu; her birine kendi adedi kadar, toplam değişmez', async () => {
      const k = await kur({ ikinciOp: 30 });
      await ayir(k.id, k.ikinci, '18');
      const a = await kolAyir(k.id, 1, 4);
      const b = await kolAyir(k.id, 1, 2);
      await planla(a, null); await planla(b, null);
      assert.deepEqual(await ayrili(k.ikinci, k.id, a, b), [6, 8, 4]);
      const c = await kolAyir(a, 1, 1);
      assert.deepEqual(await ayrili(k.ikinci, k.id, a, b, c), [6, 8, 4, 0], 'kolun kolu katılacak: malzemesi onu bekleyen koldadır');
      await planla(c, null);
      assert.deepEqual(await ayrili(k.ikinci, k.id, a, b, c), [6, 6, 4, 2]);
      await kalanlariSay(c, 1); await kalanlariSay(k.id, 3); await kalanlariSay(a, 3); await kalanlariSay(b, 2);
      await ikisiDenk(k);
    });

    test('K18: kendi kolu katılmayı bekleyen kol ayrı ilerlemez; ayrılan değişmez', async () => {
      const k = await kur({ ikinciOp: 30 });
      await ayir(k.id, k.ikinci, '18');
      const a = await kolAyir(k.id, 1, 5);
      await kolAyir(a, 1, 2, 20);
      assert.equal((await plan(a, null)).durum, 409);
      assert.deepEqual(await ayrili(k.ikinci, k.id, a), [18, 0]);
    });
  });

  test('K9: devam adımı fasonda; ayrılan ve elle verilen kola geçer, gidiş ve dönüş tamamlanır', async () => {
    for (const nasil of ['ayrili', 'elle'] as const) {
      const x = await f.isKur({ adimlar: [{ op: 10, ham: '1' }, { op: 20 }, { op: 30, ikinci: '2' }, { op: 40 }], fasonOp: 30, stok: '9', birim: 'adet' });
      await hazirla(x.k, nasil);
      const kol = await kolAyir(x.k.id, 1, 5);
      await planla(kol, null);
      if (nasil === 'ayrili') assert.deepEqual(await ayrili(x.k.ikinci, x.k.id, kol), [8, 10]);
      else assert.equal(await t.pay(kol, x.k.ikinci), 10);
      const kolda = { ...x, isEmriId: await f.adimi(kol, 30) };
      await kalanlariSay(kol, 5, 2);
      assert.equal(await f.gidis(kolda, 5), 0);
      // Fason adımının girdisi dönüşte mal kabul yerinden düşer.
      if (nasil === 'ayrili') await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = (SELECT id FROM stok_konum WHERE tur = 'kabul' ORDER BY id LIMIT 1) WHERE malzeme_id = $1", [x.k.ikinci]);
      await f.donusYazildi(kolda, 5);
      await kalanlariSay(x.k.id, 4, 2);
      assert.equal(await f.gidis(x, 4), 0);
      await f.donusYazildi(x, 4);
      assert.equal(await toplam(x.k.ikinci), 0, JSON.stringify(await stok(x.k.ikinci)));
    }
  });

  test('K10: "Ayrı ilerler" ile ana işin sayımı aynı anda; ikisi de biter', async () => {
    for (let i = 0; i < 20; i += 1) {
      const k = await kur({ ikinciOp: 30 });
      await hazirla(k, i % 2 === 0 ? 'ayrili' : 'elle');
      const kol = await kolAyir(k.id, 1, 5);
      await basla(k.id);
      const [c] = await Promise.all([plan(kol, null), sayimYaz(k.id, 3)]);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await bitir(k.id);
      assert.equal(i % 2 === 0 ? (await ayrili(k.ikinci, kol))[0] : await t.pay(kol, k.ikinci), 10);
    }
  });

  test('K11, K14: reddedilen istekte ayrılan ve pay değişmez', async () => {
    const k = await kur({ ikinciOp: 30 });
    await ayir(k.id, k.ikinci, '10'); await verildi(k, '8', k.id, k.ikinci);
    const kol = await kolAyir(k.id, 1, 5);
    const iz = async () => [await ayrili(k.ikinci, k.id, kol), await t.pay(kol, k.ikinci), await kayitSayisi(k.ikinci)];
    let once = await iz();
    const c = await istek('planlama', 'POST', `/adimli-emirler/${kol}/birlesme-plani`, { birlesmeOpNo: null, surum: 99 });
    assert.equal(c.durum, 409);
    assert.deepEqual(await iz(), once);
    await planla(kol, null);
    await kalanlariSay(kol, 5, 2); await basla(kol);
    once = await iz();
    assert.equal((await plan(kol, 30)).durum, 409, 'kol OP30 adımına başladı');
    assert.deepEqual(await iz(), once);
  });

  test('K13: ana iş OP30 adımına kol katılmadan başlayamaz: kullanılmış malzemeyle ayrı ilerleme doğmaz', async () => {
    const k = await kur({ ikinciOp: 30 });
    await verildi(k, '18', k.id, k.ikinci);
    const kol = await kolAyir(k.id, 1, 5);
    await kalanlariSay(k.id, 4, 2);
    await assert.rejects(basla(k.id), /katıl|birleş/i);
    await planla(kol, null);
    await basla(k.id); await sayimYaz(k.id, 1);
    await kalanlariSay(kol, 5);
    await sayimYaz(k.id, 2); await bitir(k.id);
    await ikisiDenk(k);
  });

  test('K17: kesirli birim, ileri geri dizi; toplam binde bire kadar aynı', async () => {
    for (const elle of [false, true]) {
      const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30, ikinci: '0.3333' }] });
      // Her iş kendi ihtiyacını yukarı yuvarlar: 1,667 ve 1,334.
      const ihtiyac = '3.001';
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = $2 WHERE malzeme_id = $1', [k.ikinci, ihtiyac]);
      await (elle ? verildi(k, ihtiyac, k.id, k.ikinci) : ayir(k.id, k.ikinci, ihtiyac));
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null); await planla(kol, 30);
      assert.deepEqual(elle ? await t.pay(kol, k.ikinci) : await ayrili(k.ikinci, k.id, kol), elle ? 0 : [Number(ihtiyac), 0]);
      await planla(kol, null);
      await kalanlariSay(kol, 5); await kalanlariSay(k.id, 4);
      assert.ok(Math.abs(await toplam(k.ikinci)) <= 0.001, JSON.stringify(await stok(k.ikinci)));
    }
  });

  test('K19: ayrı ilerleyen kol iptal edilince geçen malzeme ana işe döner', async () => {
    for (const nasil of ['ayrili', 'elle'] as const) {
      const k = await kur({ ikinciOp: 30 });
      await hazirla(k, nasil);
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      const c = await istek('yonetici', 'POST', `/adimli-emirler/${kol}/iptal`, { surum: await surum(kol) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([await ayrili(k.ikinci, k.id, kol), await t.pay(kol, k.ikinci)], [nasil === 'ayrili' ? [18, 0] : [0, 0], 0]);
    }
  });

  test('K15, K16: OP30 malzemesi yolda ve ana işin açık isteği varken ayrı ilerleme; istek artmaz, kabul ikinci kez ayırmaz', async () => {
    const k = await kur({ ikinciOp: 30 });
    const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'EP-KABUL' OR tur = 'kabul' ORDER BY id LIMIT 1"))!.id;
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1', [k.ikinci, kabul]);
    await ayir(k.id, k.ikinci, '18');
    const i = await istek<{ istek: { id: number } }>('yonetici', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId: k.ikinci, miktar: '8', istasyonId: t.istasyon(), uretimEmriId: k.id, not: null, kaynakKimligi: randomUUID() });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      statuId: null, not: null, kaynakKimligi: randomUUID(), malzemeId: k.ikinci, miktar: '10', kaynak: { konumId: kabul }, hedef: { istasyonId: t.istasyon() }, uretimEmriId: k.id,
    });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const kol = await kolAyir(k.id, 1, 5);
    const istenen = async () => (await o().sahip.tek<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_malzeme_istegi WHERE malzeme_id = $1 AND durum <> 'iptal'", [k.ikinci]))!.m;
    const once = [await istenen(), (await ayrili(k.ikinci, k.id, kol)).reduce((x, y) => x + y, 0)];
    await planla(kol, null);
    const al = await istek('yonetici', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '10' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
    assert.deepEqual([await istenen(), (await ayrili(k.ikinci, k.id, kol)).reduce((x, y) => x + y, 0)], once);
    await kalanlariSay(kol, 5);
    assert.deepEqual(await ayrili(k.ikinci, k.id, kol), [8, 0]);
  });

  // Düzeltmeden önce ayrı ilerletilmiş kolların malzemesi ana işte kalmıştır; canlıda bu salt okunur sorguyla bulunur.
  const ESKI_ISLER = `
    WITH emir AS (SELECT id, emir_no, ust_emir_id, birlesme_op_no, adet, durum FROM uretim_emri),
    ihtiyac AS (SELECT i.uretim_emri_id AS emir, b.malzeme_no AS malzeme, sum(b.miktar) * max(e.adet) AS m
      FROM uretim_emirleri_is_emri_bileseni b JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id JOIN emir e ON e.id = i.uretim_emri_id GROUP BY 1, 2),
    verilen AS (SELECT emir, malzeme, sum(m) AS m FROM (
      SELECT h.uretim_emri_id AS emir, h.malzeme_id AS malzeme, h.miktar AS m FROM stok_hareketi h
        WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf' AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      UNION ALL SELECT hedef_emir_id, malzeme_id, miktar FROM stok_elle_payi WHERE statu_id IS NULL
      UNION ALL SELECT kaynak_emir_id, malzeme_id, -miktar FROM stok_elle_payi WHERE statu_id IS NULL
      UNION ALL SELECT uretim_emri_id, malzeme_id, miktar FROM stok_rezerve WHERE statu_id IS NULL) x GROUP BY 1, 2)
    SELECT k.id AS kol, k.emir_no AS "kolNo", u.emir_no AS "anaNo", n.malzeme, n.m AS "kolIhtiyaci", v.m AS "anadaKalan", un.m AS "anaIhtiyaci"
      FROM emir k JOIN emir u ON u.id = k.ust_emir_id JOIN ihtiyac n ON n.emir = k.id
      JOIN verilen v ON v.emir = u.id AND v.malzeme = n.malzeme JOIN ihtiyac un ON un.emir = u.id AND un.malzeme = n.malzeme
      LEFT JOIN verilen kv ON kv.emir = k.id AND kv.malzeme = n.malzeme
     WHERE k.birlesme_op_no IS NULL AND k.durum NOT IN ('iptal', 'birlesti') AND v.m > un.m AND COALESCE(kv.m, 0) < n.m ORDER BY k.id, n.malzeme`;
  test('K20: eski işleri bulan sorgu bozuk iki örneği bulur, sağlam işleri bulmaz', async () => {
    const isler: { kol: number; malzeme: number }[] = [];
    for (const nasil of ['ayrili', 'elle', 'ayrili', 'elle'] as const) {
      const k = await kur({ ikinciOp: 30 });
      await hazirla(k, nasil);
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      isler.push({ kol, malzeme: k.ikinci });
      if (isler.length > 2) continue;
      await o().sahip.tx(async (db) => {
        await db.sorgu('ALTER TABLE stok_elle_payi DISABLE TRIGGER USER');
        await db.sorgu('DELETE FROM stok_elle_payi WHERE malzeme_id = $1', [k.ikinci]);
        await db.sorgu('ALTER TABLE stok_elle_payi ENABLE TRIGGER USER');
        await db.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [kol]);
        await db.sorgu('UPDATE stok_rezerve SET miktar = 18 WHERE uretim_emri_id = $1', [k.id]);
      });
    }
    const bulunan = (await o().sahip.sorgu<{ kol: number; malzeme: number }>(ESKI_ISLER)).filter((x) => isler.some((i) => i.kol === x.kol)).map((x) => ({ kol: x.kol, malzeme: x.malzeme }));
    assert.deepEqual(bulunan, isler.slice(0, 2));
  });
});
