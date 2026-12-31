import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { UretimLotlariCevabi } from '#paylasilan/sozlesme/stok.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { takilanOrtami, YERLER } from './takilan-malzeme-ortak.test.ts';

describe('stok: takılan malzeme parçayla birlikte gider (gerçek PostgreSQL), sökme ve eşzamanlı ayırma', { timeout: 300_000 }, () => {
  const t = takilanOrtami('stok_takilan_yol_s');
  const { kur, o, sayilan } = t;
  const tamam = async <T>(c: Promise<{ durum: number; govde: T }>): Promise<T> => { const r = await c; assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  for (const y of YERLER) test(`${y.rota.ad} iş, reddedilen parçadan sökülen B serbest bırakılır: A kırmızı kalır, kaydın reddi bozulmaz`, async () => {
    const x = await kur(y), h = await t.ayir(x);
    await t.bitir(x.id);
    await t.kararVer(h, 'red');
    const s = (await o().sahip.tek<{ konum: number; parti: number; statu: number | null }>("SELECT konum_id AS konum, parti_id::int AS parti, statu_id AS statu FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ikinci]))!;
    await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: x.ikinci, konumId: s.konum, partiId: s.parti, statuId: s.statu, kaynak: 'red', hedef: 'serbest', miktar: 4000n, uretimEmriId: x.id, aciklama: 'ORN söküldü' }));
    await t.halMi(x, { ...sayilan(y, 7), 'A red': 2, 'B serbest': 2 });
    const liste = await tamam(t.istek<{ kayitlar: { id: number; adet: number; sonrakiYer?: { durum: string; reddiBozuldu?: boolean } | null }[] }>('yonetici', 'GET', '/hatali-parcalar'));
    const kayit = liste.kayitlar.find((r) => r.id === h.kayit)!;
    assert.equal(kayit.adet, 2);
    assert.doesNotMatch(JSON.stringify(kayit), /reddiBozuldu":true/);
  });
  for (const y of YERLER) test(`${y.rota.ad} iş, SmartES'ten ayırma terminalle aynı; lot listesinde adet parçanındır`, async () => {
    const x = await kur(y);
    await t.ayir(x, 2);
    const el = await t.hal(x), z = await kur(y);
    const h = await t.ayirSmartes(z, 2);
    await t.halMi(z, el);
    const { lotlar } = await tamam(t.istek<UretimLotlariCevabi>('yonetici', 'GET', '/stok/uretim-lotlari'));
    const no = (await o().sahip.tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE hatali_kaydi_id = $1', [h.kayit]))!.no;
    const l = lotlar.find((r) => r.lotNo === no)!;
    assert.deepEqual([l.adet, l.malzemeId, l.stok.map((r) => [r.malzemeId, Number(r.miktar)])], [2, z.ham, [[z.ham, 10], [z.ikinci, 4]]]);
  });
  test('iki iş aynı lotsuz malzemeyi aynı anda ayırır ve sayar: kilitlenme ve eksi yok', async () => {
    for (let i = 0; i < 6; i += 1) {
      const x = await t.lotsuzKur([28]), z = await kur(YERLER[1], 0);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE malzeme_no = $1', [z.ikinci, x.ikinci]);
      await o().sahip.sorgu("UPDATE makine SET istasyon_id = (SELECT istasyon_id FROM stok_konum WHERE id = $2) WHERE id IN (SELECT makine_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no >= 200)", [z.id, x.konum]);
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = (SELECT istasyon_id FROM stok_konum WHERE id = $2) WHERE uretim_emri_id = $1 AND op_no >= 200', [z.id, x.konum]);
      await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = (SELECT istasyon_id FROM stok_konum WHERE id = $2) WHERE id = $1', [z.id, x.konum]);
      for (const e of [x.id, z.id]) await t.basla(e);
      const [a, b] = await Promise.all([t.istekle(x.id, 2), t.istekle(z.id, 2), t.sayimYaz(x.id, 3), t.sayimYaz(z.id, 3)]);
      assert.deepEqual([a.durum, b.durum], [200, 200], JSON.stringify([a.govde, b.govde]));
      assert.deepEqual((await t.satirlar(x.ikinci)).filter((r) => r.kalite === 'karar_bekliyor').map((r) => r.m), [4, 4]);
      assert.equal((await t.satirlar(x.ikinci)).find((r) => r.kalite === 'serbest')?.m, 4, '28 - 8 sayılan (16) - 4 ayrılan (8)');
      await t.defterTutar(x);
    }
  });
  test('düz iş, B alternatifiyle değişmiş, istasyonda ikisi de var: yenisi tutulur, iptalde ona döner', async () => {
    const yeni = (await t.miktarlaAc(YERLER[1].rota, '0')).ikinci, x = await kur(YERLER[1], 0);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_bilesen_ikamesi (uretim_emri_id, ana_malzeme_no, alternatif_malzeme_no, kaynak, kisi_id) SELECT $1, $2, $3, 'ORN', min(id) FROM kisi", [x.id, x.ikinci, yeni]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET malzeme_no = $2 WHERE malzeme_no = $1', [x.ikinci, yeni]);
    await t.lotluVer(x.id, yeni, '18');
    await t.basla(x.id);
    await t.sayimYaz(x.id, 6);
    const eski = await t.satirlar(x.ikinci), once = await t.satirlar(yeni), h = await t.ayir(x);
    assert.deepEqual(await t.satirlar(x.ikinci), eski);
    assert.equal((await t.satirlar(yeni)).find((r) => r.kalite === 'karar_bekliyor')?.m, 4);
    await tamam(t.istek('operator', 'POST', `/uretim-emirleri/${x.id}/hatali-kayitlari/${h.kayit}/iptal`));
    assert.deepEqual(await t.satirlar(yeni), once);
  });
});
