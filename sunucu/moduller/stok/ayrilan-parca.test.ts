// 4883: sağlam sayı, adımdan geçip istasyondan ayrılmış parçanın altına indirilemez. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBitir, emirSayim, operatorTerminaliyle, smartesSayimi } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { malzemeOzeti } from '../malzemeler/disari.ts';
import { kaliteDegistir, statuDegistir } from './servis/hareket.ts';
import { kararEksisiOrtami, type Emir, type Yer } from './karar-eksisi-ortak.test.ts';

describe('istasyondan ayrılmış parça (4883; gerçek PostgreSQL)', () => {
  const { yer, alindi, ayir, basla, bitir, denge, ekle, emirAc, gonder, hareketleri, istasyon, istek, karar, kisi, kisiler, kolAyir, makineEkle, o, olur, op10, say, statu, tx, urunuGonder, yeniFreze } = kararEksisiOrtami('stok_ayrilan');
  const dus = async (id: number, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, id, sayimGovdesi.parse({ tur: 'saglam', adet: -adet }), { ilkParca: 'gerekmez' })));
  };
  // İstasyondaki [hammadde, OP 10 işlenmiş] ve OP 10'un her yerdeki toplamı.
  const eldeki = async (e: Emir, konum = e.ist.konum) => {
    const s = await o().vt.tek<{ h: number; i: number; t: number }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE konum_id = $2 AND statu_id IS NULL), 0)::float AS h, COALESCE(sum(miktar) FILTER (WHERE konum_id = $2 AND statu_id = $3), 0)::float AS i,
              COALESCE(sum(miktar) FILTER (WHERE statu_id = $3), 0)::float AS t FROM stok_bakiye WHERE malzeme_id = $1`, [yer.hm, konum, statu.get(10)]);
    return [s!.h, s!.i, s!.t];
  };
  const sayimi = async (id: number, op: number): Promise<number> => (await o().vt.tek<{ n: number }>(
    `SELECT COALESCE(sum(k.adet), 0)::int AS n FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id WHERE i.uretim_emri_id = $1 AND i.op_no = $2 AND k.tur = 'saglam'`, [id, op]))!.n;
  // Ret bütündür: stok, ayrılan, hareket, sayım, çalışma ve olay kaydı aynı kalır.
  const redde = async (id: number, adet: number, ileti: RegExp): Promise<void> => {
    const oku = async () => [await denge(), (await hareketleri([id])).length, await o().vt.tek(
      `SELECT (SELECT count(*) FROM uretim_sayimi WHERE emir_id = $1)::int AS sayim, (SELECT row_to_json(e)::text FROM uretim_emri e WHERE e.id = $1) AS emir,
              (SELECT string_agg(row_to_json(i)::text, ',' ORDER BY i.id) FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1) AS adimlar,
              (SELECT count(*) FROM denetim_kaydi)::int AS denetim, (SELECT count(*) FROM bildirim_kaydi)::int AS bildirim`, [id])];
    const once = await oku();
    await assert.rejects(dus(id, adet), (x: Error) => { assert.match(x.message, ileti); return true; });
    assert.deepEqual(await oku(), once);
  };
  const sayili = async (adet: number, g: { ist?: Yer; birim?: string; parti?: number } = {}): Promise<Emir> => { const e = await emirAc(10, g); await basla(e.id); await say(e.id, adet); return e; };

  test('K1, K2: gönderilip alınan 7 parçanın altına inilmez; istasyondaki 3 geri alınır', async () => {
    await yeniFreze();
    const e = await sayili(10);
    await alindi(await gonder(e, 7), 7);
    await redde(e.id, 10, /^OP 10: 7 adet bu istasyondan ayrıldı/u);
    await redde(e.id, 4, /^OP 10: 7 adet bu istasyondan ayrıldı/u);
    await dus(e.id, 3);
    assert.deepEqual(await eldeki(e), [33, 0, 7]);
  });
  test('K3: yoldaki parça da ayrılmıştır; gönderim geri çekilince hepsi geri alınır', async () => {
    await yeniFreze();
    const e = await sayili(10);
    const t = await gonder(e, 7);
    await redde(e.id, 4, /7 adet/u);
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    await dus(e.id, 10);
    assert.deepEqual(await eldeki(e), [40, 0, 0]);
  });
  test('K18: makine sayımının azaltması da reddedilir; parça dönünce aynı onayla bir kez yazılır', async () => {
    await yeniFreze();
    const e = await sayili(10);
    const t = await gonder(e, 7);
    const op = await kisi('operator');
    const makine = async () => {
      const isEmriId = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [e.id]);
      await tx((db) => smartesSayimi(db, op.id, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: -5 }), { onayKimligi: 994_883, isEmriId }));
    };
    const once = [await denge(), await sayimi(e.id, 10)];
    await assert.rejects(makine(), /^\w*:? ?OP 10: 7 adet bu istasyondan ayrıldı/u);
    assert.deepEqual([await denge(), await sayimi(e.id, 10)], once);
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    await makine();
    assert.deepEqual([await sayimi(e.id, 10), await eldeki(e)], [5, [35, 5, 5]]);
  });
  test('K4: sonraki istasyonun okutarak aldığı parça da ayrılmıştır', async () => {
    await yeniFreze();
    const e = await sayili(10);
    const lot = (await o().vt.tek<{ n: string }>('SELECT lot_no AS n FROM stok_parti WHERE id = $1', [e.parti]))!.n;
    const yerKodu = (await o().vt.tek<{ n: string }>('SELECT kod AS n FROM stok_konum WHERE id = $1', [e.ist.konum]))!.n;
    await olur(istek('yonetici', 'POST', '/stok/teslim-kutusu/okutarak-al', {
      kod: `LOT:${lot}`, yerKodu, istasyonId: yer.freze.id, partiId: e.parti, statuId: statu.get(10), miktar: '7', uretimEmriId: e.id, kaynakKimligi: randomUUID() }));
    await redde(e.id, 4, /^OP 10: 7 adet/u);
    await dus(e.id, 3);
    assert.deepEqual(await eldeki(e), [33, 0, 7]);
  });
  test('K9: teslim alınmadan sayılıp eksiye yazılan parça geri alınır, eksisi kapanır', async () => {
    await yeniFreze();
    const e = await emirAc(5);
    await op10(e, 5);
    const t = await gonder(e, 5);
    await basla(e.id);
    await say(e.id, 5);
    await dus(e.id, 5);
    assert.deepEqual(await eldeki(e, yer.freze.konum), [0, 0, 5]);
    await alindi(t, 5);
  });
  test('K14, K15: kesirli birimde ileti adettir ve yukarı yuvarlanır', async () => {
    await yeniFreze();
    const e = await sayili(10, { birim: '2.5' });
    await gonder(e, 17.5);
    await redde(e.id, 4, /^OP 10: 7 adet/u);
    await yeniFreze();
    const f = await sayili(10, { birim: '2.5' });
    await gonder(f, 6);
    await redde(f.id, 8, /^OP 10: 3 adet/u);
    await dus(f.id, 7);
  });
  test('K22: aynı lottaki öteki emrin parçası sayılmaz ve geri çevrilmez', async () => {
    await yeniFreze();
    const a = await sayili(10);
    const b = await sayili(7, { ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti });
    await gonder(a, 7);
    await redde(a.id, 10, /7 adet/u);
    await redde(a.id, 4, /7 adet/u);
    await dus(a.id, 3);
    await dus(b.id, 7);
    assert.deepEqual(await eldeki(a), [33, 7, 7], 'istasyonda yalnız yola çıkan 7 durur');
  });
  test('K26: eskiden kopmuş emirde yeniden sayılan parça geri alınır', async () => {
    await yeniFreze();
    const e = await sayili(10);
    await alindi(await gonder(e, 7), 7);
    // Eski davranış: sayım 0, giden 7. İstasyondaki 3 geri çevrilmiş, sayım tamamen düşmüş.
    await dus(e.id, 3);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet, duzeltme)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, -7, true FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'saglam' ORDER BY id LIMIT 1`, [e.id]);
    assert.equal(await sayimi(e.id, 10), 0);
    await say(e.id, 10);
    await dus(e.id, 10);
    assert.deepEqual(await eldeki(e), [33, 0, 7]);
    await say(e.id, 10);
    await gonder(e, 4);
    await redde(e.id, 7, /4 adet/u);
  });
  test('K27, K28: hatalı ayrılan parça sağlamın payına girmez', async () => {
    await yeniFreze();
    const e = await emirAc(12);
    await basla(e.id);
    await say(e.id, 10);
    await ayir(e.id, 2);
    const t = await gonder(e, 2);
    await redde(e.id, 10, /2 adet/u);
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    await dus(e.id, 10);
    assert.deepEqual(await eldeki(e), [40, 0, 0]);
  });
  for (const ne of ['hurda', 'kabul', 'rework'] as const) {
    test(`K29-K31: hatalı parçanın kararı ${ne} iken sağlam geri alınır, karar yazılan parça kalır`, async () => {
      await yeniFreze();
      const e = await emirAc(12);
      await basla(e.id);
      await say(e.id, 10);
      await karar(await ayir(e.id, 2), ne);
      await dus(e.id, 10);
      assert.deepEqual(await eldeki(e), { hurda: [38, 0, 0], kabul: [38, 2, 2], rework: [40, 0, 0] }[ne]);
    });
  }
  test('K7, K8: hurdaya giden sayılmış parça ayrılmıştır', async () => {
    await yeniFreze();
    const e = await emirAc(10);
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    await basla(e.id);
    await say(e.id, 10);
    await say(e.id, 1, 'hurda');
    await redde(e.id, 10, /^OP 20: 1 adet/u);
    await dus(e.id, 1);
    await dus(e.id, 8);
  });
  const hal20 = async (konum: number): Promise<number> => (await o().vt.tek<{ m: number }>(
    'SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3', [yer.hm, konum, statu.get(20)]))!.m;
  // Ofis düzeltmesi: bitmiş adımın sayımı `adet` kadar azaltılır.
  const ofis = async (id: number, op: number, adet: number) => {
    const k = (await o().vt.tek<{ id: number; adet: number }>(`SELECT k.id, k.adet FROM uretim_sayimi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id
      WHERE i.uretim_emri_id = $1 AND i.op_no = $2 AND k.adet > 0 ORDER BY k.id LIMIT 1`, [id, op]))!;
    return istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(id)}/elle-duzeltme`, { sayimId: k.id, adet: k.adet - adet, hurdaNedeniId: null, neden: 'ORN düzeltme' });
  };
  const urunGonder = (e: Emir, miktar: number) => gonder({ ...e, ist: yer.freze }, miktar, { statuId: statu.get(20)!, hedef: { istasyonId: yer.depo.id } });
  test('K6, K19: aynı istasyonda sonraki adımda sayılan parça ayrılmıştır; ofis düzeltmesi aynı iletiyi alır', async () => {
    await yeniFreze();
    const e = await emirAc(10, { adimlar: 4 });
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    await basla(e.id);
    await say(e.id, 10);
    await bitir(e.id);
    await basla(e.id);
    await say(e.id, 6);
    const ret = await ofis(e.id, 20, 5);
    assert.deepEqual([ret.durum, /^OP 20: 6 adet bu istasyondan ayrıldı/u.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    assert.equal(await sayimi(e.id, 20), 10);
    await olur(ofis(e.id, 20, 4));
    assert.equal(await sayimi(e.id, 20), 6);
  });
  test('K10, K11: stoğa yansımamış sayım engel olmaz, yansımış kısmın sınırı sürer', async () => {
    await yeniFreze();
    const e = await sayili(5);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, 5 FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id LIMIT 1`, [e.id]);
    await gonder(e, 3);
    await redde(e.id, 10, /^OP 10: 3 adet/u);
    await dus(e.id, 7);
    assert.deepEqual([await sayimi(e.id, 10), await eldeki(e)], [3, [37, 3, 3]], 'istasyondaki 2 geri çevrilir, 5 yalnız sayıdan düşer');
  });
  test('K12: şartlı, red ve karar bekleyen parça istasyonda durduğu sürece geri alınır, işlendikten sonra verilen kalite kararı durur', async () => {
    await yeniFreze();
    const e = await sayili(10);
    for (const [hedef, miktar] of [['sartli', 3000n], ['red', 2000n], ['karar_bekliyor', 1000n]] as const) {
      await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: yer.hm, konumId: e.ist.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef, miktar, uretimEmriId: e.id, aciklama: 'ORN' }));
    }
    await dus(e.id, 10);
    assert.deepEqual(await eldeki(e), [40, 0, 0]);
    assert.deepEqual(await o().vt.sorgu('SELECT kalite_durumu AS k, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar <> 0 GROUP BY 1 ORDER BY 2 DESC', [yer.hm, e.ist.konum]),
      [{ k: 'serbest', m: 34 }, { k: 'sartli', m: 3 }, { k: 'red', m: 2 }, { k: 'karar_bekliyor', m: 1 }]);
  });
  test('K13: katılmış kolun istasyondaki parçası da emrindir', async () => {
    await yeniFreze();
    const e = await emirAc(10);
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    const kol = await kolAyir(e.id, 3);
    await basla(kol);
    await say(kol, 3);
    await bitir(kol);
    await basla(e.id);
    await say(e.id, 7);
    await bitir(e.id);
    await urunGonder(e, 2);
    await olur(ofis(e.id, 20, 7));
    assert.deepEqual(await hal20(yer.freze.konum), 3, 'üstün 7 sayısı 10 işlenmişten 2 yoldayken kalan 8 parçadan karşılanır');
  });
  for (const once of ['gönderim', 'geri alma'] as const) {
    test(`K16: gönderim ile geri alma aynı anda gelirse yalnız biri geçer (kilitte önce ${once})`, async () => {
      await yeniFreze();
      const e = await sayili(10);
      const isler = { gönderim: () => gonder(e, 7).then(() => undefined), 'geri alma': () => dus(e.id, 10) };
      const sira = once === 'gönderim' ? (['gönderim', 'geri alma'] as const) : (['geri alma', 'gönderim'] as const);
      const baslayan: Promise<void>[] = [];
      await tx(async (db) => {
        await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
        for (const [n, ad] of sira.entries()) {
          const p = isler[ad]();
          p.catch(() => undefined);
          baslayan.push(p);
          await kilitteBekleyenler(o().sahip, pid, n + 1);
        }
      });
      const [ilk, ikinci] = await Promise.allSettled(baslayan);
      assert.equal(ilk!.status, 'fulfilled');
      assert.match(String((ikinci as PromiseRejectedResult).reason), once === 'gönderim' ? /7 adet bu istasyondan ayrıldı/u : /Burada 0 var/u);
      assert.deepEqual(await eldeki(e), once === 'gönderim' ? [30, 10, 10] : [40, 0, 0]);
      await denge();
    });
  }
  test('kimsenin payına yazılmamış parça da istasyondadır: emrin payı eksik görünse de geri alınır', async () => {
    await yeniFreze();
    const e = await sayili(10);
    await gonder(e, 7);
    // Statü sayfasından elle işlenmiş sayılan yedi parça emir taşımaz.
    const planci = await kisi('planlama_proje');
    await tx(async (db) => {
      await db.sorgu('UPDATE recete_rota_statu SET malzeme_no = $2 WHERE id = $1', [statu.get(10), (await malzemeOzeti(db, yer.hm))!.kod]);
      await statuDegistir(db, planci.id, { malzemeId: yer.hm, konumId: e.ist.konum, partiId: e.parti, kaynakStatuId: null, hedefStatuId: statu.get(10)!, miktar: '7', aciklama: null });
    });
    await dus(e.id, 10);
    assert.deepEqual(await eldeki(e), [33, 7, 7], 'istasyonda yalnız yola çıkan 7 durur');
  });
  test('K23: iki istasyonda sayılan adımda bu istasyonda işlenenden fazlası buradan geri alınmaz', async () => {
    await yeniFreze();
    const e = await sayili(6);
    const oteki = await istasyon('talasli');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, oteki.id, oteki.makine]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [e.id, oteki.id]);
    await alindi(await gonder(e, 10, { statuId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: oteki.id } }), 10);
    await say(e.id, 4);
    assert.deepEqual([await eldeki(e), await eldeki(e, oteki.konum)], [[24, 6, 10], [6, 4, 10]]);
    await redde(e.id, 6, /^OP 10: bu istasyondan en çok 4 adet geri alınabilir/u);
    await dus(e.id, 4);
    assert.deepEqual(await eldeki(e, oteki.konum), [10, 0, 6]);
  });
  test('K23: iki istasyonda sayılan adımda ofis düzeltmesi sayımın kendi istasyonuna bakar', async () => {
    await yeniFreze();
    const e = await sayili(6);
    const oteki = await istasyon('talasli');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, oteki.id, oteki.makine]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [e.id, oteki.id]);
    await alindi(await gonder(e, 10, { statuId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: oteki.id } }), 10);
    await say(e.id, 4);
    await gonder(e, 5);
    const once = await denge();
    const ret = await ofis(e.id, 10, 6);
    assert.deepEqual([ret.durum, /^OP 10: /u.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    assert.deepEqual(await denge(), once);
    await olur(ofis(e.id, 10, 1));
    assert.deepEqual([await sayimi(e.id, 10), (await eldeki(e))[1], (await eldeki(e, oteki.konum))[1]], [9, 5, 4], 'ilk istasyonda yalnız yola çıkan 5 durur');
  });
  test('K19: geçmiş girişin geri alması da istasyondan ayrılmış parçada durur; parça dönünce geri alınır', async () => {
    await yeniFreze();
    const e = await emirAc(10);
    const surum = async () => (await istek<{ emir: { surum: number } }>('yonetici', 'GET', `/adimli-emirler/${String(e.id)}`)).govde.emir.surum;
    
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/gecmis-giris`, {
      surum: await surum(), baslama: '2026-06-05', bitis: '2026-06-10', stokaYaz: true, adimlar: [{ opNo: 10, baslama: null, bitis: '2026-06-07', saglam: 10, hurda: 0, hurdaNedeniId: null, operatorId: null }] }));
    assert.deepEqual(await eldeki(e), [30, 10, 10]);
    const t = await gonder(e, 7);
    const geri = async () => istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/gecmis-giris/geri-al`, { surum: await surum() });
    const once = [await denge(), await sayimi(e.id, 10)];
    const ret = await geri();
    assert.deepEqual([ret.durum, /^OP 10: 7 adet bu istasyondan ayrıldı/u.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    assert.deepEqual([await denge(), await sayimi(e.id, 10)], once);
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    await olur(geri());
    assert.deepEqual([await sayimi(e.id, 10), await eldeki(e)], [0, [40, 0, 0]]);
  });
  test('K17: önceki adımın düzeltmesi sonraki adımın ayrılmış parçasını geri çevirecekse sonraki adımın iletisiyle durur', async () => {
    await yeniFreze();
    const e = await emirAc(10, { adimlar: 4 });
    await op10(e, 10);
    await alindi(await gonder(e, 7), 7);
    await basla(e.id);
    await say(e.id, 7);
    await urunGonder(e, 7);
    const op20 = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]);
    // Yansıyanı sayılandan fazla kalmış eski kayıt: zincir OP 20'den 3 adet düşürmek ister.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = 7 WHERE id = $1', [op20]);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet, duzeltme)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, -3, true FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id LIMIT 1`, [op20]);
    const once = [await denge(), await sayimi(e.id, 10), await sayimi(e.id, 20)];
    const ret = await ofis(e.id, 10, 1);
    assert.deepEqual([ret.durum, /^OP 20: 7 adet bu istasyondan ayrıldı/u.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    assert.deepEqual([await denge(), await sayimi(e.id, 10), await sayimi(e.id, 20)], once);
  });
  test('geri alma partisiz kaynak satırını da lot satırlarıyla aynı sırada kilitler: aynı satırları sırayla kilitleyen işle kilitlenmez', async () => {
    await yeniFreze();
    // Öteki emrin teslim alınmadan saydığı parça, partisiz eksi satırı lot satırından önce açar.
    const x = await emirAc(5);
    await op10(x, 5);
    await gonder(x, 5);
    await basla(x.id);
    await say(x.id, 5);
    await bitir(x.id);
    await alindi(await urunuGonder(x.id, 5, yer.depo), 5);
    const e = await emirAc(10);
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    await basla(e.id);
    await say(e.id, 5);
    const satirlar = await o().vt.sorgu<{ id: number; parti: number | null }>(
      'SELECT id, parti_id AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 ORDER BY id', [yer.hm, yer.freze.konum, statu.get(10)]);
    assert.deepEqual(satirlar.map((x) => x.parti), [null, e.parti]);
    let geri: Promise<void> | undefined;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE id = $1 FOR UPDATE', [satirlar[0]!.id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      geri = dus(e.id, 5);
      geri.catch(() => undefined);
      await kilitteBekleyenler(o().sahip, pid, 1);
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 ORDER BY id FOR UPDATE', [yer.hm, yer.freze.konum]);
    });
    await geri;
    assert.deepEqual([await sayimi(e.id, 20), (await eldeki(e, yer.freze.konum))[1]], [0, 5]);
  });
  test('K24: adım bitişindeki uzlaştırma ayrılmış parçada durmaz, uyarır', async () => {
    await yeniFreze();
    const e = await emirAc(10, { adimlar: 4 });
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    await basla(e.id);
    await say(e.id, 10);
    await urunGonder(e, 10);
    const op20 = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]);
    // Yansıyanı sayılandan fazla kalmış eski kayıt: uzlaştırma 3 adet düşürmek ister.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = 10 WHERE id = $1', [op20]);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet, duzeltme)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, -3, true FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id LIMIT 1`, [op20]);
    const op = await kisi('operator');
    const { uyari } = await tx((db) => emirBitir(db, op, e.id, undefined));
    assert.match(uyari ?? '', /OP 20: 10 adet istasyondan ayrıldığı için stokta işlenmiş kaldı/u);
    await denge();
  });
});
