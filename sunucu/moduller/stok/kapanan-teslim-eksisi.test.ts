// 5208: parça yoldayken sayılan adımın eksisi, parça kaynağında yeniden boşta kalınca o parçayla kapanır. Rota: OP 10 torna, OP 20 ve OP 30 freze.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { ayrilanParcaOrtami } from './ayrilan-parca-ortak.test.ts';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';
import { isler } from './isler.ts';
import { numuneKarariYansit, numuneTeslimi, suresiDolanTeslimleriIptal } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { kaynagindaKalanTeslimler } from './sorgular.ts';

describe('stok: yola çıkıp geri dönen parçanın eksisi (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, basla, bitir, dus, emirAc, gonder, hareketleri, istek, kisi, kolAyir, o, op10, say, statu, tx, yeniFreze } = ayrilanParcaOrtami('stok_kapanan_teslim');
  beforeEach(yeniFreze);
  const satirlar = async (konum: number): Promise<number[]> => (await o().vt.sorgu<{ m: number }>(
    'SELECT miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 ORDER BY 1', [yer.hm, konum])).map((x) => x.m);
  const frezede = async (adet = 3): Promise<Emir> => { const e = await emirAc(adet); await op10(e, adet); await alindi(await gonder(e, adet), adet); return e; };
  const yola = (e: Emir, adet: number): Promise<Teslim> => gonder(e, adet, { kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id } });
  const adim = async (e: Emir): Promise<void> => { await basla(e.id); await say(e.id, 3); await bitir(e.id); };
  const kapat = async (t: Teslim, yol: 'iptal-et' | 'reddet'): Promise<void> => {
    const c = await istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/${yol}`, { surum: t.surum, ...(yol === 'reddet' ? { neden: 'ORN red' } : {}) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  // Kapanış işlemi dışında kapanan eksi dakikalık işle kapanır; iş kayıttan bulunur.
  const donenIsi = async (): Promise<void> => {
    const is = isler.find((x) => x.ad === 'stok-donen-eksi');
    assert.ok(is, 'dakikalık iş kayıtlı');
    await tx((db) => is.calis!(db, { uyar: () => undefined, hata: () => undefined }));
  };
  const suresiDolsun = async (): Promise<void> => {
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.yolda-suresi-dk', '120', $1)", [(await kisi('yonetici')).id]);
    try {
      await o().sahip.sorgu("UPDATE stok_teslim SET gonderim = now() - interval '3 hours' WHERE durum = 'yolda'");
      assert.equal(await tx((db) => suresiDolanTeslimleriIptal(db)), 1);
      await donenIsi();
    } finally { await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'stok.yolda-suresi-dk'"); }
  };
  const yollar: [string, (t: Teslim) => Promise<void>][] = [['geri çekilince', (t) => kapat(t, 'iptal-et')], ['reddedilince', (t) => kapat(t, 'reddet')], ['süresi dolunca', suresiDolsun]];

  for (const [ad, yap] of yollar) test(`5208: iş bittikten sonra teslim ${ad} artı ve eksi yan yana kalmaz`, async () => {
    const e = await frezede();
    const yanlis = await yola(e, 1);
    await adim(e);
    await adim(e);
    assert.deepEqual(await satirlar(yer.freze.konum), [-1, 1], 'parça yolda, sayım onun için eksi yazdı');
    await yap(yanlis);
    assert.deepEqual(await satirlar(yer.freze.konum), []);
  });
  test('5208: iş sürerken geri çekilince eksi hemen kapanır, sonraki adım eksi yazmadan biter', async () => {
    const e = await frezede();
    const yanlis = await yola(e, 1);
    await adim(e);
    await kapat(yanlis, 'iptal-et');
    assert.deepEqual((await satirlar(yer.freze.konum)).filter((m) => m < 0), []);
    await adim(e);
    assert.deepEqual(await satirlar(yer.freze.konum), []);
  });
  test('5208: gönderilenden az alınınca kaynakta kalan parça da eksiyi kapatır', async () => {
    const e = await frezede();
    const yanlis = await yola(e, 2);
    await adim(e);
    await alindi(yanlis, 1);
    assert.deepEqual((await tx((db) => kaynagindaKalanTeslimler(db, 10))).filter((x) => x.malzemeId === yer.hm).map((x) => x.uretimEmriId), [e.id], 'kapanamayan eksi yeniden denenir');
    assert.deepEqual(await satirlar(yer.depo.konum), [], 'üçü de sayıldı: alınan parça eksiyi kapatır');
    assert.deepEqual((await satirlar(yer.freze.konum)).filter((m) => m < 0), []);
    assert.equal((await satirlar(yer.freze.konum)).reduce((a, b) => a + b, 0), 3, 'işin toplamı değişmez');
  });
  for (const karar of ['onay', 'sapma'] as const) test(`5208: yoldaki numuneye ${karar} verilince eksi kapanır`, async () => {
    const e = await frezede();
    const kaynakKimligi = `ORN-5208-${karar}`;
    const { id } = await kisi('yonetici');
    const op10Adimi = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [e.id]))!.id;
    const n = await tx((db) => numuneTeslimi(db, { uretimEmriId: e.id, isEmriId: op10Adimi, istasyonId: yer.freze.id, kisiId: id, adet: 1, kaynakKimligi, hedefIstasyonId: yer.depo.id }));
    assert.ok('teslim' in n, JSON.stringify(n));
    await adim(e);
    await adim(e);
    assert.deepEqual(await satirlar(yer.freze.konum), [-1, 1]);
    const c = await tx((db) => numuneKarariYansit(db, { kaynakKimligi, karar, kisiId: id }));
    assert.ok('iptal' in c, JSON.stringify(c));
    assert.deepEqual(await satirlar(yer.freze.konum), []);
  });
  test('5208: eksi yoksa geri çekme hareket yazmaz, başka işin eksisi durur', async () => {
    const [e, diger] = [await frezede(), await frezede()];
    const digerinin = await yola(diger, 1);
    await adim(diger);
    const once = [(await hareketleri([e.id])).length, (await hareketleri([diger.id])).length, await satirlar(yer.freze.konum)];
    await kapat(await yola(e, 1), 'iptal-et');
    assert.deepEqual([(await hareketleri([e.id])).length, (await hareketleri([diger.id])).length, await satirlar(yer.freze.konum)], once);
    await kapat(digerinin, 'iptal-et');
    assert.deepEqual((await satirlar(yer.freze.konum)).filter((m) => m < 0), []);
  });
  test('5771: reddedilmiş parça geri dönünce eksiyi kapatır, sayılan parça kırmızı olur', async () => {
    const e = await frezede();
    const { id: kisiId } = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, kisiId, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'red', miktar: 1000n, uretimEmriId: e.id, aciklama: 'ORN' }));
    const yanlis = await gonder(e, 1, { kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id }, kaliteDurumu: 'red' });
    await adim(e);
    await kapat(yanlis, 'iptal-et');
    const kalanlar = await o().vt.sorgu<{ op10: boolean; q: string; m: number }>(
      `SELECT statu_id = $2 AS "op10", kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar <> 0 GROUP BY 1, 2`, [yer.hm, statu.get(10)]);
    assert.deepEqual(kalanlar, [{ op10: false, q: 'red', m: 1 }]);
    assert.deepEqual((await satirlar(yer.freze.konum)).filter((m) => m < 0), []);
  });
  for (const [ad, yap] of yollar) test(`5208: lotsuz ürün ${ad} eksi açık kalır ve ürün yeniden gönderilebilir; ürün ilerleyince kapanır`, async () => {
    const e = await emirAc(3);
    await op10(e, 3);
    const girdi = await gonder(e, 3);
    await basla(e.id);
    await say(e.id, 3);
    const yolla = () => gonder(e, 3, { partiId: null, statuId: statu.get(20)!, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id } });
    const urun = await yolla();
    await alindi(girdi, 3);
    await yap(urun);
    await donenIsi();
    assert.deepEqual(await satirlar(yer.freze.konum), [-3, 3, 3]);
    await alindi(await yolla(), 3);
    assert.deepEqual(await satirlar(yer.freze.konum), []);
  });
  test('5208: bölünmüş işte üst işin parçası geri dönünce kolun eksisi kapanır', async () => {
    const e = await frezede();
    const yanlis = await yola(e, 3);
    const kol = await kolAyir(e.id, 1);
    await basla(kol);
    await say(kol, 1);
    await bitir(kol);
    assert.equal((await satirlar(yer.freze.konum)).filter((m) => m < 0).length, 1, 'kol yoldaki parçayı saydı');
    await kapat(yanlis, 'iptal-et');
    assert.deepEqual((await satirlar(yer.freze.konum)).filter((m) => m < 0), []);
  });
  test('5208: teslim aynı anda hem geri çekilip hem reddedilince biri 409 alır, eksi bir kez kapanır', async () => {
    const e = await frezede();
    const t = await yola(e, 1);
    await adim(e);
    await adim(e);
    const c = await Promise.all([
      istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum }), istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/reddet`, { surum: t.surum, neden: 'ORN red' })]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409]);
    assert.deepEqual(await satirlar(yer.freze.konum), []);
  });
  for (const yol of ['iptal-et', 'reddet'] as const) test(`5208: satır o an başka işlemdeyse teslim yine kapanır (${yol}), eksi sonraki denemede kapanır`, async () => {
    const e = await frezede();
    const t = await yola(e, 1);
    await adim(e);
    await adim(e);
    await tx(async (db) => {
      await db.sorgu('SELECT 1 FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 FOR UPDATE', [yer.hm, yer.freze.konum]);
      await kapat(t, yol);
    });
    assert.deepEqual(await satirlar(yer.freze.konum), [-1, 1]);
    await donenIsi();
    assert.deepEqual(await satirlar(yer.freze.konum), []);
  });
  for (const [donen, beklenen] of [[1, [-1]], [2, []]] as const) test(`5208: iki parçanın eksisi varken ${String(donen)} parça dönünce o kadarı kapanır`, async () => {
    const e = await frezede();
    const [t1, t2] = [await yola(e, 1), await yola(e, 1)];
    await adim(e);
    await adim(e);
    if (donen === 1) await kapat(t1, 'iptal-et'); else await Promise.all([kapat(t1, 'iptal-et'), kapat(t2, 'reddet')]);
    await donenIsi();
    assert.deepEqual((await satirlar(yer.freze.konum)).filter((m) => m < 0), beklenen);
    assert.equal((await satirlar(yer.freze.konum)).reduce((a, b) => a + b, 0), 0);
  });
  test('5208: eksi kapandıktan sonra sayım bir azaltılınca lotsuz artı ya da eksi oluşmaz', async () => {
    const e = await frezede();
    const t = await yola(e, 1);
    await basla(e.id);
    await say(e.id, 3);
    await kapat(t, 'iptal-et');
    await dus(e.id, 1);
    const hal = await o().vt.sorgu<{ lotlu: boolean; statu: number; m: number }>(
      'SELECT parti_id IS NOT NULL AS lotlu, statu_id::int AS statu, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND miktar <> 0 GROUP BY 1, 2 ORDER BY 2', [yer.hm, yer.freze.konum]);
    assert.deepEqual(hal.filter((x) => x.statu === statu.get(10)), [{ lotlu: true, statu: statu.get(10), m: 1 }]);
    assert.equal(hal.reduce((a, x) => a + x.m, 0), 3);
    assert.deepEqual((await satirlar(yer.freze.konum)).filter((m) => m < 0), []);
  });
  test('5208: iş sürerken geri çekilen sayılmış parça yeniden gönderilmek istenince stok yetmediği söylenir', async () => {
    const e = await frezede();
    const t = await yola(e, 1);
    await adim(e);
    await kapat(t, 'iptal-et');
    const c = await istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: '1', statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: yer.freze.id }, hedef: { istasyonId: yer.depo.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: 'ORN-5208-yeniden' });
    assert.deepEqual([c.durum, c.govde.mesaj], [400, 'Burada 0 var; fazlası gönderilemez.']);
  });
  test('5208: işin bırakmadığı hammadde lotu dönünce eksiye kendiliğinden bağlanmaz', async () => {
    const e = await emirAc(3);
    const t = await gonder(e, 40, { statuId: null, hedef: { istasyonId: yer.depo.id } });
    await op10(e, 3);
    const once = await satirlar(e.ist.konum);
    assert.deepEqual(once, [-3, 3, 40]);
    await kapat(t, 'iptal-et');
    assert.deepEqual(await satirlar(e.ist.konum), once);
  });
});
