// 5629: üst işe ayrılmış ürün kırmızıya alınınca ya da sayımı azaltılınca üst iş eksiğini gösterir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '../../cekirdek/kilitlenme.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { partiKaliteDurumuYap } from './servis/hareket.ts';
import { bekleyenEmirler } from './servis/rezerve.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5629 kırmızıya alınan ürün üst işe ayrılmış kalmaz (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = urunHesabiOrtami('stok_ust_ayirma');
  const { o, ac, defter, elleYurut, gonder, istek, kisi, olur, tx, urunuCevir, yer } = t;
  interface Ust { id: number; urun: number; hal: () => Promise<[number, number]> }
  // 7 ürün bekleyen, başka istasyondaki montaj işi. hal: ayrılan ve beklenen.
  const ust = async (e: Emir, adet = 7): Promise<Ust> => {
    const ayrilan = await t.ustEmir(e, adet);
    const { id, urun } = (await o().sahip.tek<{ id: number; urun: number }>('SELECT besledigi_emir_id::int AS id, malzeme_no::int AS urun FROM uretim_emri WHERE id = $1', [e.id]))!;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE uretim_emri_id = $1', [id, yer.kalite.id]);
    return { id, urun, hal: async () => [await ayrilan(), Number((await tx((db) => bekleyenEmirler(db, urun, new Set([id])))).find((b) => b.uretimEmriId === id)?.bekleyen ?? 0n) / 1000] };
  };
  const montajaGonder = async (e: Emir, u: Ust, adet: number) => {
    const y = (await o().sahip.tek<{ p: number; k: number }>("SELECT parti_id::int AS p, konum_id::int AS k FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 AND kalite_durumu = 'serbest' ORDER BY miktar DESC LIMIT 1", [u.urun]))!;
    return gonder({ ...e, id: u.id }, adet, { malzemeId: u.urun, statuId: null, partiId: y.p, kaynak: { konumId: y.k }, hedef: { istasyonId: yer.kalite.id } });
  };
  const alinir = (s: { id: number; surum: number }, adet: number): Promise<unknown> => olur(istek('alan', 'POST', `/stok/teslimler/${String(s.id)}/teslim-al`, { surum: s.surum, alinan: String(adet) }));
  const YEDI = '10+7 20+7 30+7';
  // Testler aynı ürünü kullanır: öncekinden kalan sağlam ürün kırmızıya alınır, ayırmalar silinir.
  const temizle = async (): Promise<void> => {
    const { id } = await kisi('yonetici');
    for (const { p } of await o().sahip.sorgu<{ p: number }>(`SELECT DISTINCT b.parti_id::int AS p FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id
      WHERE b.miktar > 0 AND b.kalite_durumu <> 'red' AND b.parti_id IS NOT NULL`)) await tx((db) => partiKaliteDurumuYap(db, id, { partiId: p, hedef: 'red', aciklama: 'ORN temizlik' }));
    await o().sahip.sorgu('DELETE FROM stok_rezerve');
  };
  const kur = async (olaylar = YEDI, adet = 7): Promise<{ e: Emir; u: Ust }> => { await temizle(); const e = await ac(), u = await ust(e, adet); await elleYurut(e, olaylar); return { e, u }; };

  test('K1, K3, K4, K12, K14: kırmızı olunca eksik görünür; kabulde, şartlı kabulde ve yeni sağlamda tamamlanır', async () => {
    for (const kabul of ['serbest', 'sartli', null] as const) {
      const { e, u } = await kur();
      assert.deepEqual(await u.hal(), [7, 0]);
      await urunuCevir(e, 'red', 'serbest', 3);
      assert.deepEqual(await u.hal(), [4, 3]);
      if (kabul === null) await elleYurut(e, '10+3 20+3 30+3'); else await urunuCevir(e, kabul, 'red', 3);
      assert.deepEqual(await u.hal(), [7, 0], String(kabul));
    }
    await defter();
  });
  test('K2: geç ret ve ara operasyonun kırmızısı da düşürür', async () => {
    for (const olaylar of ['30+4 20+4 10+4 30+3 20+3 10?3 10ret', '10+7 E10r3 30+7 20+7']) {
      const { u } = await kur(olaylar);
      assert.deepEqual(await u.hal(), [4, 3], olaylar);
    }
  });
  test('K9, K11: karar bekleyen düşürmez; ret bir kez düşürür, onay değiştirmez', async () => {
    const { e, u } = await kur();
    await urunuCevir(e, 'karar_bekliyor', 'serbest', 3);
    assert.deepEqual(await u.hal(), [7, 0]);
    await urunuCevir(e, 'serbest', 'karar_bekliyor', 1);
    assert.deepEqual(await u.hal(), [7, 0]);
    await urunuCevir(e, 'red', 'karar_bekliyor', 2);
    assert.deepEqual(await u.hal(), [5, 2]);
  });
  test('K20: bekleyen ürün kabul edilince üst işin eksiği ondan tamamlanır', async () => {
    for (const onay of ['serbest', 'sartli'] as const) {
      const { e, u } = await kur();
      await urunuCevir(e, 'karar_bekliyor', 'serbest', 7);
      await elleYurut(e, '10+4 20+4 30+4');
      assert.deepEqual(await u.hal(), [7, 0], onay);
      await urunuCevir(e, 'red', 'serbest', 1);
      assert.deepEqual(await u.hal(), [6, 1], onay);
      await urunuCevir(e, onay, 'karar_bekliyor', 7);
      assert.deepEqual(await u.hal(), [7, 0], onay);
    }
  });
  test('K5, K15: ayrılmamış serbest karşılıyorsa eksik görünmez; aynı ürünü bekleyen öteki işinki değişmez', async () => {
    const { e, u } = await kur('10+10 20+10 30+10');
    await urunuCevir(e, 'red', 'serbest', 3);
    assert.deepEqual(await u.hal(), [7, 0]);
    await urunuCevir(e, 'red', 'serbest', 2);
    assert.deepEqual(await u.hal(), [5, 2]);
  });
  test('K6: aynı ürünü bekleyen iki üst işten yalnız parçanın beslediği düşer', async () => {
    await temizle();
    const e = await ac(), oteki = await ust(e, 3), u = await ust(e);
    await elleYurut(e, '10+10 20+10 30+10');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 3)', [u.urun, oteki.id]);
    await urunuCevir(e, 'red', 'serbest', 3);
    assert.deepEqual([await u.hal(), await oteki.hal()], [[4, 3], [3, 0]]);
  });
  test('K7, K18: üst işin yanındaki ve ona yola çıkan ayrılı kalır', async () => {
    const a = await kur();
    await alinir(await montajaGonder(a.e, a.u, 5), 5);
    await urunuCevir(a.e, 'red', 'serbest', 3);
    assert.deepEqual(await a.u.hal(), [7, 0], 'montajdaki kırmızı');
    const b = await kur();
    const yolda = await montajaGonder(b.e, b.u, 5);
    await urunuCevir(b.e, 'red', 'serbest', 2);
    assert.deepEqual(await b.u.hal(), [5, 2], 'yoldaki');
    await alinir(yolda, 5);
    assert.deepEqual(await b.u.hal(), [5, 2], 'yoldan alınan');
    await defter();
  });
  test('K18: hepsi kırmızı olsa da üst işin yanındaki ayrılı kalır, yalnız depodaki kadarı düşer', async () => {
    const { e, u } = await kur('10+10 20+10 30+10');
    await alinir(await montajaGonder(e, u, 6), 6);
    for (const adet of [6, 4]) await urunuCevir(e, 'red', 'serbest', adet);
    assert.deepEqual(await u.hal(), [6, 1]);
  });
  test('K17: işe başka yoldan ayrılmış parça, kabul edilen ürünün ayrılmasını engellemez', async () => {
    const { e, u } = await kur('10+3 20+3 30+3');
    await urunuCevir(e, 'red', 'serbest', 3);
    await elleYurut(await ac(), '10+4 20+4 30+4');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 4)', [u.urun, u.id]);
    assert.deepEqual(await u.hal(), [4, 3]);
    await urunuCevir(e, 'serbest', 'red', 3);
    assert.deepEqual(await u.hal(), [7, 0]);
  });
  test('K7: üst işin istasyonunda kırmızıya alınan, kararı verene söylenir', async () => {
    const { e, u } = await kur('30+7 20+7 10+4');
    await alinir(await montajaGonder(e, u, 7), 7);
    const { uyarilar } = await elleYurut(e, '10?3 10ret'), { emirNo } = (await o().vt.tek<{ emirNo: string }>('SELECT emir_no AS "emirNo" FROM uretim_emri WHERE id = $1', [u.id]))!;
    assert.ok(uyarilar.at(-1)!.endsWith(`3 kırmızı ürün ${emirNo} işinin istasyonunda. O işte eksik görünmez; yerine sağlam ürün gönderin.`), uyarilar.at(-1));
    assert.deepEqual(await u.hal(), [7, 0]);
  });
  test('K12, K14: uygunsuzlukta düşer; kullan denince tamamlanır, hurdada eksik kalır, istasyondaki söylenir', async () => {
    for (const [mrb, sonra] of [['Olduğu gibi kullan', [7, 0]], ['Hurda', [4, 3]]] as const) {
      const { e, u } = await kur(), no = `ORN-5629-${String(sonra[0])}`;
      await t.uygunsuzlukAc(no, (await t.urunYeri(e)).partiId, 3);
      assert.deepEqual(await u.hal(), [4, 3], mrb);
      await t.kapat(no, mrb, mrb === 'Hurda' ? [] : (await t.sorulan(no)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
      assert.deepEqual(await u.hal(), sonra, mrb);
    }
    const { e, u } = await kur();
    await alinir(await montajaGonder(e, u, 7), 7);
    const { lot } = (await o().vt.tek<{ lot: string }>('SELECT lot_no AS lot FROM stok_parti WHERE id = $1', [(await t.urunYeri(e)).partiId]))!, c = await t.yaz('ORN-5629-U', { lot, emir: '', miktar: 2 });
    assert.match('uyari' in c ? c.uyari ?? '' : '', /2 kırmızı ürün \S+ işinin istasyonunda\. O işte eksik görünmez; yerine sağlam ürün gönderin\./);
  });
  test('K8: üst iş bölünmüşse düşen toplam kırmızı kadardır', async () => {
    const { e, u } = await kur();
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(u.id)}/partilere-dagit`, { surum: await t.surumu(u.id), partiler: [{ adet: 4 }, { adet: 3 }] }));
    const ayrilanlar = async (): Promise<number[]> => (await o().vt.sorgu<{ m: number }>('SELECT miktar::float AS m FROM stok_rezerve WHERE malzeme_id = $1 ORDER BY uretim_emri_id', [u.urun])).map((r) => r.m);
    assert.deepEqual(await ayrilanlar(), [4, 3]);
    await urunuCevir(e, 'red', 'serbest', 5);
    assert.equal((await ayrilanlar()).reduce((x, m) => x + m, 0), 2);
    await urunuCevir(e, 'serbest', 'red', 5);
    assert.deepEqual(await ayrilanlar(), [4, 3]);
  });
  test('K13, K16: alt iş bitmişken de düşer; üst iş kapanmışsa hiçbir ayırma değişmez, hata olmaz', async () => {
    const { e, u } = await kur();
    for (const op of [10, 20, 30]) await t.bitir(e.id, await t.isEmriNo(e.id, op));
    await urunuCevir(e, 'red', 'serbest', 3);
    assert.deepEqual(await u.hal(), [4, 3]);
    await urunuCevir(e, 'serbest', 'red', 1);
    assert.deepEqual(await u.hal(), [5, 2]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [u.id]);
    await urunuCevir(e, 'red', 'serbest', 2);
    assert.equal((await u.hal())[0], 5);
  });
  test('K19: sayım azaltılınca karşılığı kalmayan da düşer, eksik bir kez sayılır', async () => {
    const { e, u } = await kur();
    await urunuCevir(e, 'red', 'serbest', 3);
    await elleYurut(e, '30-2');
    assert.deepEqual(await u.hal(), [2, 5]);
    await elleYurut(e, '30+2');
    assert.deepEqual(await u.hal(), [4, 3]);
  });
  test('K10: aynı anda kırmızıya alma, sayım ve elle ayırma birbirini kilitlemez, ayrılan serbesti aşmaz', async () => {
    for (let i = 0; i < 4; i += 1) {
      const { e, u } = await kur('10+9 20+9 30+7');
      const yonetici = await kisi('yonetici'), y = await t.urunYeri(e);
      await Promise.all([
        kilitlenmedeYinele(o().vt, (db) => partiKaliteDurumuYap(db, yonetici.id, {
          partiId: y.partiId, hedef: 'red', aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId: y.konumId, statuId: null, kaliteDurumu: 'serbest', miktar: '3' }],
        })), elleYurut(e, '30+2'),
        olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: u.urun, statuId: null, uretimEmriId: u.id, miktar: '1', neden: 'ORN' })),
      ]);
      const serbest = (await o().vt.tek<{ m: number }>("SELECT sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'serbest'", [u.urun]))!.m, [ayrilan] = await u.hal();
      assert.ok(ayrilan <= serbest, `${String(ayrilan)} > ${String(serbest)}`);
    }
    await defter();
  });
});
