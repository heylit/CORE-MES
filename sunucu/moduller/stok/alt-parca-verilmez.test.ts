// 5830: kararı verilmemiş ya da reddedilmiş alt parça üst işin istasyonuna onun adıyla verilmez; ayrıca bölünmüş, dağıtılmış, iki katlı ve tek
// operasyonlu işler. Dizinin yazımı alt-parca-karari-ortak'tadır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';

const BEKLER = 'Kararı bekleyen malzeme bu işe verilemez; önce kalite kararı verilsin.', RED = 'Reddedilmiş malzeme bu işe verilemez; önce kalite kararı verilsin.';

describe('kararı verilmemiş alt parça verilmez', { timeout: 280_000 }, () => {
  const t = kararliAltParcaOrtami('alt_parca_verilmez');
  const { adim, gonder, hal, kur, teslimAl } = t;
  const teslimSayisi = async (): Promise<number> => (await t.sql<{ n: number }>('SELECT count(*)::int AS n FROM stok_teslim', []))[0]!.n;
  for (const lotlu of [true, false]) {
    const akis = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    for (const [kalite, karar, ileti] of [['karar_bekliyor', null, BEKLER], ['red', 'Aret', RED]] as const) test(`${akis}: ${kalite} parça üst işe verilmez, depoya ve işsiz gider`, async () => {
      const c = await kur(lotlu, 0), once = await teslimSayisi();
      if (karar !== null) await adim(c, karar);
      const r = await gonder(c, kalite, 6, c.ust.is.id, { istasyonId: c.ust.yer.id });
      assert.deepEqual([r.durum, (r.govde as unknown as { mesaj: string }).mesaj], [400, ileti]);
      assert.equal(await teslimSayisi(), once);
      await teslimAl(await gonder(c, kalite, 2, null, { konumId: t.yer.depo.konum }), 2);
      await teslimAl(await gonder(c, kalite, 4, null, { istasyonId: c.ust.yer.id }), 4);
      await t.defter();
    });
    test(`${akis}: şartlı ve onaylanmış parça verilir`, async () => {
      const c = await kur(lotlu, 0);
      await adim(c, 'Asartli');
      await teslimAl(await gonder(c, 'sartli', 6, c.ust.is.id, { istasyonId: c.ust.yer.id }), 6);
      for (const o of ['u10+6', 'u20+6', 'u30+6']) await adim(c, o);
      assert.equal(await hal(c), '0/6/0/0 e0 d0');
      const d = await kur(lotlu, 0);
      await adim(d, 'Aonay');
      await teslimAl(await gonder(d, 'serbest', 6, d.ust.is.id, { istasyonId: d.ust.yer.id }), 6);
      for (const o of ['u10+6', 'u20+6', 'u30+6']) await adim(d, o);
      assert.equal(await hal(d), '6/0/0/0 e0 d0');
    });
    // Üst iş alt işin istasyonunda; bir üründe iki alt parça; üst iş tek operasyon; bağsız alt iş (bugünkü sınır: eksi ve serbest).
    for (const [ad, ek, dizi, beklenen] of [
      ['aynı istasyon', { ayniYer: true }, '0 u10+6 u20+6 u30+6', '0/0/6/0 e0 d0'],
      ['aynı istasyon, red', { ayniYer: true }, '0 Aret u10+6 u20+6 u30+6', '0/0/0/6 e0 d0'],
      ['üründe iki parça', { birim: '2' }, '0 G u10+3 u20+3 u30+3', '0/0/3/0 e0 d0'],
      ['üründe iki parça, taşınmadan', { birim: '2' }, '0 u10+3 u20+3 u30+3', '0/0/3/0 e6 d6'],
      ['tek operasyon', { opler: 1 }, '0 G u10+6', '0/0/6/0 e0 d0'],
      ['tek operasyon, red', { opler: 1 }, '0 Aret G u10+6', '0/0/0/6 e0 d0'],
      ['tek operasyon, taşınmadan', { opler: 1 }, '0 u10+6', '0/0/6/0 e6 d6'],
      ['tek operasyon, taşınmadan red', { opler: 1 }, '1 Aret u10+6', '1/0/0/5 e6 d6'],
      ['tek operasyon, taşınmadan, üst işin onayı', { opler: 1 }, '0 u10?6 Uonay', '0/0/6/0 e6 d6'],
      ['tek operasyon, geri alınır', { opler: 1 }, '0 u10+6 u10-6 Aonay G u10+6', '6/0/0/0 e0 d0'],
      ['bağsız alt iş', { bagsiz: true }, '0 u10+6 u20+6 u30+6', '6/0/0/0 e6 d6'],
    ] as const) test(`${akis}, ${ad}: ${dizi}`, async () => {
      const [saglam, ...adimlar] = dizi.split(' '), c = await kur(lotlu, Number(saglam), ek), iz: string[] = [];
      for (const o of adimlar) { await adim(c, o); iz.push(`${o}: ${await hal(c)}`); }
      assert.equal(await hal(c), beklenen, iz.join(' | '));
      await t.defter();
    });
  }
  for (const [hedef, okutulan] of [['red', '0/0/0/6 e0 d6'], ['karar_bekliyor', '0/0/6/0 e0 d6']] as const) test(`verildikten sonra ${hedef} olan lot, okutulursa sağlamın yanında da sayılır`, async () => {
    for (const okut of [true, false]) {
      const c = await kur(true, 0);
      await adim(c, 'Aonay');
      await t.ver(c, 6);
      const [lot] = await t.ustLotlari(c), kisi = (await t.kisi('yonetici')).id;
      await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: lot!.parti, hedef, aciklama: 'ORN karar' }));
      await adim(c, 's+6');
      if (okut) await t.kartlaSay(c.ust, lot!.kart, 6); else await adim(c, 'u10+6');
      assert.equal(await hal(c), okut ? okutulan : '6/0/0/0 e0 d6');
      await t.defter();
    }
  });
  test('istasyon sepetinden kararsız ya da reddedilmiş parça çekilmez', async () => {
    const c = await kur(true, 0), once = await teslimSayisi();
    for (const kaliteDurumu of ['karar_bekliyor', 'red']) {
      const r = await t.istek('yonetici', 'POST', '/stok/teslim-kutusu/sepet/cek', { istasyonId: c.ust.yer.id, kaynakIstasyonId: c.alt.is.ist.id, malzemeId: c.alt.urun, partiId: c.alt.parti, statuId: null,
        miktar: '1', kaliteDurumu, uretimEmriId: c.ust.is.id, kaynakKimligi: randomUUID() });
      assert.equal(r.durum, 400);
      assert.match(JSON.stringify(r.govde), /"alan":"kaliteDurumu"/);
    }
    assert.equal(await teslimSayisi(), once);
  });
  test('uyarı alt parçanın kararını söyler; malzemesi gelmeden sayıldı demez', async () => {
    await t.ayarla('uretim-emirleri.uyari-istasyonda-red', true);
    const c = await kur(true, 0);
    await adim(c, 'G');
    const uyari = await t.say(c.ust, 2) ?? '';
    assert.match(uyari, /Alt parçanın 2 adedi kalite kararını bekliyor; ürün de bekler\./);
    assert.doesNotMatch(uyari, /Malzemesi gelmeden sayıldı|önceki adımın kararını/);
    const d = await kur(true, 1);
    await adim(d, 'Aret');
    assert.match(await t.say(d.ust, 6) ?? '', /Alt parçanın 5 adedi reddedilmiş; ürün kırmızı girdi\./);
    await t.ayarla('uretim-emirleri.uyari-istasyonda-red', null);
  });
});
