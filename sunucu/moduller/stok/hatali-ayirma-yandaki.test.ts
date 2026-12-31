// 5651, 5642: OP 20'den hatalı ayrılan parça OP 10'a döner; orada kararını bekleyen ya da reddedilmiş parçalar varken pay ve karar onlardan alınmaz.
// Rota OP 10, 20, 30, üretim lotu akışı açık. Adetler [serbest, bekleyen, red, şartlı]. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { hataliPayiniAyir } from './servis/kaliteye-teslim.ts';
import type { Emir, Kayit } from './karar-eksisi-ortak.test.ts';

type Adetler = [number, number, number, number];
const YOLLAR = ['operatör', 'ölçüm'] as const;
type Yol = (typeof YOLLAR)[number];
const SARTLI = '4 parçaya şartlı kabul';

describe('hatalı ayrılanın yanında bekleyen ya da reddedilmiş parça (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = basOperasyonOrtami('stok_hatali_yandaki');
  const { ac, denge, dogru, halde, istek, o, olc, olur, yurut } = t;
  const isEmri = async (id: number, op = 20): Promise<{ id: number; makine: number }> => (await o().vt.tek<{ id: number; makine: number }>(
    'SELECT id::int AS id, makine_id::int AS makine FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2 ORDER BY sira DESC LIMIT 1', [id, op]))!;
  const ayir = async (e: Emir, yol: Yol): Promise<Kayit> => {
    const is = await isEmri(e.id);
    if (yol === 'operatör') {
      const c = await olur(istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 3, saglamdan: true, isEmriId: is.id }));
      return { kayit: c.kayitId, kol: c.hedefEmir.id };
    }
    const { id } = await dogru(await olc(e, false, { op: 20, makine: is.makine }));
    await olur(t.karar(id, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }));
    await olc(e, true, { op: 20, makine: is.makine });
    return (await o().vt.tek<Kayit>('SELECT id::int AS kayit, hedef_emir_id::int AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [e.id]))!;
  };
  const kararVer = async (k: Kayit, karar: HataliKarari, kismi?: { adet: number; beklenenAdet: number }): Promise<void> => {
    const kisi = await t.kisi('yonetici');
    await t.tx((db) => hataliKarariVer(db, kisi, k.kayit, { karar, not: 'ORN not', ncrKimlik: null, ...kismi }));
  };
  // OP 10'da duran 4 parça şartlı kabul edilir.
  const sartliYap = async (): Promise<void> => {
    const { id } = await t.kisi('yonetici'), b = (await o().vt.tek<{ konumId: number; partiId: number }>(
      `SELECT konum_id::int AS "konumId", parti_id::int AS "partiId" FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'serbest' AND miktar = 4`, [t.yer.hm, t.statu.get(10)]))!;
    await t.tx((db) => kaliteDegistir(db, id, { malzemeId: t.yer.hm, statuId: t.statu.get(10)!, ...b, kaynak: 'serbest', hedef: 'sartli', miktar: 4000n, uretimEmriId: null, aciklama: 'ORN şartlı kabul' }));
  };
  // OP 10'da 3, OP 20'de 3 sayılır; `yanda` OP 10'da kalanı kurar, sonra OP 20'nin üçü hatalı ayrılır.
  const kur = async (yol: Yol, yanda: string): Promise<{ e: Emir; k: Kayit }> => {
    const e = await ac({ es: true, baslat: 10, lotlu: true });
    await yurut(e, '10+3');
    await t.adimaBasla(e, 20);
    await yurut(e, '20+3');
    await yurut(e, yanda === SARTLI ? '10+4' : yanda);
    if (yanda === SARTLI) await sartliYap();
    return { e, k: await ayir(e, yol) };
  };
  const durum = async (): Promise<number[][]> => [await halde(10), await halde(20)];
  const arti = (a: Adetler, i: number, n: number): number[] => a.map((x, j) => (j === i ? x + n : x));

  for (const yol of YOLLAR) {
    for (const [ad, yanda, op10] of [
      ['4 bekleyen', '10?4', [0, 4, 0, 0]],
      ['4 reddedilmiş', '10?4 10ret', [0, 0, 4, 0]],
      ['1 reddedilmiş', '10?1 10ret', [0, 0, 1, 0]],
      ['4 bekleyen ve 4 reddedilmiş', '10?4 10ret 10?4', [0, 4, 4, 0]],
      ['4 serbest', '10+4', [4, 0, 0, 0]],
      ['4 şartlı', SARTLI, [0, 0, 0, 4]],
    ] as [string, string, Adetler][]) {
      for (const [karar, on, yirmi] of [
        ['kabul', op10, [3, 0, 0, 0]], ['sartli_kabul', op10, [0, 0, 0, 3]], ['red', arti(op10, 2, 3), [0, 0, 0, 0]], ['hurda', op10, [0, 0, 0, 0]],
      ] as [HataliKarari, number[], Adetler][]) {
        test(`${yol}, yanında ${ad}: ${karar}`, async () => {
          const { k } = await kur(yol, yanda), once = Number((await denge()).toplam);
          assert.deepEqual(await durum(), [arti(op10, 1, 3), [0, 0, 0, 0]], 'ayrılan üçü bekler');
          await kararVer(k, karar);
          assert.deepEqual(await durum(), [on, yirmi]);
          assert.equal(Number((await denge()).toplam), once - (karar === 'hurda' ? 3 : 0));
        });
      }
    }
    for (const [ad, yanda, op10] of [['bekleyen', '10?4', [0, 4, 0, 0]], ['reddedilmiş', '10?4 10ret', [0, 0, 4, 0]]] as [string, string, Adetler][]) {
      test(`${yol}, yanında ${ad}: yeniden işlenen üçü ilerler, yandaki yerinde kalır`, async () => {
        const { e, k } = await kur(yol, yanda), kalan = op10[1] > 0 ? [op10[1], 0, 0, 0] : op10;
        if (op10[1] > 0) await yurut(e, '10onay');
        await t.bitir(e.id, (await isEmri(e.id, 10)).id);
        await t.reworkYap(k, 3);
        await t.basla(k.kol);
        await t.say(k.kol, 3);
        await t.bitir(k.kol);
        assert.deepEqual(await durum(), [kalan, [3, 0, 0, 0]]);
      });
      test(`${yol}, yanında ${ad}: üçünün biri kabul, ikisi hurda`, async () => {
        const { k } = await kur(yol, yanda);
        await kararVer(k, 'kabul', { adet: 1, beklenenAdet: 3 });
        assert.deepEqual(await durum(), [arti(op10, 1, 2), [1, 0, 0, 0]]);
        await kararVer(k, 'hurda', { adet: 2, beklenenAdet: 2 });
        assert.deepEqual(await durum(), [op10, [1, 0, 0, 0]]);
      });
    }
    // OP 10'un ilk parça kararı hatalı kararından sonra ya da önce gelir: yalnız bekleyen dördüne işler.
    for (const [ilk, i] of [['onay', 0], ['ret', 2]] as const) for (const [karar, on, yirmi] of [['kabul', 0, [3, 0, 0, 0]], ['red', 3, [0, 0, 0, 0]], ['hurda', 0, [0, 0, 0, 0]]] as [HataliKarari, number, Adetler][]) {
      const son = [arti(arti([0, 0, 0, 0], i, 4) as Adetler, 2, on), yirmi];
      test(`${yol}: ${karar}, ardından OP 10 ${ilk}`, async () => {
        const { e, k } = await kur(yol, '10?4');
        await kararVer(k, karar);
        await yurut(e, `10${ilk}`);
        assert.deepEqual(await durum(), son);
      });
      test(`${yol}: OP 10 ${ilk}, ardından ${karar}`, async () => {
        const { e, k } = await kur(yol, '10?4');
        await yurut(e, `10${ilk}`);
        assert.deepEqual((await halde(10))[1], 3, 'ayrılan beklemeye devam eder');
        await kararVer(k, karar);
        assert.deepEqual(await durum(), son);
      });
    }
  }
  // İkinci malzemesi yetmeyen lotun hatalı lotu paysız doğar; payı sonradan ayrılınca da yandaki bekleyenden alınmaz.
  test('paysız doğan hatalı lotu, yanında 4 bekleyen: pay sonradan ayrılır, ret yalnız ayrılana işler', async () => {
    const e = await ac({ es: true, baslat: 10, lotlu: true });
    await yurut(e, '10+3');
    await t.adimaBasla(e, 20);
    await yurut(e, '20+3 10?4');
    const is = await isEmri(e.id), eksik = (await o().vt.tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [e.id]))!.m;
    await o().sahip.sorgu("INSERT INTO stok_parti (malzeme_id, lot_no, refakat_partisi_id, acan_kisi_id, uretim_emri_id) SELECT $1, 'ORN-BOS-' || id, refakat_partisi_id, acan_kisi_id, uretim_emri_id FROM stok_parti WHERE id = $2", [eksik, e.parti]);
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, 1)', [is.id, eksik]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) SELECT p.malzeme_id, b.konum_id, p.id, 'serbest', 1, b.ilk_giris FROM stok_parti p, stok_bakiye b WHERE p.lot_no = 'ORN-BOS-' || $1::int AND b.parti_id = $1 AND b.miktar > 0 LIMIT 1", [e.parti]);
    const k = await ayir(e, 'ölçüm'), hatalida = async (): Promise<number> => (await o().vt.tek<{ m: number }>(
      `SELECT COALESCE(sum(b.miktar), 0)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id WHERE r.hatali_kaydi_id = $1`, [k.kayit]))!.m;
    await o().sahip.sorgu("DELETE FROM stok_bakiye b USING stok_parti p WHERE p.id = b.parti_id AND p.lot_no = 'ORN-BOS-' || $1::int", [e.parti]);
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = $1 AND malzeme_no = $2', [is.id, eksik]);
    assert.deepEqual([await hatalida(), await durum()], [0, [[0, 7, 0, 0], [0, 0, 0, 0]]]);
    const yonetici = await t.kisi('yonetici');
    await t.tx((db) => hataliPayiniAyir(db, yonetici, k.kayit));
    assert.deepEqual([await hatalida(), await durum()], [3, [[0, 7, 0, 0], [0, 0, 0, 0]]]);
    await kararVer(k, 'red');
    assert.deepEqual(await durum(), [[0, 4, 3, 0], [0, 0, 0, 0]]);
    await yurut(e, '10onay');
    assert.deepEqual(await durum(), [[4, 0, 3, 0], [0, 0, 0, 0]]);
  });
  test('iki kayıttan ilki reddedilir, sonra OP 10 geç reddedilir: ikinci kaydın bekleyeni redde karışmaz', async () => {
    const e = await ac({ es: true, baslat: 10, lotlu: true });
    await yurut(e, '10+8');
    await t.adimaBasla(e, 20);
    await yurut(e, '20+3');
    const ilk = await ayir(e, 'ölçüm');
    await yurut(e, '20+3');
    const { makine } = await isEmri(e.id), { id } = await dogru(await olc(e, false, { op: 20, makine }));
    await olur(t.karar(id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }));
    await olur(t.karar(id, { karar: 'saglam', adet: 1 }));
    await olc(e, true, { op: 20, makine });
    await yurut(e, '10?1');
    await kararVer(ilk, 'red');
    await yurut(e, '10ret');
    assert.deepEqual(await durum(), [[2, 2, 4, 0], [1, 0, 0, 0]]);
  });
});
