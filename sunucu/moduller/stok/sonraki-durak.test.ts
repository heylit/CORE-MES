import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { IstasyonSepetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sartliFasonOrtami } from './sartli-fason-ortak.test.ts';
import { adimCiktisiCozucusuKaydet, uretimGirisi } from './servis.ts';

// 5115: kendi kartına çıkan ara parça statüsüzdür; istasyona rotada iki kez uğranıyorsa sonraki yeri çıktığı adımdan bulunur. Veriler uydurmadır (ORN-).
describe('kendi kartlı ara parçanın sonraki yeri (gerçek PostgreSQL)', () => {
  const { d, o, istek, kisiler, uretilen, firma, kart } = sartliFasonOrtami('stok_sonraki_durak');
  type Satir = IstasyonSepetiCevabi['satirlar'][number];

  test('OP 10 torna, OP 20 fason, OP 30 aynı torna, OP 40 freze: OP 10 parçası fasona, OP 20 ve OP 30 parçası OP 40 istasyonuna; freze OP 10 parçasını çekmez', async () => {
    const [ym10, ym20, ym30] = [await kart('yarimamul'), await kart('yarimamul'), await kart('yarimamul')];
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun ? new Map([[10, ym10], [20, ym20], [30, ym30]]).get(g.opNo) ?? null : null));
    try {
      const e = await uretilen({ firma: await firma(), ikinciFirma: await firma(), gkksiz: true }, 5, 0);
      // Ortamın ikinci fason adımı torna olur.
      await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, termin_gun = NULL, makine_id = $2,
        istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $3 AND op_no = 10) WHERE id = $1`, [e.op30, e.ist.makine, e.id]);
      await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 35', [e.id]);
      const freze = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 40', [e.id]))!.id;
      for (const [malzemeId, miktar] of [[ym20, '3'], [ym30, '2'], [d.urun, '1']] as const) {
        await o().vt.tx((db) => uretimGirisi(db, kisiler.get('yonetici')!, { uretimEmriId: e.id, malzemeId, miktar, konumId: e.ist.konum }));
      }
      const c = await istek<{ satirlar: Satir[] }>('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(e.ist.id)}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const yer = (m: number) => { const x = c.govde.satirlar.find((s) => s.malzemeId === m)!; return [x.miktar, x.sonraki?.opNo ?? null, x.sonrakiYok, x.sonrakiAdim?.opNo ?? null]; };
      assert.deepEqual([yer(ym10), yer(ym20), yer(ym30), yer(d.urun)], [['5.000', null, 'fason', 20], ['3.000', 40, null, null], ['2.000', 40, null, null], ['1.000', 40, null, null]]);
      const g = await istek<{ satirlar: Satir[] }>('yonetici', 'GET', `/stok/teslim-kutusu/sepet/gelecek?istasyonId=${String(freze)}`);
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.deepEqual(g.govde.satirlar.map((s) => s.malzemeId).filter((m) => m === ym10 || m === ym30), [ym30]);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });
});
