// 5839: fason dönüşünün kararı bölünmüş alt ve üst işte, iki alt parçalı ve iki katlı montajda, ürünün bir bölümü çıkmışken, üst iş bitmişken ve
// aynı anda sayılırken. Yazım fason-alt-parca-ortak'tadır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Cift } from './alt-parca-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { fasonAltParcaOrtami } from './fason-alt-parca-ortak.test.ts';

describe('fason alt parçanın kararı, iş ve ürün hâlleri', { timeout: 280_000 }, () => {
  const t = fasonAltParcaOrtami('fason_alt_durum');
  const beklenen = (red: boolean, saglam: number, oteki: number): string => (red ? `${String(saglam)}/0/0/${String(oteki)}` : `${String(saglam + oteki)}/0/0/0`);
  const hepsi = (red: boolean, adet = 10): string => (red ? `k0,0,${String(adet)}` : `k${String(adet)},0,0`);

  for (const lotlu of [true, false]) {
    const akis = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    for (const red of [true, false]) {
      const ad = `${akis}, ${red ? 'ret' : 'kabul'}`;
      test(`F6 bölünmüş üst iş: kolun ürünü de (${ad})`, async () => {
        const c = await t.kur(lotlu, { opler: 3 }), ust = c.ust.is;
        await t.kos(c, 'g10 d10 u10+10');
        await t.bitir(ust.id, await t.isEmriNo(ust.id, 10));
        const kol = { ...ust, id: await t.kolAyir(ust.id, 4, 30, 2, ust.ist) };
        for (const [e, adet] of [[kol, 4], [ust, 6]] as const) {
          await t.kolMakinesi(e.id, 20, ust.ist);
          await t.adimaBasla(e, 20);
          await t.adimaSay(e, 20, adet);
          await t.bitir(e.id, await t.isEmriNo(e.id, 20));
        }
        await t.adimaBasla(ust, 30);
        await t.adim(c, 'u30+7');
        await t.sonuc(c, '0/0/7/0', 'karardan önce');
        await t.kos(c, hepsi(red));
        await t.sonuc(c, beklenen(red, 0, 7), 'karardan sonra');
        await t.adim(c, 'u30+3');
        await t.sonuc(c, beklenen(red, 0, 10));
      });
      test(`F11 üst iş bitmiş: karar hata vermez, ürüne geçer (${ad})`, async () => {
        const c = await t.kur(lotlu);
        await t.kos(c, 'g10 d10 s10');
        for (const op of [10, 20]) await t.bitir(c.ust.is.id, await t.isEmriNo(c.ust.is.id, op));
        await t.kos(c, hepsi(red));
        await t.sonuc(c, beklenen(red, 0, 10));
      });
      test(`F16 partilere dağıtılmış alt iş: yalnız kararı verilen partinin parçası (${ad})`, async () => {
        await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
        const alt = await t.altKur({ sayilmamis: true }), c: Cift = { alt, ust: await t.ustKur(alt) };
        const { altEmirIdleri } = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(alt.is.id)}/partilere-dagit`, { surum: await t.surumu(alt.is.id), partiler: [{ adet: 6 }, { adet: 4 }] }));
        const partiler = altEmirIdleri.map((id, i) => ({ c: { ...c, alt: { ...alt, is: { ...alt.is, id } } }, adet: [6, 4][i]! }));
        for (const p of partiler) {
          await t.kolMakinesi(p.c.alt.is.id, 10, alt.is.ist);
          await t.adimaBasla(p.c.alt.is, 10);
          await t.adimaSay(p.c.alt.is, 10, p.adet);
          await t.kos(p.c, `g${String(p.adet)} d${String(p.adet)}`);
        }
        await t.kos(c, 's10');
        await t.sonuc(c, '0/0/10/0', 'karardan önce');
        await t.kos(partiler[1]!.c, hepsi(red, 4));
        await t.sonuc(c, red ? '0/0/6/4' : '4/0/6/0', 'ilk karar');
        await t.kos(partiler[0]!.c, 'k6,0,0');
        await t.sonuc(c, beklenen(red, 6, 4));
      });
      test(`F18 iki katlı montaj: karar en üst ürüne ulaşır (${ad})`, async () => {
        await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
        const alt = await t.altKur(), ust = await t.ustKur(alt, { tur: 'yarimamul' }), c: Cift = { alt, ust };
        const en = await t.ustKur({ ...alt, is: ust.is, urun: ust.mamul }, { yer: ust.yer });
        await t.kos(c, 'g10 d10 s10');
        for (const op of [10, 20]) await t.adimaSay(en.is, op, 10);
        assert.equal(await t.urunu(en.mamul), '0/0/10/0');
        await t.kos(c, hepsi(red));
        assert.equal(await t.urunu(en.mamul), beklenen(red, 0, 10));
        await t.defter();
      });
      test(`F19 ürünün 2'si çıkmış: kalanı uyar, rette adediyle söylenir (${ad})`, async () => {
        const c = await t.kur(lotlu), kisi = (await t.kisi('yonetici')).id;
        await t.kos(c, 'g10 d10 s10');
        const [y] = await t.sql<{ p: number; k: number }>('SELECT parti_id::int AS p, konum_id::int AS k FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0', [c.ust.mamul]);
        await t.tx((db) => partiKaliteDurumuYap(db, kisi, { partiId: y!.p, hedef: 'serbest', aciklama: 'ORN elle', satirlar: [{ konumId: y!.k, statuId: null, kaliteDurumu: 'karar_bekliyor', miktar: '2' }] }));
        await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: c.ust.mamul, konumId: y!.k, partiId: y!.p, miktar: '2', cikisNedeni: 'diger', aciklama: 'ORN sevk' }));
        const son = await t.kos(c, hepsi(red));
        await t.sonuc(c, beklenen(red, 0, 8));
        if (red) assert.match(son?.uyari ?? '', /^Reddedilen alt parçadan \S+ işinde 2 adet yapılmıştı, bekleyenler arasında bulunamadı; bakın\.$/);
        else assert.equal(son?.uyari, undefined);
      });
      // Kararla sayım aynı anda: hangisi önce biterse bitsin sayılanın hepsi kararı alır.
      test(`F9 karar ile üst işin sayımı aynı anda (${ad})`, async () => {
        for (let tur = 0; tur < 4; tur += 1) {
          const c = await t.kur(lotlu);
          await t.kos(c, 'g10 d10 s5');
          await Promise.all([t.kos(c, hepsi(red)), t.adim(c, 'u10+5')]);
          await t.sonuc(c, beklenen(red, 0, 5), `tur ${String(tur)}, ilk 5`);
          await t.adim(c, 'u20+5');
          await t.sonuc(c, beklenen(red, 0, 10), `tur ${String(tur)}`);
        }
      });
    }
    test(`F15 iç operasyonun kararını bekleyen parça fasona gitmez (${akis})`, async () => {
      const c = await t.kur(lotlu, { ic: true });
      await assert.rejects(t.kos(c, 'g10'), /fasona gönderilebilecek adedi aşar/);
      await t.kararVer(c.alt.is, 10, 'onay');
      await t.kos(c, 'g10 d10 s10 k10,0,0');
      await t.sonuc(c, '10/0/0/0');
    });
    test(`F17 iki alt parça: öteki kararını beklerken ürün bekler (${akis})`, async () => {
      const c = await t.kur(lotlu), b = await t.altAc(12), bUrun = await t.ekle('SELECT malzeme_no::int AS id FROM uretim_emri WHERE id = $1', [b.id]);
      await t.o().sahip.sorgu("UPDATE uretim_emri SET besledigi_emir_id = $2, besledigi_dugum = '0.2' WHERE id = $1", [b.id, c.ust.is.id]);
      await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [c.ust.is.id, bUrun]);
      await t.adimaSay(b, 10, 10, true);
      await t.adimaSay(b, 20, 10);
      await t.kos(c, 'g10 d10 s10 k10,0,0');
      await t.sonuc(c, '0/0/10/0', 'öteki parçadan önce');
      await t.kararVer(b, 10, 'onay');
      await t.sonuc(c, '10/0/0/0');
    });
    test(`F8 alt iş kimseyi beslemez: karar bugünkü gibi (${akis})`, async () => {
      await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
      const alt = await t.altKur(), c = { alt } as Cift;
      const son = await t.kos(c, 'g10 d10 k6,0,4');
      assert.deepEqual([son?.bekleyenAdet, son?.uyari, await t.urunu(alt.urun)], [0, undefined, '6/0/0/4']);
      await t.defter();
    });
    test(`F10 yalnız adet ve hasar bakılan dönüş kararsız serbest girer (${akis})`, async () => {
      const c = await t.kur(lotlu, { yalnizHasar: true });
      await t.kos(c, 'g10 s4 d10 s6');
      await t.sonuc(c, '10/0/0/0');
    });
  }
});
