import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db, Veritabani } from './db.ts';
import { UygulamaHatasi } from './hata.ts';
import { SAYIM_TAVANI, bagliTablolariSay, korumaliSil, kullanimIletisi, kullanimYerleriniSay, yerAdi } from './kullanim-yerleri.ts';
import { testSemasiAc } from './test-vt.ts';
import type { TestVeritabani } from './test-vt.ts';

const ILETI = 'Kullanımdaki kayıt silinemez; pasife alın.';

describe('kullanım yerleri iletisi (saf)', () => {
  test('liste sayıyla, tavanda "+" ile; eksikse uyarı eklenir', () => {
    const yerler = [{ yer: 'Makineler', sayi: SAYIM_TAVANI, enAz: true }, { yer: 'Rota adımları', sayi: 2, enAz: false }];
    assert.equal(kullanimIletisi(ILETI, { yerler, eksik: false }, 'makine'), `${ILETI} Kullanıldığı yerler: Makineler 1000+, Rota adımları 2.`);
    assert.equal(kullanimIletisi(ILETI, { yerler, eksik: true }, 'makine'),
      `${ILETI} Kullanıldığı yerler: Makineler 1000+, Rota adımları 2. Liste eksik, başka yerlerde de olabilir.`);
  });

  test('sayım boş ya da yapılamadıysa ilk engelleyen tablo söylenir; o da yoksa ileti yalın', () => {
    assert.equal(kullanimIletisi(ILETI, null, 'uretim_emri'), `${ILETI} Kullanıldığı yer: Üretim emirleri (başka yerlerde de olabilir).`);
    assert.equal(kullanimIletisi(ILETI, { yerler: [], eksik: true }, 'yeni_tablo'), `${ILETI} Kullanıldığı yer: yeni tablo (başka yerlerde de olabilir).`);
    assert.equal(kullanimIletisi(ILETI, null, null), ILETI);
  });

  test('haritada olmayan tablonun adı alt çizgisiz yazılır', () => {
    assert.equal(yerAdi('rota_adimi'), 'Rota adımları');
    assert.equal(yerAdi('bilinmeyen_tablo'), 'bilinmeyen tablo');
  });
});

