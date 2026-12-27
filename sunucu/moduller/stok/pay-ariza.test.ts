import assert from 'node:assert/strict';
import { afterEach, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { isPayiniDevret } from './servis/pay.ts';

// 5247 T8: parça sahibi kaydı yazılamazsa sayım ve komut yine biter, yalnız o malzemenin kaydı nedeniyle kapanır; kilitlenme ve süre aşımı yutulmaz.
describe('5247 parçanın sahibi: arıza ve kilit (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = hataliElleOrtami('stok_pay_ariza');
  const sahip = (sql: string, p: unknown[] = []) => t.o().sahip.sorgu(sql, p);
  const acilis = async (k: Dizi): Promise<unknown[]> => (await sahip('SELECT kapanis_nedeni AS n FROM stok_pay_acilis WHERE malzeme_id = $1 ORDER BY id', [k.ham])).map((x) => (x as { n: unknown }).n);
  const ayrinti = async (k: Dizi): Promise<unknown[]> => (await sahip('SELECT kapanis_ayrintisi AS n FROM stok_pay_acilis WHERE malzeme_id = $1 ORDER BY id', [k.ham])).map((x) => (x as { n: unknown }).n);
  const bak = async (k: Dizi): Promise<number[]> => (await sahip('SELECT sum(miktar)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY statu_id ORDER BY statu_id NULLS FIRST', [k.ham])).map((x) => (x as { m: number }).m);
  const sayilmis = async (): Promise<Dizi> => { const k = await t.kur(); await t.say(k.id, 9); assert.deepEqual(await acilis(k), [null]); return k; };
  const kisitla = (tablo: 'stok_pay' | 'stok_pay_devri', k: Dizi) => sahip(`ALTER TABLE ${tablo} ADD CONSTRAINT deneme_ariza CHECK (malzeme_id <> ${String(k.ham)}) NOT VALID`);
  const patlat = async (k: Dizi, kod: string): Promise<void> => {
    await sahip(`CREATE OR REPLACE FUNCTION deneme_ariza() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme' USING ERRCODE = '${kod}'; END $$`);
    await sahip(`CREATE TRIGGER deneme_ariza BEFORE INSERT OR UPDATE ON stok_pay FOR EACH ROW WHEN (NEW.malzeme_id = ${String(k.ham)}) EXECUTE FUNCTION deneme_ariza()`);
  };
  // İşi bitirmeden tutan ikinci bağlantı.
  const tutarken = async (kilit: (db: Db) => Promise<unknown>, is: () => Promise<void>): Promise<void> => {
    let birak = (): void => undefined, alindi = (): void => undefined;
    const bekle = new Promise<void>((r) => { birak = r; }), hazir = new Promise<void>((r) => { alindi = r; });
    const suren = t.o().sahip.tx(async (db) => { await kilit(db); alindi(); await bekle; });
    try { await Promise.race([hazir, suren]); await is(); } finally { birak(); await suren; }
  };
  afterEach(async () => {
    for (const tablo of ['stok_pay', 'stok_pay_devri']) await sahip(`ALTER TABLE ${tablo} DROP CONSTRAINT IF EXISTS deneme_ariza`);
    await sahip('DROP TRIGGER IF EXISTS deneme_ariza ON stok_pay');
    // Bilerek verilen arızalar ortak denetimde hata sayılmaz.
    await sahip("UPDATE stok_pay_acilis SET kapanis_nedeni = 'kilit' WHERE kapanis_nedeni = 'hata'");
  });

  test('K7: hareketin payı kısıta takılınca sayım biter, malzemenin kaydı kapanır', async () => {
    const k = await sayilmis(), once = await bak(k), oteki = await sayilmis();
    await kisitla('stok_pay', k);
    await t.basla(k.id);
    await t.sayimYaz(k.id, 2);
    assert.notDeepEqual(await bak(k), once);
    assert.deepEqual([await acilis(k), await acilis(oteki), await ayrinti(k)], [['hata'], [null], ['deneme_ariza']]);
    assert.deepEqual(t.uyarilar.splice(0), []);
  });

  test('K7: devir kısıta takılınca dağıtma biter, malzemenin kaydı kapanır; sonraki sayım kayda yazmaz', async () => {
    const k = await sayilmis();
    await kisitla('stok_pay_devri', k);
    const [a] = await t.dagit(k.id, [5, 4]) as [number, number];
    assert.deepEqual([await acilis(k), await ayrinti(k)], [['hata'], ['deneme_ariza']]);
    const once = await sahip('SELECT * FROM stok_pay WHERE malzeme_id = $1 ORDER BY id', [k.ham]);
    await t.say(a, 5);
    assert.deepEqual([await sahip('SELECT * FROM stok_pay WHERE malzeme_id = $1 ORDER BY id', [k.ham]), await acilis(k)], [once, ['hata']]);
  });

  for (const [ad, kod] of [['kilitlenme', '40P01'], ['kilit süresinin dolması', '55P03'], ['iptal', '57014']] as const) test(`K7: ${ad} yutulmaz: hareket yazılmaz, kayıt açık kalır`, async () => {
    const k = await sayilmis(), once = await bak(k);
    await t.basla(k.id);
    const basta = await bak(k);
    await patlat(k, kod);
    await assert.rejects(t.sayimYaz(k.id, 2));
    await sahip('DROP TRIGGER deneme_ariza ON stok_pay');
    assert.deepEqual([await bak(k), await acilis(k)], [basta, [null]]);
    await t.sayimYaz(k.id, 2);
    assert.notDeepEqual(await bak(k), once);
  });

  test('K7: devirdeki kilitlenme de yutulmaz: dağıtma yapılmaz, kayıt açık kalır', async () => {
    const k = await sayilmis();
    await patlat(k, '40P01');
    await assert.rejects(t.dagit(k.id, [5, 4]));
    await sahip('DROP TRIGGER deneme_ariza ON stok_pay');
    assert.deepEqual([(await sahip('SELECT 1 FROM uretim_emri WHERE ust_emir_id = $1', [k.id])).length, await acilis(k)], [0, [null]]);
    assert.equal((await t.dagit(k.id, [5, 4])).length, 2);
    assert.deepEqual(await acilis(k), [null]);
  });

  test('K32: payı devredilecek yer başka işlemde kilitliyken dağıtma beklemez, kayıt kilit nedeniyle kapanır', async () => {
    const k = await sayilmis();
    await tutarken((db) => db.sorgu('SELECT 1 FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL FOR UPDATE', [k.ham]), async () => {
      const bas = Date.now();
      await t.dagit(k.id, [5, 4]);
      assert.ok(Date.now() - bas < 5000, 'komut kilidin bırakılmasını beklemedi');
    });
    assert.deepEqual(await acilis(k), ['kilit']);
  });

  test('K32: yalnız pay satırı kilitliyken de beklemez', async () => {
    const k = await sayilmis();
    await tutarken((db) => db.sorgu('SELECT 1 FROM stok_pay WHERE malzeme_id = $1 FOR UPDATE', [k.ham]), async () => { await t.dagit(k.id, [5, 4]); });
    assert.deepEqual(await acilis(k), ['kilit']);
  });

  test('K32: alacak işin pay satırını başka işlem eklerken de beklemez', async () => {
    const k = await sayilmis();
    const [kol] = await t.dagit(k.id, [5, 4]) as [number, number];
    // Dağıtılan işin payı kalmadı: kolundan ona dönen parça yeni satır ekler.
    const devret = (kaynakId: number, hedefId: number): Promise<void> => t.tx(async (db) => {
      const { s } = (await db.tek<{ s: number }>('SELECT statu_id AS s FROM stok_pay WHERE malzeme_id = $1 AND uretim_emri_id = $2 LIMIT 1', [k.ham, kaynakId]))!;
      await isPayiniDevret(db, { malzemeId: k.ham, statuId: s, kaynakId, hedefId, miktar: 1000n, neden: 'dagit', kisiId: t.kim('yonetici').id });
    });
    await devret(kol, k.id);
    await devret(k.id, kol);
    assert.deepEqual(await acilis(k), [null], 'kilit yokken kayıt açık kalır');
    await tutarken((db) => db.sorgu(
      `INSERT INTO stok_pay (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, uretim_emri_id, miktar)
       SELECT malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, $2, 1 FROM stok_pay WHERE malzeme_id = $1 AND uretim_emri_id = $3`, [k.ham, k.id, kol]), () => devret(kol, k.id));
    assert.deepEqual(await acilis(k), ['kilit']);
  });

  test('K32: pay devri, isteğin geri kalanındaki kilit bekleme süresini kısaltmaz', async () => {
    const k = await sayilmis();
    const [{ s, kisi }] = await sahip('SELECT p.statu_id AS s, (SELECT min(id)::int FROM kisi) AS kisi FROM stok_pay p WHERE p.malzeme_id = $1', [k.ham]) as [{ s: number; kisi: number }];
    await t.o().vt.tx(async (db) => {
      const sinir = async () => (await db.tek<{ x: string }>("SELECT current_setting('lock_timeout') AS x"))!.x;
      await db.sorgu("SET LOCAL lock_timeout = '7s'");
      await isPayiniDevret(db, { malzemeId: k.ham, statuId: s, kaynakId: k.id, hedefId: null, miktar: 5000n, neden: 'kaldir', kisiId: kisi });
      assert.equal(await sinir(), '7s');
    });
    assert.deepEqual([(await sahip('SELECT 1 FROM stok_pay_devri WHERE malzeme_id = $1', [k.ham])).length, await acilis(k)], [1, [null]]);
  });

  test('başka işlemin bitmemiş devri varken kayıt yine kapanır; o devir pay bırakmaz', async () => {
    const k = await sayilmis();
    await tutarken((db) => db.sorgu(
      `INSERT INTO stok_pay_devri (acilis_id, malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, eski_emir_id, yeni_emir_id, neden)
       SELECT a.id, p.malzeme_id, p.konum_id, p.parti_id, p.statu_id, p.kalite_durumu, 1, p.uretim_emri_id, NULL, 'kaldir' FROM stok_pay p JOIN stok_pay_acilis a ON a.malzeme_id = p.malzeme_id WHERE p.malzeme_id = $1 LIMIT 1`, [k.ham]), async () => {
      assert.deepEqual(await t.tx((db) => db.tek('SELECT stok_pay_kapat($1, $2) AS tamam', [k.ham, 'kilit'])), { tamam: true });
    });
    assert.deepEqual(await acilis(k), ['kilit']);
  });
});
