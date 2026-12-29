// 5551: üst işin lotuna geçmiş alt parçanın geri yolu: alt işin sayısı azalır, lot reddedilir, işler bölünür, iki kişi aynı anda sayar, ayar değişir.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { parcaRevizyonuCozucusu } from './disari.ts';
import { type Cift, altParcaOrtami } from './alt-parca-ortak.test.ts';

describe('5551 alt parçanın geri yolu (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = altParcaOrtami('stok_altparcageri');
  const { basla, hal, halde, kur, say, ustLotlari, ver } = t;
  const altLotu = async (c: Cift): Promise<string> => (await t.lot(c.alt.parti)).no;
  const kod = async (malzemeId: number): Promise<string> => (await t.sql<{ k: string }>("SELECT onek || lpad(sira_no::text, 5, '0') AS k FROM malzeme_katalog_karti WHERE no = $1", [malzemeId]))[0]!.k;
  const altUrunu = (c: Cift, adet: number): Promise<string | null> => t.adimaSay(c.alt.is, 20, adet);
  let kayit = 0;

  test('iptal edilen üst işin lotunda kalan parça başka işe bağlanır ve orada sayılır', async () => {
    parcaRevizyonuCozucusu(async (_db, idler) => new Map(idler.map((id) => [id, 'orn-a'] as const)));
    try {
      const c = await kur(true);
      await ver(c);
      const lot = (await ustLotlari(c))[0]!, yeni = await t.ustAc(c.alt.urun, 6, { mamul: c.ust.mamul }), sonra: Cift = { alt: c.alt, ust: yeni };
      await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(c.ust.is.id)}/iptal`, { surum: await t.surumu(c.ust.is.id) }));
      await t.yolla(c.alt.urun, lot.parti, c.ust.yer.konum, t.yer.depo.konum, 6, null);
      await t.olur(t.istek('yonetici', 'POST', `/stok/uretim-lotlari/${String(lot.kart)}/emre-bagla`, { uretimEmriId: yeni.is.id }));
      const parti = (await ustLotlari(sonra))[0]!.parti;
      await t.yolla(c.alt.urun, parti, t.yer.depo.konum, yeni.yer.konum, 6, yeni.is.id);
      await basla(yeni);
      await say(yeni, 6);
      await halde(sonra, { islenen: 6 });
    } finally { parcaRevizyonuCozucusu(async () => new Map()); }
  });
  test('alt işe dönmüş parça üst lotun uygunsuzluğuna girmez; alt lotunki hepsini bir kez alır', async () => {
    const c = await kur(true, { ayniYer: true });
    await ver(c);
    await altUrunu(c, -2);
    await altUrunu(c, 2);
    await t.ac(`ORN-AP-${String(kayit += 1)}`, { lot: (await ustLotlari(c))[0]!.no });
    await halde(c, { alt: 2, kirmizi: 4, ayrilan: (await hal(c)).ayrilan }, 'üst lot');
    await t.ac(`ORN-AP-${String(kayit += 1)}`, { lot: await altLotu(c) });
    await halde(c, { kirmizi: 6, ayrilan: (await hal(c)).ayrilan }, 'alt lot');
  });
  for (const lotlu of [true, false]) {
    const akis = lotlu ? 'lot akışı açık' : 'lot akışı kapalı';
    const duran = (adet: number) => (lotlu ? { ust: adet } : { alt: adet });
    test(`aynı istasyonda alt iş 2 azaltınca verilmiş parçadan 2'si düşer; yeniden sayınca üst iş hepsini kullanır (${akis})`, async () => {
      const c = await kur(lotlu, { ayniYer: true });
      await ver(c);
      await altUrunu(c, -2);
      const h = await hal(c);
      assert.deepEqual([h.alt + h.ust, h.lotsuz], [4, 0]);
      await basla(c.ust);
      await say(c.ust, 4);
      await altUrunu(c, 2);
      await halde(c, { alt: 2, islenen: 4, ayrilan: 2 }, 'alt iş 2 daha saydı');
      await say(c.ust, 2);
      await halde(c, { islenen: 6 }, '6 sayıldı');
    });
    test(`üst işte sayılmış parça alt işin sayısından düşülemez, duranı düşülür (${akis})`, async () => {
      const c = await kur(lotlu, { ayniYer: true });
      await ver(c);
      await basla(c.ust);
      await say(c.ust, 4);
      await assert.rejects(altUrunu(c, -3), /altına düşürülemez/);
      await halde(c, { ...duran(2), islenen: 4, ayrilan: lotlu ? 0 : 2 }, 'ret');
      await altUrunu(c, -2);
      await halde(c, { islenen: 4, ayrilan: 2 }, '2 azaltıldı');
    });
    test(`alt lota yazılan uygunsuzluk üst işteki parçayı da ayırır, kalan sayılır (${akis})`, async () => {
      const c = await kur(lotlu);
      await ver(c);
      await t.ac(`ORN-AP-${String(kayit += 1)}`, { lot: await altLotu(c), parcaNo: await kod(c.alt.urun), miktar: 2 });
      await halde(c, { ...duran(4), kirmizi: 2, ayrilan: (await hal(c)).ayrilan }, '2 red');
      await basla(c.ust);
      await say(c.ust, 4);
      await halde(c, { islenen: 4, kirmizi: 2, ayrilan: (await hal(c)).ayrilan }, '4 sayıldı');
    });
    test(`adsız verilip sayılmış parçaya da alt lotun uygunsuzluğu ulaşır (${akis})`, async () => {
      const c = await kur(lotlu);
      if (lotlu) await t.akisaAl(c.ust);
      await ver(c, 6, { adsiz: true });
      await basla(c.ust);
      await say(c.ust, 4);
      await t.ac(`ORN-AP-${String(kayit += 1)}`, { lot: await altLotu(c) });
      await halde(c, { kirmizi: 6, ayrilan: (await hal(c)).ayrilan });
    });
    test(`alt iş azaltırken üst iş sayar: biri sınırda durur, kilitlenme olmaz (${akis})`, async () => {
      for (const once of ['alt', 'ust', 'alt', 'ust']) {
        const c = await kur(lotlu);
        await ver(c);
        await basla(c.ust);
        const isler = { alt: () => altUrunu(c, -2), ust: () => say(c.ust, 6) };
        const s = await Promise.allSettled(once === 'alt' ? [isler.alt(), isler.ust()] : [isler.ust(), isler.alt()]);
        for (const x of s) if (x.status === 'rejected') assert.ok(x.reason instanceof UygulamaHatasi && /altına düşürülemez/.test(x.reason.message), String(x.reason));
        await t.defter();
        const h = await hal(c), azaldi = s[once === 'alt' ? 0 : 1]!.status === 'fulfilled';
        assert.deepEqual([h.alt + h.ust + h.islenen, h.lotsuz], azaldi ? [4, 0] : [6, 0], JSON.stringify([once, h, s]));
      }
    });
    test(`aynı istasyonda alt iş 2 azaltırken üst iş 4 sayar: ikisi de yazılır, parça ne kaybolur ne çoğalır (${akis})`, async () => {
      for (const once of ['alt', 'ust', 'alt', 'ust']) {
        const c = await kur(lotlu, { ayniYer: true });
        await ver(c);
        await basla(c.ust);
        const isler = { alt: () => altUrunu(c, -2), ust: () => say(c.ust, 4) };
        await Promise.all(once === 'alt' ? [isler.alt(), isler.ust()] : [isler.ust(), isler.alt()]);
        await halde(c, { islenen: 4, ayrilan: 2 }, once);
      }
    });
    test(`iki kişi son 6 parçayı aynı anda sayar: fazlası eksik yazılır, parça iki kez düşmez (${akis})`, async () => {
      const c = await kur(lotlu, { adet: 12, uretilen: 6 });
      await ver(c);
      await basla(c.ust);
      await Promise.all([say(c.ust, 3), say(c.ust, 3)]);
      await halde(c, { islenen: 6 });
    });
    test(`başka istasyona verilmiş parça alt işin sayısından düşülemez; geri gelince düşülür (${akis})`, async () => {
      const c = await kur(lotlu);
      await ver(c);
      await assert.rejects(altUrunu(c, -2), /altına düşürülemez/);
      const parti = lotlu ? (await ustLotlari(c))[0]!.parti : c.alt.parti;
      await t.yolla(c.alt.urun, parti, c.ust.yer.konum, t.yer.depo.konum, 6, null);
      await t.yolla(c.alt.urun, parti, t.yer.depo.konum, c.alt.konum, 6, null);
      await altUrunu(c, -2);
      const h = await hal(c);
      assert.deepEqual([h.alt + h.ust, h.lotsuz], [4, 0]);
    });
    // Akış açıkken bölünen iş ana işin lotunu görmez (5500); orada parça kola kendi adına verilir.
    test(`bölünmüş üst işte her kol kendi payını kullanır (${akis})`, async () => {
      const c = await kur(lotlu);
      if (!lotlu) await ver(c);
      await t.yeniFreze();
      const id = await t.kolAyir(c.ust.is.id, 2, 20, 1, c.ust.yer), kol = { ...c.ust.is, id };
      if (lotlu) {
        await ver(c, 2, { is: id });
        await ver(c, 4);
      }
      await t.adimaBasla(kol, 10);
      await t.adimaSay(kol, 10, 2);
      await t.adimaBasla(c.ust.is, 10);
      await say(c.ust, 4);
      await halde(c, { islenen: 6 });
    });
    test(`ayar iş sürerken değişince parça kaybolmaz (${lotlu ? 'kapalıyken verilir, açılınca sayılır' : 'açıkken verilir, kapanınca sayılır'})`, async () => {
      const c = await kur(!lotlu);
      await ver(c);
      await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
      await basla(c.ust);
      await say(c.ust, 4);
      await t.ayarla('stok.uretim-lotu-akisi', lotlu ? null : true);
      await say(c.ust, 2);
      await halde(c, { islenen: 6 });
    });
    test(`alt işin partisinde biten parça da üst işin sayımında düşer (${akis})`, async () => {
      const c = await kur(lotlu, { partiler: [2, 4] });
      await ver(c, 2);
      await ver(c, 4, { alt: c.partileri![1]! });
      await basla(c.ust);
      // Akış açıkken her veriş ayrı karttır; terminal kartı okutur.
      if (lotlu) for (const l of await ustLotlari(c)) await t.kartlaSay(c.ust, l.kart, l.no === (await ustLotlari(c))[0]!.no ? 2 : 4);
      else await say(c.ust, 6);
      await halde(c, { islenen: 6 });
    });
  }
});
