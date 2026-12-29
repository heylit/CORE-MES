import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import type { Emir, Teslim } from './karar-eksisi-ortak.test.ts';
import { numuneKarariYansit, numuneTeslimi } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { malzemeFisiSatirlari } from './sorgular.ts';
import { lotsuz, yoldakiLotsuzOrtami, type Lot } from './yoldaki-lotsuz-ortak.test.ts';

// 5252: yoldayken sayılan lotsuz parçanın başka yolları (sonraki adım, hatalı ayırma, numune, geri alma, Logo fişi). Lotlu parça ölçüdür.
describe('stok: yoldayken sayılan lotsuz parça, öteki yollar (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, al, ayir, basla, bitir, denge, ekle, elleCikar, emirAc, gonder, isEmriNo, istasyon, istek, karar, kisi, kisiler, kolAyir, kur, o, say, sonuc, statu, tx, urunuGonder, yola, yeniFreze } =
    yoldakiLotsuzOrtami('stok_yoldaki_lotsuz_yol');
  beforeEach(yeniFreze);
  const RET_9 = [400, 'Kaynakta yeterli stok yok (mevcut 9); gönderen teslimi iptal edip düzeltmeli.'];
  const cevap = async (t: Teslim, n: number) => { const r = await al(t, n); return [r.durum, r.govde.mesaj]; };
  const sayilanYolda = async (lot: Lot = lotsuz, hedef = yer.depo.konum, sayilan = 1): Promise<{ e: Emir; t: Teslim }> => {
    const e = await kur(10, lot);
    const t = await yola(e, 10, lot, hedef);
    await basla(e.id); await say(e.id, sayilan);
    return { e, t };
  };

  test('kesirli birim: sayılanın miktarı geri döner', async () => {
    const e = await kur(4, lotsuz, { birim: '1.6666' });
    const t = await yola(e, 4);
    await basla(e.id); await say(e.id, 1);
    assert.equal((await al(t, 4)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1.667]], hedef: [[10, 2.333]] });
  });
  test('OP 20 nin ürünü yoldayken OP 30 sayar', async () => {
    const e = await kur(10);
    await basla(e.id); await say(e.id, 10); await bitir(e.id);
    const t = await urunuGonder(e.id, 10, yer.depo);
    await basla(e.id); await say(e.id, 1);
    const once = (await denge()).toplam;
    assert.equal((await al(t, 10)).durum, 200);
    assert.deepEqual([await sonuc(), (await denge()).toplam], [{ freze: [], hedef: [[20, 9]] }, once]);
  });
  for (const ustOnce of [true, false]) test(`üst 6 ve kol 4 yolda, üst 1 sayar; ${ustOnce ? 'üst' : 'kol'} önce alır: toplam 9`, async () => {
    const e = await kur(10);
    const kol = await kolAyir(e.id, 4);
    const [baska, us] = [await istasyon('talasli'), await yola(e, 6)];
    const l: [Teslim, number][] = [[us, 6], [await yola({ ...e, id: kol }, 4, lotsuz, baska.konum), 4]];
    await basla(e.id); await say(e.id, 1);
    for (const [t, n] of ustOnce ? l : l.reverse()) assert.equal((await al(t, n)).durum, 200);
    const s = [(await sonuc()).hedef, (await sonuc(baska.konum)).hedef];
    assert.deepEqual([(await sonuc()).freze, s], [[[20, 1]], ustOnce ? [[[10, 6]], [[10, 3]]] : [[[10, 5]], [[10, 4]]]]);
  });
  test('hurdası geri alınıp sağlam sayılan parça bir kez sayılır', async () => {
    const { e, t } = await sayilanYolda();
    await say(e.id, 1, 'hurda'); await say(e.id, -1, 'hurda'); await say(e.id, 1);
    assert.equal((await al(t, 10)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 2]], hedef: [[10, 8]] });
  });
  test('geri alınan hurda, sayım dışı çıkışın yerini tutmaz: 10 alınamaz, 9 alınır', async () => {
    const { e, t } = await sayilanYolda();
    await say(e.id, 1, 'hurda'); await say(e.id, -1, 'hurda'); await elleCikar(1);
    assert.deepEqual(await cevap(t, 10), RET_9);
    assert.equal((await al(t, 9)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 8]] });
  });
  test('yola çıkmadan sayılan geri alınıp yeniden sayılırsa yalnız fazlası döner', async () => {
    const e = await kur(10);
    await basla(e.id); await say(e.id, 2);
    const t = await yola(e, 8);
    await say(e.id, -2); await say(e.id, 3);
    assert.equal((await al(t, 8)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 3]], hedef: [[10, 7]] });
  });
  for (const lotlu of [true, false]) test(`${lotlu ? 'lotlu' : 'lotsuz'}: yoldayken hatalı ayrılan parça, dört karar`, async () => {
    const gorulen: unknown[] = [];
    for (const ne of [null, 'hurda', 'rework', 'kabul'] as const) {
      await yeniFreze();
      const e = await kur(10, lotlu ? {} : lotsuz);
      const t = await yola(e, 10, lotlu ? {} : lotsuz);
      await basla(e.id);
      const k = await ayir(e.id, 1);
      if (ne !== null) await karar(k, ne);
      gorulen.push([ne, (await al(t, 10)).durum, (await sonuc()).hedef, (await sonuc()).freze.filter(([op]) => op === 10)]);
      await denge();
    }
    assert.deepEqual(gorulen, [[null, 200, [[10, 10]], []], ['hurda', 200, [[10, 9]], []], ['rework', 200, [[10, 10]], []], ['kabul', 200, [[10, 9]], []]]);
  });
  test('işin elle çıkışı dönmez, alınabilen 9 dur; başka işin firesi bugünkü sonucu değiştirmez', async () => {
    const e = await kur(10);
    const t = await yola(e, 10);
    await elleCikar(1, e.id);
    assert.deepEqual(await cevap(t, 10), RET_9);
    await yeniFreze();
    const [a, b] = [await kur(10), await emirAc(1, { hamYeri: yer.depo })];
    const ta = await yola(a, 10);
    await elleCikar(1, b.id, 'fire');
    assert.equal((await al(ta, 10)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[10, -1]], hedef: [[10, 10]] });
  });
  test('depo zeminine giden teslimde ret, şartlı parçada bugünkü sonuç değişmez', async () => {
    const zemin = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-ZEMIN', 'depo_zemini' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    assert.deepEqual(await cevap((await sayilanYolda(lotsuz, zemin)).t, 10), RET_9);
    await yeniFreze();
    const e = await kur(10);
    await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
      malzemeId: yer.hm, konumId: yer.freze.konum, partiId: null, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: 10_000n, uretimEmriId: e.id, aciklama: 'ORN',
    }));
    const t = await gonder(e, 10, { ...lotsuz, kaynak: { istasyonId: yer.freze.id }, hedef: { konumId: yer.depo.konum }, kaliteDurumu: 'sartli' });
    await basla(e.id); await say(e.id, 1);
    assert.equal((await al(t, 10)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[10, -1], [20, 1]], hedef: [[10, 10]] });
  });
  test('reddedilen teslim: 9 yeniden gönderilir', async () => {
    const { e, t } = await sayilanYolda();
    assert.equal((await istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/reddet`, { surum: t.surum, neden: 'ORN red' })).durum, 200);
    assert.equal((await al(await yola(e, 9), 9)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 9]] });
  });
  test('numunesi yoldayken bütün parçası sayılan işte ret kararı durmaz', async () => {
    const e = await kur(3);
    const [{ id: kisiId }, kaynakKimligi] = [await kisi('yonetici'), 'ORN-5252-ret'];
    const n = await tx(async (db) => numuneTeslimi(db, { uretimEmriId: e.id, isEmriId: await isEmriNo(e.id, 10), istasyonId: yer.freze.id, kisiId, adet: 1, kaynakKimligi, hedefIstasyonId: yer.depo.id }));
    assert.ok('teslim' in n, JSON.stringify(n));
    await basla(e.id); await say(e.id, 3);
    assert.deepEqual(await tx((db) => numuneKarariYansit(db, { kaynakKimligi, karar: 'ret', kisiId })), { atlandi: 'Numunenin parçası teslim edildiği yerde serbest değil; ret stoğa yazılmadı.' });
    assert.deepEqual(await sonuc(), { freze: [[20, 3]], hedef: [] });
    await denge();
  });
  test('alınmış teslim ve yerine dönen miktar elle geri alınamaz: lotlu parçadaki ret', async () => {
    const dene = async (lot: Lot) => {
      await yeniFreze();
      const { t } = await sayilanYolda(lot);
      assert.equal((await al(t, 10)).durum, 200);
      const { no } = (await o().sahip.tek<{ no: string }>('SELECT no FROM stok_teslim WHERE id = $1', [t.id]))!;
      const l = await o().sahip.sorgu<{ id: number; miktar: number }>("SELECT id, miktar::float8 AS miktar FROM stok_hareketi WHERE tur = 'transfer' AND aciklama LIKE $1 ORDER BY id DESC", [`Teslim ${no}%`]);
      const once = await sonuc();
      const c: unknown[] = [];
      for (const x of l) { const r = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(x.id)}/geri-al`, { neden: 'ORN' }); c.push([x.miktar, r.durum, r.govde.mesaj?.replaceAll(no, 'TS').replace(/STOK\.\S+/gu, 'İŞ').replace(/IST-\d+/gu, 'YER')]); }
      assert.deepEqual(await sonuc(), once);
      return c as [number, number, string][];
    };
    const [lotlu, l] = [await dene({}), await dene(lotsuz)];
    assert.deepEqual(l.map((x) => x[1]), l.map(() => 409), JSON.stringify(l));
    // 5280: yazı, parçanın sayıldığı yere döndüğünü söyler; düşürülecek sayım aramaz.
    for (const x of l) assert.match(x[2], /1 parçası \(YER\) alınmadan sayıldığı için sayıldığı yere döndü/u);
    for (const x of l) assert.ok(lotlu.some((y) => y[0] === x[0] && y[1] === x[1] && y[2] === x[2]), JSON.stringify([x, lotlu]));
  });
  test('5280: sayım düşürülünce de teslim geri alınmaz; kalan 9 yeni teslimle döner, 10 yeniden sayılır', async () => {
    const { e, t } = await sayilanYolda();
    assert.equal((await al(t, 10)).durum, 200);
    await say(e.id, -1);
    const { id } = (await o().sahip.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.id]))!;
    const r = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, { neden: 'ORN', eksiOnay: true });
    assert.equal(r.durum, 409);
    assert.match(r.govde.mesaj ?? '', /1 parçası \(IST-\d+\) alınmadan sayıldığı için sayıldığı yere döndü\. Teslim geri alınmaz; kalanı yeni teslimle gönderin\.$/u);
    const donus = await gonder(e, 9, { ...lotsuz, kaynak: { konumId: yer.depo.konum }, hedef: { konumId: yer.freze.konum } });
    assert.equal((await al(donus, 9)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[10, 10]], hedef: [] });
    await say(e.id, 10);
    assert.deepEqual(await sonuc(), { freze: [[20, 10]], hedef: [] });
  });
  test('iki Logo ambarı arasında alınan teslimin fişi tek satırdır: lotlu ve lotsuz 9; hepsi sayılmışsa satır yok', async () => {
    await o().sahip.sorgu("UPDATE stok_depo SET logo_ambar_no = 1 WHERE kod = 'ANA'");
    const depoId = await ekle("INSERT INTO stok_depo (kod, ad, logo_ambar_no) VALUES ('ORN2', 'ORN depo', 3) RETURNING id");
    const fisi = async (lot: Lot, sayilan: number) => {
      await yeniFreze();
      const h = await istasyon('talasli');
      await o().sahip.sorgu('UPDATE stok_konum SET depo_id = $2 WHERE id = $1', [h.konum, depoId]);
      const { t } = await sayilanYolda(lot, h.konum, sayilan);
      assert.equal((await al(t, 10)).durum, 200);
      const fisler = (await o().sahip.sorgu<{ id: number }>("SELECT DISTINCT f.id FROM stok_malzeme_fisi f JOIN stok_malzeme_fisi_hareketi b ON b.fis_id = f.id JOIN stok_hareketi x ON x.id = b.hareket_id WHERE f.tur = 'ambar' AND x.malzeme_id = $1", [yer.hm])).map((x) => x.id);
      assert.equal(fisler.length, 1);
      return (await malzemeFisiSatirlari(o().vt, fisler)).map((x) => ({ miktar: String(Number(x.miktar)), kaynakAmbarNo: x.kaynakAmbarNo, hedefAmbarNo: x.hedefAmbarNo }));
    };
    for (const lot of [{}, lotsuz]) assert.deepEqual(await fisi(lot, 1), [{ miktar: '9', kaynakAmbarNo: 1, hedefAmbarNo: 3 }]);
    assert.deepEqual(await fisi(lotsuz, 10), []);
  });
});
