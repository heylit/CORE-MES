import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { MusteriMallariCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { lotuBagla } from './karar-eksisi-ortak.test.ts';
import { bizimDegerGruplari, emirSarfSonAlisTutarlari, logoIcinMalzemeFisleri } from './disari.ts';
import { musteriPartisiOrtami } from './musteri-partisi-ortak.test.ts';
import { sahibininIsineVer } from './servis/musteri-mali.ts';

// 5459 dilim 2B: müşterinin partisi işin bütün yolunda onun kalır; verişte yeni lot doğan akışta da (4620). Veriler uydurmadır (ORN-).
describe('stok: müşterinin partisi iş boyunca (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { alindi, ayir, basla, bitir, denge, depodan, elleGonder, gitti, gonder, hak, hataliAyir, hepsiAlindi, istek, kur, o, olur, op30, say, tx, yer } = musteriPartisiOrtami('stok_musteri_partisi_akis');
  const akis = (acik: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', $1::jsonb, min(id) FROM kisi ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik)]);
  // Eldeki hammadde: sahibine göre toplam ve kaç partide durduğu.
  const eldeki = async (): Promise<[number | null, number, number][]> => (await o().sahip.sorgu<{ f: number | null; m: number; n: number }>(
    `SELECT s.sahip_firma_id AS f, sum(b.miktar)::float8 AS m, count(DISTINCT b.parti_id)::int AS n FROM stok_bakiye b LEFT JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id IS NULL AND b.miktar <> 0 GROUP BY 1 ORDER BY 1 NULLS FIRST`, [yer.hm])).map((x) => [x.f, x.m, x.n]);
  const istasyondaki = async (e: Emir): Promise<{ parti: number; m: number }> => (await o().sahip.tek<{ parti: number; m: number }>(
    'SELECT parti_id::int AS parti, miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar > 0', [yer.hm, e.ist.konum]))!;
  const degerlenen = async (): Promise<number> => (await tx((db) => bizimDegerGruplari(db))).filter((x) => x.malzemeId === yer.hm).reduce((t, x) => t + Number(x.toplam), 0);
  // İşin harcadığı: bizim miktar ve müşterinin miktarı.
  const harcanan = async (e: Emir): Promise<[number, number]> => {
    const s = (await tx((db) => emirSarfSonAlisTutarlari(db, [e.id]))).find((x) => x.malzemeId === yer.hm);
    return [Number(s?.miktar ?? 0), Number(s?.musteriMiktari ?? 0)];
  };
  const logoda = async (e: Emir): Promise<number> => {
    const f = await o().sahip.sorgu<{ id: number }>("SELECT id::int AS id FROM stok_malzeme_fisi WHERE uretim_emri_id = $1", [e.id]);
    const kod = (await o().sahip.tek<{ k: string }>("SELECT onek || lpad(sira_no::text, 5, '0') AS k FROM malzeme_katalog_karti WHERE no = $1", [yer.hm]))!.k;
    const l = await tx((db) => logoIcinMalzemeFisleri(db, f.map((x) => x.id)));
    return [...l.values()].flatMap((x) => x.satirlar).filter((x) => x.stokKodu === kod).reduce((t, x) => t + Number(x.miktar), 0);
  };

  // İlk operasyondan çıkan parça sonraki istasyona geçer.
  const tasi = async (e: Emir): Promise<void> => {
    for (const x of await o().sahip.sorgu<{ s: number; p: number; m: string }>(
      'SELECT statu_id AS s, parti_id::int AS p, miktar::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NOT NULL AND miktar > 0', [yer.hm, e.ist.konum])) {
      await alindi(await gonder(e, Number(x.m), { statuId: x.s, partiId: x.p }), x.m);
    }
  };
  // Hammadde son operasyonda işin sarfı olur. gec: sonraki operasyonlar parça taşınmadan sayılır, eksik teslim alınınca kapanır.
  const bitene = async (e: Emir, adet: number, gec = false): Promise<void> => {
    if (!gec) await tasi(e);
    for (let i = 0; i < 2; i += 1) await op30(e.id, adet);
    await bitir(e.id);
    if (gec) await tasi(e);
  };

  for (const acik of [true, false]) describe(`üretim lotu akışı ${acik ? 'açık' : 'kapalı'}`, () => {
    before(async () => { await akis(acik); });
    test("verilen, depoya dönen ve sayılan miktar her adımda müşterinindir; değere ve Logo'ya girmez", async () => {
      const { a, a1, anin } = await kur();
      gitti(await elleGonder(depodan(a1, anin, 10)));
      await hepsiAlindi();
      const verilen = await istasyondaki(a1);
      assert.deepEqual([verilen.m, verilen.parti === anin], [10, !acik], 'akış açıkken verişte yeni lot doğar');
      assert.deepEqual([await eldeki(), await degerlenen()], [[[null, 40, 1], [a, 60, acik ? 2 : 1]], 40]);
      gitti(await elleGonder({ kaynak: a1.ist, hedef: yer.depo, parti: verilen.parti, miktar: '6', is: a1 }));
      await hepsiAlindi();
      assert.deepEqual([(await eldeki()).map(([f, m]) => [f, m]), await degerlenen()], [[[null, 40], [a, 60]], 40]);
      await basla(a1.id);
      await say(a1.id, 4);
      assert.equal(await degerlenen(), 40);
      assert.deepEqual((await eldeki()).map(([f, m]) => [f, m]), [[null, 40], [a, 56]]);
      const { partiler } = await olur(istek<MusteriMallariCevabi>('yonetici', 'GET', '/stok/musteri-mallari'));
      const bununki = await o().sahip.sorgu<{ p: number }>('SELECT DISTINCT b.parti_id::int AS p FROM stok_bakiye b JOIN stok_parti_sahibi s ON s.parti_id = b.parti_id WHERE b.malzeme_id = $1 AND b.miktar > 0', [yer.hm]);
      assert.deepEqual(partiler.filter((x) => x.malzemeId === yer.hm).map((x) => x.partiId).sort(), bununki.map((x) => x.p).sort());
      await bitene(a1, 4);
      assert.deepEqual([await harcanan(a1), await degerlenen(), await logoda(a1)], [[0, 4], 40, 0]);
      await denge();
    });
    test('bizimkinden ve müşterininkinden harcanan ayrıdır; Logo yalnız bizimkini görür', async () => {
      const { a1, a2, bizim, anin } = await kur();
      // Lot akışında her lot kendi kartıyla sayılır; iki sahibin malı iki ayrı işte durur.
      const ikinci = acik ? a2 : a1;
      gitti(await elleGonder(depodan(a1, anin, 3)));
      gitti(await elleGonder(depodan(ikinci, bizim, 5)));
      await hepsiAlindi();
      for (const [e, adet] of acik ? [[a1, 3], [a2, 4]] as const : [[a1, 7]] as const) { await basla(e.id); await say(e.id, adet); await bitene(e, adet); }
      assert.deepEqual([await harcanan(a1), await logoda(a1)], acik ? [[0, 3], 0] : [[4, 3], 4]);
      if (acik) assert.deepEqual([await harcanan(a2), await logoda(a2)], [[4, 0], 4]);
      assert.equal(await degerlenen(), 36);
      await denge();
    });
    test('parça taşınmadan sayılırsa teslim alınınca harcama yine müşterinin olur', async () => {
      const { a1, anin } = await kur();
      gitti(await elleGonder(depodan(a1, anin, 4)));
      await hepsiAlindi();
      await basla(a1.id);
      await say(a1.id, 4);
      await bitene(a1, 4, true);
      assert.deepEqual([await harcanan(a1), await degerlenen(), await logoda(a1)], [[0, 4], 40, 0]);
      await denge();
    });
    test('hatalı ayrılan kol ana işin müşterisiyle aynı hakkı kullanır; öteki müşterinin partisini kullanamaz', async () => {
      const haklar: number[] = [];
      for (const kimin of ['a', 'b'] as const) {
        const { a1, bi, anin, bizim } = await kur();
        const [e, parti] = kimin === 'a' ? [a1, anin] as const : [bi, bizim] as const;
        gitti(await elleGonder(depodan(e, parti, 10)));
        await hepsiAlindi();
        await basla(e.id);
        await say(e.id, 5);
        await bitir(e.id);
        await basla(e.id);
        const kol: Emir = { ...e, id: (await hataliAyir(e.id, 2)).kol };
        assert.equal(await hak(kol), await hak(e));
        haklar.push(await hak(kol));
        const ver = tx((db) => sahibininIsineVer(db, yer.hm, kol.id, anin));
        if (kimin === 'a') await ver;
        else await assert.rejects(ver, /lotu müşterinin gönderdiği malzeme/);
      }
      assert.ok(haklar[0]! > haklar[1]!, String(haklar));
    });
  });

  test("sevkiyat alanında duran müşteri malı ne onun öteki işine ne başkasına sayılır; bizimki eksilmez", async () => {
    await akis(false);
    const { a1, a2, bi, anin } = await kur();
    await ayir(a1, 60);
    assert.deepEqual([await hak(a2), await hak(bi)], [40, 40]);
    const alan = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-MP-SEVK', 'sevkiyat' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    await lotuBagla(o().sahip, anin, a1.id);
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE parti_id = $1', [anin, alan]);
    assert.deepEqual([await hak(a2), await hak(bi)], [40, 40]);
  });
});
