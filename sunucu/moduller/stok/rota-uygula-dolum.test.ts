import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';
import { rotaUygulaOrtami } from './rota-uygula-ortak.test.ts';

const GOCLER = fileURLToPath(new URL('../../gocler/', import.meta.url));

// 5540 K12: göç, sütun gelmeden önce rota uygulanmış açık emirleri bir kez doldurur. Önceki kodun bıraktığı hâl, sütun boşaltılarak kurulur.
describe('5540: takılı emirlerin dolumu dolu tabloda (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = rotaUygulaOrtami(ellePayiOrtami('rotauyguladolum'));
  const { adimRevizyonlari, basla, bitir, dagit, denkMi, guncelle, istek, kanalSec, kolAyir, kur, o, say, sayimYaz, sonunaKadar } = t;
  const bosalt = () => o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET statu_revizyonu_id = NULL WHERE statu_revizyonu_id IS NOT NULL');
  const terminalde = async (is: () => Promise<void>): Promise<void> => {
    kanalSec('terminal');
    await is().finally(() => { kanalSec('ret'); });
  };
  const takili = async (): Promise<Dizi> => {
    const k = await kur();
    await say(k.id, 9);
    await guncelle(k);
    await bosalt();
    return k;
  };
  let klasor = '';
  after(async () => { if (klasor !== '') await rm(klasor, { recursive: true, force: true }); });
  // Göç, kendinden sonra gelen göçler hiç yokmuş gibi yeniden koşar.
  const gocuKos = async (): Promise<void> => {
    klasor = await mkdtemp(join(tmpdir(), 'tmiv2-dolum-'));
    const hepsi = (await readdir(GOCLER)).filter((ad) => ad.endsWith('.sql')).sort();
    const sira = hepsi.findIndex((ad) => ad.endsWith('_uretim_emirleri_statu_revizyonu.sql'));
    for (const ad of hepsi.slice(0, sira + 1)) await copyFile(join(GOCLER, ad), join(klasor, ad));
    await o().sahip.sorgu('DELETE FROM goc_kaydi WHERE ad >= $1', [hepsi[sira]]);
    assert.deepEqual(await gocleriUygula(o().ayar, klasor, { sema: o().sema }), [hepsi[sira]]);
  };
  const tablolar = () => o().sahip.sorgu(`SELECT (SELECT md5(string_agg(x::text, ',' ORDER BY x.id)) FROM stok_hareketi x) AS hareket, (SELECT md5(string_agg(x::text, ',' ORDER BY x::text)) FROM stok_bakiye x) AS bakiye,
    (SELECT md5(string_agg((to_jsonb(x) - 'statu_revizyonu_id')::text, ',' ORDER BY x.id)) FROM uretim_emirleri_is_emri x) AS adim, (SELECT md5(string_agg(x::text, ',' ORDER BY x.id)) FROM uretim_emri x) AS emir`);

  test('K12: yalnız parçası eski hâlde duran adımlar dolar; başka hiçbir satır değişmez ve dolan emirler temiz biter', async () => {
    const temiz = await kur();
    await say(temiz.id, 9);
    const durmus = await takili();
    const ilerlemis = await takili();
    await terminalde(() => say(ilerlemis.id, 9));
    const azaltilmis = await takili();
    const s = (await o().sahip.tek<{ id: number }>("SELECT max(id) AS id FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'saglam' AND adet > 1", [azaltilmis.id]))!.id;
    await terminalde(async () => {
      const c = await istek('yonetici', 'POST', `/adimli-emirler/${azaltilmis.id}/elle-duzeltme`, { sayimId: s, adet: 6, hurdaNedeniId: null, neden: 'ORN düzeltme' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    });
    const kollu = await takili();
    const kol = await kolAyir(kollu.id, 2, 3);
    const dagitilmis = await takili();
    const partiler = await dagit(dagitilmis.id, [5, 4]);
    // Kol OP 20'yi sayıp katılmıştır, emrin OP 20'si daha bekler; dolumsuz kolun parçası bulunmaz.
    const katilmis = await kur();
    await say(katilmis.id, 9);
    await say(await kolAyir(katilmis.id, 2, 3), 3);
    await guncelle(katilmis);
    // Emir OP 20'yi de bitirmiştir; süren OP 30 kendi 6 parçasından fazlasını, kolunkini de tüketmiştir.
    const katilmisIleri = await kur();
    await say(katilmisIleri.id, 9);
    await say(await kolAyir(katilmisIleri.id, 2, 3), 3);
    await say(katilmisIleri.id, 6);
    await basla(katilmisIleri.id);
    await sayimYaz(katilmisIleri.id, 7);
    await guncelle(katilmisIleri);
    const katilmisTemiz = await kur();
    await say(katilmisTemiz.id, 9);
    await say(await kolAyir(katilmisTemiz.id, 2, 3), 3);
    await bosalt();
    const bolunmus = await kur();
    await basla(bolunmus.id);
    await sayimYaz(bolunmus.id, 2);
    await guncelle(bolunmus);
    await bosalt();
    await terminalde(async () => { await sayimYaz(bolunmus.id, 6); await bitir(bolunmus.id); });
    const bitmis = await takili();
    await terminalde(async () => { await say(bitmis.id, 9); await say(bitmis.id, 9); });
    const smartes = await takili();
    // Kaynak sonradan değiştirilemez; SmartES'ten açılmış emrin kilidi göç koşarken açıktır.
    await o().sahip.sorgu(`ALTER TABLE uretim_emri DISABLE TRIGGER USER;
      UPDATE uretim_emri SET acilis_kaynagi = 'smartes', smartes_no = 990001 WHERE id = ${smartes.id}; ALTER TABLE uretim_emri ENABLE TRIGGER USER`);
    t.uyarilar.splice(0);
    await bosalt();

    const once = await tablolar();
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_is_emri DROP COLUMN statu_revizyonu_id');
    await gocuKos();
    assert.deepEqual(await tablolar(), once, 'stok, hareket, emir ve adımın öteki sütunları değişmez');

    const BOS = { 10: null, 20: null, 30: null }, DOLU = { ...BOS, 10: 'A' };
    for (const [ad, id, beklenen] of [
      ['temiz', temiz.id, BOS], ['durmuş', durmus.id, DOLU], ['ilerlemiş', ilerlemis.id, DOLU], ['sayımı azaltılmış', azaltilmis.id, DOLU], ['kollu', kollu.id, DOLU],
      ['dağıtılmış', dagitilmis.id, DOLU], ['kolu katılmış', katilmis.id, { ...DOLU, 20: 'A' }], ['kolu katılmış, sonraki adımı süren', katilmisIleri.id, { ...BOS, 20: 'A' }], ['kolu katılmış temiz', katilmisTemiz.id, BOS], ['iki hâle bölünmüş', bolunmus.id, BOS], ['bitmiş', bitmis.id, BOS], ['SmartES', smartes.id, BOS],
    ] as [string, number, Record<string, string | null>][]) assert.deepEqual(await adimRevizyonlari(id), beklenen, ad);

    for (const k of [temiz, durmus]) { await sonunaKadar(k.id, 9); await denkMi(k); assert.equal(await t.urunStogu(k.id), 9); }
    for (const k of [katilmis, katilmisTemiz]) { await say(k.id, 6); await sonunaKadar(k.id, 9); await denkMi(k); assert.equal(await t.urunStogu(k.id), 9); }
    await sayimYaz(katilmisIleri.id, 1);
    await bitir(katilmisIleri.id);
    await denkMi(katilmisIleri);
    assert.equal(await t.urunStogu(katilmisIleri.id), 9);
    await sonunaKadar(kol, 3);
    await say(kollu.id, 6);
    await sonunaKadar(kollu.id, 9);
    await denkMi(kollu);
    for (const [i, e] of partiler.entries()) await sonunaKadar(e, i === 0 ? 5 : 4);
    await denkMi(dagitilmis);
  });
});
