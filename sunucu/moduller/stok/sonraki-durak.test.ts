import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { IstasyonSepetiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { uretimEmriAc, type IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, uretimGirisi } from './servis.ts';
import { statuDegistir } from './servis/hareket.ts';

// 5115: kendi kartına çıkan ara parça statüsüzdür; istasyona rotada iki kez uğranıyorsa sonraki yeri çıktığı adımdan bulunur. Veriler uydurmadır (ORN-).
describe('kendi kartlı ara parçanın sonraki yeri (gerçek PostgreSQL)', () => {
  const { d, o, istek, kisi, kisiler, uretilen, firma, kart, istasyon, ekle } = sartliFasonOrtami('stok_sonraki_durak');
  type Satir = IstasyonSepetiCevabi['satirlar'][number];

  // OP 10 torna, OP 20 fason, OP 30 aynı torna, OP 40 freze; OP 10'da 5 sayılmış. Ortamın ikinci fason adımı torna olur.
  async function ikiTornali(): Promise<Emir> {
    const e = await uretilen({ firma: await firma(), ikinciFirma: await firma(), gkksiz: true }, 5, 0);
    await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, termin_gun = NULL, makine_id = $2,
      istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $3 AND op_no = 10) WHERE id = $1`, [e.op30, e.ist.makine, e.id]);
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 35', [e.id]);
    return e;
  }

  test('OP 10 torna, OP 20 fason, OP 30 aynı torna, OP 40 freze: OP 10 parçası fasona, OP 20 ve OP 30 parçası OP 40 istasyonuna; freze OP 10 parçasını çekmez', async () => {
    const [ym10, ym20, ym30] = [await kart('yarimamul'), await kart('yarimamul'), await kart('yarimamul')];
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun ? new Map([[10, ym10], [20, ym20], [30, ym30]]).get(g.opNo) ?? null : null));
    try {
      const e = await ikiTornali();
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

  // Başlatılmadan parçaları istasyona konan dallı iş: OP 10 A dalı, B dalı torna ya da fason ardından torna, OP 30 freze birleştirir.
  for (const fasonlu of [false, true]) test(`dallı rota (B dalı ${fasonlu ? 'fasondan dönüp ' : ''}aynı istasyonda): A parçası birleşme adımına gider, freze onu bekler`, async () => {
    const [ym10, ymB] = [await kart('yarimamul'), await kart('yarimamul')];
    const sonB = fasonlu ? 25 : 20;
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun ? new Map([[10, ym10], [sonB, ymB]]).get(g.opNo) ?? null : null));
    try {
      const [torna, freze, f, hm2] = [await istasyon('talasli'), await istasyon('talasli'), await firma(), await kart('hammadde')];
      const tip = await ekle("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'SF-TIP'");
      const projeId = await ekle('SELECT min(id)::int AS id FROM projeler_proje');
      const bekler = (...op: number[]) => op.map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null }));
      const adim = (sira: number, opNo: number, istasyonu: { makine: number } | null, ek: Partial<IsEmriGirdisi>): IsEmriGirdisi => ({
        sira, opNo, ad: `Adım ${String(opNo)}`, operasyonTipiId: tip, kaynak: istasyonu === null ? { tur: 'fason', id: f } : { tur: 'makine', id: istasyonu.makine }, bilesenler: [],
        ayarSuresiDk: istasyonu === null ? null : '10', birimSureDk: istasyonu === null ? null : '1', terminGun: istasyonu === null ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null,
        talimatSurumu: null, kontrolListesi: [], ...(istasyonu === null ? { kontrolTuru: 'kaynakta', muayeneSuresiSaat: 1 } : {}), ...ek,
      });
      const girdi = { dal: 'B', onculler: [], bilesenler: [{ malzemeNo: hm2, miktar: '1' }] };
      const kaynakRotaRevizyonId = await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [d.urun]);
      const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, await kisi('planlama_proje'), { projeId, malzemeNo: d.urun, adet: 5, teslim: null, kaynakRotaRevizyonId, isEmirleri: [
        adim(1, 10, torna, { dal: 'A', onculler: [], bilesenler: [{ malzemeNo: d.hm, miktar: '1' }] }),
        ...(fasonlu ? [adim(2, 20, null, girdi), adim(3, 25, torna, { dal: 'B', onculler: bekler(20) })] : [adim(2, 20, torna, girdi)]),
        adim(5, 30, freze, { dal: null, onculler: bekler(10, sonB) }),
      ] }));
      for (const malzemeId of [ym10, ymB]) await o().vt.tx((db) => uretimGirisi(db, kisiler.get('yonetici')!, { uretimEmriId: id, malzemeId, miktar: '5', konumId: torna.konum }));
      const c = await istek<{ satirlar: Satir[] }>('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(torna.id)}`);
      assert.deepEqual([ym10, ymB].map((m) => c.govde.satirlar.find((s) => s.malzemeId === m)?.sonraki?.opNo), [30, 30], JSON.stringify(c.govde));
      const g = await istek<{ satirlar: Satir[] }>('yonetici', 'GET', `/stok/teslim-kutusu/sepet/gelecek?istasyonId=${String(freze.id)}`);
      assert.deepEqual(new Set(g.govde.satirlar.map((s) => s.malzemeId)), new Set([ym10, ymB]));
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });

  test('son adımı statü veren tornada: teslimle gelen fason çıktısı ve statü almış kendi kartlı parça OP 40 istasyonuna gider', async () => {
    const [ym10, ym20] = [await kart('yarimamul'), await kart('yarimamul')];
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun ? new Map([[10, ym10], [20, ym20]]).get(g.opNo) ?? null : null));
    const statu30 = await ekle(`INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur)
      SELECT onek || lpad(sira_no::text, 5, '0'), 'OP 30', 'orn-sf-30', '#2F6FDE', 'HM' FROM malzeme_katalog_karti WHERE no = $1 RETURNING id`, [ym10]);
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === d.urun && g.opNo === 30 ? statu30 : null));
    try {
      const e = await ikiTornali();
      const baska = await istasyon('talasli');
      const gir = async (malzemeId: number, miktar: string, konumId: number): Promise<number> => {
        await o().vt.tx((db) => uretimGirisi(db, kisiler.get('yonetici')!, { uretimEmriId: e.id, malzemeId, miktar, konumId }));
        return ekle('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e.id, malzemeId]);
      };
      const g = await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
        malzemeId: ym20, miktar: '3', statuId: null, partiId: await gir(ym20, '3', baska.konum), kaynak: { konumId: baska.konum }, hedef: { konumId: e.ist.konum }, uretimEmriId: e.id, not: null, kaynakKimligi: randomUUID(),
      });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      const al = await istek('yonetici', 'POST', `/stok/teslimler/${String(g.govde.teslim.id)}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '3' });
      assert.equal(al.durum, 200, JSON.stringify(al.govde));
      const partiId = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE uretim_emri_id = $1 AND malzeme_id = $2', [e.id, ym10]);
      await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE malzeme_id = $1', [ym10]);
      await o().vt.tx((db) => statuDegistir(db, kisiler.get('yonetici')!, { malzemeId: ym10, konumId: e.ist.konum, partiId, kaynakStatuId: null, hedefStatuId: statu30, miktar: '2', aciklama: 'ORN statü' }));
      const c = await istek<{ satirlar: Satir[] }>('yonetici', 'GET', `/stok/teslim-kutusu/sepet?istasyonId=${String(e.ist.id)}`);
      const yer = (m: number, statuId: number | null) => { const x = c.govde.satirlar.find((s) => s.malzemeId === m && s.statuId === statuId); return [x?.miktar, x?.koken, x?.sonraki?.opNo ?? null, x?.sonrakiAdim?.opNo ?? null]; };
      assert.deepEqual([yer(ym20, null), yer(ym10, statu30), yer(ym10, null)],
        [['3.000', 'teslim', 40, null], ['2.000', 'uretim', 40, null], ['3.000', 'uretim', null, 20]], JSON.stringify(c.govde));
    } finally { adimCiktisiCozucusuKaydet(async () => null); adimStatusuCozucusuKaydet(async () => null); }
  });
});
