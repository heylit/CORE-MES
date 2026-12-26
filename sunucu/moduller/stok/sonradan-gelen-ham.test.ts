// 5218: hammadde yetmeden sayılan parçanın eksisi, hammadde sonradan iş adına gelince kapanır; işin önce ortak stoktan kullandığı onu eksiltmez.
import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { kararEksisiOrtami } from './karar-eksisi-ortak.test.ts';
import { lotaDevret } from './servis/uretim-lotu.ts';
import * as sorgular from './sorgular.ts';

describe('stok: sayımdan sonra iş adına gelen hammadde (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, basla, bitir, emirAc, gonder, istek, kisi, makineEkle, o, say, statu, surumu, tx, yeniFreze } = kararEksisiOrtami('stok_sonradan_ham');
  beforeEach(yeniFreze);
  const satirlar = async (konum: number): Promise<number[]> => (await o().vt.sorgu<{ m: number }>(
    'SELECT miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar <> 0 ORDER BY 1', [yer.hm, konum])).map((x) => x.m);
  const toplam = async (): Promise<number> => (await o().vt.tek<{ m: number }>('SELECT sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1', [yer.hm]))!.m;
  // Depodan işin istasyonuna hammadde: ortak (işsiz) ya da işin adıyla.
  const ham = (e: Emir, miktar: number, uretimEmriId: number | null = e.id) => gonder(e, miktar, { statuId: null, uretimEmriId, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id } });
  const gelsin = async (e: Emir, miktar: number, emir: number | null = e.id): Promise<void> => alindi(await ham(e, miktar, emir), miktar);
  const urunu = (e: Emir, miktar: number) => gonder(e, miktar, { partiId: null, statuId: statu.get(10)! });
  const azalt = async (e: Emir, adet: number): Promise<void> => { const y = await kisi('yonetici'); await tx((db) => emirSayim(db, y, e.id, { tur: 'saglam', adet: -adet })); };
  // Ortak hammaddeden 3 sayılır, 2'si hammadde yetmeden.
  const kur = async (birim = '1', ortak = 3): Promise<Emir> => {
    const e = await emirAc(8, { hamYeri: yer.depo, birim });
    await gelsin(e, ortak, null);
    await basla(e.id);
    await say(e.id, 3);
    return e;
  };

  test('iş adına gelen, ortak stoktan kullanılana takılmadan eksiyi kapatır', async () => {
    const e = await kur();
    await say(e.id, 2);
    assert.deepEqual(await satirlar(e.ist.konum), [-2]);
    const urun = await urunu(e, 2);
    await gelsin(e, 2);
    const once = await toplam();
    await alindi(urun, 2);
    assert.deepEqual([await satirlar(e.ist.konum), await toplam()], [[], once]);
  });
  test('eksiden az gelen kadar kapanır, ortak stoktan tamamlanmaz', async () => {
    const e = await kur();
    await say(e.id, 2);
    const urun = await urunu(e, 2);
    await gelsin(e, 1);
    await gelsin(e, 4, null);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), [-1, 4]);
  });
  test('gelen parça başka yere gitmişse ya da yola çıkmışsa eksi açık kalır', async () => {
    for (const alinsin of [true, false]) {
      const e = await kur();
      await say(e.id, 2);
      const urun = await urunu(e, 2);
      await gelsin(e, 2);
      const t = await gonder(e, 2, { statuId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: yer.depo.id } });
      if (alinsin) await alindi(t, 2);
      await gelsin(e, 2, null);
      await alindi(urun, 2);
      assert.deepEqual((await satirlar(e.ist.konum)).filter((m) => m < 0), [-2], alinsin ? 'gitti' : 'yolda');
    }
  });
  test('teslim yoldayken kaynağa dönen parça da, teslim alındıktan sonra da işin bıraktığıdır', async () => {
    const e = await emirAc(8, { hamYeri: yer.depo });
    await gelsin(e, 3, null);
    const geri = await gonder(e, 3, { statuId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: yer.depo.id } });
    await basla(e.id);
    await say(e.id, 2);
    const urun = await urunu(e, 2);
    await gelsin(e, 2);
    await alindi(geri, 3);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), []);
  });
  test('gelenin bir kısmı sonraki sayımda kullanılmışsa kalanı kapatır', async () => {
    const e = await kur();
    await say(e.id, 2);
    const urun = await urunu(e, 2);
    await gelsin(e, 2);
    await say(e.id, 1);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), [-1]);
  });
  test('başka işin aynı satırdaki parçası eksiyi kapatmaz', async () => {
    const e = await kur();
    await say(e.id, 2);
    const urun = await urunu(e, 2);
    const diger = await emirAc(4, { ist: e.ist, parti: e.parti, hamYeri: yer.depo });
    await gelsin(diger, 2);
    await gelsin(e, 1);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), [-1, 2]);
  });
  test('sayımı azaltılıp geri verilen, hiç sayılmamış gibidir', async () => {
    const e = await kur();
    await say(e.id, 2);
    const urun = await urunu(e, 2);
    await gelsin(e, 2);
    await gelsin(e, 2, null);
    await say(e.id, 2);
    await azalt(e, 2);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), [2]);
  });
  test('ortak stoktan sayıp azaltan işin bıraktığı olmaz, eksisi açık kalır', async () => {
    const e = await kur();
    await azalt(e, 3);
    const baska = await emirAc(4, { ist: e.ist, parti: e.parti, hamYeri: yer.depo });
    await alindi(await gonder(baska, 3, { statuId: null, uretimEmriId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: yer.depo.id } }), 3);
    await say(e.id, 2);
    const urun = await urunu(e, 2);
    await gelsin(e, 3, null);
    await alindi(urun, 2);
    assert.deepEqual((await satirlar(e.ist.konum)).filter((m) => m < 0), [-2]);
  });
  test('hammadde sayımdan önce yola çıkıp sonra alınırsa da eksi kapanır', async () => {
    const e = await emirAc(8, { hamYeri: yer.depo });
    await gelsin(e, 3, null);
    const yolda = await ham(e, 2);
    await basla(e.id);
    await say(e.id, 5);
    const urun = await urunu(e, 2);
    await alindi(yolda, 2);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), []);
  });
  for (const isOrtak of [true, false]) test(`önce ortak stoktan kullanan öteki işin parçası korunur (${isOrtak ? 'iş de ortaktan kullanmış' : 'iş kullanmamış'})`, async () => {
    const e = await emirAc(8, { hamYeri: yer.depo });
    const diger = await emirAc(8, { ist: e.ist, parti: e.parti, hamYeri: yer.depo });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [diger.id, await makineEkle(e.ist.id)]);
    await gelsin(diger, 3, null);
    await basla(diger.id);
    await say(diger.id, 3);
    await basla(e.id);
    if (isOrtak) { await gelsin(e, 3, null); await say(e.id, 3); }
    await say(e.id, 2);
    const urun = await urunu(e, 2);
    await gelsin(diger, 2);
    await gelsin(e, 2);
    await alindi(await gonder(e, 2, { statuId: null, uretimEmriId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: yer.depo.id } }), 2);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), [-2, 2]);
  });
  test('gelen hammaddenin lotu yerinde değişse de (üretim lotu) eksi yeni lottan kapanır', async () => {
    const e = await emirAc(8, { hamYeri: yer.depo });
    await gelsin(e, 3, null);
    await basla(e.id);
    await say(e.id, 5);
    const urun = await urunu(e, 2);
    await gelsin(e, 2);
    const kaynak = (await o().vt.tek<{ p: number }>('SELECT parti_id::int AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id IS NOT NULL AND miktar = 2', [yer.hm, e.ist.konum]))!.p;
    const y = await kisi('yonetici');
    const lot = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id) VALUES ($1, 'ORN-YENI-LOT-' || $3::int, $2, $3) RETURNING id::int", [yer.hm, y.id, e.id]))!.id;
    await tx((db) => lotaDevret(db, y.id, { malzemeId: yer.hm, konumId: e.ist.konum, kaynakParti: kaynak, hedefParti: lot, miktar: '2', uretimEmriId: e.id, aciklama: 'ORN' }));
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), []);
  });
  test('yoldaki parça yalnız serbestse serbest satırdan düşülür', async () => {
    const e = await emirAc(8, { hamYeri: yer.depo });
    await gelsin(e, 3);
    const t = await gonder(e, 2, { statuId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: yer.depo.id } });
    const satirda = async (): Promise<number> => (await sorgular.lotSatiriHareketleri(o().vt, { emirler: [e.id], konumId: e.ist.konum, malzemeId: yer.hm, statuId: null })).reduce((x, h) => x + Number(h.miktar), 0);
    assert.equal(await satirda(), 1);
    await o().sahip.sorgu("UPDATE stok_teslim SET kalite_durumu = 'sartli' WHERE id = $1", [t.id]);
    assert.equal(await satirda(), 3);
  });
  test('ikinci teslimde de aynı kural: her ürün kendi eksisini kapatır', async () => {
    const e = await kur();
    await say(e.id, 2);
    const [bir, iki] = [await urunu(e, 1), await urunu(e, 1)];
    await gelsin(e, 2);
    await alindi(bir, 1);
    assert.deepEqual(await satirlar(e.ist.konum), [-1, 1]);
    await alindi(iki, 1);
    assert.deepEqual(await satirlar(e.ist.konum), []);
  });
  test('parça başına 0,3333 kg', async () => {
    const e = await kur('0.3333', 1);
    await say(e.id, 2);
    const eksi = await satirlar(e.ist.konum);
    assert.equal(eksi.length, 1);
    assert.ok(eksi[0]! < 0);
    const urun = await urunu(e, -eksi[0]!);
    await gelsin(e, -eksi[0]!);
    await alindi(urun, -eksi[0]!);
    assert.deepEqual(await satirlar(e.ist.konum), []);
  });
  // 3 ve 2 adetlik iki parti; ilki 3'ünü sayar, ikincisi 2'sini hammadde yetmeden.
  const partiler = async (ortakGelir: boolean): Promise<{ e: Emir; bir: Emir; iki: Emir }> => {
    const e = await emirAc(5, { hamYeri: yer.depo });
    const c = await istek<unknown>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: [{ adet: 3 }, { adet: 2 }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const l = (await o().vt.sorgu<{ id: number }>('SELECT id::int FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [e.id])).map((x) => ({ ...e, id: x.id }));
    for (const p of l) {
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 10', [p.id, await makineEkle(e.ist.id), e.ist.id]);
      await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [p.id, e.ist.id]);
      await o().sahip.sorgu('INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, CASE op_no WHEN 10 THEN $2::int ELSE $3::int END, NULL FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ON CONFLICT DO NOTHING', [p.id, e.ist.konum, yer.freze.konum]);
    }
    const [bir, iki] = [l[0]!, l[1]!];
    if (ortakGelir) { await gelsin(e, 3, null); await basla(bir.id); await say(bir.id, 3); await bitir(bir.id); }
    return { e, bir, iki };
  };
  test('kardeş partinin önce ortak stoktan saydığı, sonra gelen partininkini eksiltmez', async () => {
    const { e, iki } = await partiler(true);
    await basla(iki.id);
    await say(iki.id, 2);
    assert.deepEqual(await satirlar(e.ist.konum), [-2]);
    const urun = await urunu(iki, 2);
    await gelsin(iki, 2);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), []);
  });
  test('kardeş partinin sonradan aldığı düşer', async () => {
    const { e, bir, iki } = await partiler(false);
    await basla(iki.id);
    await say(iki.id, 2);
    const urun = await urunu(iki, 2);
    await gelsin(iki, 2);
    await basla(bir.id);
    await say(bir.id, 1);
    await gelsin(e, 5, null);
    await alindi(urun, 2);
    assert.deepEqual(await satirlar(e.ist.konum), [-1, 5]);
  });
});
