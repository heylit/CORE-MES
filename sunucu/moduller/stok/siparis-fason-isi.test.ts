import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { acikSiparisSatirlariCevabi, type AcikSiparisSatiri } from '#paylasilan/sozlesme/stok.ts';
import { fasonDonusuKaydet } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { siparisFasonIsleri } from './servis/siparis-fason-isi.ts';

// 5696: mal kabul, fason siparişinin işini ve sayılarını sipariş satırından okur. Veriler uydurmadır.
const UC: DalAdimi[] = [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }];

describe('5696 fason siparişinin işi ve sayıları (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = fasonOrtami('stok_siparis_fason_isi');
  const { o, istek, say, gidis, gidisDuzelt, donusYazildi, isKur, adimi, dagit } = t;
  before(() => t.karantinaAc());
  const oku = async (isEmriId: number) => {
    const x = (await t.tx((db) => siparisFasonIsleri(db, [isEmriId]))).get(isEmriId)!;
    return [x.gonderilen, x.donen, x.hurda, x.firmada];
  };
  const satir = async (isEmriId: number): Promise<AcikSiparisSatiri> => {
    const c = await istek('yonetici', 'GET', '/stok/acik-siparis-satirlari');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const x = acikSiparisSatirlariCevabi.parse(c.govde).satirlar.find((s) => s.isEmriId === isEmriId);
    assert.ok(x, 'sipariş satırı açık listede');
    return x;
  };
  const emirYaz = (id: number, sql: string): Promise<unknown> => o().sahip.sorgu(`UPDATE uretim_emri SET ${sql} WHERE id = $1`, [id]);

  test('gönderilmemiş, gönderilmiş, dönen, hurda; sıfıra düzeltilen gidiş gönderilmemiştir', async () => {
    const x = await isKur({ adimlar: UC });
    assert.deepEqual(await oku(x.isEmriId), [0, 0, 0, 0]);
    await say(x.k.id, 9, 0, 10);
    await gidis(x, 9);
    assert.equal((await gidisDuzelt(x, 0)).durum, 200);
    assert.deepEqual(await oku(x.isEmriId), [0, 0, 0, 0]);
    await gidis(x, 9);
    await t.tx((db) => fasonDonusuKaydet(db, t.yonetici(), x.k.id, x.isEmriId, 3, 2));
    assert.deepEqual(await oku(x.isEmriId), [9, 3, 2, 4]);
  });

  test('bölünen işte sayı partilerin toplamıdır; parti kendi sayısını taşır', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    const [a, b] = await dagit(x.k.id, [5, 4]) as [number, number];
    const [ia, ib] = [await adimi(a, 20), await adimi(b, 20)];
    assert.deepEqual(await oku(x.isEmriId), [0, 0, 0, 0]);
    await gidis({ ...x, isEmriId: ia }, 5);
    assert.deepEqual([await oku(x.isEmriId), await oku(ia), await oku(ib)], [[5, 0, 0, 5], [5, 0, 0, 5], [0, 0, 0, 0]]);
    // Üst iş ile partisi birlikte sorulunca da parti üst işe sayılır.
    const ikisi = await t.tx((db) => siparisFasonIsleri(db, [x.isEmriId, ia]));
    assert.deepEqual([ikisi.get(x.isEmriId)!.gonderilen, ikisi.get(ia)!.gonderilen], [5, 5]);
    assert.deepEqual([ikisi.get(x.isEmriId)!.adimlar.toSorted((m, n) => m - n), ikisi.get(ia)!.adimlar], [[x.isEmriId, ia, ib].toSorted((m, n) => m - n), [ia]]);
  });

  test('parça üst işten gittikten sonra bölünen işte giden bir kez sayılır, kaybolmaz', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    await gidis(x, 4);
    // 5701: giden 4 parça üst işte kalır, partilere yalnız gitmemiş 5 parça dağıtılır.
    const [a, b] = await dagit(x.k.id, [3, 2]) as [number, number];
    const [ia, ib] = [await adimi(a, 20), await adimi(b, 20)];
    assert.deepEqual([await oku(x.isEmriId), await oku(ia), await oku(ib)], [[4, 0, 0, 4], [0, 0, 0, 0], [0, 0, 0, 0]], 'bölünme sayıyı değiştirmez');
    await gidis({ ...x, isEmriId: ia }, 3);
    assert.deepEqual([await oku(x.isEmriId), await oku(ia)], [[7, 0, 0, 7], [3, 0, 0, 3]]);
    await gidis({ ...x, isEmriId: ib }, 2);
    assert.deepEqual([await oku(x.isEmriId), await oku(ib)], [[9, 0, 0, 9], [2, 0, 0, 2]]);
  });

  test('siparişi kendi adımında olan parti kardeşine katılınca gidiş katıldığı emirden okunur', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    const [a, b] = await dagit(x.k.id, [5, 4]) as [number, number];
    const [ia, ib] = [await adimi(a, 20), await adimi(b, 20)];
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [await t.hizmetSiparisi(x.firma), ia]);
    const c = await istek('planlama', 'POST', `/adimli-emirler/${b}/birlestir`, { kaynakEmirId: a, surum: await t.surum(b), kaynakSurum: await t.surum(a) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await gidis({ ...x, isEmriId: ib }, 9);
    assert.deepEqual([await oku(ia), await oku(ib)], [[9, 0, 0, 9], [9, 0, 0, 9]]);
    const s = await satir(ia);
    assert.deepEqual([s.emirIptal, s.fasonIsi?.gonderilen, s.fasonIsi?.emirNo], [false, 9, (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [b]))!.no]);
  });

  test('sipariş satırı işi, hizmet adını ve emrin iptalini yazar; birleşen emir iptal sayılmaz', async () => {
    const x = await isKur({ adimlar: UC });
    await say(x.k.id, 9, 0, 10);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [await t.hizmetSiparisi(x.firma), x.isEmriId]);
    const once = await satir(x.isEmriId);
    assert.deepEqual([once.fasonIsi, once.emirIptal, typeof once.hizmetAdi], [{ emirNo: once.emirNo, opNo: 20, adim: 'Adım 2', gonderilen: 0, cikacak: 0, donen: 0, hurda: 0, firmada: 0 }, false, 'string']);
    await gidis(x, 9);
    await donusYazildi(x, 4);
    assert.deepEqual((await satir(x.isEmriId)).fasonIsi, { emirNo: once.emirNo, opNo: 20, adim: 'Adım 2', gonderilen: 9, cikacak: 0, donen: 4, hurda: 0, firmada: 5 });
    await emirYaz(x.k.id, "durum = 'iptal', iptal = now()");
    const iptal = await satir(x.isEmriId);
    assert.deepEqual([iptal.emirIptal, iptal.fasonIsi?.firmada], [true, 5], 'iptal emirde firmadaki parça görünür');
    const hedef = await isKur({ adimlar: UC });
    await emirYaz(x.k.id, `birlestigi_emir_id = ${String(hedef.k.id)}`);
    assert.equal((await satir(x.isEmriId)).emirIptal, false);
  });

  test('gönderilmemiş işin parçası boş kutudan kabul edilirken sunucu eksi onayını yine sorar; onaysız hiçbir şey yazılmaz', async () => {
    const x = await isKur({ adimlar: UC });
    const siparisSatirId = await t.hizmetSiparisi(x.firma);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET is_emri_id = $2 WHERE id = $1', [siparisSatirId, x.isEmriId]);
    const { id: kutu } = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-BOS-FSN', 'fason' FROM stok_depo ORDER BY id LIMIT 1 RETURNING id"))!;
    const hareketler = () => o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi').then((s) => s!.n);
    const once = await hareketler();
    const c = await istek<{ kod: string }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: x.k.ham, miktar: '3', siparisSatirId, siparisMiktari: '3', fason: { malzemeId: x.k.ham, konumId: kutu, miktar: '3' } }] });
    assert.deepEqual([c.durum, c.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(c.govde));
    assert.equal(await hareketler(), once);
  });

  test('sorgu sayısı iş sayısıyla artmaz', async () => {
    const isler = [await isKur({ adimlar: UC }), await isKur({ adimlar: UC }), await isKur({ adimlar: UC })].map((x) => x.isEmriId);
    const sorguSayisi = (idler: number[]) => t.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad) => {
        const d: unknown = Reflect.get(h, ad);
        return typeof d !== 'function' ? d : (...a: unknown[]): unknown => { if (ad === 'sorgu' || ad === 'tek') n += 1; return Reflect.apply(d, h, a); };
      } });
      assert.equal((await siparisFasonIsleri(sayan, idler)).size, idler.length);
      return n;
    });
    const tek = await sorguSayisi(isler.slice(0, 1));
    assert.ok(tek > 0);
    assert.equal(await sorguSayisi(isler), tek);
    assert.equal(await sorguSayisi([]), 0);
  });
});
