import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { UretimHazirligiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { isEmriMalzemeHazirliklari } from './disari.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { hamPaylariniOku } from './servis/ham-payi.ts';
import { kararEksisiOrtami, type Emir } from './karar-eksisi-ortak.test.ts';
import { adimNeredenYerleri, adimYerOzetleri } from './uretim-akisi.ts';

// 4866 (kullanıcı 23.12): bir emir için istasyona getirilen hammaddeyi başka emir harcayamaz; harcayan emir eksiye düşer. Emirsiz gelen,
// ihtiyaç fazlası ve kapanmış emirden artan ortaktır.
describe('stok: istasyondaki hammaddenin emir payı (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, ayir, basla, bitir, denge, emirAc, gonder, istasyon, istek, karar, kart, kisi, kisiler, makineEkle, o, olur, say, tx, yeniFreze } = kararEksisiOrtami('stok_ham_payi');
  type Yer = Awaited<ReturnType<typeof istasyon>>;

  const ham = async (ist: Yer): Promise<[number, number]> => {
    const r = await o().vt.tek<{ l: number; s: number }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::float AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::float AS s
         FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL`, [yer.hm, ist.konum]);
    return [r!.l, r!.s];
  };
  // Emirler aynı torna istasyonunda, aynı hammaddeyle; hammadde depodadır.
  const emirler = async (...adetler: number[]): Promise<Emir[]> => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const l: Emir[] = [];
    for (const adet of adetler) {
      const e = await emirAc(adet, { ist, hamYeri: yer.depo, ...(l[0] ? { parti: l[0].parti } : {}) });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, await makineEkle(ist.id)]);
      l.push(e);
    }
    return l;
  };
  const yola = (e: Emir, miktar: number, emirli = true) => gonder(e, miktar, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id }, ...(emirli ? {} : { uretimEmriId: null }) });
  const getir = async (e: Emir, miktar: number, emirli = true): Promise<void> => alindi(await yola(e, miktar, emirli), miktar);
  const makineSay = async (id: number, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' }));
  };
  const surumu = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
  const hazirlik = async (e: Emir): Promise<UretimHazirligiCevabi> => olur(istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { istasyonId: e.ist.id, uretimEmriId: e.id }));

  const adet = (id: number, n: number) => o().sahip.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [id, n]);

  test('Z11: B, A için getirilen hammaddeyi harcayamaz, eksiye düşer; kendi teslimiyle kapanır, A kendi dördünü harcar', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    const t = await yola(b, 3);
    await basla(b.id);
    await say(b.id, 3);
    assert.deepEqual(await ham(a.ist), [4, -3]);
    await alindi(t, 3);
    assert.deepEqual(await ham(a.ist), [4, 0]);
    await bitir(b.id);
    await basla(a.id);
    await say(a.id, 4);
    assert.deepEqual(await ham(a.ist), [0, 0]);
    await denge();
  });
  test('okutulan refakat kartının lotunda da başka emrin payı korunur', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await getir(b, 1);
    const kart = (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: b.id, partiId: b.parti }))).refakat.id;
    const op = await kisi('operator');
    await basla(b.id);
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, b.id, sayimGovdesi.parse({ tur: 'saglam', adet: 3, refakatPartisiId: kart }), { ilkParca: 'gerekmez' })));
    assert.deepEqual(await ham(a.ist), [4, -2]);
  });
  test('lotsuz hammaddede de paylar korunur; harcayanın eksisi aynı satırda durur, sonraki teslimle kapanır', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await o().sahip.sorgu(`WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
        h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, miktar, giris_kaynagi, kisi_id) VALUES ('giris', $1, $2, 20, 'mal_kabul', $3) RETURNING id),
        x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
      INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 20, now())`, [yer.hm, yer.depo.konum, kisiler.get('yonetici')]);
    const lotsuz = (e: Emir, n: number) => gonder(e, n, { statuId: null, partiId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } });
    await alindi(await lotsuz(a, 4), 4);
    await basla(b.id);
    await say(b.id, 3);
    await alindi(await lotsuz(b, 3), 3);
    await bitir(b.id);
    await basla(a.id);
    await say(a.id, 4);
    assert.deepEqual(await ham(a.ist), [0, 0]);
  });
  test('ortak hammadde önce biter, sonra eksi; emir kendi payını ortaktan önce harcar', async () => {
    const [a, b] = await emirler(4, 6) as [Emir, Emir];
    await getir(a, 4);
    await getir(a, 5, false);
    await basla(b.id);
    await say(b.id, 3);
    assert.deepEqual(await ham(a.ist), [6, 0]);
    await say(b.id, 3);
    assert.deepEqual(await ham(a.ist), [4, -1]);
    await bitir(b.id);
    await basla(a.id);
    await say(a.id, 4);
    assert.deepEqual(await ham(a.ist), [0, -1]);
    const [c, d] = await emirler(4, 5) as [Emir, Emir];
    await getir(c, 4);
    await getir(c, 5, false);
    await basla(c.id);
    await say(c.id, 4);
    await bitir(c.id);
    await basla(d.id);
    await say(d.id, 5);
    assert.deepEqual(await ham(c.ist), [0, 0], 'C kendininkini harcadı, ortak beşi durdu');
  });
  test('ihtiyaçtan fazlası ortaktır; A saydıkça payı kalan ihtiyacına iner, kapanınca artanı ortak olur', async () => {
    const [a, b] = await emirler(4, 8) as [Emir, Emir];
    await getir(a, 10);
    await basla(b.id);
    await say(b.id, 6);
    assert.deepEqual(await ham(a.ist), [4, 0]);
    await say(b.id, 1);
    assert.deepEqual(await ham(a.ist), [4, -1]);
    const [c, d] = await emirler(4, 4) as [Emir, Emir];
    await getir(c, 4);
    await basla(c.id);
    await say(c.id, 2);
    await basla(d.id);
    await say(d.id, 1);
    assert.deepEqual(await ham(c.ist), [2, -1], 'C’nin kalan ikisi durur');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', bitis = now(), saglam_adet = 2 WHERE id = $1", [c.id]);
    await say(d.id, 2);
    assert.deepEqual(await ham(c.ist), [0, -1], 'C kapandı, ikisi ortaktır');
  });
  test('kapanmış işten artan ortaktır, iki lot ve iki istasyonda sınır bir kez uygulanır', async () => {
    const [a, b] = await emirler(4, 9) as [Emir, Emir];
    const oteki = await istasyon('talasli');
    await getir(a, 4);
    await alindi(await gonder(a, 4, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: oteki.id } }), 4);
    const pay = await tx((db) => hamPaylariniOku(db, [{ malzemeId: yer.hm, emirler: [b.id] }]));
    const satir = (ist: Yer) => pay({ malzemeId: yer.hm, konumId: ist.konum, partiId: a.parti, kaliteDurumu: 'serbest' }, [b.id]);
    assert.deepEqual([satir(a.ist), satir(oteki)], [{ kendi: 0n, ortak: 0n }, { kendi: 0n, ortak: 4000n }], 'toplam dördü korunur, ilk giren önce');
  });
  test('üstün hammaddesini kol, kolunkini üst harcar; kol harcayıp kapansa da kalanı başkasına açılmaz', async () => {
    const [a, b] = await emirler(4, 4) as [Emir, Emir];
    await getir(a, 4);
    const c = await olur(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(a.id)}/bol`, { adimSira: 1, adet: 2, surum: await surumu(a.id), birlesmeOpNo: 20 }));
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 10', [c.altEmirId, await makineEkle(a.ist.id), a.ist.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [c.altEmirId, a.ist.id]);
    await basla(c.altEmirId);
    await say(c.altEmirId, 2);
    assert.deepEqual(await ham(a.ist), [2, 0], 'kol üstün payından harcar');
    await bitir(c.altEmirId);
    await basla(b.id);
    await say(b.id, 2);
    assert.deepEqual(await ham(a.ist), [2, -2], 'kalan ikisi A nın');
  });
  test('iş bölününce payı kolların toplam ihtiyacına göre korunur; kapanan kolun harcadığı düşer, sonra gelen ortak başkasına açıktır', async () => {
    const [a, b] = await emirler(4, 9) as [Emir, Emir];
    await getir(a, 4);
    const kol = (await olur(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(a.id)}/bol`, { adimSira: 1, adet: 2, surum: await surumu(a.id), birlesmeOpNo: 20 }))).altEmirId;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 10', [kol, await makineEkle(a.ist.id), a.ist.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [kol, a.ist.id]);
    await basla(b.id);
    await say(b.id, 1);
    assert.deepEqual(await ham(a.ist), [4, -1], 'dördü de A nın işinindir');
    await basla(kol);
    await say(kol, 2);
    await bitir(kol);
    await getir(b, 4, false);
    await say(b.id, 4);
    assert.deepEqual(await ham(a.ist), [2, -1], 'kolun harcadığı A nın payından gitti, ortak dördü B harcadı');
  });
  test('ihtiyacından fazla getirilmiş işin saydığı kalan ihtiyacından düşer; artan ortaktır', async () => {
    const [a, b] = await emirler(4, 5) as [Emir, Emir];
    await getir(a, 8);
    await basla(a.id);
    await say(a.id, 2);
    await basla(b.id);
    await say(b.id, 4);
    assert.deepEqual(await ham(a.ist), [2, 0]);
    await say(b.id, 1);
    assert.deepEqual(await ham(a.ist), [2, -1]);
  });
  for (const yol of ['terminal', 'karar', 'makine'] as const) {
    test(`${yol}: hurda ve makine sayımı da başka emrin hammaddesini harcamaz; sayım yazılır`, async () => {
      const [a, b] = await emirler(4, 3) as [Emir, Emir];
      await getir(a, 4);
      await basla(b.id);
      if (yol === 'terminal') await say(b.id, 1, 'hurda'); else if (yol === 'karar') await karar(await ayir(b.id, 1), 'hurda'); else await makineSay(b.id, 1);
      assert.deepEqual(await ham(a.ist), [4, -1]);
      if (yol !== 'karar') {
        if (yol === 'terminal') await say(b.id, -1, 'hurda'); else await makineSay(b.id, -1);
        assert.deepEqual(await ham(a.ist), [4, 0], 'geri alınan sayım eksiyi kapatır');
      }
      await denge();
    });
  }
  test('"Malzeme istasyonda yok" Durdur iken sayım yazılmaz, stok değişmez', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await basla(b.id);
    await o().sahip.sorgu(`UPDATE ayar SET deger = '"durdur"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`);
    try { await assert.rejects(say(b.id, 1), /başka emre ayrılı|istasyonda/u); } finally { await o().sahip.sorgu(`UPDATE ayar SET deger = '"gec"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`); }
    assert.deepEqual(await ham(a.ist), [4, 0]);
  });
  test('başlatma hazırlığı B için eksik der, isteği B nin ihtiyacı kadar açar; A hazırdır', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    const h = await hazirlik(b);
    assert.deepEqual(h.eksikler.map((x) => [x.istasyonda, x.istek !== null]), [['0', true]]);
    assert.equal(Number((await o().vt.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_malzeme_istegi WHERE uretim_emri_id = $1', [b.id]))!.m), 3);
    assert.deepEqual((await hazirlik(a)).eksikler, []);
  });
  test('sayım azaltılınca parça A nın payına döner, B ye açılmaz', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await basla(a.id);
    await say(a.id, 3);
    await say(a.id, -1);
    assert.deepEqual(await ham(a.ist), [2, 0]);
    await basla(b.id);
    await say(b.id, 1);
    assert.deepEqual(await ham(a.ist), [2, -1]);
  });
  test('kimin olduğu yazılmadan çıkan malzemeden sonra pay duranı aşmaz: ortak kalmaz, B alamaz, A kalanı harcar', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await alindi(await gonder(a, 3, { statuId: null, kaynak: { istasyonId: a.ist.id }, hedef: { istasyonId: yer.depo.id }, uretimEmriId: null }), 3);
    assert.deepEqual(await ham(a.ist), [1, 0]);
    await basla(b.id);
    await say(b.id, 1);
    assert.deepEqual(await ham(a.ist), [1, -1]);
    await basla(a.id);
    await say(a.id, 4);
    assert.deepEqual(await ham(a.ist), [0, -4]);
  });
  for (const aSayar of [true, false]) {
    test(`iki emir aynı anda ortak kalanı isterse biri alır, öteki yeniden sayar; pay sahibi ${aSayar ? 'aynı anda sayar, hata almaz' : 'saymıyorken de payı durur'}`, async () => {
      const [a, b, c] = await emirler(4, 3, 3) as [Emir, Emir, Emir];
      await getir(a, 4);
      await getir(a, 2, false);
      for (const e of [a, b, c]) await basla(e.id);
      let isler: Promise<PromiseSettledResult<void>[]>;
      await tx(async (db) => {
        await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
        const sayimlar = [say(b.id, 2), say(c.id, 2), ...(aSayar ? [say(a.id, 4)] : [])];
        isler = Promise.allSettled(sayimlar);
        await kilitteBekleyenler(o().sahip, pid, sayimlar.length);
      });
      const [bs, cs, as = 'tamam'] = (await isler!).map((r) => (r.status === 'rejected' ? String(r.reason) : 'tamam'));
      assert.equal(as, 'tamam');
      assert.deepEqual([bs, cs].filter((x) => x === 'tamam'), ['tamam'], JSON.stringify([bs, cs]));
      assert.match([bs, cs].find((x) => x !== 'tamam')!, /yeniden sayın/u);
      assert.deepEqual(await ham(a.ist), [aSayar ? 0 : 4, 0]);
    });
  }
  test('kesirli hammadde ve bir hurdalı emir: hurda ihtiyacı düşürmez, artık ortaktır', async () => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const a = await emirAc(4, { ist, hamYeri: yer.depo, birim: '2.5' });
    const b = await emirAc(4, { ist, hamYeri: yer.depo, birim: '2.5', parti: a.parti });
    for (const e of [a, b]) await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, await makineEkle(ist.id)]);
    await getir(a, 13);
    await basla(a.id);
    await say(a.id, 1, 'hurda');
    assert.deepEqual(await ham(ist), [10.5, 0]);
    await basla(b.id);
    await say(b.id, 1);
    assert.deepEqual(await ham(ist), [10, -2], 'A nın on kilosu durur, yarım kilo ortaktır');
  });
  test('hammadde yoldayken ilk adımda sayılan hurda sağlam sayılmış parçayı azaltmaz; hammadde bitince sayılmış parçadan gider', async () => {
    const [a] = await emirler(3) as [Emir];
    const islenmis = async (): Promise<number> => (await o().vt.tek<{ m: number }>(
      'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [yer.hm]))!.m;
    const t = await yola(a, 3);
    await basla(a.id);
    await say(a.id, 2);
    await say(a.id, 1, 'hurda');
    assert.deepEqual([await islenmis(), await ham(a.ist)], [2, [0, -3]]);
    await alindi(t, 3);
    assert.deepEqual([await islenmis(), await ham(a.ist)], [2, [0, 0]]);
    await say(a.id, 1, 'hurda');
    assert.deepEqual([await islenmis(), await ham(a.ist)], [1, [0, 0]], 'sayılmış parça sonradan hurda çıktı');
    await yola(a, 1);
    await say(a.id, 1);
    await say(a.id, 1, 'hurda');
    assert.deepEqual([await islenmis(), await ham(a.ist)], [1, [0, -1]], 'yola çıkanın hepsi sayıldı: hurda sayılmış parçadır');
  });
  test('emrin adedi değişince payı kalan ihtiyacına göre yeniden bulunur; ortaktan harcanan geri istenmez', async () => {
    const [a, b] = await emirler(4, 2) as [Emir, Emir];
    await getir(a, 4);
    await adet(a.id, 2);
    await basla(b.id);
    await say(b.id, 2);
    assert.deepEqual(await ham(a.ist), [2, 0], 'A iki parçaya indi, ikisi ortaktır');
    await adet(a.id, 4);
    await basla(a.id);
    await say(a.id, 4);
    assert.deepEqual(await ham(a.ist), [0, -2]);
  });
  test('hatalı ayrılan parçanın kolu ana emrin hammaddesini harcar, başka emrinkini harcamaz', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await getir(b, 1);
    await basla(b.id);
    await say(b.id, 1);
    await karar(await ayir(b.id, 1), 'kabul');
    assert.deepEqual(await ham(a.ist), [4, -1]);
    await bitir(b.id);
    await basla(a.id);
    await karar(await ayir(a.id, 1), 'kabul');
    assert.deepEqual(await ham(a.ist), [3, -1]);
  });
  for (const once of ['depoda', 'istasyonda'] as const) {
    test(`şartlı kabul edilen hammadde de emrinindir (karar ${once} verildi); red parça pay sayılmaz`, async () => {
      const [a, b] = await emirler(4, 6) as [Emir, Emir];
      const karari = (konumId: number, hedef: 'sartli' | 'red', miktar: bigint) => tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
        malzemeId: yer.hm, konumId, partiId: a.parti, statuId: null, kaynak: 'serbest', hedef, miktar, uretimEmriId: null, aciklama: 'ORN karar' }));
      if (once === 'depoda') {
        await karari(yer.depo.konum, 'sartli', 4000n);
        await alindi(await gonder(a, 4, { statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: a.ist.id }, kaliteDurumu: 'sartli' }), 4);
      } else {
        await getir(a, 4);
        await karari(a.ist.konum, 'sartli', 4000n);
      }
      const pay = await tx((db) => hamPaylariniOku(db, [{ malzemeId: yer.hm, emirler: [b.id] }]));
      assert.deepEqual(pay({ malzemeId: yer.hm, konumId: a.ist.konum, partiId: a.parti, kaliteDurumu: 'sartli' }, [b.id]), { kendi: 0n, ortak: 0n });
      await getir(b, 1, false);
      await basla(b.id);
      await say(b.id, 3);
      assert.deepEqual(await ham(a.ist), [4, -2], 'A nın şartlı dördü durur, B ortak birini harcar');
      await basla(a.id);
      await say(a.id, 4);
      assert.deepEqual(await ham(a.ist), [0, -2]);
      await getir(a, 2);
      await karari(a.ist.konum, 'red', 2000n);
      await say(b.id, 1);
      assert.deepEqual(await ham(a.ist), [1, -2], 'red parça bölünmez, bugünkü gibi uyarıyla düşer');
      await denge();
    });
  }
  test('hammaddesi kayda girmeden işlenen emirde ilk adım hurdası da hammaddeden düşer, sayılmış sağlam parça durur', async () => {
    const [a, b] = await emirler(4, 4) as [Emir, Emir];
    const islenmis = async (): Promise<number> => (await o().vt.tek<{ m: number }>(
      'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL', [yer.hm]))!.m;
    await getir(a, 4);
    await basla(b.id);
    await say(b.id, 3);
    await say(b.id, 1, 'hurda');
    assert.deepEqual([await islenmis(), await ham(a.ist)], [3, [4, -4]]);
    // Eksiye düşülemeyen ayarda hurda kaybolmaz: sayılmış parçadan gider.
    await o().sahip.sorgu(`UPDATE ayar SET deger = '"durdur"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`);
    try { await say(b.id, 1, 'hurda'); } finally { await o().sahip.sorgu(`UPDATE ayar SET deger = '"gec"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`); }
    assert.deepEqual([await islenmis(), await ham(a.ist)], [2, [4, -4]]);
    await say(b.id, -2, 'hurda');
    assert.deepEqual([await islenmis(), await ham(a.ist)], [3, [4, -3]]);
    await getir(b, 3);
    assert.deepEqual([await islenmis(), await ham(a.ist)], [3, [4, 0]]);
    await denge();
  });
  test('hazırlık uyarısı ve akışın "Nereden" yeri başka emrin hammaddesini göstermez', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    const gorulen = async (e: Emir) => tx(async (db) => {
      const ie = (await db.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [e.id]))!.id;
      const adim = { isEmriId: ie, uretimEmriId: e.id, istasyonId: e.ist.id };
      return [(await isEmriMalzemeHazirliklari(db, [ie])).get(ie)?.durum, (await adimYerOzetleri(db, [adim])).get(ie)?.nereden?.id ?? null,
        (await adimNeredenYerleri(db, adim, { malzemeId: yer.hm, statuId: null })).filter((y) => y.konum.id === e.ist.konum).map((y) => y.serbest)];
    });
    assert.deepEqual([await gorulen(a), await gorulen(b)], [['tamam', a.ist.konum, ['4']], ['yok', null, []]]);
    await getir(b, 1);
    assert.deepEqual(await gorulen(b), ['tamam', a.ist.konum, ['1']]);
  });
  for (const durum of ['reçetesi boş', 'yerine muadili yazılı'] as const) {
    test(`ihtiyacı okunamayan emirde (${durum}) sınır yoktur: getirilenin hepsi korunur, kendisi harcar`, async () => {
      const [a, b] = await emirler(4, 9) as [Emir, Emir];
      const bilesen = 'is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)';
      if (durum === 'reçetesi boş') await o().sahip.sorgu(`DELETE FROM uretim_emirleri_is_emri_bileseni WHERE ${bilesen}`, [a.id]);
      else await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE ${bilesen}`, [a.id, await kart('hammadde')]);
      await getir(a, 6);
      await basla(b.id);
      await say(b.id, 3);
      assert.deepEqual(await ham(a.ist), [6, -3], 'altısı da A nındır');
      await denge();
    });
  }
  test('makine sayımı "Durdur" iken de kaybolmaz, başka emrin hammaddesini harcamaz', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await basla(b.id);
    await o().sahip.sorgu(`UPDATE ayar SET deger = '"durdur"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`);
    try { await makineSay(b.id, 1); } finally { await o().sahip.sorgu(`UPDATE ayar SET deger = '"gec"' WHERE anahtar = 'uretim-emirleri.terminal-malzeme-yok'`); }
    assert.deepEqual(await ham(a.ist), [4, -1]);
  });
  test('aynı istasyondaki iki lotta ihtiyaç bir kez korunur, fazlası ortaktır', async () => {
    const [a] = await emirler(6) as [Emir];
    const b = await emirAc(9, { ist: a.ist, hamYeri: yer.depo });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [b.id, await makineEkle(a.ist.id)]);
    assert.notEqual(a.parti, b.parti);
    await getir(a, 4);
    await alindi(await gonder(a, 4, { statuId: null, partiId: b.parti, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: a.ist.id } }), 4);
    await basla(b.id);
    await say(b.id, 3);
    assert.deepEqual(await ham(a.ist), [6, -1]);
    await denge();
  });
  test('ana emre katılmış kolun harcadığı ana emrin kalan ihtiyacından düşer', async () => {
    const [a, b] = await emirler(4, 9) as [Emir, Emir];
    await getir(a, 8);
    const kol = (await olur(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(a.id)}/bol`, { adimSira: 1, adet: 2, surum: await surumu(a.id), birlesmeOpNo: 20 }))).altEmirId;
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 10', [kol, await makineEkle(a.ist.id), a.ist.id]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [kol, a.ist.id]);
    await basla(kol);
    await say(kol, 2);
    await bitir(kol);
    assert.equal((await o().vt.tek<{ n: number | null }>('SELECT birlestigi_emir_id AS n FROM uretim_emri WHERE id = $1', [kol]))!.n, a.id);
    await basla(b.id);
    await say(b.id, 5);
    assert.deepEqual(await ham(a.ist), [2, -1], 'altının ikisi A ya lazım, dördü ortaktır');
  });
  test('sorgu sayısı istasyondaki emir ve satır sayısıyla artmaz', async () => {
    const olc = async (oteki: number): Promise<number> => {
      const [b, ...l] = await emirler(3, ...Array.from({ length: oteki }, () => 2)) as [Emir, ...Emir[]];
      for (const e of l) await getir(e, 2);
      let s = 0;
      await tx(async (db) => {
        const sayan = new Proxy(db, { get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          return typeof d !== 'function' ? d : (...p: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') s += 1; return (d as (...q: unknown[]) => unknown).apply(h, p); };
        } });
        const pay = await hamPaylariniOku(sayan, [{ malzemeId: yer.hm, emirler: [b.id] }]);
        assert.deepEqual(pay({ malzemeId: yer.hm, konumId: b.ist.konum, partiId: b.parti, kaliteDurumu: 'serbest' }, [b.id]), { kendi: 0n, ortak: 0n });
      });
      return s;
    };
    const [bir, alti] = [await olc(1), await olc(6)];
    assert.equal(alti, bir);
  });
});
