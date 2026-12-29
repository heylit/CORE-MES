import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import { yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// Yoldaki teslime ayrılan parçanın statüsü elle değişmez; değişirse teslim alınırken yerinde bulunmaz. Veriler uydurmadır.
describe('stok: yoldaki parçanın statüsü (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { al, emirAc, gonder, istek, kur, o, sonuc, statu, yer, yola, yeniFreze } = yoldakiLotsuzOrtami('stok_yoldaki_statu');
  beforeEach(async () => {
    await yeniFreze();
    await o().sahip.sorgu("UPDATE recete_rota_statu SET malzeme_no = (SELECT stok_kodu FROM malzeme_katalog_karti WHERE no = $1) WHERE id = ANY($2)", [yer.hm, [statu.get(10), statu.get(20)]]);
  });
  const degistir = async (kaynakStatuId: number | null, hedefStatuId: number | null, miktar: string, partiId: string | number | null = null, konumId = yer.freze.konum) => {
    const r = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/statu-degistir', { malzemeId: yer.hm, konumId, partiId, kaynakStatuId, hedefStatuId, miktar });
    return [r.durum, r.govde.mesaj];
  };
  const ayrilaniKaldir = (emirId: number) => o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [emirId]);
  const gonderilmis = (serbest: string, giden: string) => `Burada ${serbest} serbest var (${giden} yolda); fazlası yoldaki teslime ayrılmış; önce teslim alınsın ya da teslimi iptal edin.`;

  test('ayrılanı kaldırılan işin 6 sı yolda: 10 un 4 ü değişir, 5 i değişmez, 6 sı teslim alınır', async () => {
    const e = await kur(10);
    const t = await yola(e, 6);
    await ayrilaniKaldir(e.id);
    assert.deepEqual(await degistir(statu.get(10)!, null, '5'), [400, gonderilmis('4', '6')]);
    assert.deepEqual(await sonuc(), { freze: [[10, 10]], hedef: [] });
    assert.equal((await degistir(statu.get(10)!, null, '4'))[0], 200);
    assert.equal((await al(t, 6)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [], hedef: [[10, 6]] });
  });
  test('teslim iptal edilince hepsi değişir', async () => {
    const e = await kur(10);
    const t = await yola(e, 10);
    await ayrilaniKaldir(e.id);
    assert.equal((await degistir(statu.get(10)!, statu.get(20)!, '1'))[0], 400);
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum })).durum, 200);
    assert.equal((await degistir(statu.get(10)!, statu.get(20)!, '10'))[0], 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 10]], hedef: [] });
  });
  test('depodan yola çıkan hammadde de statüye alınmaz; kalanı alınır', async () => {
    const e = await emirAc(10, { hamYeri: yer.depo });
    const [satir] = await o().sahip.sorgu<{ parti: number; miktar: number }>('SELECT parti_id AS parti, miktar::float8 AS miktar FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND parti_id = $3 AND miktar > 0', [yer.hm, yer.depo.konum, e.parti]);
    const kalan = satir!.miktar - 10;
    await gonder(e, 10, { statuId: null, kaynak: { konumId: yer.depo.konum }, hedef: { istasyonId: e.ist.id } });
    assert.deepEqual(await degistir(null, statu.get(10)!, String(kalan + 1), satir!.parti, yer.depo.konum), [400, gonderilmis(String(kalan), '10')]);
    assert.equal((await degistir(null, statu.get(10)!, String(kalan), satir!.parti, yer.depo.konum))[0], 200);
  });
});
