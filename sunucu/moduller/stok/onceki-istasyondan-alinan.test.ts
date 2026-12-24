// 4982: önceki istasyondan taşınmadan alınıp sayılan parça da 4883'ün sınırına girer. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirBitir, smartesSayimi } from '../uretim-emirleri/disari.ts';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir, Yer } from './karar-eksisi-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

describe('önceki istasyondan alınıp sayılan parça (4982; gerçek PostgreSQL)', () => {
  const { yer, alindi, basla, bitir, denge, dus, ekle, emirAc, gonder, istasyon, istek, kart, kisi, kisiler, kolAyir, makineEkle, o, ofis, olur, op10, redde, say, sayimi, statu, tx, urunGonder, yeniFreze } = ayrilanParcaOrtami('stok_oncekiyer');
  // Konumdaki [OP 10 lotsuz, OP 10 lotlu, OP 20 lotsuz, OP 20 lotlu].
  const hal = async (konum = yer.freze.konum): Promise<number[]> => {
    const s = (await o().vt.tek<Record<'a' | 'b' | 'c' | 'd', number>>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE statu_id = $3 AND parti_id IS NULL), 0)::float AS a, COALESCE(sum(miktar) FILTER (WHERE statu_id = $3 AND parti_id IS NOT NULL), 0)::float AS b,
              COALESCE(sum(miktar) FILTER (WHERE statu_id = $4 AND parti_id IS NULL), 0)::float AS c, COALESCE(sum(miktar) FILTER (WHERE statu_id = $4 AND parti_id IS NOT NULL), 0)::float AS d
         FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2`, [yer.hm, konum, statu.get(10), statu.get(20)]))!;
    return [s.a, s.b, s.c, s.d];
  };
  // OP 10'da 10 sayıldı, `yolda`sı frezeye gönderilip alınmadı; OP 20'de 10 sayılır: yoldaki kadarı eksiden, kalanı önceki istasyondan alınır.
  const sayilmis = async (yolda = 0, g: { op30?: Yer; adimlar?: 4; birim?: string } = {}): Promise<Emir> => {
    await yeniFreze();
    const e = await emirAc(10, { ...g, oncekiIstasyondan: true });
    await op10(e, 10);
    if (yolda > 0) await gonder(e, yolda * Number(g.birim ?? 1));
    await basla(e.id);
    await say(e.id, 10);
    return e;
  };
  // Sonraki istasyon 3 parçayı sepetten çeker.
  const cek = (e: Emir, istasyonId: number, miktar: string) => istek('yonetici', 'POST', '/stok/teslim-kutusu/sepet/cek', {
    istasyonId, kaynakIstasyonId: yer.freze.id, malzemeId: yer.hm, partiId: e.parti, statuId: statu.get(20), miktar, uretimEmriId: e.id, kaynakKimligi: randomUUID() });
  const karma = async (g: { birim?: string } = {}): Promise<{ e: Emir; op30: Yer }> => {
    const op30 = await istasyon('talasli');
    const e = await sayilmis(7, { ...g, op30, adimlar: 4 });
    const b = Number(g.birim ?? 1);
    assert.deepEqual(await hal(), [-7 * b, 0, 7 * b, 3 * b]);
    await olur(cek(e, op30.id, String(3 * b)));
    assert.deepEqual(await hal(), [-7 * b, 0, 7 * b, 0]);
    return { e, op30 };
  };

  test('C1, C2: 7\'si alınmadan, 3\'ü önceki istasyondan sayıldı; sonraki istasyon 3\'ünü çekince sayı 3\'ün altına inmez', async () => {
    const { e } = await karma();
    await redde(e.id, 10, /^OP 20: 3 adet bu istasyondan ayrıldı/u);
    await redde(e.id, 8, /^OP 20: 3 adet bu istasyondan ayrıldı/u);
    await dus(e.id, 7);
    assert.deepEqual([await sayimi(e.id, 20), await hal()], [3, [0, 0, 0, 0]]);
    await denge();
  });
  test('C1, E7: kesirli birimde ileti adettir', async () => {
    const { e } = await karma({ birim: '2.5' });
    await redde(e.id, 10, /^OP 20: 3 adet bu istasyondan ayrıldı/u);
    await dus(e.id, 7);
    assert.deepEqual(await hal(), [0, 0, 0, 0]);
  });
  test('C3, C5: hiçbiri ayrılmadıysa hepsi geri alınır; yeniden sayılan parça iki kez sayılmaz', async () => {
    const e = await sayilmis();
    await dus(e.id, 10);
    assert.deepEqual([await sayimi(e.id, 20), await hal()], [0, [0, 10, 0, 0]]);
    await say(e.id, 10);
    await urunGonder(e, 4);
    await redde(e.id, 7, /^OP 20: 4 adet/u);
    await dus(e.id, 6);
    assert.deepEqual(await hal(), [0, 6, 0, 4]);
    await denge();
  });
  test('C4: önceki istasyondan alınanın gönderilen 4\'ü ayrılmıştır', async () => {
    const e = await sayilmis();
    await urunGonder(e, 4);
    await redde(e.id, 7, /^OP 20: 4 adet/u);
    await dus(e.id, 6);
    assert.deepEqual([await sayimi(e.id, 20), await hal()], [4, [0, 6, 0, 4]]);
  });
  test('C6, E9: iki istasyonda sayılan adımda her istasyondan yalnız orada işlenen geri alınır', async () => {
    await yeniFreze();
    const e = await emirAc(10, { oncekiIstasyondan: true });
    await op10(e, 10);
    await basla(e.id);
    await say(e.id, 6);
    const oteki = await istasyon('talasli');
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, oteki.id, oteki.makine]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [e.id, oteki.id]);
    await say(e.id, 4);
    assert.deepEqual([await hal(), await hal(oteki.konum)], [[0, 0, 0, 6], [0, 0, 0, 4]]);
    await redde(e.id, 6, /^OP 20: bu istasyondan en çok 4 adet geri alınabilir/u);
    await dus(e.id, 4);
    assert.deepEqual([await hal(), await hal(oteki.konum)], [[0, 0, 0, 6], [0, 4, 0, 0]]);
    await redde(e.id, 1, /^OP 20: bu istasyondan en çok 0 adet geri alınabilir/u);
    await olur(ofis(e.id, 20, 6));
    assert.deepEqual([await sayimi(e.id, 20), await hal()], [0, [0, 6, 0, 0]]);
    await denge();
  });
  test('C7, E6: stoğa yansımamış sayım engel olmaz; aynı lottaki öteki emrin çevirdiği bu emrin yansıyanı sayılmaz', async () => {
    await yeniFreze();
    const e = await emirAc(5, { oncekiIstasyondan: true });
    const b = await emirAc(5, { oncekiIstasyondan: true, ist: e.ist, parti: e.parti });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [b.id, await makineEkle(yer.freze.id)]);
    for (const x of [e, b]) { await op10(x, 5); await basla(x.id); await say(x.id, 5); }
    // Geri alınıp yeniden sayılan 5 iki kez yansımış sayılmaz.
    await dus(e.id, 5);
    await say(e.id, 5);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, 5 FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id DESC LIMIT 1`, [e.id]);
    await urunGonder(e, 3);
    await redde(e.id, 10, /^OP 20: 3 adet/u);
    await dus(e.id, 7);
    assert.deepEqual([await sayimi(e.id, 20), await hal()], [3, [0, 2, 0, 8]]);
    await dus(b.id, 5);
    assert.deepEqual([await sayimi(b.id, 20), await hal()], [0, [0, 7, 0, 3]]);
  });
  test('eksi, parça sonraki istasyona geçtikten sonra kapanırsa parça yine sayıldığı istasyona yazılı kalır', async () => {
    const op30 = await istasyon('talasli');
    await yeniFreze();
    const e = await emirAc(10, { oncekiIstasyondan: true, op30, adimlar: 4 });
    await op10(e, 10);
    const gelen = await gonder(e, 10);
    await basla(e.id);
    await say(e.id, 10);
    await alindi(await gonder({ ...e, ist: yer.freze }, 3, { partiId: null, statuId: statu.get(20)!, hedef: { istasyonId: op30.id } }), 3);
    await alindi(gelen, 10);
    assert.deepEqual([await hal(), await hal(op30.konum)], [[0, 0, 0, 7], [0, 0, 0, 3]]);
    await redde(e.id, 10, /^OP 20: 3 adet bu istasyondan ayrıldı/u);
    await dus(e.id, 7);
    assert.deepEqual([await hal(), await hal(op30.konum)], [[0, 7, 0, 0], [0, 0, 0, 3]]);
    await denge();
  });
  test('C8: ofis düzeltmesi ve makine sayımı da aynı iletiyle durur; E8: parça dönünce geçer', async () => {
    const { e, op30 } = await karma();
    const ret = await ofis(e.id, 20, 10);
    assert.deepEqual([ret.durum, /^OP 20: 3 adet bu istasyondan ayrıldı/u.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    const op = await kisi('operator');
    const isEmriId = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]);
    const makine = () => tx((db) => smartesSayimi(db, op.id, e.id, sayimGovdesi.parse({ tur: 'saglam', adet: -10 }), { onayKimligi: 994_982, isEmriId }));
    await assert.rejects(makine(), /OP 20: 3 adet bu istasyondan ayrıldı/u);
    assert.equal(await sayimi(e.id, 20), 10);
    await alindi(await gonder({ ...e, ist: op30 }, 3, { statuId: statu.get(20)! }), 3);
    await makine();
    assert.deepEqual([await sayimi(e.id, 20), await hal()], [0, [0, 3, 0, 0]]);
    await denge();
  });
  test('C9: adım bitişindeki uzlaştırma durmaz, uyarır', async () => {
    const e = await sayilmis(0, { adimlar: 4 });
    await urunGonder(e, 10);
    const op20 = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = 10 WHERE id = $1', [op20]);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet, duzeltme)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, -3, true FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id LIMIT 1`, [op20]);
    const op = await kisi('operator');
    const { uyari } = await tx((db) => emirBitir(db, op, e.id, undefined));
    assert.match(uyari ?? '', /OP 20: 10 adet istasyondan ayrıldığı için stokta işlenmiş kaldı/u);
  });
  test('C10: geçmiş girişin geri alması önceki istasyondan alınan parçada da durur; gönderim geri çekilince geçer', async () => {
    await yeniFreze();
    const e = await emirAc(10, { oncekiIstasyondan: true });
    const surum = async () => (await istek<{ emir: { surum: number } }>('yonetici', 'GET', `/adimli-emirler/${String(e.id)}`)).govde.emir.surum;
    const gecmis = (opNo: number) => ({ opNo, baslama: null, bitis: '2026-06-07', saglam: 10, hurda: 0, hurdaNedeniId: null, operatorId: null });
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/gecmis-giris`, {
      surum: await surum(), baslama: '2026-06-05', bitis: '2026-06-10', stokaYaz: true, adimlar: [gecmis(10), gecmis(20)] }));
    assert.deepEqual(await hal(), [0, 0, 0, 10]);
    const t = await urunGonder(e, 7);
    const geri = async () => istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/gecmis-giris/geri-al`, { surum: await surum() });
    const ret = await geri();
    assert.deepEqual([ret.durum, /^OP 20: 7 adet bu istasyondan ayrıldı/u.test(ret.govde.mesaj ?? '')], [400, true], JSON.stringify(ret.govde));
    await olur(istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }));
    await olur(geri());
    assert.deepEqual([await sayimi(e.id, 20), (await hal())[3]], [0, 0]);
    await denge();
  });
  test('C11: kolun gönderilen parçası ana işin sayısını tutmaz', async () => {
    await yeniFreze();
    const e = await emirAc(10, { oncekiIstasyondan: true });
    await op10(e, 10);
    const kol = await kolAyir(e.id, 3);
    await alindi(await gonder(e, 3, { uretimEmriId: kol }), 3);
    await basla(kol);
    await say(kol, 3);
    await basla(e.id);
    await say(e.id, 7);
    await urunGonder({ ...e, id: kol }, 3);
    await dus(e.id, 7);
    assert.deepEqual([await sayimi(e.id, 20), await sayimi(kol, 20)], [0, 3]);
    await redde(kol, 1, /3 adet/u);
    await denge();
  });
  const kaliteler = (op: number) => o().vt.sorgu(
    'SELECT kalite_durumu AS k, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar <> 0 GROUP BY 1 ORDER BY 1 DESC', [yer.hm, yer.freze.konum, statu.get(op)]);
  const sartliYap = (e: Emir, konumId: number, op: number, adet: number) => tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
    malzemeId: yer.hm, konumId, partiId: e.parti, statuId: statu.get(op)!, kaynak: 'serbest', hedef: 'sartli', miktar: BigInt(adet) * 1000n, uretimEmriId: e.id, aciklama: 'ORN' }));
  test('E1: işlemenin şartlıya çevirdiği parça geri alınınca önceki istasyondan geldiği hâle, serbeste döner', async () => {
    await yeniFreze();
    const e = await emirAc(3, { oncekiIstasyondan: true });
    await op10(e, 3);
    // OP 20'nin ek hammaddesi şartlı: parça serbest alınır, şartlı çıkar.
    const ek = await kart('hammadde');
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, ek]);
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ek, miktar: '3', konumId: yer.freze.konum }] }));
    const partiId = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [ek]);
    await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: ek, konumId: yer.freze.konum, partiId, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 3000n, uretimEmriId: null, aciklama: 'ORN' }));
    await basla(e.id);
    await say(e.id, 3);
    assert.deepEqual(await kaliteler(20), [{ k: 'sartli', m: 3 }]);
    await dus(e.id, 3);
    assert.deepEqual([await kaliteler(20), await kaliteler(10)], [[], [{ k: 'serbest', m: 3 }]]);
    await denge();
  });
  test('E3: önceki istasyonda şartlı duran parça şartlı sayılır, şartlı döner', async () => {
    await yeniFreze();
    const e = await emirAc(10, { oncekiIstasyondan: true });
    await op10(e, 10);
    await sartliYap(e, e.ist.konum, 10, 4);
    await basla(e.id);
    await say(e.id, 10);
    assert.deepEqual(await kaliteler(20), [{ k: 'serbest', m: 6 }, { k: 'sartli', m: 4 }]);
    await dus(e.id, 10);
    assert.deepEqual([await kaliteler(20), await kaliteler(10)], [[], [{ k: 'serbest', m: 6 }, { k: 'sartli', m: 4 }]]);
    await denge();
  });
  test('E5: bu hatayla fazla düşürülmüş sayı yeni düzeltmeyi kilitlemez', async () => {
    const { e } = await karma();
    await dus(e.id, 7);
    const op20 = await ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]);
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, kisi_id, tur, adet, duzeltme)
      SELECT emir_id, is_emri_id, istasyon_id, kisi_id, tur, -3, true FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id LIMIT 1`, [op20]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET stoga_yansiyan = 0 WHERE id = $1', [op20]);
    await say(e.id, 10);
    await dus(e.id, 10);
    assert.deepEqual([await sayimi(e.id, 20), await hal()], [0, [0, 0, 0, 0]]);
    await denge();
  });
  for (const once of ['gönderim', 'geri alma'] as const) {
    test(`Z1: gönderim ile geri alma aynı anda gelirse yalnız biri geçer (kilitte önce ${once})`, async () => {
      const e = await sayilmis();
      const isler = { gönderim: () => urunGonder(e, 7).then(() => undefined), 'geri alma': () => dus(e.id, 10) };
      const baslayan: Promise<void>[] = [];
      await tx(async (db) => {
        await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [yer.hm]);
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
        for (const [n, ad] of (once === 'gönderim' ? (['gönderim', 'geri alma'] as const) : (['geri alma', 'gönderim'] as const)).entries()) {
          const p = isler[ad]();
          p.catch(() => undefined);
          baslayan.push(p);
          await kilitteBekleyenler(o().sahip, pid, n + 1);
        }
      });
      const [ilk, ikinci] = await Promise.allSettled(baslayan);
      assert.equal(ilk!.status, 'fulfilled');
      assert.match(String((ikinci as PromiseRejectedResult).reason), once === 'gönderim' ? /7 adet bu istasyondan ayrıldı/u : /Burada 0 var/u);
      assert.deepEqual(await hal(), once === 'gönderim' ? [0, 0, 0, 10] : [0, 10, 0, 0]);
      await denge();
    });
  }
  test('Z2: sayı düşürme ile önceki istasyondan yeni sayım aynı anda: ikisi de yazılır, net çevirme sayılanla tutar', async () => {
    await yeniFreze();
    const e = await emirAc(10, { oncekiIstasyondan: true });
    await op10(e, 10);
    await basla(e.id);
    await say(e.id, 6);
    for (let i = 0; i < 4; i += 1) await Promise.all([dus(e.id, 2), say(e.id, 2)]);
    const s = await hal();
    assert.deepEqual([await sayimi(e.id, 20), s[3], s[0], s[2]], [6, 6, 0, 0]);
    await denge();
  });
  test('kapsam: adımı bitmiş işte de önceki istasyondan alınan parça geri alınır', async () => {
    const e = await sayilmis(0, { adimlar: 4 });
    await bitir(e.id);
    await olur(ofis(e.id, 20, 10));
    assert.deepEqual([await sayimi(e.id, 20), await hal()], [0, [0, 10, 0, 0]]);
  });
});
