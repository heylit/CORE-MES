import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { defterIzleri } from './disari.ts';

// Deneme tablosu bileşik anahtarlıdır (satın alma siparişi gibi); modüller aynı tetiği kendi göçüyle bağlar.
const FIKSTUR = [
  'CREATE TABLE deneme_siparis (talep_id int, teklif_id int, ad text, durum text, ayar jsonb, PRIMARY KEY (talep_id, teklif_id))',
  `CREATE TRIGGER deneme_siparis_degisiklik AFTER INSERT OR UPDATE OR DELETE ON deneme_siparis
     FOR EACH ROW EXECUTE FUNCTION denetim_degisiklik_yaz('talep_id,teklif_id')`,
];

describe('5047: açan ve düzenleyen defterden (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let acan = 0;
  let ikinci = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const yaz = (kisi: number | null, sql: string): Promise<unknown> => o().sahip.tx(async (db) => {
    if (kisi !== null) await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisi)]);
    return db.sorgu(sql);
  });
  const izler = async (...cift: [number, number][]) =>
    (await o().vt.tx((db) => defterIzleri(db, 'deneme_siparis', cift.map(([talep_id, teklif_id]) => ({ talep_id, teklif_id })), ['durum'])));
  const kisiler = async (talep: number) => { const [i] = await izler([talep, 1]); return [i?.acanId, i?.duzenleyenId]; };

  before(async () => {
    ortam = await testVeritabaniKur('denetim_defter_izi');
    for (const ddl of FIKSTUR) await ortam.sahip.sorgu(ddl);
    [acan, ikinci] = await ortam.vt.tx(async (db) => [
      await yoneticiOlustur(db, { ad: 'Örnek Açan', kullaniciAdi: 'defter-acan', parola: 'dogru-parola-1' }),
      await yoneticiOlustur(db, { ad: 'Örnek İkinci', kullaniciAdi: 'defter-ikinci', parola: 'dogru-parola-1' }),
    ]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('açan ekleyen, düzenleyen son değiştirendir; değişmemiş kayıtta düzenleyen yok; sonuç istenen sırada', async () => {
    await yaz(acan, "INSERT INTO deneme_siparis VALUES (1, 1, 'ORN', 'acik'), (2, 1, 'ORN', 'acik')");
    await yaz(acan, "UPDATE deneme_siparis SET ad = 'ORN-2' WHERE talep_id = 1");
    await yaz(ikinci, "UPDATE deneme_siparis SET ad = 'ORN-3' WHERE talep_id = 1");
    const [iki, yok, bir] = await izler([2, 1], [99, 1], [1, 1]);
    assert.deepEqual([bir?.acanId, bir?.duzenleyenId], [acan, ikinci]);
    assert.ok(bir?.acilis && bir.duzenleme && bir.acilis < bir.duzenleme);
    assert.deepEqual([iki?.acanId, iki?.duzenleyenId, iki?.duzenleme], [acan, null, null]);
    assert.deepEqual(yok, { acanId: null, acilis: null, duzenleyenId: null, duzenleme: null });
    assert.deepEqual(await o().vt.tx((db) => defterIzleri(db, 'deneme_siparis', [])), []);
  });

  test('silinip aynı anahtarla yeniden açılan kayıtta açan yeni açandır; eski kaydın düzenleyeni taşınmaz', async () => {
    await yaz(acan, "INSERT INTO deneme_siparis VALUES (3, 1, 'ORN', 'acik')");
    await yaz(acan, "UPDATE deneme_siparis SET ad = 'ORN-2' WHERE talep_id = 3");
    await yaz(acan, 'DELETE FROM deneme_siparis WHERE talep_id = 3');
    await yaz(ikinci, "INSERT INTO deneme_siparis VALUES (3, 1, 'ORN', 'acik')");
    assert.deepEqual(await kisiler(3), [ikinci, null]);
  });

  test('yalnız sayılmayan alanı değişen güncelleme düzenleme değildir; başka alan da değişmişse düzenlemedir', async () => {
    await yaz(acan, "INSERT INTO deneme_siparis VALUES (4, 1, 'ORN', 'acik', '{\"a\": 1}')");
    await yaz(ikinci, "UPDATE deneme_siparis SET durum = 'basladi' WHERE talep_id = 4");
    assert.deepEqual(await kisiler(4), [acan, null]);
    await yaz(ikinci, "UPDATE deneme_siparis SET durum = 'bitti', ayar = '{\"a\": 2}' WHERE talep_id = 4");
    assert.deepEqual(await kisiler(4), [acan, ikinci]);
    await yaz(acan, "UPDATE deneme_siparis SET durum = 'acik' WHERE talep_id = 4");
    assert.deepEqual(await kisiler(4), [acan, ikinci], 'sonraki durum değişikliği düzenleyeni örtmez');
  });

  test('kişisiz değişiklikte zaman var, kişi yok; uydurulmaz', async () => {
    await yaz(acan, "INSERT INTO deneme_siparis VALUES (5, 1, 'ORN', 'acik')");
    await yaz(null, "UPDATE deneme_siparis SET ad = 'ORN-2' WHERE talep_id = 5");
    const [iz] = await izler([5, 1]);
    assert.deepEqual([iz?.acanId, iz?.duzenleyenId], [acan, null]);
    assert.ok(iz?.duzenleme);
  });

  test('açılışı ve düzenlemesi ayrı aylara düşen kayıt iki bölümden okunur', async () => {
    const defter = (islem: string, kisi: number, once: string) => o().sahip.sorgu(
      `INSERT INTO denetim_degisiklik (zaman, kisi_id, tablo, anahtar, islem, alanlar)
       VALUES (now() - $1::interval, $2, 'deneme_siparis', '{"talep_id": 6, "teklif_id": 1}', $3, '{"ad": {"eski": null, "yeni": "ORN"}}')`, [once, kisi, islem]);
    await defter('ekle', acan, '40 days');
    await defter('guncelle', ikinci, '0 days');
    const bolum = await o().sahip.tek<{ n: number }>(
      `SELECT count(DISTINCT tableoid)::int AS n FROM denetim_degisiklik WHERE anahtar = '{"talep_id": 6, "teklif_id": 1}'`);
    assert.equal(bolum?.n, 2, 'iki satır ayrı bölümde');
    assert.deepEqual(await kisiler(6), [acan, ikinci]);
  });

  test('okuma kayıt dizinini kullanır; defter baştan sona taranmaz', async () => {
    await o().sahip.sorgu(`INSERT INTO denetim_degisiklik (tablo, anahtar, islem, alanlar)
      SELECT 'deneme_dolgu', jsonb_build_object('id', n), 'ekle', '{"ad": 1}' FROM generate_series(1, 5000) n`);
    await o().sahip.sorgu('ANALYZE denetim_degisiklik');
    const plan = JSON.stringify(await o().sahip.sorgu(
      `EXPLAIN (FORMAT JSON) SELECT kisi_id FROM denetim_degisiklik WHERE tablo = 'deneme_dolgu' AND anahtar = '{"id": 7}' ORDER BY zaman DESC, id DESC LIMIT 1`));
    assert.match(plan, /"Index Cond":"[^"]*anahtar/);
    assert.doesNotMatch(plan, /Seq Scan/);
  });
});