describe('kullanım yerleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const vt = (): Veritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sil = (db: Db, id: number) => async (): Promise<boolean> =>
    (await db.sorgu('DELETE FROM ana WHERE id = $1 RETURNING id', [id])).length > 0;
  const reddi = async (id: number): Promise<UygulamaHatasi> => {
    try {
      await vt().tx((db) => korumaliSil(db, { tablo: 'ana', id, sil: sil(db, id), ileti: ILETI }));
    } catch (hata) {
      if (hata instanceof UygulamaHatasi) return hata;
      throw hata;
    }
    throw new Error('silme reddedilmedi');
  };

  before(async () => {
    ortam = await testSemasiAc('kullanim_yerleri');
    for (const ddl of [
      'CREATE TABLE ana (id int PRIMARY KEY, kod text UNIQUE)',
      'CREATE TABLE rota_adimi (id serial PRIMARY KEY, ana_id int REFERENCES ana (id))',
      // Aynı tablonun iki sütunu tek yer olarak toplanır.
      'CREATE TABLE stok_malzeme_istegi (id serial PRIMARY KEY, ana_id int REFERENCES ana (id), kaynak_ana_id int REFERENCES ana (id))',
      'CREATE TABLE baska_kayit (id serial PRIMARY KEY, ana_id int REFERENCES ana (id) ON DELETE RESTRICT)',
      // CASCADE ve SET NULL silmeyi engellemez, sayılmaz.
      'CREATE TABLE ayar_satiri (id serial PRIMARY KEY, ana_id int REFERENCES ana (id) ON DELETE CASCADE)',
      'CREATE TABLE iz_satiri (id serial PRIMARY KEY, ana_id int REFERENCES ana (id) ON DELETE SET NULL)',
      // Birincil anahtar dışına bağlı anahtar sayılmaz, liste "eksik" olur.
      'CREATE TABLE kod_bagi (id serial PRIMARY KEY, ana_kod text REFERENCES ana (kod))',
      'CREATE TABLE yasak (id serial PRIMARY KEY, ana_id int REFERENCES ana (id))',
    ]) await ortam.sahip.sorgu(ddl);
    await ortam.sahip.sorgu('INSERT INTO ana (id, kod) VALUES (1, \'A\'), (2, \'B\'), (3, \'C\'), (4, \'D\'), (5, \'E\'), (6, \'F\')');
  });

  after(async () => {
    await ortam?.kaldir();
  });

  test('engelleyen her yer sayısıyla döner; iki sütun toplanır, CASCADE ve SET NULL sayılmaz, çoktan aza sıralanır', async () => {
    const s = ortam!.sahip;
    await s.sorgu('INSERT INTO rota_adimi (ana_id) VALUES (1), (1)');
    await s.sorgu('INSERT INTO stok_malzeme_istegi (ana_id, kaynak_ana_id) VALUES (1, 1), (NULL, 1)');
    await s.sorgu('INSERT INTO baska_kayit (ana_id) VALUES (1)');
    await s.sorgu('INSERT INTO ayar_satiri (ana_id) VALUES (1)');
    await s.sorgu('INSERT INTO iz_satiri (ana_id) VALUES (1)');
    const sayim = await vt().tx((db) => kullanimYerleriniSay(db, 'ana', 1));
    assert.deepEqual(sayim.yerler, [
      { yer: 'Malzeme istekleri', sayi: 3, enAz: false },
      { yer: 'Rota adımları', sayi: 2, enAz: false },
      { yer: 'baska kayit', sayi: 1, enAz: false },
    ]);
    assert.equal(sayim.eksik, true, 'birincil anahtar dışına bağlı kod_bagi sayılamaz');
  });

  test('ret 409 BAGIMLI_KAYIT; ileti ve ayrıntı listeyi taşır; ham tablo adı yalnız haritada olmayanda görünür', async () => {
    await ortam!.sahip.sorgu('INSERT INTO rota_adimi (ana_id) VALUES (2), (2), (2)');
    const ret = await reddi(2);
    assert.equal(ret.kod, 'BAGIMLI_KAYIT');
    assert.equal(ret.durum, 409);
    assert.equal(ret.mesaj, `${ILETI} Kullanıldığı yerler: Rota adımları 3. Liste eksik, başka yerlerde de olabilir.`);
    assert.deepEqual(ret.govde().ayrinti, { kullanimYerleri: [{ yer: 'Rota adımları', sayi: 3, enAz: false }], eksik: true });
    assert.equal((await vt().sorgu('SELECT 1 FROM ana WHERE id = 2')).length, 1, 'kayıt silinmedi');
  });

  test('sayım tavanda kesilir', async () => {
    await ortam!.sahip.sorgu(`INSERT INTO rota_adimi (ana_id) SELECT 3 FROM generate_series(1, ${String(SAYIM_TAVANI + 5)})`);
    const ret = await reddi(3);
    assert.match(ret.mesaj, /Rota adımları 1000\+\./);
  });

  test('sayım hata verirse (izin yok) ret yalın kalır: ilk engelleyen tablo söylenir, 500 olmaz, transaction sürer', async () => {
    await ortam!.sahip.sorgu('INSERT INTO yasak (ana_id) VALUES (4)');
    await ortam!.sahip.sorgu(`REVOKE SELECT ON yasak FROM ${(await ortam!.vt.tek<{ k: string }>('SELECT current_user AS k'))!.k}`);
    try {
      const ret = await reddi(4);
      assert.equal(ret.kod, 'BAGIMLI_KAYIT');
      assert.equal(ret.mesaj, `${ILETI} Kullanıldığı yer: yasak (başka yerlerde de olabilir).`);
      assert.deepEqual(ret.govde().ayrinti, { kullanimYerleri: [], eksik: true });
      const sonraki = await vt().tx(async (db) => {
        await korumaliSil(db, { tablo: 'ana', id: 4, sil: sil(db, 4), ileti: ILETI }).catch(() => undefined);
        return db.tek<{ n: number }>('SELECT 1 AS n');
      });
      assert.deepEqual(sonraki, { n: 1 }, 'ret sonrası aynı transaction kullanılır kalır');
    } finally {
      await ortam!.sahip.sorgu(`GRANT SELECT ON yasak TO ${(await ortam!.vt.tek<{ k: string }>('SELECT current_user AS k'))!.k}`);
    }
  });

  test('sayımdan sonra sorgu süresi sınırı önceki değerine döner', async () => {
    await ortam!.sahip.sorgu('INSERT INTO rota_adimi (ana_id) VALUES (5)');
    const [once, sonra] = await vt().tx(async (db) => {
      const o = (await db.tek<{ d: string }>("SELECT current_setting('statement_timeout') AS d"))!.d;
      await korumaliSil(db, { tablo: 'ana', id: 5, sil: sil(db, 5), ileti: ILETI }).catch(() => undefined);
      return [o, (await db.tek<{ d: string }>("SELECT current_setting('statement_timeout') AS d"))!.d];
    });
    assert.equal(sonra, once);
  });

  test('bagliTablolariSay: istenen sütuna bağlı tabloları ham adıyla sayar; hariç tutulan, CASCADE ve başka sütunun bağı gelmez', async () => {
    const s = ortam!.sahip;
    await s.sorgu("INSERT INTO ana (id, kod) VALUES (7, 'G')");
    await s.sorgu('INSERT INTO rota_adimi (ana_id) VALUES (7), (7)');
    await s.sorgu('INSERT INTO stok_malzeme_istegi (ana_id, kaynak_ana_id) VALUES (7, 7)');
    await s.sorgu('INSERT INTO baska_kayit (ana_id) VALUES (7)');
    await s.sorgu('INSERT INTO ayar_satiri (ana_id) VALUES (7)');
    await s.sorgu("INSERT INTO kod_bagi (ana_kod) VALUES ('G')");
    const say = (sutun: string, deger: number | string, haric: string[] = []) => vt().tx((db) => bagliTablolariSay(db, { tablo: 'ana', sutun, deger, haric }));
    assert.deepEqual(await say('id', 7, ['baska_kayit']), [{ tablo: 'rota_adimi', sayi: 2, enAz: false }, { tablo: 'stok_malzeme_istegi', sayi: 2, enAz: false }]);
    assert.deepEqual(await say('kod', 'G'), [{ tablo: 'kod_bagi', sayi: 1, enAz: false }]);
    assert.deepEqual(await say('id', 999), []);
    assert.deepEqual(await say('kod', 'G', ['kod_bagi']), []);
    const ayrica = await vt().tx((db) => bagliTablolariSay(db, { tablo: 'ana', sutun: 'id', deger: 7, haric: ['rota_adimi', 'stok_malzeme_istegi', 'baska_kayit'], ayrica: ['ayar_satiri'] }));
    assert.deepEqual(ayrica, [{ tablo: 'ayar_satiri', sayi: 1, enAz: false }], 'silmeyle giden kayıt istenirse sayılır');
  });

  test('bagliTablolariSay: tavanda "en az" der; okunamayan tablo boş sayılmaz, hata fırlatılır', async () => {
    await ortam!.sahip.sorgu(`INSERT INTO ana (id, kod) VALUES (8, 'H')`);
    await ortam!.sahip.sorgu(`INSERT INTO rota_adimi (ana_id) SELECT 8 FROM generate_series(1, ${String(SAYIM_TAVANI + 5)})`);
    const say = () => vt().tx((db) => bagliTablolariSay(db, { tablo: 'ana', sutun: 'id', deger: 8, haric: [] }));
    assert.deepEqual(await say(), [{ tablo: 'rota_adimi', sayi: SAYIM_TAVANI, enAz: true }]);
    const kullanici = (await ortam!.vt.tek<{ k: string }>('SELECT current_user AS k'))!.k;
    await ortam!.sahip.sorgu(`REVOKE SELECT ON yasak FROM ${kullanici}`);
    try {
      await assert.rejects(say(), { code: '42501' });
    } finally {
      await ortam!.sahip.sorgu(`GRANT SELECT ON yasak TO ${kullanici}`);
    }
  });

  test('bağlı kaydı olmayan silinir (true), olmayan kimlik false döner', async () => {
    assert.equal(await vt().tx((db) => korumaliSil(db, { tablo: 'ana', id: 6, sil: sil(db, 6), ileti: ILETI })), true);
    assert.equal(await vt().tx((db) => korumaliSil(db, { tablo: 'ana', id: 999, sil: sil(db, 999), ileti: ILETI })), false);
  });
});
