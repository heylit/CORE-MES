import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { UretimHazirligiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { gecKararOrtami } from './gec-karar-ortak.test.ts';
import { DUZ, halde, sartliParti } from './sartli-yeniden-hatali-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5549: şartlı partiden yeniden ayrılıp yeniden işlenen parçayı sepet, teslim, fason gidişi ve hazırlık da kendi işinin sayar; aynı anda gelen
// kararlar ve sayımlar birbirinin parçasını almaz.
for (const lotlu of [true, false]) describe(`5549 şartlı partiden ayrılan parçanın yolları, lot akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, () => {
  const t = gecKararOrtami(`stok_sartli_yol_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);
  const T = (ad: string, f: (x: Is) => Promise<void>): void => { test(ad, async () => { await f(await t.isAc(DUZ, 'terminal')); }); };
  const reworkte = async (x: Is): Promise<number> => {
    const { ayrilan: [b] } = await sartliParti(t, x, 2, 1, 1);
    await t.karar(b!, 'rework');
    return b!.kol;
  };
  const satir = async (x: Is): Promise<{ konum: number; statu: number; parti: number | null }> => (await t.o().sahip.tek<{ konum: number; statu: number; parti: number | null }>(
    `SELECT b.konum_id::int AS konum, b.statu_id::int AS statu, b.parti_id::int AS parti FROM stok_bakiye b JOIN recete_rota_statu r ON r.id = b.statu_id
     WHERE b.malzeme_id = $1 AND b.miktar > 0 AND b.kalite_durumu = 'sartli' AND right(r.kaynak_adim, 2) = '10'`, [x.ham]))!;
  const istasyonu = async (e: number): Promise<number> => (await t.o().sahip.tek<{ i: number }>('SELECT istasyon_id::int AS i FROM uretim_emri WHERE id = $1', [e]))!.i;

  T('teslim: partinin kendi adına 5 gider; 10 ve ana iş adına 5 gitmez', async (x) => {
    const kol = await reworkte(x);
    await t.baskaIstasyona(kol);
    const y = await satir(x), hedef = await istasyonu(kol);
    const gonder = (emir: number, miktar: string) => t.istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.ham, miktar, statuId: y.statu, partiId: y.parti, kaliteDurumu: 'sartli', kaynak: { konumId: y.konum }, hedef: { istasyonId: hedef }, uretimEmriId: emir, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    });
    assert.deepEqual([(await gonder(x.id, '5')).durum, (await gonder(kol, '10')).durum], [400, 400]);
    const g = await gonder(kol, '5');
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const a = await t.istek('operator', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '5' });
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    await t.kalaniSay(kol, 1);
    assert.deepEqual([await halde(t, x, '10'), await halde(t, x, '20'), t.uyarilar.splice(0)], [{}, { serbest: 35, sartli: 10 }, []]);
  });
  T('fason: yeniden işleme firmada yapılacaksa parça gidişle yola çıkar', async (x) => {
    const kol = await reworkte(x), sahip = t.o().sahip;
    const firma = (await sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN F ' || $1::text, 'tedarikci', $2, true) RETURNING id", [kol, t.kim('yonetici').id]))!.id;
    const adim = (await sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira LIMIT 1", [kol]))!.id;
    await sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE id = $1', [adim, firma]);
    const c = await t.istek<{ tasinamayan: number }>('yonetici', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(adim)}/fason-gidis`, { adet: 1 });
    assert.deepEqual([c.durum, c.govde.tasinamayan], [200, 0], JSON.stringify(c.govde));
    const yerler = await sahip.sorgu(`SELECT k.tur, b.kalite_durumu AS kalite, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN recete_rota_statu r ON r.id = b.statu_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 AND right(r.kaynak_adim, 2) = '10' GROUP BY 1, 2`, [x.ham]);
    assert.deepEqual(yerler, [{ tur: 'yolda', kalite: 'sartli', m: 5 }]);
  });
  T('hazırlık eksik demez, istasyonun sepeti parçayı partinin adıyla gösterir', async (x) => {
    const kol = await reworkte(x);
    const h = await t.istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: kol, istasyonId: t.istasyon() });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.deepEqual(h.govde.eksikler, []);
    const sepet = await t.istek<{ satirlar: { uretimEmriId: number | null; kaliteDurumu: string; miktar: string }[] }>('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(t.istasyon())}`);
    assert.equal(sepet.durum, 200, JSON.stringify(sepet.govde));
    assert.deepEqual(sepet.govde.satirlar.filter((s) => s.uretimEmriId === kol && Number(s.miktar) > 0).map((s) => [s.kaliteDurumu, Number(s.miktar)]), [['sartli', 5]], JSON.stringify(sepet.govde.satirlar));
  });
  for (const tur of [1, 2, 3]) T(`aynı anda iki hurda kararı ve ana işin sayımı (${String(tur)})`, async (x) => {
    const { ayrilan: [b, c] } = await sartliParti(t, x, 4, 2, 1, 1);
    await Promise.allSettled([t.karar(b!, 'hurda'), t.karar(c!, 'hurda'), t.say(x.id, 30, 1)]);
    // Eşanlı sayım geri çevrilmiş olabilir; kararlar yazılmıştır.
    assert.deepEqual(await halde(t, x, '10'), {});
    t.uyarilar.length = 0;
  });
  for (const tur of [1, 2]) T(`aynı anda partinin sayımı ve öteki parçanın hurdası (${String(tur)})`, async (x) => {
    const { ayrilan: [b, c] } = await sartliParti(t, x, 4, 2, 1, 1);
    await t.karar(b!, 'rework');
    const s = await Promise.allSettled([t.kalaniSay(b!.kol, 1), t.karar(c!, 'hurda')]);
    if (s[1].status === 'rejected') await t.karar(c!, 'hurda');
    await t.kalaniSay(b!.kol, 1);
    await t.kalaniSay(x.id, 8);
    assert.deepEqual(await halde(t, x, '10'), {});
    await t.bitti(x, { serbest: 5, sartli: 3 });
  });
});
