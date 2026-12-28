// 5345: sayı azaltılınca başka sayımın ya da kararı verilmiş (reddedilmiş) parçanın geri alınmaması. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBitir, emirSayim, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { olcumAyirmasiOrtami } from './olcum-ayirmasi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { statuTasi } from './servis/uretim.ts';

describe('sayı azaltmada parçanın kalitesi (5345; gerçek PostgreSQL)', () => {
  const {
    alindi, basla, bitir, denge, dogru, dus, ekle, emirAc, gonder, isEmriNo, istek, kalite, kisi, kolAyir, makineEkle, o, olc, olur, op10, say, sayim, sayimi, statu, tx, yeniFreze, yer,
  } = olcumAyirmasiOrtami('ak_5345');
  const bekleyenSay = async (id: number, adet: number): Promise<void> => {
    const op = await kisi('operator');
    await tx((db) => emirSayim(db, op, id, sayimGovdesi.parse({ tur: 'saglam', adet }), { kararBekliyor: true }));
  };
  const karar = async (id: number, ne: 'onay' | 'ret') => { const y = await kisi('yonetici'); return tx((db) => kararliSayimiSonuclandir(db, y.id, id, ne)); };
  const iptal = (t: { id: number; surum: number }) => olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
  // OP 10 hâlindeki parça: kalite başına [istasyondaki, başka yerdeki]; sonda istasyonda duran hammadde.
  const parcalar = async (e: Emir) => {
    const l = await o().vt.sorgu<{ k: KaliteDurumu; b: number; d: number }>(
      `SELECT kalite_durumu AS k, COALESCE(sum(miktar) FILTER (WHERE konum_id = $3), 0)::float AS b, COALESCE(sum(miktar) FILTER (WHERE konum_id <> $3), 0)::float AS d
         FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 GROUP BY 1`, [yer.hm, statu.get(10), e.ist.konum]);
    const s = (k: KaliteDurumu) => { const x = l.find((y) => y.k === k); return [x?.b ?? 0, x?.d ?? 0]; };
    return { bekleyen: s('karar_bekliyor'), red: s('red'), serbest: s('serbest') };
  };
  const sayimlar = async (id: number) => (await o().vt.tek<{ s: number; b: number; r: number }>(
    `SELECT COALESCE(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS s, COALESCE(sum(adet) FILTER (WHERE tur = 'karar_bekliyor'), 0)::int AS b, COALESCE(sum(adet) FILTER (WHERE tur = 'red'), 0)::int AS r
       FROM uretim_sayimi WHERE emir_id = $1`, [id]))!;
  const redde = async (e: Emir, is: () => Promise<unknown>, ileti: RegExp): Promise<void> => {
    const oku = async () => [await denge(), await parcalar(e), await sayimlar(e.id), await o().vt.sorgu('SELECT id, durum, miktar, surum FROM stok_teslim WHERE uretim_emri_id = $1 ORDER BY id', [e.id])];
    const once = await oku();
    await assert.rejects(is(), (x: Error) => { assert.match(x.message, ileti); return true; });
    assert.deepEqual(await oku(), once);
  };
  // İstasyonda reddedilmiş 6 parça; ardından sayılan `adet` parça karar bekler.
  const redli = async (adet: number, g: { birim?: string } = {}): Promise<Emir> => {
    await yeniFreze();
    const e = await emirAc(20, g);
    await basla(e.id);
    await bekleyenSay(e.id, 6);
    await karar(e.id, 'ret');
    if (adet > 0) await bekleyenSay(e.id, adet);
    return e;
  };
  const YOLDA = /^OP 10: kalite kararı bekleyen 5 adet yolda; sayıyı azaltmak için önce teslimi geri çekin\.$/u;
  const AYRILDI = (n: number) => new RegExp(`^OP 10: ${String(n)} adet bu istasyondan ayrıldı`, 'u');

  test('K1, K2: bekleyen parça yoldayken azaltılmaz, reddedilmiş parça yerinde kalır; teslim geri çekilince azalır ve karar hepsini çevirir', async () => {
    const e = await redli(5);
    const t = await gonder(e, 5, { kaliteDurumu: 'karar_bekliyor' });
    await redde(e, () => bekleyenSay(e.id, -1), YOLDA);
    await iptal(t);
    await bekleyenSay(e.id, -1);
    assert.deepEqual(await parcalar(e), { bekleyen: [4, 0], red: [6, 0], serbest: [0, 0] });
    await karar(e.id, 'onay');
    assert.deepEqual(await parcalar(e), { bekleyen: [0, 0], red: [6, 0], serbest: [4, 0] });
    await denge();
  });
  test('K3: istasyonda duran bekleyen kadar azaltılır, fazlası reddedilir', async () => {
    const e = await redli(5);
    await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
    await redde(e, () => bekleyenSay(e.id, -3), /^OP 10: kalite kararı bekleyen 3 adet yolda/u);
    await bekleyenSay(e.id, -2);
    assert.deepEqual([await parcalar(e), await sayimlar(e.id)], [{ bekleyen: [3, 0], red: [6, 0], serbest: [0, 0] }, { s: 0, b: 3, r: 6 }]);
  });
  test('K12 (E1, E2): teslim alınmış bekleyen de istasyonda değildir; ileti geri çekmeyi değil ayrıldığını söyler', async () => {
    const e = await redli(5);
    await alindi(await gonder(e, 5, { kaliteDurumu: 'karar_bekliyor' }), 5);
    await redde(e, () => bekleyenSay(e.id, -1), AYRILDI(5));
  });
  test('E1, E6: bir kısmı alınmış, bir kısmı yoldayken yoldakini geri çekmek yetiyorsa o söylenir, yetmiyorsa ayrılan adet', async () => {
    const e = await redli(5);
    await alindi(await gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' }), 3);
    const t = await gonder(e, 2, { kaliteDurumu: 'karar_bekliyor' });
    await redde(e, () => bekleyenSay(e.id, -2), /^OP 10: kalite kararı bekleyen 2 adet yolda/u);
    await redde(e, () => bekleyenSay(e.id, -3), AYRILDI(5));
    await iptal(t);
    await bekleyenSay(e.id, -2);
    assert.deepEqual(await parcalar(e), { bekleyen: [0, 3], red: [6, 0], serbest: [0, 0] });
  });
  test('E6: eksik alınan teslimin bekleyen parçası da azaltmaya reddedilmiş parçayı katmaz', async () => {
    const e = await redli(5);
    await alindi(await gonder(e, 5, { kaliteDurumu: 'karar_bekliyor' }), 3);
    const { bekleyen } = await parcalar(e);
    const duran = bekleyen[0]!;
    await redde(e, () => bekleyenSay(e.id, -(duran + 1)), /^OP 10: /u);
    if (duran > 0) await bekleyenSay(e.id, -duran);
    assert.deepEqual((await parcalar(e)).red, [6, 0]);
  });
  for (const yolda of [true, false]) {
    test(`K13: onaylanmış sayım azaltılınca reddedilmiş parça ham hâline dönmez (${yolda ? 'yolda' : 'teslim alınmış'})`, async () => {
      const e = await redli(5);
      await karar(e.id, 'onay');
      const t = await gonder(e, 5);
      if (!yolda) await alindi(t, 5);
      await redde(e, () => dus(e.id, 1), AYRILDI(5));
      if (!yolda) return;
      await iptal(t);
      await dus(e.id, 5);
      assert.deepEqual([await parcalar(e), await sayimlar(e.id)], [{ bekleyen: [0, 0], red: [6, 0], serbest: [0, 0] }, { s: 0, b: 0, r: 6 }]);
    });
  }
  test('E3: onaylanmış sayım azaltılınca bekleyen parça geri alınmaz', async () => {
    await yeniFreze();
    const e = await emirAc(20);
    await basla(e.id);
    await bekleyenSay(e.id, 5);
    await karar(e.id, 'onay');
    await alindi(await gonder(e, 5), 5);
    await bekleyenSay(e.id, 3);
    await redde(e, () => dus(e.id, 1), AYRILDI(5));
    await bekleyenSay(e.id, -3);
    assert.deepEqual(await parcalar(e), { bekleyen: [0, 0], red: [0, 0], serbest: [0, 5] });
  });
  test('K5: yoldaki bekleyen parça, istasyonda duran onaylı sayımın azaltılmasını durdurmaz', async () => {
    const e = await redli(4);
    await karar(e.id, 'onay');
    await bekleyenSay(e.id, 5);
    await gonder(e, 5, { kaliteDurumu: 'karar_bekliyor' });
    await dus(e.id, 4);
    assert.deepEqual([await parcalar(e), await sayimlar(e.id)], [{ bekleyen: [5, 0], red: [6, 0], serbest: [0, 0] }, { s: 0, b: 5, r: 6 }]);
  });
  test('E2: karar beklerken kalitesi elle değiştirilmiş parça da azaltılır, reddedilmiş parça yerinde kalır', async () => {
    const e = await redli(5);
    const y = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, y.id, {
      malzemeId: yer.hm, konumId: e.ist.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'karar_bekliyor', hedef: 'serbest', miktar: 5000n, uretimEmriId: e.id, aciklama: 'ORN düzeltme',
    }));
    await bekleyenSay(e.id, -5);
    assert.deepEqual([await parcalar(e), await sayimlar(e.id)], [{ bekleyen: [0, 0], red: [6, 0], serbest: [0, 0] }, { s: 0, b: 0, r: 6 }]);
  });
  test('K4: ayrılan parça yokken azaltma kendi kalitesinden düşer', async () => {
    const e = await redli(5);
    await bekleyenSay(e.id, -5);
    assert.deepEqual([await parcalar(e), await sayimlar(e.id)], [{ bekleyen: [0, 0], red: [6, 0], serbest: [0, 0] }, { s: 0, b: 0, r: 6 }]);
  });
  for (const birim of ['0.5', '0.3333', '2.5']) {
    test(`K7: parça başı ${birim} iken ileti adet yazar, yuvarlama yanlış ret doğurmaz`, async () => {
      const e = await redli(5, { birim });
      const t = await gonder(e, Number((5 * Number(birim)).toFixed(3)), { kaliteDurumu: 'karar_bekliyor' });
      await redde(e, () => bekleyenSay(e.id, -1), YOLDA);
      await iptal(t);
      const red = (await parcalar(e)).red;
      for (let i = 0; i < 5; i += 1) await bekleyenSay(e.id, -1);
      const son = await parcalar(e);
      assert.deepEqual([son.red, await sayimlar(e.id)], [red, { s: 0, b: 0, r: 6 }]);
      assert.ok(son.bekleyen[0]! < 0.005, String(son.bekleyen[0]));
    });
  }
  test('K8: aynı lotta başka işin bekleyen ve reddedilmiş parçası ne alınır ne ret nedeni olur', async () => {
    const a = await redli(5);
    const c = await emirAc(20, { ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti });
    await basla(c.id);
    await bekleyenSay(c.id, 4);
    const t = await gonder(a, 5, { kaliteDurumu: 'karar_bekliyor' });
    await redde(a, () => bekleyenSay(a.id, -1), YOLDA);
    await bekleyenSay(c.id, -4);
    await iptal(t);
    await bekleyenSay(a.id, -5);
    assert.deepEqual(await parcalar(a), { bekleyen: [0, 0], red: [6, 0], serbest: [0, 0] });
  });
  test('K8: komşu işin duran bekleyeni, ayrılmış parçanın yerine geçmez', async () => {
    const a = await redli(5);
    const c = await emirAc(20, { ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti });
    await basla(c.id);
    await bekleyenSay(c.id, 4);
    await alindi(await gonder(a, 5, { kaliteDurumu: 'karar_bekliyor' }), 5);
    await redde(a, () => bekleyenSay(a.id, -1), AYRILDI(5));
    await karar(c.id, 'onay');
    assert.deepEqual(await parcalar(a), { bekleyen: [0, 5], red: [6, 0], serbest: [4, 0] });
  });
  test('K8: işin adı yazılmadan gitmiş parçanın yerine komşu işin reddi geri alınmaz, azaltma eksik de kalmaz', async () => {
    const a = await redli(0);
    const c = await emirAc(20, { ist: { ...a.ist, makine: await makineEkle(a.ist.id) }, parti: a.parti });
    await basla(c.id);
    await say(c.id, 5);
    const kisiId = (await kisi('yonetici')).id, st = statu.get(10)!;
    await tx((db) => statuTasi(db, kisiId, {
      malzemeId: yer.hm, partiId: a.parti, kaynakKonumId: a.ist.konum, hedefKonumId: yer.freze.konum, kaynakStatuId: st, hedefStatuId: st,
      kaynakKalite: 'serbest', hedefKalite: 'serbest', miktar: 5000n, aciklama: 'ORN taşıma',
    }));
    await redde(c, () => dus(c.id, 1), /^OP 10: bu istasyondan en çok 0 adet geri alınabilir/u);
    assert.deepEqual(await parcalar(a), { bekleyen: [0, 0], red: [6, 0], serbest: [0, 5] });
  });
  for (const hedef of ['red', 'karar_bekliyor'] as const) test(`K8: parça öteki işin adıyla ${hedef} yapılmışsa azaltma öteki işin saydığı parçayı almaz`, async () => {
    await yeniFreze();
    const c = await emirAc(20), a = await emirAc(20, { ist: { ...c.ist, makine: await makineEkle(c.ist.id) }, parti: c.parti });
    for (const e of [c, a]) await basla(e.id);
    await bekleyenSay(c.id, 5);
    if (hedef === 'karar_bekliyor') await karar(c.id, 'ret');
    await say(a.id, 5);
    const y = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, y.id, { malzemeId: yer.hm, konumId: c.ist.konum, partiId: c.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef, miktar: 5000n, uretimEmriId: c.id, aciklama: 'ORN düzeltme' }));
    await redde(a, () => dus(a.id, 5), /^OP 10: /u);
    assert.deepEqual(await parcalar(c), { bekleyen: [5, 0], red: [5, 0], serbest: [0, 0] });
  });
  test('E7: ofisin sayım düzeltmesi ve üretim girişi tablosu aynı iletiyi alır, hiçbir şey yazmaz', async () => {
    const e = await redli(0);
    await say(e.id, 5);
    await alindi(await gonder(e, 5), 5);
    const oku = async () => [await denge(), await parcalar(e), await sayimlar(e.id)];
    const once = await oku();
    const kayit = await ekle("SELECT id FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'saglam' AND adet > 0 ORDER BY id LIMIT 1", [e.id]);
    const ofisten = await istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/elle-duzeltme`, { sayimId: kayit, adet: 4, hurdaNedeniId: null, neden: 'ORN düzeltme' });
    assert.deepEqual([ofisten.durum, AYRILDI(5).test(ofisten.govde.mesaj ?? '')], [400, true], JSON.stringify(ofisten.govde));
    const digeri = await emirAc(20);
    await basla(digeri.id);
    await say(digeri.id, 2);
    const tablodan = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
      onaylanan: [], operatorId: null, tarih: null, neden: 'ORN düzeltme', hurdaNedeniId: null,
      operasyonlar: [{ isEmriId: await isEmriNo(digeri.id, 10), saglam: { eski: 2, yeni: 1 } }, { isEmriId: await isEmriNo(e.id, 10), saglam: { eski: 5, yeni: 4 } }],
    });
    assert.deepEqual([tablodan.durum, /5 adet bu istasyondan ayrıldı/u.test(tablodan.govde.mesaj ?? '')], [409, true], JSON.stringify(tablodan.govde));
    assert.equal(await sayimi(digeri.id, 10), 2, 'tablonun öteki satırı da yazılmaz');
    assert.deepEqual((await oku()).slice(2), once.slice(2));
  });
  test('E8: sağlam sayı hurdaya çevrilirken de reddedilmiş parçaya dokunulmaz', async () => {
    const e = await redli(5);
    await karar(e.id, 'onay');
    await alindi(await gonder(e, 5), 5);
    await redde(e, () => dus(e.id, 1), AYRILDI(5));
    const f = await redli(5);
    await karar(f.id, 'onay');
    await dus(f.id, 1);
    await say(f.id, 1, 'hurda');
    assert.deepEqual([await parcalar(f), (await sayimlar(f.id)).s], [{ bekleyen: [0, 0], red: [6, 0], serbest: [4, 0] }, 4]);
  });
  test('E4: ölçümle ayrılmış parça yola çıkınca sağlam sayı istasyondaki reddedilmiş parçadan düşülmez', async () => {
    const e = await redli(8);
    await karar(e.id, 'onay');
    await gonder(e, 2);
    await dogru(await olc(e, false));
    assert.deepEqual([await sayim(e), await kalite()], [[2, 0, 6, 6, 0], [2, 6, 6]]);
    await redde(e, () => dus(e.id, 1), AYRILDI(2));
  });
  // Son adım: sayım ürünü girer. Freze OP 20'de 6'sı reddedilmiş, `adet`i karar bekler.
  const urunluk = async (g: { girdisiz?: true }): Promise<{ e: Emir; urun: number; hal: number | null; parti: number; oku: () => Promise<Record<string, number>> }> => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2, ...g });
    if (g.girdisiz === true) { await basla(e.id); await bekleyenSay(e.id, 11); await karar(e.id, 'onay'); await bitir(e.id); }
    else { await op10(e, 11); await alindi(await gonder(e, 11), 11); }
    await basla(e.id);
    await bekleyenSay(e.id, 6);
    await karar(e.id, 'ret');
    await bekleyenSay(e.id, 5);
    const urun = await ekle('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [e.id]);
    const hal = (await o().vt.tek<{ s: number | null }>("SELECT statu_id AS s FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar = 6 AND konum_id = $2", [urun, yer.freze.konum]))!.s;
    const oku = async () => Object.fromEntries((await o().vt.sorgu<{ k: string; m: number }>(
      `SELECT b.kalite_durumu AS k, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id = $1 AND p.uretim_emri_id = $2 AND b.statu_id IS NOT DISTINCT FROM $3 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1`, [urun, e.id, hal])).map((x) => [x.k, x.m]));
    const parti = await ekle('SELECT id::int AS id FROM stok_parti WHERE malzeme_id = $1 AND uretim_emri_id = $2 ORDER BY id DESC LIMIT 1', [urun, e.id]);
    return { e, urun, hal, parti, oku };
  };
  for (const g of [{}, { girdisiz: true }] as const) {
    test(`K10: ürün girişi yapan son adımda da reddedilmiş ürün düşülmez${'girdisiz' in g ? ' (girdisiz rota)' : ''}`, async () => {
      const { e, urun, hal, parti, oku } = await urunluk(g);
      const t = await gonder({ ...e, ist: yer.freze }, 5, { malzemeId: urun, statuId: hal, partiId: parti, hedef: { istasyonId: yer.depo.id }, kaliteDurumu: 'karar_bekliyor' });
      await redde(e, () => bekleyenSay(e.id, -1), /^OP 20: kalite kararı bekleyen 5 adet yolda/u);
      await iptal(t);
      await bekleyenSay(e.id, -1);
      assert.deepEqual(await oku(), { karar_bekliyor: 4, red: 6 });
      await karar(e.id, 'onay');
      assert.deepEqual(await oku(), { red: 6, serbest: 4 });
      const s = await gonder({ ...e, ist: yer.freze }, 4, { malzemeId: urun, statuId: hal, partiId: parti, hedef: { istasyonId: yer.depo.id } });
      await redde(e, () => dus(e.id, 1), /^OP 20: 4 adet bu istasyondan ayrıldı/u);
      await iptal(s);
      await dus(e.id, 4);
      assert.deepEqual(await oku(), { red: 6 });
      await denge();
    });
  }
  test('K10: bölünen işin kolu ve üstü birbirinin reddedilmiş parçasını geri almaz', async () => {
    await yeniFreze();
    const e = await emirAc(20);
    await op10(e, 20);
    await alindi(await gonder(e, 20), 20);
    const kol = await kolAyir(e.id, 8);
    await basla(kol);
    await bekleyenSay(kol, 3);
    await karar(kol, 'ret');
    await basla(e.id);
    await bekleyenSay(e.id, 5);
    const red20 = async () => (await o().vt.tek<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'red'", [yer.hm, statu.get(20)]))!.m;
    assert.equal(await red20(), 3);
    await gonder({ ...e, ist: yer.freze }, 5, { statuId: statu.get(20)!, hedef: { istasyonId: yer.depo.id }, kaliteDurumu: 'karar_bekliyor' });
    await assert.rejects(bekleyenSay(e.id, -1), /^\w*:? ?OP 20: /u);
    assert.equal(await red20(), 3);
    await denge();
  });
  test('K10: emre katılmış kolun reddedilmiş parçası da emrin sayılmış parçasıdır, geri alınmaz', async () => {
    await yeniFreze();
    const e = await emirAc(20);
    await op10(e, 20);
    await alindi(await gonder(e, 20), 20);
    const kol = await kolAyir(e.id, 8);
    await basla(kol);
    await bekleyenSay(kol, 3);
    await karar(kol, 'ret');
    await say(kol, 5);
    await bitir(kol);
    assert.equal((await o().vt.tek<{ k: number | null }>('SELECT birlestigi_emir_id AS k FROM uretim_emri WHERE id = $1', [kol]))?.k, e.id);
    await basla(e.id);
    await say(e.id, 5);
    await alindi(await gonder({ ...e, ist: yer.freze }, 10, { statuId: statu.get(20)!, hedef: { istasyonId: yer.depo.id } }), 10);
    const red20 = async () => (await o().vt.tek<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'red'", [yer.hm, statu.get(20)]))!.m;
    assert.equal(await red20(), 3);
    await assert.rejects(dus(e.id, 1), /OP 20: 5 adet bu istasyondan ayrıldı/u);
    assert.equal(await red20(), 3);
  });
  test('K8: kolun kendi adıyla götürdüğü bekleyen parça üst işin payından düşer, komşu kolun parçası yerine geçmez', async () => {
    await yeniFreze();
    const e = await emirAc(20);
    await op10(e, 20);
    await alindi(await gonder(e, 20), 20);
    const goturen = await kolAyir(e.id, 4);
    const komsu = await kolAyir(e.id, 8);
    await basla(komsu);
    await bekleyenSay(komsu, 4);
    await basla(e.id);
    await bekleyenSay(e.id, 3);
    await karar(e.id, 'ret');
    await bekleyenSay(e.id, 5);
    await gonder({ ...e, id: goturen, ist: yer.freze }, 2, { statuId: statu.get(20)!, hedef: { istasyonId: yer.depo.id }, kaliteDurumu: 'karar_bekliyor' });
    await assert.rejects(bekleyenSay(e.id, -4), /OP 20: /u);
    await bekleyenSay(e.id, -3);
    await denge();
  });
  test('K6: adım bitişindeki uzlaştırma durmaz, uyarır ve reddedilmiş parçayı çevirmez', async () => {
    const e = await redli(0);
    await say(e.id, 5);
    await gonder(e, 5);
    const op10No = await isEmriNo(e.id, 10);
    // Yansıyanı sayılandan fazla kalmış eski kayıt: uzlaştırma 2 adet düşürmek ister.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = 11 WHERE id = $1', [op10No]);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet, duzeltme)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, -2, true FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam' ORDER BY id DESC LIMIT 1`, [op10No]);
    const op = await kisi('operator');
    const { uyari } = await tx((db) => emirBitir(db, op, e.id, undefined));
    assert.match(uyari ?? '', /OP 10: 5 adet istasyondan ayrıldığı için stokta işlenmiş kaldı/u);
    assert.deepEqual(await parcalar(e), { bekleyen: [0, 0], red: [6, 0], serbest: [5, 0] });
    await denge();
  });
  test('K9: kartlı sayımda azaltma okutulan kartın lotundan düşer; o lotun bekleyeni gitmişse öteki lottaki reddedilmiş parça alınmaz', async () => {
    await yeniFreze();
    const e = await emirAc(20);
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '40', konumId: e.ist.konum }] }));
    const lot2 = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
    const kart = async (partiId: number) => (await olur(istek<{ refakat: { id: number } }>('yonetici', 'POST', '/stok/refakat-partileri/ac', { uretimEmriId: e.id, partiId }))).refakat.id;
    const [k1, k2] = [await kart(e.parti), await kart(lot2)];
    const op = await kisi('operator');
    const kartla = (adet: number, refakatPartisiId: number) => tx((db) => emirSayim(db, op, e.id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId }), { kararBekliyor: true }));
    await basla(e.id);
    await kartla(6, k1);
    await karar(e.id, 'ret');
    await kartla(3, k1);
    await kartla(4, k2);
    const t = await gonder(e, 4, { partiId: lot2, kaliteDurumu: 'karar_bekliyor' });
    await kartla(-2, k1);
    assert.deepEqual(await parcalar(e), { bekleyen: [5, 0], red: [6, 0], serbest: [0, 0] });
    await redde(e, () => kartla(-2, k2), /^OP 10: kalite kararı bekleyen 4 adet yolda|^Bu lotun parçası istasyonda değil/u);
    await iptal(t);
    await kartla(-2, k2);
    assert.deepEqual(await o().vt.sorgu("SELECT parti_id::int AS p, kalite_durumu AS k, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 ORDER BY 1, 2", [yer.hm, statu.get(10)]),
      [{ p: e.parti, k: 'karar_bekliyor', m: 1 }, { p: e.parti, k: 'red', m: 6 }, { p: lot2, k: 'karar_bekliyor', m: 2 }]);
  });
  // İki işi satır kilidinin arkasında verilen sırayla bekletir; ikincisi birincinin yazdığından önce okumuştur.
  const sirayla = async (malzemeId: number, isler: readonly (() => Promise<unknown>)[]): Promise<PromiseSettledResult<unknown>[]> => {
    const baslayan: Promise<unknown>[] = [];
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [malzemeId]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      for (const [n, is] of isler.entries()) {
        const p = is();
        p.catch(() => undefined);
        baslayan.push(p);
        await kilitteBekleyenler(o().sahip, pid, n + 1);
      }
    });
    return Promise.allSettled(baslayan);
  };
  for (const once of ['gönderim', 'azaltma'] as const) {
    test(`E5: bekleyen parçanın gönderimi ile azaltma aynı anda gelirse yalnız biri geçer (kilitte önce ${once})`, async () => {
      const e = await redli(5);
      const isler = [() => gonder(e, 5, { kaliteDurumu: 'karar_bekliyor' }), () => bekleyenSay(e.id, -1)];
      const [ilk, ikinci] = await sirayla(yer.hm, once === 'gönderim' ? isler : isler.reverse());
      assert.equal(ilk!.status, 'fulfilled');
      assert.match(String((ikinci as PromiseRejectedResult).reason), once === 'gönderim' ? /5 adet yolda/u : /Burada 4 var/u);
      assert.deepEqual((await parcalar(e)).red, [6, 0]);
      await denge();
    });
  }
  for (const g of [{}, { girdisiz: true }] as const) for (const adli of [true, false]) {
    test(`E5: son adımın ürünü gönderilirken gelen azaltma yola çıkan ürünü de reddedilmiş ürünü de düşmez${'girdisiz' in g ? ', girdisiz rota' : ''}${adli ? '' : ', işin adı yazılmadan gönderim'}`, async () => {
      const { e, urun, hal, parti, oku } = await urunluk(g);
      const [ilk, ikinci] = await sirayla(urun, [
        () => gonder({ ...e, ist: yer.freze }, 5, { malzemeId: urun, statuId: hal, partiId: parti, hedef: { istasyonId: yer.depo.id }, kaliteDurumu: 'karar_bekliyor', ...(adli ? {} : { uretimEmriId: undefined }) }),
        () => bekleyenSay(e.id, -1)]);
      // İşi yazılmayan gönderim işin kilidini beklemez; satır kilidini hangisi önce alırsa o geçer, öteki reddedilir.
      const gonderildi = adli || ilk!.status === 'fulfilled';
      assert.deepEqual([ilk!.status, ikinci!.status], gonderildi ? ['fulfilled', 'rejected'] : ['rejected', 'fulfilled']);
      const neden = String(((gonderildi ? ikinci : ilk) as PromiseRejectedResult).reason);
      assert.match(neden, adli ? /5 adet yolda/u : gonderildi ? /OP 20: 5 adet bu istasyondan ayrıldı/u : /Burada 4 var/u);
      assert.deepEqual(await oku(), { karar_bekliyor: gonderildi ? 5 : 4, red: 6 });
    });
  }
  test('E5: teslim alınırken gelen azaltma da reddedilmiş parçayı almaz', async () => {
    const e = await redli(5);
    const t = await gonder(e, 5, { kaliteDurumu: 'karar_bekliyor' });
    const [alma, azaltma] = await Promise.allSettled([alindi(t, 5), bekleyenSay(e.id, -1)]);
    assert.deepEqual([alma.status, azaltma.status], ['fulfilled', 'rejected']);
    assert.deepEqual(await parcalar(e), { bekleyen: [0, 5], red: [6, 0], serbest: [0, 0] });
  });
});
