// 2b (5473): lot akışındaki işe şartlı ham malzeme verilince üretim lotu doğar ve şartlı kalır; bekleyen ve reddedilmişte ret doğru nedeni söyler.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { emirBaslat, emirSayim } from '../uretim-emirleri/disari.ts';
import { type Cevap, type Dizi, ellePayiOrtami } from './elle-payi-ortak.test.ts';

interface Kart { id: number; no: string | null }

describe('lot akışındaki işe şartlı malzeme (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = ellePayiOrtami('sartli_veris_lotu');
  const sahip = (): ReturnType<typeof t.o>['sahip'] => t.o().sahip;
  const kimlik = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await sahip().tek<{ id: number }>(sql, [...p]))!.id;
  const akis = async (acik: boolean): Promise<void> => {
    await sahip().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $2::jsonb, $1) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger", [t.yonetici(), String(acik)]);
  };
  const depo = async (k: Dizi): Promise<number> => kimlik("INSERT INTO stok_konum (depo_id, kod, tur) SELECT min(id), $1, 'depo_zemini' FROM stok_depo RETURNING id::int", [`ORN-DEPO-${String(k.id)}`]);
  // Depoda bu kalitede işsiz lot.
  const lot = async (k: Dizi, konum: number, kalite: KaliteDurumu, miktar: number, statuId: number | null = null): Promise<number> => {
    const id = await kimlik('INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, $2, $3) RETURNING id::int', [k.ham, `ORN-LT-${String(k.id)}-${kalite}${statuId === null ? '' : '-I'}`, t.yonetici()]);
    await sahip().sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, $6, now())', [k.ham, konum, id, statuId, kalite, miktar]);
    return id;
  };
  const gonder = (k: Dizi, konum: number, parti: number, kaliteDurumu: KaliteDurumu, miktar: number, statuId: number | null = null): Promise<Cevap<{ teslim: { id: number; surum: number }; mesaj?: string }>> =>
    t.istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: k.ham, miktar: String(miktar), statuId, partiId: parti, kaliteDurumu, kaynak: { konumId: konum }, hedef: { konumId: k.konum }, uretimEmriId: k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID() });
  const ver = async (k: Dizi, konum: number, parti: number, kalite: KaliteDurumu, miktar: number): Promise<void> => {
    const g = await gonder(k, konum, parti, kalite, miktar);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const a = await t.istek('yonetici', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: String(miktar) });
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
  };
  const kartlar = (k: Dizi): Promise<Kart[]> => sahip().sorgu<Kart>('SELECT id::int AS id, lot_no AS no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id', [k.id]);
  const isEmri = (k: Dizi, op: number): Promise<number> => kimlik('SELECT id::int AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [k.id, op]);
  const kartlaSay = async (k: Dizi, kart: number, adet: number, op = 10): Promise<unknown> => {
    const isEmriId = await isEmri(k, op);
    return t.yolla((db) => emirSayim(db, t.kim(adet < 0 ? 'yonetici' : 'operator'), k.id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId: kart }), { ilkParca: 'gerekmez', isEmriId }));
  };
  // Malzemenin duruşu: "kalite ham|islenmis adet" satırları.
  const durus = async (k: Dizi): Promise<string[]> => (await sahip().sorgu<{ s: string }>(
    "SELECT concat_ws(' ', b.kalite_durumu, CASE WHEN b.statu_id IS NULL THEN 'ham' ELSE 'islenmis' END, CASE WHEN r.lot_no IS NULL THEN 'lotsuz' ELSE 'kartli' END, sum(b.miktar)::float8) AS s FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY b.kalite_durumu, b.statu_id IS NULL, r.lot_no IS NULL ORDER BY 1", [k.ham])).map((x) => x.s);
  const urun = (k: Dizi): Promise<{ q: string; m: number }[]> => sahip().sorgu("SELECT b.kalite_durumu AS q, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1", [k.id, k.ham]);
  const ayrilan = async (k: Dizi): Promise<number> => (await sahip().tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2 AND statu_id IS NULL', [k.id, k.ham]))!.m;
  const kur = async (): Promise<Dizi & { depo: number }> => { const k = await t.kur({ adet: 6, birAdet: '1', stok: '0' }); return { ...k, depo: await depo(k) }; };

  test('akıştaki işe şartlı malzeme verilir; iki lot kendi kartıyla sayılır, ürün 2 serbest 4 şartlı olur', async () => {
    await akis(true);
    const k = await kur(), serbest = await lot(k, k.depo, 'serbest', 2), sartli = await lot(k, k.depo, 'sartli', 4);
    await sahip().sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 6)', [k.ham, k.id]);
    t.kanalSec('terminal');
    await ver(k, k.depo, serbest, 'serbest', 2);
    await t.basla(k.id, 10);
    await t.sayimYaz(k.id, 1);
    await ver(k, k.depo, sartli, 'sartli', 4);
    assert.deepEqual(await durus(k), ['sartli ham kartli 4', 'serbest islenmis kartli 2']);
    assert.equal(await ayrilan(k), 4, 'veriş ayrılanı düşürmez');
    const [ilk, ikinci] = await kartlar(k);
    assert.ok(ilk!.no !== null && ikinci!.no !== null);
    await assert.rejects(t.sayimYaz(k.id, 4), /birden çok üretim lotu/);
    await kartlaSay(k, ikinci!.id, 4);
    await kartlaSay(k, ikinci!.id, -1);
    await kartlaSay(k, ikinci!.id, 1);
    assert.deepEqual(await durus(k), ['sartli islenmis kartli 4', 'serbest islenmis kartli 2']);
    assert.equal(await ayrilan(k), 0);
    await t.bitir(k.id);
    for (const op of [20, 30]) {
      const isEmriId = await isEmri(k, op);
      await t.yolla((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, isEmriId));
      for (const [kart, n] of [[ilk!.id, 2], [ikinci!.id, 4]] as const) await kartlaSay(k, kart, n, op);
      await t.bitir(k.id);
    }
    assert.deepEqual(await urun(k), [{ q: 'sartli', m: 4 }, { q: 'serbest', m: 2 }]);
    assert.deepEqual(await durus(k), []);
    t.kanalSec('ret');
  });
  test('işin ilk malzemesi şartlıysa da lot doğar, iş akışa girer', async () => {
    await akis(true);
    const k = await kur();
    await ver(k, k.depo, await lot(k, k.depo, 'sartli', 6), 'sartli', 4);
    assert.deepEqual((await kartlar(k)).map((x) => x.no !== null), [true]);
    assert.deepEqual(await durus(k), ['sartli ham kartli 4', 'sartli ham lotsuz 2']);
    assert.equal((await sahip().sorgu('SELECT 1 FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [k.id])).length, 1);
  });
  for (const [kalite, ileti] of [['karar_bekliyor', /Kararı bekleyen malzeme/], ['red', /Reddedilmiş malzeme/]] as const) {
    test(`akıştaki işe ${kalite} malzeme verilmez, ileti nedenini söyler`, async () => {
      await akis(true);
      const k = await kur(), kotu = await lot(k, k.depo, kalite, 3);
      await ver(k, k.depo, await lot(k, k.depo, 'serbest', 3), 'serbest', 3);
      const c = await gonder(k, k.depo, kotu, kalite, 3);
      assert.equal(c.durum, 400, JSON.stringify(c.govde));
      assert.match(c.govde.mesaj ?? '', ileti);
      assert.equal((await kartlar(k)).length, 1);
    });
  }
  test('alış lotundaki işlenmiş parça akıştaki işe malzeme diye verilmez, ileti nedenini söyler', async () => {
    await akis(true);
    const k = await kur(), islenmis = await lot(k, k.depo, 'serbest', 3, k.statuler[0]!);
    await ver(k, k.depo, await lot(k, k.depo, 'serbest', 3), 'serbest', 3);
    const c = await gonder(k, k.depo, islenmis, 'serbest', 3, k.statuler[0]!);
    assert.equal(c.durum, 400, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /İşlenmiş parça/);
  });
  test('aynı malzeme iki operasyonda da şartlı istenince ikinci operasyon ilkinin parçasını tüketmez', async () => {
    await akis(true);
    const temel = await t.kur({ adet: 3, birAdet: '1', stok: '0', adimlar: [{ op: 10, ham: '1' }, { op: 20, ham: '1' }, { op: 30 }] }), k = { ...temel, depo: await depo(temel) };
    const parti = await lot(k, k.depo, 'sartli', 6);
    await sahip().sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 6)', [k.ham, k.id]);
    await ver(k, k.depo, parti, 'sartli', 3);
    const basla = async (op: number): Promise<void> => { const isEmriId = await isEmri(k, op); await t.yolla((db) => emirBaslat(db, t.kim('operator'), k.id, undefined, undefined, isEmriId)); };
    await basla(10);
    await kartlaSay(k, (await kartlar(k))[0]!.id, 3);
    assert.deepEqual([await durus(k), await ayrilan(k)], [['sartli ham lotsuz 3', 'sartli islenmis kartli 3'], 3]);
    await t.bitir(k.id);
    await ver(k, k.depo, parti, 'sartli', 3);
    assert.deepEqual(await durus(k), ['sartli ham kartli 3', 'sartli islenmis kartli 3']);
    await basla(20);
    await kartlaSay(k, (await kartlar(k))[0]!.id, 3, 20);
    assert.deepEqual([await durus(k), await ayrilan(k)], [['sartli islenmis kartli 3'], 0]);
    await t.bitir(k.id);
    await basla(30);
    await kartlaSay(k, (await kartlar(k))[0]!.id, 3, 30);
    assert.deepEqual([await urun(k), await durus(k)], [[{ q: 'sartli', m: 3 }], []]);
  });
  test('akış kapalıyken davranış değişmez: şartlı malzeme numarasız kartla gider', async () => {
    await akis(false);
    const k = await kur();
    await ver(k, k.depo, await lot(k, k.depo, 'sartli', 4), 'sartli', 4);
    assert.deepEqual((await kartlar(k)).map((x) => x.no), [null]);
    assert.deepEqual(await durus(k), ['sartli ham lotsuz 4']);
  });
});
