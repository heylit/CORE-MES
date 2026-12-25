import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kapaliEmirOrtami } from './kapali-emir-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { rezerveDegistir } from './servis/uretim.ts';

// 5082: üst iş 8 üretir, 3 ve 2 adetlik iki kola bölünür (kendine 3 kalır); C ayrı iştir, 3 parçası vardır. Payından fazla sayan yalnız kendisi
// eksiye düşer. OP 20'nin giriş yeri seçilmemiştir; alınmadan sayılan parça önceki istasyondan düşer (4338). Veriler uydurmadır (ORN-).
describe('stok: bölünen işte fazla sayımın eksisi yalnız sayanındır (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, alindi, almadanSay, ayir, bakiye, basla, bitir, denge, gecti, isAc, istek, istasyon, karar, kisi, kolAyir, lotAc, o, olur, say, statu, tx, yeniFreze, yolla } = kapaliEmirOrtami('stokkolfazla');
  type Ad = 'ust' | 'kol' | 'kardes' | 'c' | 'a';
  const PAY: Record<Ad, number> = { ust: 3, kol: 3, kardes: 2, c: 3, a: 1 };
  const girissiz = async (e: Emir): Promise<Emir> => {
    await o().sahip.sorgu('DELETE FROM rota_is_emri_yeri WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [e.id]);
    return e;
  };
  // Emrin OP 20'ye aldığı, geri alınan düşülmüş: [lotlu, lotsuz (eksi)].
  const alinan = async (e: Emir): Promise<[number, number]> => {
    const r = (await o().vt.tek<{ l: number; s: number }>(`SELECT COALESCE(sum(m) FILTER (WHERE parti_id IS NOT NULL), 0)::float AS l, COALESCE(sum(m) FILTER (WHERE parti_id IS NULL), 0)::float AS s FROM (
        SELECT parti_id, CASE WHEN kaynak_statu_id = $3 THEN miktar ELSE -miktar END AS m FROM stok_hareketi
         WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND $3 IN (kaynak_statu_id, hedef_statu_id) AND kaynak_statu_id IS DISTINCT FROM hedef_statu_id AND kaynak_statu_id IS NOT NULL) x`, [e.id, yer.hm, statu.get(10)]))!;
    return [r.l, r.s];
  };
  const kur = async (g: { baskaEksi?: true; girisli?: true; kolAdimi?: true } = {}): Promise<{ e: Record<Ad, Emir>; ist: Yer; l: number }> => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const l = await lotAc(ist.konum, 20);
    const ac = async (adet: number, uretilen = adet): Promise<Emir> => { const e = await isAc(adet, ist, l, [uretilen], g.kolAdimi ? 4 : undefined); return g.girisli ? e : girissiz(e); };
    const [a, ust, c] = [await ac(3, 1), await ac(8), await ac(3)];
    const kol = { ...ust, id: await kolAyir(ust.id, 3, g.kolAdimi ? 40 : 30) };
    const kardes = { ...ust, id: await kolAyir(ust.id, 2) };
    if (!g.girisli) for (const k of [kol, kardes]) await girissiz(k);
    if (g.baskaEksi) await almadanSay(a, 3);
    return { e: { a, ust, kol, kardes, c }, ist, l };
  };
  // Lotlu alınan pay kadar, eksi yalnız fazlası kadardır.
  const denetle = async (e: Record<Ad, Emir>, fazla: Partial<Record<Ad, number>>, not: string): Promise<void> => {
    const adlar = ['ust', 'kol', 'kardes', 'c'] as const;
    assert.deepEqual(await Promise.all(adlar.map((n) => alinan(e[n]))), adlar.map((n) => [PAY[n], fazla[n] ?? 0]), not);
  };
  const hepsiSay = async (e: Record<Ad, Emir>, sira: readonly Ad[], fazla: Partial<Record<Ad, number>>): Promise<void> => {
    for (const n of sira) await almadanSay(e[n], PAY[n] + (fazla[n] ?? 0));
  };

  test('K1, K2: kol bir fazla sayar; kardeşi, üstü ve öteki iş hangi sırayla sayarsa saysın kendi parçasını alır', async () => {
    for (const sira of [['kol', 'kardes', 'ust', 'c'], ['kol', 'c', 'ust', 'kardes'], ['ust', 'kol', 'kardes', 'c']] as const) {
      const { e } = await kur();
      await hepsiSay(e, sira, { kol: 1 });
      await denetle(e, { kol: 1 }, sira.join());
      await denge();
    }
  });
  test('K3, E2: üst fazla sayınca da, iki emir birden fazla sayınca da eksi yalnız onlarındır', async () => {
    for (const fazla of [{ ust: 1 }, { kol: 2, kardes: 1 }] as Partial<Record<Ad, number>>[]) {
      const { e } = await kur();
      await hepsiSay(e, ['ust', 'kol', 'kardes', 'c'], fazla);
      await denetle(e, fazla, JSON.stringify(fazla));
    }
  });
  test('K8: başka iş de eksideyken fazla sayan kol kardeşini kesmez', async () => {
    const { e } = await kur({ baskaEksi: true });
    await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], { kol: 1 });
    await denetle(e, { kol: 1 }, 'başka iş ekside');
  });
  test('K4: fazla sayan kol adımını bitirip eksisi üste geçse de üst kendi üçünü lotuyla sayar', async () => {
    const { e } = await kur();
    await almadanSay(e.kol, 4);
    await bitir(e.kol.id);
    await almadanSay(e.kardes, 2);
    await bitir(e.kardes.id);
    await almadanSay(e.ust, 3);
    const l = [await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)];
    assert.deepEqual(l, [[3, 0], [3, 1], [2, 0]]);
    await denge();
  });
  test('E3: fazlanın biri hurdaysa da eksi yalnız o koldadır', async () => {
    const { e } = await kur();
    await basla(e.kol.id);
    await say(e.kol.id, 1, 'hurda');
    await say(e.kol.id, 3);
    await hepsiSay(e, ['kardes', 'ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'hurda');
  });
  test('E1: üstün teslim alınan parçası fazla sayan kolun eksisini kapatmaz', async () => {
    const { e, ist, l } = await kur();
    await almadanSay(e.kardes, 4);
    await alindi(await gecti(yolla(e.ust.id, 2, l, { istasyonId: ist.id })), 2);
    assert.deepEqual([await alinan(e.kardes), await bakiye(yer.freze.konum, l)], [[2, 2], 2]);
    await hepsiSay(e, ['kol', 'ust', 'c'], {});
    await denetle(e, { kardes: 2 }, 'üst getirmiş');
    await denge();
  });
  test('K9: fazla sayım düzeltilince yalnız kolun eksisi kapanır', async () => {
    const { e } = await kur();
    await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], { kol: 1 });
    await say(e.kol.id, -1);
    await denetle(e, {}, 'düzeltildi');
    assert.equal(await bakiye(yer.freze.konum, null), 0);
    await denge();
  });
  test('E7: kol fazla, kardeşi payı kadar aynı anda sayar', async () => {
    const { e } = await kur();
    for (const n of ['kol', 'kardes'] as const) await basla(e[n].id);
    await Promise.all([say(e.kol.id, 4), say(e.kardes.id, 2)]);
    await hepsiSay(e, ['ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'aynı anda');
  });
  test('K7: kolun kolu fazla sayınca kolun, üstün ve kardeşin parçası onlarındır', async () => {
    const { e } = await kur({ kolAdimi: true });
    const torun = await girissiz({ ...e.kol, id: await kolAyir(e.kol.id, 1) });
    await almadanSay(torun, 2);
    for (const [n, adet] of [['kol', 2], ['kardes', 2], ['ust', 3], ['c', 3]] as const) await almadanSay(e[n], adet);
    assert.deepEqual([await alinan(torun), await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust), await alinan(e.c)], [[1, 1], [2, 0], [2, 0], [3, 0], [3, 0]]);
    await denge();
  });
  test('K10: fazla sayan kolun eksisi için kardeşinin parçası gönderilemez', async () => {
    const { e, ist, l } = await kur();
    await almadanSay(e.kol, 4);
    const r = await yolla(e.kol.id, 1, l, { istasyonId: ist.id });
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    await alindi(await gecti(yolla(e.kardes.id, 2, l, { istasyonId: ist.id })), 2);
    assert.deepEqual([await alinan(e.kol), await bakiye(yer.freze.konum, l)], [[3, 1], 2]);
    await hepsiSay(e, ['kardes', 'ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'gönderilmiş');
  });
  test('E9: kardeşinin kaldırılan ayrılanı fazla sayan kola geçmez', async () => {
    const { e } = await kur();
    await almadanSay(e.kol, 4);
    const k = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.kardes.id, miktar: '1', neden: 'Deneme' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.deepEqual(await alinan(e.kol), [3, 1]);
    for (const n of ['ust', 'c'] as const) await almadanSay(e[n], 3);
    assert.deepEqual([await alinan(e.ust), await alinan(e.c), await alinan(e.kol)], [[3, 0], [3, 0], [3, 1]]);
    await denge();
  });
  // Giriş yeri seçili adımda getirilmeden sayılan eksidir; getirilen ayrılandan, öteki emirlerin payını kesmeden sayılır.
  const getir = async (e: Emir, n: number, ist: Yer, l: number): Promise<void> => { await alindi(await gecti(yolla(e.id, n, l, { istasyonId: ist.id })), n); };
  test('fazla sayım yokken üstün getirdiği parça kollara ayrılmış sayılmaz', async () => {
    for (const dilimler of [[3], [1, 2]]) {
      const { e, ist, l } = await kur({ girisli: true });
      await basla(e.ust.id);
      for (const n of dilimler) { await getir(e.ust, n, ist, l); await say(e.ust.id, n); }
      for (const n of ['kol', 'kardes', 'c'] as const) { await getir(e[n], PAY[n], ist, l); await almadanSay(e[n], PAY[n]); }
      await denetle(e, {}, dilimler.join());
      await denge();
    }
  });
  test('üst saydıktan sonra bir parçası reddedilirse eksi bir parçayı geçmez', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await getir(e.ust, 3, ist, l);
    await almadanSay(e.ust, 3);
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'red', miktar: 1000n, aciklama: 'ORN' }));
    await almadanSay(e.kol, 3);
    await getir(e.kol, 2, ist, l);
    await getir(e.kardes, 2, ist, l);
    await almadanSay(e.kardes, 2);
    assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 0], [2, 1], [2, 0]]);
    await denge();
  });
  test('kardeşe başka işten fazladan parça ayrılmışken kolun haklı eksisi kapanır', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.c.id, miktar: '1', neden: 'Deneme' }));
    // Rezerve ucu deneme ürününün rotasını tanımaz; aynı yazım servisle yapılır. Uç gibi, yalnız ayrılmamış kadarı ayrılır.
    await tx((db) => rezerveDegistir(db, { malzemeId: yer.hm, statuId: statu.get(10)!, uretimEmriId: e.kardes.id, fark: 1000n }));
    await almadanSay(e.kol, 3);
    await getir(e.ust, 3, ist, l);
    await getir(e.kardes, 2, ist, l);
    await almadanSay(e.ust, 3);
    await almadanSay(e.kardes, 2);
    assert.deepEqual([await alinan(e.kol), await alinan(e.ust), await alinan(e.kardes)], [[3, 0], [3, 0], [2, 0]]);
    await denge();
  });
  test('boşta kalan parça iki bölünmüş işe birden sayılmaz; ikinci işin fazla sayan kolu kardeşini kesmez', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    const b = await isAc(8, ist, l);
    const bKol = { ...b, id: await kolAyir(b.id, 3) };
    const bKardes = { ...b, id: await kolAyir(b.id, 2) };
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.c.id, miktar: '1', neden: 'Deneme' }));
    await tx((db) => rezerveDegistir(db, { malzemeId: yer.hm, statuId: statu.get(10)!, uretimEmriId: e.kardes.id, fark: 1000n }));
    await almadanSay(e.kol, 4);
    await almadanSay(bKol, 4);
    for (const [x, n] of [[e.ust, 3], [e.kardes, 2], [b, 3], [bKardes, 2]] as const) { await getir(x, n, ist, l); await almadanSay(x, n); }
    assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 0], [3, 1], [2, 0]]);
    assert.deepEqual([await alinan(b), await alinan(bKol), await alinan(bKardes)], [[3, 0], [3, 1], [2, 0]]);
    await denge();
  });
  // 5092: fazla sayan, ailesindeki ötekilerin parçasını boş parçanın hakkıyla ya da üstün getirdiğinden almaz.
  const ayrilaniKaldir = (e: Emir, miktar: string): Promise<unknown> => olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.id, miktar, neden: 'Deneme' }));
  test('F2: stokta hiçbir işe ayrılmamış parça dururken fazla sayan kol kardeşinin ve üstünün parçasını almaz', async () => {
    for (const sira of [['kol', 'ust', 'kardes'], ['kol', 'kardes', 'ust'], ['kardes', 'ust', 'kol']] as const) {
      const { e } = await kur();
      await ayrilaniKaldir(e.c, '1');
      await hepsiSay(e, sira, { kol: 1 });
      assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 0], [3, 1], [2, 0]], sira.join());
      await denge();
    }
  });
  // İstasyonda yetmeyen hurda eksiye yazılmaz (3340): kolun dördüncüsü düşmez, üst de kardeş de kendi parçasını bulur.
  test('F2: boş parça dururken kolun fazla hurdası kardeşinin ya da üstünün parçasından düşmez', async () => {
    const { e } = await kur();
    await ayrilaniKaldir(e.c, '1');
    await almadanSay(e.kol, 3);
    await say(e.kol.id, 1, 'hurda');
    await hepsiSay(e, ['kardes', 'ust'], {});
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust)], [[3, 0], [2, 0], [3, 0]]);
    await denge();
  });
  test('F3: üst parçasını getirmişken, kardeşinden önce fazla sayan kol üstün getirdiğini almaz', async () => {
    for (const getirilen of [1, 3]) {
      const { e, ist, l } = await kur();
      await getir(e.ust, getirilen, ist, l);
      await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], { kol: 1 });
      await denetle(e, { kol: 1 }, `getirilen ${String(getirilen)}`);
      await denge();
    }
  });
  test('F5: ailede kimseye ayrılmamış parça varken fazla sayan kol onu lotuyla alır', async () => {
    const { e } = await kur();
    await ayrilaniKaldir(e.ust, '1');
    await almadanSay(e.kol, 4);
    await almadanSay(e.kardes, 2);
    await almadanSay(e.c, 3);
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.c)], [[4, 0], [2, 0], [3, 0]]);
    await denge();
  });
  test('şartlı parça ve azaltılmış ayrılan birlikteyken payı kadar sayan kimse eksiye düşmez', async () => {
    const { e, ist, l } = await kur();
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'sartli', miktar: 2000n, aciklama: 'ORN' }));
    await ayrilaniKaldir(e.kol, '1');
    await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], {});
    await denetle(e, {}, 'şartlı');
    await denge();
  });
  // Üstün getirdiği kolun eksisini kapatmış olabilir; her emir gönderebildiği kadarını getirir.
  const getirebildigi = async (e: Emir, n: number, ist: Yer, l: number): Promise<void> => {
    for (let m = n; m > 0; m--) {
      const c = await yolla(e.id, m, l, { istasyonId: ist.id });
      if (c.durum === 200) { await alindi(c.govde.teslim, m); return; }
    }
  };
  test('F1: hepsi teslim almadan saymışken fazla sayanın eksisi, parçalar hangi sırayla gelirse gelsin ötekilerin karşılığını almaz', async () => {
    for (const [fazla, gelis] of [['kol', ['kol', 'kardes', 'ust']], ['kol', ['ust', 'kardes', 'kol']], ['kardes', ['kardes', 'kol', 'ust']], ['ust', ['ust', 'kol', 'kardes']]] as const) {
      const { e, ist, l } = await kur({ girisli: true });
      await hepsiSay(e, ['kol', 'kardes', 'ust'], { [fazla]: 1 });
      for (const n of gelis) await getirebildigi(e[n], PAY[n], ist, l);
      await getir(e.c, 3, ist, l);
      await almadanSay(e.c, 3);
      await denetle(e, { [fazla]: 1 }, `${fazla}: ${gelis.join()}`);
      await denge();
    }
  });
  test('F1: üst almadan fazla saymışken henüz saymamış kolların parçası üstün eksisini kapatmaz', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await almadanSay(e.ust, 4);
    for (const n of ['ust', 'kol', 'kardes', 'c'] as const) await getirebildigi(e[n], PAY[n], ist, l);
    await hepsiSay(e, ['kol', 'kardes', 'c'], {});
    await denetle(e, { ust: 1 }, 'yalnız üst saymış');
    await denge();
  });
  test('F1: kolun kolu da almadan saymışken kolun fazlası onun karşılığını almaz', async () => {
    const { e, ist, l } = await kur({ girisli: true, kolAdimi: true });
    const torun = { ...e.kol, id: await kolAyir(e.kol.id, 1) };
    await almadanSay(e.kol, 3);
    await almadanSay(torun, 1);
    await almadanSay(e.kardes, 2);
    for (const [x, n] of [[e.kol, 2], [torun, 1], [e.kardes, 2], [e.ust, 3]] as const) await getir(x, n, ist, l);
    await almadanSay(e.ust, 3);
    assert.deepEqual([await alinan(e.kol), await alinan(torun), await alinan(e.kardes), await alinan(e.ust)], [[2, 1], [1, 0], [2, 0], [3, 0]]);
    await denge();
  });
  test('F1: ailenin bir parçası reddedilmişse eksi, fazla sayım ile reddedilen kadardır', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'red', miktar: 1000n, aciklama: 'ORN' }));
    await hepsiSay(e, ['kol', 'kardes', 'ust'], { kol: 1 });
    await getirebildigi(e.kol, 3, ist, l);
    await getirebildigi(e.kardes, 2, ist, l);
    await getirebildigi(e.ust, 2, ist, l);
    const l3 = [await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust)];
    assert.deepEqual([l3.reduce((t, x) => t + x[0], 0), l3.reduce((t, x) => t + x[1], 0), l3[0]![1] >= 1], [7, 2, true], JSON.stringify(l3));
    await denge();
  });
  test('F1: üç emir birden almadan fazla sayınca her birinin eksisi kendi fazlası kadardır', async () => {
    const fazla = { kol: 1, kardes: 2, ust: 1 };
    for (const sira of [['kol', 'kardes', 'ust'], ['ust', 'kardes', 'kol']] as const) {
      const { e, ist, l } = await kur({ girisli: true });
      await hepsiSay(e, sira, fazla);
      for (const n of sira) await getirebildigi(e[n], PAY[n], ist, l);
      await getir(e.c, 3, ist, l);
      await almadanSay(e.c, 3);
      await denetle(e, fazla, sira.join());
      await denge();
    }
  });
  test('F2: boş parça dururken kol fazla, kardeşi ve üstü payı kadar aynı anda sayar', async () => {
    const { e } = await kur();
    await ayrilaniKaldir(e.c, '1');
    for (const n of ['kol', 'kardes', 'ust'] as const) await basla(e[n].id);
    await Promise.all([say(e.kol.id, 4), say(e.kardes.id, 2), say(e.ust.id, 3)]);
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust)], [[3, 1], [2, 0], [3, 0]]);
    await denge();
  });
  test('F2: üstün bir parçası reddedilmişken boş parça durur; fazla sayan üst kollarının parçasını almaz', async () => {
    const { e, ist, l } = await kur();
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'red', miktar: 1000n, aciklama: 'ORN' }));
    await ayrilaniKaldir(e.c, '1');
    await hepsiSay(e, ['ust', 'kol', 'kardes'], { ust: 1 });
    assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 1], [3, 0], [2, 0]]);
    await denge();
  });
  test('sayımı azaltıp yeniden artıran kol da kardeşi de kendi payını lotuyla alır', async () => {
    const { e } = await kur();
    await almadanSay(e.kol, 4);
    await almadanSay(e.kardes, 2);
    for (const [n, fark] of [['kardes', -1], ['kol', -2], ['kardes', 1], ['kol', 2]] as const) await say(e[n].id, fark);
    await hepsiSay(e, ['ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'azaltıp artırmış');
    await denge();
  });
  test('payının son parçasını hatalı ayıran kolun hurdası, ötekiler saydıktan sonra karara bağlanınca eksi yazılmaz', async () => {
    const { e } = await kur();
    await basla(e.kol.id);
    await say(e.kol.id, 2);
    const h = await ayir(e.kol.id, 1);
    await hepsiSay(e, ['kardes', 'ust', 'c'], {});
    await karar(h, 'hurda');
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust), await alinan(e.c)], [[2, 0], [2, 0], [3, 0], [3, 0]]);
    assert.equal(await bakiye(yer.freze.konum, null), 0);
    await denge();
  });
  test('K5, K6, E6: payı kadar almadan sayan kolun eksisi üstün parçası gelince kapanır; kardeşinin fazlası kapanmaz', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await almadanSay(e.kol, 3);
    await almadanSay(e.kardes, 3);
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes)], [[0, 3], [0, 3]]);
    await alindi(await gecti(yolla(e.kol.id, 3, l, { istasyonId: ist.id })), 3);
    await alindi(await gecti(yolla(e.kardes.id, 2, l, { istasyonId: ist.id })), 2);
    await alindi(await gecti(yolla(e.ust.id, 3, l, { istasyonId: ist.id })), 3);
    await almadanSay(e.ust, 3);
    assert.deepEqual([await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust)], [[3, 0], [2, 1], [3, 0]]);
    await denge();
  });
});
