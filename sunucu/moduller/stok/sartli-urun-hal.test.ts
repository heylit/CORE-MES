import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KaliteDurumu } from '#paylasilan/sozlesme/stok.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import { adimCiktisiCozucusuKaydet } from './servis.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5533: şartlı parça, kararını bekleyen ve reddedilmiş parçayla aynı sayımda; bir de çıktısı ayrı kart olan operasyonda. Veriler uydurmadır.
describe('5533 aynı sayımda serbest, şartlı, bekleyen ve kırmızı parça (gerçek PostgreSQL)', () => {
  const { ac, adimaSay, alindi, denge, dogru, ekle, gecir, girisleri, gonder, istasyon, karar, kararVer, kart, kisi, o, olc, olur, statu, tx, yer } = gecenKararOrtami('stok_sartli_urun_hal');
  // OP 10'un parçasından `adet` kadarı OP 20'nin istasyonunda şartlı olur.
  const sartliYap = async (e: Awaited<ReturnType<typeof ac>>, adet: number): Promise<void> => {
    const y = (await kisi('yonetici')).id;
    await tx((db) => kaliteDegistir(db, y, { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef: 'sartli', miktar: BigInt(adet) * 1000n, uretimEmriId: e.id, aciklama: 'ORN şartlı kabul' }));
  };
  const lotunda = async (e: { id: number }, malzeme?: number): Promise<Partial<Record<KaliteDurumu, number>>> => Object.fromEntries((await o().vt.sorgu<{ q: string; m: number }>(
    `SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
      WHERE p.uretim_emri_id = $1 AND ($2::int IS NULL OR b.malzeme_id = $2) AND b.miktar <> 0 GROUP BY 1`, [e.id, malzeme ?? null])).map((x) => [x.q, x.m]));
  const dokuz = async (): Promise<Awaited<ReturnType<typeof ac>>> => {
    const e = await ac({ adimlar: 2 });
    await adimaSay(e, 10, 7);
    await adimaSay(e, 10, 2, true);
    await gecir(e, 7);
    await gecir(e, 2, 'karar_bekliyor');
    await sartliYap(e, 2);
    return e;
  };
  test('5 serbest, 2 şartlı, 2 bekleyen: her biri kendi hâliyle girer; önceki operasyonun kararı yalnız bekleyeni çevirir', async () => {
    for (const [ne, sonuc] of [['onay', { serbest: 7, sartli: 2 }], ['ret', { serbest: 5, sartli: 2, red: 2 }]] as const) {
      const e = await dokuz();
      await adimaSay(e, 20, 9);
      assert.deepEqual(await girisleri(e), [['serbest', 5, ''], ['sartli', 2, ''], ['karar_bekliyor', 2, 'önceki adımın kararını bekler']]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await lotunda(e), sonuc, ne);
      await adimaSay(e, 20, -9);
      assert.deepEqual(await lotunda(e), {});
    }
    await denge();
  });
  test('5563 (gölge) şartlı ve bekleyen girdi ürüne yalnız kendi adediyle bağlanır, sağlam parçaya yayılmaz', async () => {
    for (const ilkParca of [false, true]) {
      const e = await dokuz();
      await adimaSay(e, 20, 9, ilkParca);
      const satirlar = await o().vt.sorgu<{ c: string; adet: number }>(
        `SELECT c.kaynak_kalite_durumu AS c, sum(x.urun_miktari)::float AS adet FROM stok_tutan_donusum x JOIN stok_hareketi c ON c.id = x.cikis_hareket_id
          WHERE c.uretim_emri_id = $1 GROUP BY 1 ORDER BY 1`, [e.id]);
      assert.deepEqual(satirlar.map((x) => [x.c, x.adet]), [['karar_bekliyor', 2], ['sartli', 2]], ilkParca ? 'ilk parça bekler' : 'düz sayım');
    }
  });
  test('son operasyon da ilk parça isterse: şartlı onayla şartlı kalır, kararını bekleyen önceki kararını bekler', async () => {
    const e = await dokuz();
    await adimaSay(e, 20, 9, true);
    assert.deepEqual(await lotunda(e), { karar_bekliyor: 9 });
    await kararVer(e, 20, 'onay');
    assert.deepEqual(await lotunda(e), { serbest: 5, sartli: 2, karar_bekliyor: 2 });
    await kararVer(e, 10, 'onay');
    assert.deepEqual(await lotunda(e), { serbest: 7, sartli: 2 });
    await denge();
  });
  test('ölçüm yüzünden ayrılan parçaya sağlam denince önceki şartlı kabul kalkmaz; parça yerinde de ilerlemiş de olsa', async () => {
    for (const ilerledi of [false, true]) {
      const e = await ac({ adimlar: 2 });
      await adimaSay(e, 10, 6);
      await gecir(e, 6);
      await sartliYap(e, 2);
      const a = await dogru(await olc(e, false));
      if (ilerledi) await adimaSay(e, 20, 6);
      await olur(karar(a.id, { karar: 'saglam', adet: 4 }));
      if (!ilerledi) await adimaSay(e, 20, 6);
      assert.deepEqual(await lotunda(e), { serbest: 4, sartli: 2 }, ilerledi ? 'ilerlemiş' : 'yerinde');
    }
    await denge();
  });
  test('ara operasyonun çıktısı ayrı kartsa orada da bölünür; son operasyona şartlısı geçer', async () => {
    const ara = await kart('hammadde');
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.opNo === 20 ? ara : null));
    try {
      const op30 = await istasyon('talasli'), e = await ac({ op30, opler: [10, 20, 30] });
      await adimaSay(e, 10, 9);
      await gecir(e, 9);
      await sartliYap(e, 2);
      await adimaSay(e, 20, 9);
      assert.deepEqual(await lotunda(e, ara), { serbest: 7, sartli: 2 });
      for (const [adet, kaliteDurumu] of [[7, 'serbest'], [2, 'sartli']] as const) {
        const parti = await ekle('SELECT parti_id::int AS id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND kalite_durumu = $3 AND miktar > 0', [ara, yer.freze.konum, kaliteDurumu]);
        await alindi(await gonder({ ...e, ist: yer.freze, parti }, adet, { malzemeId: ara, statuId: null, uretimEmriId: undefined, hedef: { istasyonId: op30.id }, kaliteDurumu }), adet);
      }
      await adimaSay(e, 30, 9);
      assert.deepEqual(await lotunda(e), { serbest: 7, sartli: 2 });
      await adimaSay(e, 30, -9);
      assert.deepEqual(await lotunda(e, ara), { serbest: 7, sartli: 2 });
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
    await denge();
  });
});
