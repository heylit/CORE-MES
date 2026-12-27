import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { eksiSatiriEngeli } from './servis/sayim-eksi.ts';
import { sayimEksisiOrtami } from './sayim-eksi-ortak.test.ts';

// 5013: eksi satırı bekleten teslimin hâlleri, katılmış iş ve onayın kilitleri. Veriler uydurmadır.
describe('5013 eksi satırın bekleme koşulları ve onay kilidi (gerçek PostgreSQL)', () => {
  const t = sayimEksisiOrtami('stok_sayim_eksi_kosul');
  const { basla, bekleyenler, durumYaz, ekranda, eksili, emirAc, emirNo, frezede, gonder, kapali, kolAyir, o, olur, onayla, op10, op10Surer, saydir, statu, topluOnay, tx, uyar, yeniFreze, yer } = t;
  // Kayıt, akışın kurması uzun süren hâle getirilir.
  const yaz = (tablo: string, sql: string, d: unknown[]): Promise<void> => o().sahip.tx(async (db: Db) => {
    await db.sorgu(`ALTER TABLE ${tablo} DISABLE TRIGGER USER`);
    await db.sorgu(sql, d);
    await db.sorgu(`ALTER TABLE ${tablo} ENABLE TRIGGER USER`);
  });
  const BEKLIYOR = /^teslim alınmamış parça var/;

  test('bekleyen teslim: kolun adıyla, işsiz ya da bu yerden çıkmış; başka işin başka yerden teslimi bekletmez', async () => {
    const a = await emirAc(5);
    await op10(a, 5);
    const kol = await kolAyir(a.id, 2);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no IN (20, 30)', [a.id, await t.makineEkle(yer.freze.id)]);
    await basla(a.id); await t.say(a.id, 3);
    await durumYaz(kol, 'bitti'); await durumYaz(a.id, 'bitti');
    assert.equal(await ekranda(), 'sayilir');
    const baska = await emirAc(2);
    await op10(baska, 2);
    const g = await gonder(baska, 2);
    assert.equal(await ekranda(), 'sayilir', 'başka işin teslimi');
    const isVer = (id: number) => yaz('stok_teslim', 'UPDATE stok_teslim SET uretim_emri_id = $2 WHERE id = $1', [g.id, id]);
    await isVer(kol); assert.match(await ekranda(), BEKLIYOR, 'kolun adıyla');
    await yaz('stok_teslim', 'UPDATE stok_teslim SET uretim_emri_id = NULL, is_emri_id = NULL WHERE id = $1', [g.id]); assert.match(await ekranda(), BEKLIYOR, 'işsiz');
    await isVer(baska.id); assert.equal(await ekranda(), 'sayilir');
    await yaz('stok_teslim', 'UPDATE stok_teslim SET kaynak_konum_id = $2, hedef_konum_id = kaynak_konum_id WHERE id = $1', [g.id, yer.freze.konum]); assert.match(await ekranda(), BEKLIYOR, 'bu yerden çıkmış');
  });

  test('bekleyen teslim lotsuzsa lotlu eksi satırı da bekletir, başka lotunki bekletmez', async () => {
    const [a, b] = [await emirAc(2), await emirAc(2)];
    await op10(a, 2); await op10(b, 2);
    const g = await gonder(b, 2);
    const engel = (): Promise<string | null> => tx((db) => eksiSatiriEngeli(db, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: a.parti, statuId: statu.get(10)!, kaliteDurumu: 'serbest' }));
    assert.equal(await engel(), null);
    await yaz('stok_teslim', 'UPDATE stok_teslim SET parti_id = NULL WHERE id = $1', [g.id]);
    assert.match((await engel())!, BEKLIYOR);
  });

  test('bitmiş iş açık bir işe katılmışsa o iş OP 10 sayabildiği sürece satır sayılmaz', async () => {
    const e = await kapali();
    assert.equal(await ekranda(), 'sayilir');
    const u = await emirAc(5);
    await op10(u, 3); await op10Surer(u.id, 5);
    assert.equal(await ekranda(), 'sayilir', 'katılmadan önce ilgisizdir');
    await durumYaz(e.id, 'iptal');
    await yaz('uretim_emri', 'UPDATE uretim_emri SET birlestigi_emir_id = $2 WHERE id = $1', [e.id, u.id]);
    assert.equal(await ekranda(), `${await emirNo(u.id)} açık; OP 10 sayımı bu satırı kapatır.`);
  });

  test('onay işin kilidini beklerken satır başka işin olursa miktar aynı kalsa da onay reddedilir', async () => {
    const e = await kapali(), b = await emirAc(3);
    await op10(b, 3); await durumYaz(b.id, 'bitti');
    await olur(saydir([10, null, '0'], [20, null, '3']));
    const [f] = await bekleyenler();
    let onay: ReturnType<typeof onayla> | undefined;
    await o().sahip.tx(async (db: Db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
      onay = onayla(f!);
      assert.equal(await Promise.race([onay.then(() => 'bitti'), new Promise((r) => setTimeout(() => r('bekliyor'), 400))]), 'bekliyor');
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER stok_hareketi_degismez');
      await db.sorgu('UPDATE stok_hareketi SET uretim_emri_id = $2 WHERE uretim_emri_id = $1 AND kaynak_konum_id = $3', [e.id, b.id, yer.freze.konum]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER stok_hareketi_degismez');
    });
    uyar(await onay!, 409, /^Sayımdan sonra eksiye düşmüş satırın miktarı değişti/);
    assert.deepEqual((await frezede())[0], [10, 'lotsuz', -3]);
  });

  test('toplu onay bütün işleri ilk stok satırından önce kilitler', async () => {
    const farklar: { id: number; surum: number }[] = [], isler: number[] = [], yerler: { hm: number; konum: number }[] = [];
    for (let i = 0; i < 2; i += 1) {
      await yeniFreze();
      isler.push((await eksili()).id);
      await durumYaz(isler[i]!, 'bitti');
      await olur(saydir([10, null, '0'], [20, null, '3']));
      farklar.push((await bekleyenler())[0]!);
      yerler.push({ hm: yer.hm, konum: yer.freze.konum });
    }
    let onay: ReturnType<typeof topluOnay> | undefined;
    await o().sahip.tx(async (db: Db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [isler[1]]);
      onay = topluOnay(farklar);
      assert.equal(await Promise.race([onay.then(() => 'bitti'), new Promise((r) => setTimeout(() => r('bekliyor'), 600))]), 'bekliyor');
      // İlk farkın satırı boştadır: onay ikinci işi beklerken stok satırı tutmaz.
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 FOR UPDATE NOWAIT', [yerler[0]!.hm, yerler[0]!.konum, statu.get(10)]);
    });
    assert.deepEqual((await olur(onay!)).sonuclar.map((x) => x.ileti), [null, null]);
  });
});
