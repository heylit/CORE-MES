import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import { lotuBagla, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5076: OP 20'nin giriş yeri seçilmemiştir; teslim alınmadan sayılan parça önceki istasyondan düşer (4338). A fazla sayıp eksiye düşer; B ile C'nin
// önceki istasyonda duran, kendilerine ayrılmış parçası bundan azalmaz. Veriler uydurmadır (ORN-).
describe('stok: önceki istasyonda duran kendi parçası başka işin eksisiyle azalmaz (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, ayrilan, bakiye, basla, denge, gecti, isAc, istasyon, kisi, kisiler, kolAyir, lotAc, o, say, statu, tx, yeniFreze, yolla } = kapaliEmirOrtami('stokoncekipay');
  const girissiz = async (e: Emir): Promise<Emir> => {
    await o().sahip.sorgu('DELETE FROM rota_is_emri_yeri WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [e.id]);
    return e;
  };
  const ac = async (adet: number, ist: Yer, l: number, uretilen: readonly number[] = [adet]): Promise<Emir> => girissiz(await isAc(adet, ist, l, uretilen));
  // Emrin OP 20'ye aldığı: [önceki istasyondan lotlu, frezeden lotlu, lotsuz (eksi)].
  const alinan = async (e: Emir, ist: Yer): Promise<number[]> => {
    const r = (await o().vt.tek<{ a: number; b: number; c: number }>(`SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL AND kaynak_konum_id = $2), 0)::float AS a,
        COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL AND kaynak_konum_id = $3), 0)::float AS b, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::float AS c
      FROM stok_hareketi WHERE uretim_emri_id = $1 AND malzeme_id = $4 AND kaynak_konum_id IN ($2, $3) AND tur IN ('transfer', 'cikis') AND kaynak_statu_id IS NOT NULL AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id`,
    [e.id, ist.konum, yer.freze.konum, yer.hm]))!;
    return [r.a, r.b, r.c];
  };
  // A bir parça üretir, üç sayar: eksisi 2. B ile C'nin parçası önceki istasyondadır.
  const kur = async (b = 3, c = 3) => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 20);
    const x = { ist, l, a: await ac(3, ist, l, [1]), b: await ac(b, ist, l), c: await ac(c, ist, l) };
    await almadanSay(x.a, 3);
    assert.deepEqual([await alinan(x.a, ist), await bakiye(yer.freze.konum, null)], [[1, 0, 2], -2]);
    return x;
  };
  // Müdürün ayırdığı: satır yoksa açılır, 0 ise kalkar.
  const ayir = async (e: Emir, m: number): Promise<void> => {
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1 AND statu_id = $2', [e.id, statu.get(10)]);
    if (m > 0) await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, $4)', [yer.hm, statu.get(10), e.id, m]);
  };
  const getir = async (e: Emir, n: number, l: number, ist: Yer): Promise<void> => alindi(await gecti(yolla(e.id, n, l, { istasyonId: ist.id })), n);

  test('K1, K13: B ile C kendi üçünü lotuyla sayar; A nın sayımı düzeltilince yalnız A nın eksisi kapanır', async () => {
    const { a, b, c, ist, l } = await kur();
    await almadanSay(b, 3);
    await almadanSay(c, 3);
    assert.deepEqual([await alinan(b, ist), await alinan(c, ist), await bakiye(yer.freze.konum, null), await bakiye(ist.konum, l)], [[3, 0, 0], [3, 0, 0], -2, 0]);
    await say(a.id, -2);
    assert.deepEqual([await alinan(b, ist), await alinan(c, ist), await bakiye(yer.freze.konum, null), await bakiye(ist.konum, l)], [[3, 0, 0], [3, 0, 0], 0, 0]);
    await denge();
  });
  test('K2: hurda ve azaltılıp yeniden sayılan parça da lotludur', async () => {
    const { b, c, ist, l } = await kur();
    await basla(b.id);
    await say(b.id, 1, 'hurda');
    await say(b.id, 2);
    assert.deepEqual([await alinan(b, ist), await bakiye(yer.freze.konum, null)], [[3, 0, 0], -2]);
    await say(b.id, -2);
    await say(b.id, 2);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l) + await bakiye(ist.konum, l), await ayrilan(c.id)], [-2, 3, 3]);
    await denge();
  });
  test('K3: makineden gelen sayım da kendi parçasını alır', async () => {
    const { b, ist } = await kur();
    await basla(b.id);
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, b.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3 }), { ilkParca: 'gerekmez' }));
    assert.deepEqual(await alinan(b, ist), [3, 0, 0]);
  });
  test('K4: payından fazla sayanın fazlası eksidir, C nin parçası durur', async () => {
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 20);
    const [a, b, c] = [await ac(3, ist, l, [1]), await ac(4, ist, l, [3]), await ac(3, ist, l)];
    await almadanSay(a, 3);
    await almadanSay(b, 4);
    await almadanSay(c, 3);
    assert.deepEqual([await alinan(b, ist), await alinan(c, ist)], [[3, 0, 1], [3, 0, 0]]);
  });
  test('K5, K17: müdür B nin ayrılanını C ye verdiyse B yalnız kalan payını alır', async () => {
    for (const kalan of [0, 1]) {
      const { b, c, ist, l } = await kur();
      await ayir(b, kalan);
      await ayir(c, 6 - kalan);
      await almadanSay(b, 3);
      assert.deepEqual([await alinan(b, ist), await bakiye(ist.konum, l)], [[kalan, 0, 3 - kalan], 6 - kalan]);
      await almadanSay(c, 3);
      assert.deepEqual(await alinan(c, ist), [3, 0, 0]);
    }
  });
  // B dört üretir; ayrılanı kaldırılmışken ikisini eksiye düşerek sayar, sonra kalan ikisi yeniden ona ayrılır.
  test('K6, K14: eksiye düşerek saydığı parça, hangi yerde durursa dursun, ikinci kez sayılmaz', async () => {
    for (const gelen of [0, 1, 2]) {
      const { b, c, ist, l } = await kur(4);
      if (gelen > 0) await getir(b, gelen, l, ist);
      await ayir(b, 0);
      await ayir(c, 7);
      await almadanSay(b, 2);
      assert.deepEqual(await alinan(b, ist), [0, 0, 2]);
      await ayir(b, 2);
      await ayir(c, 3);
      await say(b.id, 3);
      const [onceki, frezeden, eksi] = await alinan(b, ist);
      assert.deepEqual([onceki! + frezeden!, eksi], [2, 3], `${String(gelen)} gelmiş`);
      await almadanSay(c, 3);
      assert.deepEqual(await alinan(c, ist), [3, 0, 0]);
    }
  });
  test('K7: yoldaki parça eksidir, gelince kapanır', async () => {
    const { b, ist, l } = await kur();
    const t = await gecti(yolla(b.id, 1, l, { istasyonId: ist.id }));
    await almadanSay(b, 3);
    assert.deepEqual([await alinan(b, ist), await bakiye(yer.freze.konum, null)], [[2, 0, 1], -3]);
    await alindi(t, 1);
    assert.deepEqual([await bakiye(yer.freze.konum, null), await bakiye(yer.freze.konum, l)], [-2, 0]);
    await denge();
  });
  test('K8: biri frezede, ikisi önceki istasyonda duran parça lotuyla sayılır', async () => {
    const { b, c, ist, l } = await kur();
    await getir(b, 1, l, ist);
    await almadanSay(b, 3);
    await almadanSay(c, 3);
    assert.deepEqual([await alinan(b, ist), await alinan(c, ist)], [[2, 1, 0], [3, 0, 0]]);
  });
  test('K10: B ile C aynı anda sayar', async () => {
    const { b, c, ist } = await kur();
    for (const e of [b, c]) await basla(e.id);
    await Promise.all([say(b.id, 3), say(c.id, 3)]);
    assert.deepEqual([await alinan(b, ist), await alinan(c, ist)], [[3, 0, 0], [3, 0, 0]]);
    await denge();
  });
  test('parçasının ikisi depodayken önceki istasyondan yalnız kalanını alır, başka işinkini almaz', async () => {
    const { b, c, ist, l } = await kur();
    await alindi(await gecti(yolla(b.id, 2, l, { istasyonId: ist.id }, { hedef: yer.depo.id })), 2);
    await almadanSay(b, 3);
    await almadanSay(c, 3);
    assert.deepEqual([await alinan(b, ist), await alinan(c, ist)], [[1, 0, 2], [3, 0, 0]]);
  });
  test('K19: önceki istasyondaki karar bekleyen parça eskisi gibi sayılır, yanındaki serbest ikisi de lotuyla', async () => {
    const { b, c, ist, l } = await kur();
    const kim = kisiler.get('yonetici')!;
    await tx((db) => kaliteDegistir(db, kim, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: b.id, kaynak: 'serbest', hedef: 'karar_bekliyor', miktar: 1000n, aciklama: 'ORN' }));
    await almadanSay(b, 3);
    await almadanSay(c, 3);
    assert.deepEqual([await alinan(b, ist), await alinan(c, ist), await bakiye(ist.konum, l, 10, 'karar_bekliyor')], [[3, 0, 0], [3, 0, 0], 0]);
  });
  test('K16: kol ile üst, iki sırayla kendi payını alır', async () => {
    for (const once of ['kol', 'ust'] as const) {
      const { b: ust, c, ist } = await kur(3);
      const kol = await girissiz({ ...ust, id: await kolAyir(ust.id, 2) });
      for (const [e, n] of once === 'kol' ? [[kol, 2], [ust, 1]] as const : [[ust, 1], [kol, 2]] as const) await almadanSay(e, n);
      await almadanSay(c, 3);
      const [k, u] = [await alinan(kol, ist), await alinan(ust, ist)];
      assert.deepEqual([k, u, await alinan(c, ist)], [[2, 0, 0], [1, 0, 0], [3, 0, 0]], once);
    }
  });
  // Üstün 8 parçasının 6'sı kendi lotundadır; kolun payı oradan karşılanır ama sahipsiz satırdaki ikisini depoya kol taşımıştır.
  test('payı üstün lotunda, iki parçası depodayken kol önceki istasyondan yalnız kalanını alır', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 2), await lotAc(ist.konum, 6)];
    const ust = await ac(8, ist, l1, [2, 6]);
    const l3 = await lotAc(ist.konum, 1);
    const a = await ac(3, ist, l3, [1]);
    const kol = await girissiz({ ...ust, id: await kolAyir(ust.id, 3) });
    await kolAyir(ust.id, 2);
    await alindi(await gecti(yolla(kol.id, 2, l1, { istasyonId: ist.id }, { hedef: yer.depo.id })), 2);
    await lotuBagla(o().sahip, l2, ust.id);
    await almadanSay(a, 3);
    await almadanSay(kol, 3);
    assert.deepEqual(await alinan(kol, ist), [1, 0, 2]);
  });
  test('K18: birer birer, sırayla ve iki lottan sayım', async () => {
    const ist = await istasyon('talasli');
    const [l1, l2] = [await lotAc(ist.konum, 3), await lotAc(ist.konum, 6)];
    const [a, b, c] = [await ac(3, ist, l1, [1]), await ac(4, ist, l1, [2, 2]), await ac(3, ist, l2)];
    await almadanSay(a, 3);
    for (const e of [b, c]) await basla(e.id);
    for (let i = 0; i < 3; i += 1) for (const e of [b, c]) await say(e.id, 1);
    await say(b.id, 1);
    assert.deepEqual([await alinan(b, ist), await alinan(c, ist)], [[4, 0, 0], [3, 0, 0]]);
  });
});
