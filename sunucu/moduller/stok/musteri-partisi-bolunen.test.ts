import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { musteriPartisiOrtami } from './musteri-partisi-ortak.test.ts';
import { sahibininIsineVer } from './servis/musteri-mali.ts';
import { LOT_HARF_SIRASI_EN_COK } from './uretim-lotu-kurallar.ts';

// 5500 + 5459 + 5594: iş bölününce ayrılan lot, ana lotun sahibini taşır. Veriler uydurmadır (ORN-).
describe('stok: müşterinin lotu işle birlikte bölünür (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { basla, bitir, denge, depodan, elleGonder, gitti, hepsiAlindi, istek, kolAyir, kur, o, olur, op30, say, tx, yer } = musteriPartisiOrtami('stok_musteri_partisi_bolunen');
  before(() => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`));
  const dagit = async (e: Emir, adetler: number[]): Promise<Emir[]> => {
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const c = await olur(istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: adetler.map((adet) => ({ adet })) }));
    return c.altEmirIdleri.map((id) => ({ ...e, id }));
  };
  // İşin lotundaki hammadde: [sahibi, miktarı].
  const lotlari = async (e: Emir): Promise<[number | null, number][]> => (await o().sahip.sorgu<{ f: number | null; m: number }>(
    `SELECT s.sahip_firma_id AS f, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
      WHERE b.malzeme_id = $1 AND p.uretim_emri_id = $2 AND b.statu_id IS NULL AND b.miktar <> 0 GROUP BY p.id, 1 ORDER BY p.id`, [yer.hm, e.id])).map((x) => [x.f, x.m]);

  test('müşterinin lotu dağıtılır: partilerin lotu da müşterinindir, başka müşterinin işine verilmez', async () => {
    const { a, a1, bi, anin } = await kur();
    gitti(await elleGonder(depodan(a1, anin, 40)));
    await hepsiAlindi();
    const [p1, p2] = await dagit(a1, [25, 15]) as [Emir, Emir];
    assert.deepEqual([await lotlari(p1), await lotlari(p2), await lotlari(a1)], [[[a, 25]], [[a, 15]], []]);
    const { parti } = (await o().sahip.tek<{ parti: number }>('SELECT max(b.parti_id)::int AS parti FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1', [p1.id]))!;
    await tx((db) => sahibininIsineVer(db, yer.hm, p1.id, parti));
    await assert.rejects(tx((db) => sahibininIsineVer(db, yer.hm, bi.id, parti)));
    await denge();
  });

  test('biri müşterinin biri bizim iki lot: her partinin lotu tek sahiplidir, toplamlar değişmez', async () => {
    const { a, a1, bizim, anin } = await kur();
    gitti(await elleGonder(depodan(a1, anin, 30)));
    gitti(await elleGonder(depodan(a1, bizim, 10)));
    await hepsiAlindi();
    const [p1, p2] = await dagit(a1, [25, 15]) as [Emir, Emir];
    assert.deepEqual([await lotlari(p1), await lotlari(p2), await lotlari(a1)], [[[a, 25]], [[a, 5], [null, 10]], []]);
    await denge();
  });

  test('kapanmış işin depodaki müşteri lotu aynı müşterinin işine verilir, sonra iş dağıtılır: sahip korunur', async () => {
    const { a, a1, a2, anin } = await kur();
    gitti(await elleGonder(depodan(a2, anin, 40)));
    await hepsiAlindi();
    const { parti } = (await o().sahip.tek<{ parti: number }>('SELECT p.id::int AS parti FROM stok_parti p JOIN stok_bakiye b ON b.parti_id = p.id AND b.miktar > 0 WHERE p.uretim_emri_id = $1', [a2.id]))!;
    gitti(await elleGonder({ kaynak: a2.ist, hedef: yer.depo, parti, miktar: '40', is: a2 }));
    await hepsiAlindi();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [a2.id]);
    gitti(await elleGonder(depodan(a1, parti, 40)));
    await hepsiAlindi();
    assert.deepEqual(await lotlari(a1), [[a, 40]]);
    const [p1, p2] = await dagit(a1, [30, 10]) as [Emir, Emir];
    assert.deepEqual([await lotlari(p1), await lotlari(p2), await lotlari(a1)], [[[a, 30]], [[a, 10]], []]);
    await denge();
  });

  // İşin istasyondaki parçası, hâliyle: [sahibi, miktarı]; hâlsiz satır ayrı okunur (lotlari).
  const islenen = async (e: Emir): Promise<[number | null, number][]> => (await o().sahip.sorgu<{ f: number | null; m: number }>(
    `SELECT s.sahip_firma_id AS f, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
      WHERE b.malzeme_id = $1 AND p.uretim_emri_id = $2 AND b.statu_id IS NOT NULL AND b.miktar <> 0 GROUP BY 1 ORDER BY 1 NULLS FIRST`, [yer.hm, e.id])).map((x) => [x.f, x.m]);
  const istasyondaKalan = async (e: Emir): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(abs(miktar)), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL', [yer.hm, e.ist.konum]))!.m;
  // Partilerin kutusu karışır: biri 5 eksik, öteki 5 fazla sayar. Fazla sayanın eksiğini kapatan parça öteki sahibindir.
  for (const ilk of ['müşterinin', 'bizim'] as const) test(`iki sahibin lotu bölünür, ikisi de 20 sayar, ilk lot ${ilk}: iki parti de biter, parça sahibinin kalır`, async () => {
    const { a, a1, bizim, anin } = await kur();
    gitti(await elleGonder(depodan(a1, ilk === 'bizim' ? bizim : anin, 25)));
    gitti(await elleGonder(depodan(a1, ilk === 'bizim' ? anin : bizim, 15)));
    await hepsiAlindi();
    const [p1, p2] = await dagit(a1, [25, 15]) as [Emir, Emir];
    for (const p of [p1, p2]) { await basla(p.id); await say(p.id, 20); await bitir(p.id); }
    assert.equal(await istasyondaKalan(a1), 0, 'eksi de artan da yok');
    const [ilkin, oteki] = ilk === 'bizim' ? [null, a] as const : [a, null] as const;
    const sirala = (x: [number | null, number][]) => x.sort((x1, x2) => (x1[0] ?? 0) - (x2[0] ?? 0));
    assert.deepEqual([await islenen(p1), await islenen(p2)], [[[ilkin, 20]], sirala([[ilkin, 5], [oteki, 15]])]);
    await denge();
  });

  test('kardeşin lotunun harf eki bitmişse eksi açık kalır, bitirme durmaz', async () => {
    const { a1, bizim, anin } = await kur();
    gitti(await elleGonder(depodan(a1, anin, 25)));
    gitti(await elleGonder(depodan(a1, bizim, 15)));
    await hepsiAlindi();
    const [p1, p2] = await dagit(a1, [25, 15]) as [Emir, Emir];
    await o().sahip.sorgu('UPDATE stok_refakat_partisi SET son_harf_sira = $2 WHERE uretim_emri_id = $1 AND kok_refakat_partisi_id IS NULL', [a1.id, LOT_HARF_SIRASI_EN_COK]);
    for (const p of [p1, p2]) { await basla(p.id); await say(p.id, 20); await bitir(p.id); }
    assert.equal(await istasyondaKalan(a1), 10, '5 artan, 5 eksi');
    await denge();
  });

  test('parti kendi lotunu sayar: harcanan müşterinindir, öteki partinin lotu değişmez', async () => {
    const { a, a1, anin } = await kur();
    gitti(await elleGonder(depodan(a1, anin, 40)));
    await hepsiAlindi();
    const [p1, p2] = await dagit(a1, [25, 15]) as [Emir, Emir];
    await basla(p1.id);
    await say(p1.id, 25);
    assert.deepEqual([await lotlari(p1), await lotlari(p2)], [[], [[a, 15]]]);
    for (let i = 0; i < 2; i += 1) await op30(p1.id, 25);
    await bitir(p1.id);
    assert.deepEqual(await lotlari(p2), [[a, 15]]);
  });

  // İkinci parti payını hurdayla aşar: hurda sayılmış sağlamdan değil, birincinin artan hammaddesindendir. Artan yoksa sağlam parça hurda çıkmıştır.
  type Olay = readonly [parti: 0 | 1, ne: 'saglam' | 'hurda', adet: number];
  const HURDALI: readonly { ad: string; olaylar: readonly Olay[]; son: readonly [number, number] }[] = [
    { ad: 'önce sağlam, sonra hurda', olaylar: [[1, 'saglam', 4], [1, 'hurda', 1], [0, 'saglam', 35]], son: [35, 4] },
    { ad: 'önce hurda, sonra sağlam', olaylar: [[1, 'hurda', 1], [1, 'saglam', 4], [0, 'saglam', 35]], son: [35, 4] },
    { ad: 'hurda iki kez', olaylar: [[1, 'saglam', 4], [1, 'hurda', 1], [1, 'hurda', 1], [0, 'saglam', 34]], son: [34, 4] },
    { ad: 'öteki parti bitmiş, artanı var', olaylar: [[0, 'saglam', 35], [1, 'saglam', 4], [1, 'hurda', 1]], son: [35, 4] },
    { ad: 'öteki partide artan çıkmaz', olaylar: [[1, 'saglam', 4], [1, 'hurda', 1], [0, 'saglam', 36]], son: [36, 3] },
    { ad: 'öteki parti bitmiş, artanı yok', olaylar: [[0, 'saglam', 36], [1, 'saglam', 4], [1, 'hurda', 1]], son: [36, 3] },
    { ad: 'artan hurdanın yarısına yeter', olaylar: [[1, 'saglam', 4], [1, 'hurda', 2], [0, 'saglam', 35]], son: [35, 3] },
  ];
  for (const sahip of ['tek', 'iki'] as const) for (const h of HURDALI) test(`36 ve 4, ${sahip} sahip, ${h.ad}: sağlam parça eksilmez, artan ve eksi kalmaz`, async () => {
    const { a1, bizim, anin } = await kur();
    gitti(await elleGonder(depodan(a1, anin, sahip === 'tek' ? 40 : 36)));
    if (sahip === 'iki') gitti(await elleGonder(depodan(a1, bizim, 4)));
    await hepsiAlindi();
    const p = await dagit(a1, [36, 4]);
    let acik: number | null = null;
    for (const [i, ne, adet] of h.olaylar) {
      if (acik !== i) { if (acik !== null) await bitir(p[acik]!.id); await basla(p[i]!.id); acik = i; }
      await say(p[i]!.id, adet, ne);
    }
    await bitir(p[acik!]!.id);
    const say1 = async (e: Emir): Promise<number> => (await islenen(e)).reduce((n, [, m]) => n + m, 0);
    assert.deepEqual([await say1(p[0]!), await say1(p[1]!), await istasyondaKalan(a1)], [...h.son, 0]);
    await denge();
  });

  const iptalEt = async (id: number): Promise<void> => {
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!;
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/iptal`, { surum }));
  };
  for (const sahip of ['tek', 'iki'] as const) for (const once of ['hurda', 'iptal'] as const) test(`36 ve 4, ${sahip} sahip, 4'lük parti 1 hurda verir, 36'lık iptal edilir (önce ${once}): hurda iptal edilenin ham maddesindendir`, async () => {
    const { a1, bizim, anin } = await kur();
    gitti(await elleGonder(depodan(a1, anin, sahip === 'tek' ? 40 : 36)));
    if (sahip === 'iki') gitti(await elleGonder(depodan(a1, bizim, 4)));
    await hepsiAlindi();
    const [p1, p2] = await dagit(a1, [36, 4]) as [Emir, Emir];
    if (once === 'iptal') await iptalEt(p1.id);
    await basla(p2.id);
    await say(p2.id, 4);
    await say(p2.id, 1, 'hurda');
    await bitir(p2.id);
    if (once === 'hurda') await iptalEt(p1.id);
    assert.deepEqual([(await islenen(p2)).reduce((n, [, m]) => n + m, 0), await istasyondaKalan(a1)], [4, 35]);
    await denge();
  });
  test('kol ayrılır, ana iş payını hurdayla aşıp bitirir, sonra kol iptal edilir: hurda kolun dönen ham maddesindendir', async () => {
    const { a1, anin } = await kur();
    gitti(await elleGonder(depodan(a1, anin, 40)));
    await hepsiAlindi();
    const kol = await kolAyir(a1.id, 4, 30, 1, a1.ist);
    await basla(a1.id);
    await say(a1.id, 36);
    await say(a1.id, 1, 'hurda');
    await bitir(a1.id);
    await iptalEt(kol);
    assert.deepEqual([(await islenen(a1)).reduce((n, [, m]) => n + m, 0), await istasyondaKalan(a1)], [36, 3]);
    await denge();
  });

  // Kol ayrılınca istasyonda işin iki lotu durur: sayım kart okutularak yapılır.
  test('iki sahibin lotuyla kol ayrılır, kartlar okutularak sayılır ve kol katılır: her sahibin parçası kendi malı kadardır, iki kart da geçerlidir', async () => {
    const { a, a1, bizim, anin } = await kur();
    gitti(await elleGonder(depodan(a1, anin, 25)));
    gitti(await elleGonder(depodan(a1, bizim, 15)));
    await hepsiAlindi();
    const kol = { ...a1, id: await kolAyir(a1.id, 15, 30, 1, a1.ist) };
    const kartlari = (e: Emir) => o().sahip.sorgu<{ id: number; f: number | null; m: number }>(
      `SELECT r.id::int AS id, s.sahip_firma_id AS f, sum(b.miktar)::float8 AS m FROM stok_refakat_partisi r JOIN stok_parti p ON p.refakat_partisi_id = r.id JOIN stok_bakiye b ON b.parti_id = p.id LEFT JOIN stok_parti_sahibi s ON s.parti_id = p.id
        WHERE r.uretim_emri_id = $1 AND b.statu_id IS NULL AND b.miktar > 0 GROUP BY 1, 2 ORDER BY 1`, [e.id]);
    assert.equal((await kartlari(kol)).reduce((n, k) => n + k.m, 0), 15);
    for (const e of [kol, a1]) {
      const kartlar = await kartlari(e);
      await basla(e.id, kartlar[0]!.id);
      for (const k of kartlar) await say(e.id, k.m, 'saglam', k.id);
      await bitir(e.id);
    }
    const topla = async (f: number | null): Promise<number> => [...await islenen(a1), ...await islenen(kol)].filter(([x]) => x === f).reduce((n, [, m]) => n + m, 0);
    assert.deepEqual([await topla(a), await topla(null), await istasyondaKalan(a1)], [25, 15, 0]);
    assert.deepEqual(await o().sahip.sorgu('SELECT DISTINCT durum FROM stok_refakat_partisi WHERE uretim_emri_id = ANY($1::int[]) AND lot_no IS NOT NULL', [[a1.id, kol.id]]), [{ durum: 'acik' }]);
    await denge();
  });
});
