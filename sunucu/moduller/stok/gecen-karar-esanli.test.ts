// 5401: OP 10'un kararı, sonraki adımın sayımıyla aynı anda verilir; ayrıca karar beklemeyen işin sayımı hesabı okumaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

describe('5401 karar ve sayım aynı anda (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { ac, adimaSay, defter, elleDus, gecir, hurdaSay, kararVer, lotun, o, ortakLot, statu, urunu, yer } = gecenKararOrtami('stok_gecen_karar_esanli');

  // Verilen satır tutulurken işler sırayla başlar ve onu bekler; bırakılınca birlikte sürer. Hiçbiri hata almamalıdır.
  const birlikte = async (tut: (db: Db) => Promise<unknown>, ...isler: (() => Promise<unknown>)[]): Promise<void> => {
    const baslayan: Promise<unknown>[] = [];
    await o().sahip.tx(async (db) => {
      await tut(db);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      for (const is of isler) {
        baslayan.push(is());
        await kilitteBekleyenler(o().sahip, pid, baslayan.length);
      }
    });
    await Promise.all(baslayan);
  };
  const emriTut = (e: Emir) => (db: Db) => db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [e.id]);
  // Lotun istasyonda (freze) bekleyen parçası.
  const parcayiTut = (e: Emir, konumId = yer.freze.konum) => (db: Db) => db.sorgu("SELECT id FROM stok_bakiye WHERE parti_id = $1 AND konum_id = $2 AND kalite_durumu = 'karar_bekliyor' FOR UPDATE", [e.parti, konumId]);
  const bekleyenGecir = async (e: Emir): Promise<void> => {
    await adimaSay(e, 10, 4, true);
    await gecir(e, 3, 'karar_bekliyor');
  };

  for (const once of ['sayım', 'karar'] as const) test(`G18: aynı işte önce ${once} gelirse de reddedilen parçadan çıkan ürün kırmızıdır`, async () => {
    const e = await ac({ adimlar: 2 }), isler = [() => adimaSay(e, 20, 3), () => kararVer(e, 10, 'ret')];
    await bekleyenGecir(e);
    await birlikte(emriTut(e), ...(once === 'sayım' ? isler : isler.toReversed()));
    assert.deepEqual([await lotun(e.parti), await urunu(e)], [[0, 0, 1], [0, 0, 3]]);
    await defter();
  });
  for (const once of ['sayım', 'karar'] as const) test(`G18: aynı işte OP 20 nin sayısı azaltılırken karar verilir, önce ${once}: dönen parça reddedilmiştir`, async () => {
    const e = await ac(), isler = [() => adimaSay(e, 20, -2), () => kararVer(e, 10, 'ret')];
    await bekleyenGecir(e);
    await adimaSay(e, 20, 3);
    await birlikte(emriTut(e), ...(once === 'sayım' ? isler : isler.toReversed()));
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], [[0, 0, 3], [0, 0, 1]]);
    await defter();
  });
  for (const once of ['sayım', 'karar'] as const) test(`G18: aynı lottan iki iş, birinin kararı ile ötekinin sayımı, önce ${once}: her biri kendi parçasını bulur`, async () => {
    const { a, b } = await ortakLot(), isler = [() => adimaSay(b, 20, 3), () => kararVer(a, 10, 'ret')];
    await bekleyenGecir(a);
    await adimaSay(a, 20, 3);
    await bekleyenGecir(b);
    await birlikte(parcayiTut(a), ...(once === 'sayım' ? isler : isler.toReversed()));
    assert.deepEqual([await lotun(a.parti), await lotun(a.parti, 20)], [[0, 1, 1], [0, 3, 3]]);
    await kararVer(b, 10, 'onay');
    assert.deepEqual([await lotun(a.parti), await lotun(a.parti, 20)], [[1, 0, 1], [3, 0, 3]]);
    await defter();
  });

  // Karar satırları kimlik sırasıyla tutar. Sayım bir satırı beklerken kimliği daha büyük olanı tutsaydı ikisi birbirini beklerdi. Satırlar kimlik
  // sırasıyla verilir: ilki tutulurken sayım onu bekler, ötekiler başka oturumca kilitlenebilir olmalıdır.
  const sirayiBozmaz = async (satirlar: readonly { id: number }[], say: () => Promise<unknown>): Promise<void> => {
    let sayim: Promise<unknown> = Promise.resolve();
    await o().sahip.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE id = $1 FOR UPDATE', [satirlar[0]!.id]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      sayim = say();
      await kilitteBekleyenler(o().sahip, pid, 1);
      const bos = await o().sahip.sorgu('SELECT id FROM stok_bakiye WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE SKIP LOCKED', [satirlar.slice(1).map((x) => x.id)]);
      assert.equal(bos.length, satirlar.length - 1);
    });
    await sayim;
  };
  // Varacağı satır, alınacaklardan önce açılmıştır: OP 20'de bir parça sayılmış, sonra yenileri gelmiştir.
  for (const [ad, adimlar] of [['ara adımın', undefined], ['son adımın', 2]] as const) test(`G18: ${ad} sayımı varacağı satırı beklerken alacağı satırları tutmaz`, async () => {
    const e = await ac(adimlar === undefined ? {} : { adimlar });
    await adimaSay(e, 10, 1);
    await gecir(e, 1);
    await adimaSay(e, 20, 1);
    await bekleyenGecir(e);
    await adimaSay(e, 10, 2);
    await gecir(e, 2);
    const satirlar = await o().sahip.sorgu<{ id: number; alinan: boolean }>(
      'SELECT id, statu_id IS NOT DISTINCT FROM $2 AS alinan FROM stok_bakiye WHERE konum_id = $1 AND miktar <> 0 ORDER BY id', [yer.freze.konum, statu.get(10)]);
    assert.deepEqual(satirlar.map((x) => x.alinan), [false, true, true]);
    await sirayiBozmaz(satirlar, () => adimaSay(e, 20, 5));
    assert.deepEqual(adimlar === undefined ? await lotun(e.parti, 20) : await urunu(e), [3, 3, 0]);
    await defter();
  });
  // K36: teslim alınmamış parça önceki istasyondan alınır; onun satırı varılacak satırdan yeni de eski de olabilir.
  for (const { ad, adimlar, sayilan, sonra, sira, kalan } of [
    { ad: 'hepsi', adimlar: {}, sayilan: 1, sonra: 3, sira: ['varılan', 'önceki istasyon'], kalan: 0 },
    { ad: 'bir kısmı', adimlar: {}, sayilan: 5, sonra: 0, sira: ['önceki istasyon', 'varılan', 'istasyon'], kalan: 1 },
    { ad: 'son adımda bir kısmı', adimlar: { adimlar: 2 }, sayilan: 5, sonra: 0, sira: ['önceki istasyon', 'varılan', 'istasyon'], kalan: 1 },
  ] as const) test(`K36: ${ad} teslim alınmadan sayılan parçada da sayım satırları kimlik sırasıyla tutar`, async () => {
    const e = await ac(adimlar);
    await adimaSay(e, 10, sayilan, true);
    await gecir(e, 1, 'karar_bekliyor');
    await adimaSay(e, 20, 1);
    if (sonra > 0) await adimaSay(e, 10, sonra, true);
    else await gecir(e, 2, 'karar_bekliyor');
    const satirlar = await o().sahip.sorgu<{ id: number; ad: string }>(
      `SELECT id, CASE WHEN statu_id IS DISTINCT FROM $3 THEN 'varılan' WHEN konum_id = $4 THEN 'istasyon' ELSE 'önceki istasyon' END AS ad FROM stok_bakiye
        WHERE miktar <> 0 AND (parti_id = $1 AND statu_id IS NOT NULL OR parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $2)) ORDER BY id`, [e.parti, e.id, statu.get(10), yer.freze.konum]);
    assert.deepEqual(satirlar.map((x) => x.ad), sira);
    await sirayiBozmaz(satirlar, () => adimaSay(e, 20, 3));
    assert.deepEqual([await lotun(e.parti, 10), 'adimlar' in adimlar ? await urunu(e) : await lotun(e.parti, 20)], [[0, kalan, 0], [0, 4, 0]]);
    await defter();
  });

  for (const karar of ['onay', 'ret'] as const) test(`G18: bekleyen parça elle çıkarılırken verilen ${karar} kalanı çevirir, çıkanı bir daha aramaz`, async () => {
    const e = await ac();
    await bekleyenGecir(e);
    await adimaSay(e, 20, 1);
    await birlikte(parcayiTut(e, e.ist.konum), () => elleDus(e, 1, 'karar_bekliyor'), () => kararVer(e, 10, karar));
    assert.deepEqual([await lotun(e.parti), await lotun(e.parti, 20)], karar === 'onay' ? [[2, 0, 0], [1, 0, 0]] : [[0, 0, 2], [0, 0, 1]]);
    await defter();
  });

  test('G19: karar bekleyeni ve reddi olmayan işin sayımı, hurdası ve azaltması parçanın geçtiği adımları okumaz', async () => {
    const e = await ac({ adimlar: 2 }), vt = o().vt, { tx } = vt;
    await adimaSay(e, 10, 8);
    await gecir(e, 8);
    const sorgular: string[] = [];
    Object.defineProperty(vt, 'tx', { configurable: true, writable: true, value: (f: (db: Db) => Promise<unknown>) => tx((db: Db) => {
      for (const ad of ['sorgu', 'tek'] as const) {
        const asil = db[ad].bind(db) as (...x: unknown[]) => Promise<unknown>;
        Object.defineProperty(db, ad, { configurable: true, value: (...x: unknown[]) => { sorgular.push(String(x[0])); return asil(...x); } });
      }
      return f(db);
    }) });
    // Hesabın ilk okuması sayım satırları, stoğunki beklerken ilerlemiş parçadır; ikisi de boşsa başka sorgu yapılmaz.
    const okunan = async (is: () => Promise<unknown>): Promise<number[]> => {
      sorgular.length = 0;
      await is();
      return [/AS "ayirmaId"\s+FROM uretim_sayimi/, /SELECT EXISTS \(SELECT 1 FROM stok_hareketi h WHERE h\.uretim_emri_id = \$1 AND \(\(h\.kaynak_kalite_durumu = 'karar_bekliyor'/].map((m) => sorgular.filter((s) => m.test(s)).length);
    };
    try {
      assert.deepEqual(await okunan(() => adimaSay(e, 20, 5)), [0, 0]);
      assert.deepEqual(await okunan(() => adimaSay(e, 20, -2)), [0, 1]);
      assert.deepEqual(await okunan(() => hurdaSay(e, 20, 2)), [0, 0]);
      assert.deepEqual(await okunan(() => hurdaSay(e, 20, -1)), [0, 1]);
      // Karar beklerken ilerlemiş parça varsa ikisi de okunur.
      await adimaSay(e, 10, 1, true);
      await gecir(e, 1, 'karar_bekliyor');
      await adimaSay(e, 20, 5);
      assert.deepEqual(await okunan(() => adimaSay(e, 20, -1)), [1, 1]);
    } finally { vt.tx = tx; }
  });
});
