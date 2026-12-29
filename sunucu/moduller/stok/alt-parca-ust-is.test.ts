// 5551: alt parça emrinin (bağlı) parçası üst işin sayımında düşer. Bütün diziler "Üretim lotu akışı" açık ve kapalıyken koşar; sonuç aynıdır, yalnız parçanın
// hangi işin partisinde durduğu değişir. Lotsuz satır hiçbir dizide kalmaz.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { altParcaOrtami } from './alt-parca-ortak.test.ts';

describe('5551 alt parça üst işin sayımında (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = altParcaOrtami('stok_altparca');
  const { basla, elleVer, hal, halde, kur, say, ustLotlari, ver, yolla } = t;

  for (const lotlu of [true, false]) {
    const akis = lotlu ? 'lot akışı açık' : 'lot akışı kapalı';
    // Verilmiş ama sayılmamış parça: akış açıkken üst işin lotunda, kapalıyken alt işin partisinde.
    const duran = (adet: number) => (lotlu ? { ust: adet } : { alt: adet });
    // Hazırlığı yapılmamış, malzemesi verilmemiş iş lot akışında değildir: parça alt işin partisinde işlenir.
    for (const [yol, adsiz, hazirlik] of [['iş adına verilmiş', false, false], ['adsız verilmiş, hazırlığı yapılmış iş', true, true], ['adsız verilmiş, hazırlığı yapılmamış iş', true, false]] as const) {
      const lotta = lotlu && (hazirlik || !adsiz);
      test(`parça üç operasyonda yürür, ürün olur; azaltınca döner, 0'dan yeniden sayılır (${yol}, ${akis})`, async () => {
        const c = await kur(lotlu), kalan = (adet: number) => (lotta ? { ust: adet } : { alt: adet });
        if (hazirlik && lotlu) await t.akisaAl(c.ust);
        await halde(c, { alt: 6, ayrilan: 6 }, 'başta');
        await ver(c, 6, { adsiz });
        await basla(c.ust);
        await say(c.ust, 4);
        await halde(c, { ...(adsiz ? { alt: 2, ayrilan: 2 } : kalan(2)), islenen: 4, ...(lotlu || adsiz ? {} : { ayrilan: 2 }) }, '4 sayıldı');
        await say(c.ust, 2);
        await halde(c, { islenen: 6 }, '6 sayıldı');
        await say(c.ust, -2);
        await halde(c, { ...kalan(2), islenen: 4, ayrilan: 2 }, '2 azaltıldı');
        await say(c.ust, -4);
        await halde(c, { ...kalan(6), ayrilan: 6 }, '0');
        await say(c.ust, 6);
        await say(c.ust, 6, 20);
        await say(c.ust, 6, 30);
        await halde(c, { urun: 6 }, 'bitti');
        assert.equal((await ustLotlari(c)).length, lotta ? 1 : 0);
      });
    }
    test(`alt işin istasyonundan doğrudan ya da sepetle verilen parça da düşer (${akis})`, async () => {
      for (const yol of ['doğrudan', 'sepet']) {
        const c = await kur(lotlu), { urun: malzemeId, parti: partiId, konum } = c.alt;
        if (yol === 'doğrudan') await yolla(malzemeId, partiId, konum, c.ust.yer.konum, 6, c.ust.is.id);
        else {
          const sepet = await t.olur(t.istek<{ satirlar: { id: number; partiId: number }[] }>('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId, partiId, miktar: '6', kaynakKonumId: konum }));
          const { teslimler } = await t.olur(t.istek<{ teslimler: { teslimNo: string }[] }>('yonetici', 'POST', '/stok/sepet/gonder', {
            satirlar: [{ satirId: sepet.satirlar.find((s) => s.partiId === partiId)!.id, hedef: { istasyonId: c.ust.yer.id } }], kaynakKimligi: randomUUID() }));
          assert.equal(teslimler.length, 1);
          const x = (await t.sql<{ id: number; surum: number }>('SELECT max(id)::int AS id, 1 AS surum FROM stok_teslim', []))[0]!;
          await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(x.id)}/teslim-al`, { surum: x.surum, alinan: '6' }));
        }
        await basla(c.ust);
        await say(c.ust, 5);
        // Sepette iş yazılmaz: parça adsız gider.
        await halde(c, { ...(yol === 'sepet' ? { alt: 1 } : duran(1)), islenen: 5, ayrilan: lotlu && yol === 'doğrudan' ? 0 : 1 }, yol);
      }
    });
    test(`Teslim al listesi ve hazırlık sorusu sayımla aynı adedi söyler (${akis})`, async () => {
      for (const adsiz of [false, true]) {
        const c = await kur(lotlu);
        if (lotlu) await t.akisaAl(c.ust);
        const istasyonda = async (): Promise<[string, boolean]> => {
          const { isler } = await t.olur(t.istek<{ isler: { uretimEmriId: number; opNo: number; malzemeler: { istasyonda: string }[] }[] }>('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${String(c.ust.yer.id)}`));
          const { hazir } = await t.olur(t.istek<{ hazir: boolean }>('yonetici', 'POST', '/stok/uretim-hazirligi', { uretimEmriId: c.ust.is.id, istasyonId: c.ust.yer.id }));
          return [isler.find((x) => x.uretimEmriId === c.ust.is.id && x.opNo === 10)!.malzemeler[0]!.istasyonda, hazir];
        };
        assert.deepEqual(await istasyonda(), ['0', false]);
        await ver(c, 4, { adsiz });
        assert.deepEqual(await istasyonda(), ['4', true]);
        await basla(c.ust);
        const uyari = await say(c.ust, 3);
        if (lotlu && adsiz) assert.match(uyari ?? '', /^Alt parça için malzeme kartı UL-\d+ açıldı; Etiket Merkezi'nden basın\.$/);
        else assert.equal(uyari, null);
        assert.deepEqual(await istasyonda(), ['1', true]);
      }
    });
    test(`elle 4 verilip 6 sayılınca yalnız 6 düşer (${akis})`, async () => {
      const c = await kur(lotlu);
      await ver(c);
      await basla(c.ust);
      await elleVer(c, lotlu ? (await ustLotlari(c))[0]!.parti : c.alt.parti, 4);
      await say(c.ust, 6);
      await say(c.ust, 6, 20);
      await say(c.ust, 6, 30);
      await halde(c, { urun: 6 });
    });
    test(`iki kaynak birlikte: 4'ü iş adına, 2'si adsız verilen parça 6 sayılınca biter (${akis})`, async () => {
      const c = await kur(lotlu);
      await yolla(c.alt.urun, c.alt.parti, c.alt.konum, t.yer.depo.konum, 6, null);
      const depoda = { ...c.alt, konum: t.yer.depo.konum };
      await ver(c, 4, { alt: depoda });
      await ver(c, 2, { alt: depoda, adsiz: true });
      await basla(c.ust);
      await say(c.ust, 5);
      const { alt, islenen, lotsuz } = await hal(c);
      assert.deepEqual({ alt, islenen, lotsuz }, { alt: 1, islenen: 5, lotsuz: 0 });
      await say(c.ust, 1);
      await halde(c, { islenen: 6 }, '6 sayıldı');
    });
    test(`bağsız alt işin adsız verilen parçası alınmaz, bugünkü eksik uyarısı çıkar (${akis})`, async () => {
      const c = await kur(lotlu, { bagsiz: true });
      await ver(c, 6, { adsiz: true });
      await basla(c.ust);
      assert.match((await say(c.ust, 4)) ?? '', /eksik/);
      await halde(c, { alt: 6, islenen: 4, lotsuz: 8 });
    });
    test(`aynı istasyonda, aynı malzemeden başka üst işin alt parçasına dokunulmaz (${akis})`, async () => {
      const c = await kur(lotlu), baska = await t.ustAc(c.alt.urun, 6, { yer: c.ust.yer }), ikinciAlt = await t.kardes(c.alt.is, baska, 6);
      await yolla(ikinciAlt.urun, ikinciAlt.parti, ikinciAlt.konum, c.ust.yer.konum, 6, null);
      await ver(c, 6, { adsiz: true });
      await basla(c.ust);
      await say(c.ust, 6);
      await halde(c, { alt: 6, islenen: 6 });
      assert.equal((await t.sql<{ m: number }>('SELECT sum(miktar)::float AS m FROM stok_bakiye WHERE parti_id = $1 AND statu_id IS NULL', [ikinciAlt.parti]))[0]!.m, 6);
    });
    test(`parça gelmeden sayılan 4, parça gelince kapanır (${akis})`, async () => {
      const c = await kur(lotlu);
      await basla(c.ust);
      await say(c.ust, 4);
      await ver(c);
      await say(c.ust, 2);
      await halde(c, { islenen: 6 });
    });
    test(`hurda parçayı düşer, geri alınınca döner (${akis})`, async () => {
      const c = await kur(lotlu);
      await ver(c);
      await basla(c.ust);
      await say(c.ust, 4);
      await t.hurdaSay(c.ust.is, 10, 2);
      await halde(c, { islenen: 4 }, '2 hurda');
      await t.hurdaSay(c.ust.is, 10, -2);
      await halde(c, { ...duran(2), islenen: 4, ayrilan: 2 }, 'hurda geri alındı');
    });
    test(`birim başına 1,5 alt parça: 4 üründe 6 düşer, artık kalmaz (${akis})`, async () => {
      const c = await kur(lotlu, { adet: 4, uretilen: 6, birim: '1.5' });
      await ver(c);
      await basla(c.ust);
      for (const n of [1, 1, 1, 1]) await say(c.ust, n);
      await say(c.ust, 4, 20);
      await say(c.ust, 4, 30);
      await halde(c, { urun: 4 });
    });
    test(`tek operasyonlu üst işte parça doğrudan ürün olur (${akis})`, async () => {
      const c = await kur(lotlu, { opler: 1 });
      await ver(c, 6, { adsiz: true });
      await t.adimaBasla(c.ust.is, 10);
      await say(c.ust, 5);
      await halde(c, { alt: 1, urun: 5, ayrilan: 1 }, '5 sayıldı');
      await say(c.ust, 1);
      await halde(c, { urun: 6 }, '6 sayıldı');
    });
  }
});
