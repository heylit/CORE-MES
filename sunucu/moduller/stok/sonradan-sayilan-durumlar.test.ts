// 5843: üst iş alt parçayı alt iş saymadan alır, alt iş onu sonra ilk parça diye sayar; üst iş bölünmüş, dallı, iki alt parçalı, ürünü çıkmış, iki sayım
// aynı anda. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import type { Cift } from './alt-parca-ortak.test.ts';
import { kararliAltParcaOrtami } from './alt-parca-karari-ortak.test.ts';

describe('alt iş, üst işin aldığı parçayı sonradan sayar', { timeout: 280_000 }, () => {
  const t = kararliAltParcaOrtami('sonradan_sayilan_durum');
  before(() => t.yeniFreze());
  const urunu = async (c: Cift): Promise<string> => (await t.hal(c)).split(' ')[0]!;
  const altSay = (c: Cift, adet: number, bekler = true): Promise<string | null> => t.adimaSay(c.alt.is, 20, adet, bekler);
  const say6 = async (c: Cift): Promise<void> => { for (const o of ['u10+6', 'u20+6', 'u30+6']) await t.adim(c, o); };
  const hareketler = async (c: Cift): Promise<number> => (await t.sql<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1', [c.ust.is.id]))[0]!.n;
  const kur = async (lotlu: boolean, { baslamasin = false, ...g }: Parameters<typeof t.temelKur>[1] & { baslamasin?: boolean } = {}): Promise<Cift> => {
    const c = await t.temelKur(lotlu, { adet: 6, uretilen: 1, ...g });
    if (!baslamasin) await t.basla(c.ust);
    await t.adimaSay(c.alt.is, 10, 8);
    return c;
  };

  for (const lotlu of [true, false]) {
    const akis = `lot akışı ${lotlu ? 'açık' : 'kapalı'}`;
    for (const karar of ['onay', 'ret'] as const) {
      const ad = `${akis}, ${karar}`, sonuc = (saglam: number, oteki: number): string => (karar === 'ret' ? `${String(saglam)}/0/0/${String(oteki)}` : `${String(saglam + oteki)}/0/0/0`);
      test(`bölünmüş üst iş (${ad})`, async () => {
        const c = await kur(lotlu, { ayniYer: true, baslamasin: true }), ust = c.ust.is;
        await t.adimaBasla(ust, 10);
        await t.adim(c, 'u10+6');
        await t.bitir(ust.id, await t.isEmriNo(ust.id, 10));
        const kol = { ...ust, id: await t.kolAyir(ust.id, 2, 30, 2, ust.ist) };
        for (const [e, adet] of [[kol, 2], [ust, 4]] as const) {
          await t.kolMakinesi(e.id, 20, ust.ist);
          await t.adimaBasla(e, 20);
          await t.adimaSay(e, 20, adet);
          await t.bitir(e.id, await t.isEmriNo(e.id, 20));
          if (e === kol) await altSay(c, 5);
        }
        await t.adimaBasla(ust, 30);
        await t.adim(c, 'u30+6');
        assert.equal(await urunu(c), '1/0/5/0');
        await t.kararVer(c.alt.is, 20, karar);
        assert.equal(await urunu(c), sonuc(1, 5));
        await t.defter();
      });
      test(`üst iş bitmiş, ürünü rafta (${ad})`, async () => {
        const c = await kur(lotlu);
        await say6(c);
        for (const op of [10, 20, 30]) await t.bitir(c.ust.is.id, await t.isEmriNo(c.ust.is.id, op));
        await altSay(c, 5);
        assert.equal(await urunu(c), '1/0/5/0');
        await t.kararVer(c.alt.is, 20, karar);
        assert.equal(await urunu(c), sonuc(1, 5));
        await t.defter();
      });
      test(`dallı üst iş (${ad})`, async () => {
        const c = await kur(lotlu, { ayniYer: true, dalli: true });
        await say6(c);
        await altSay(c, 5);
        assert.equal(await urunu(c), '1/0/5/0');
        await t.kararVer(c.alt.is, 20, karar);
        assert.equal(await urunu(c), sonuc(1, 5));
        await t.defter();
      });
      test(`ürün başına iki alt parça: yarım ürün serbest olmaz (${ad})`, async () => {
        const c = await kur(lotlu, { adet: 3, birim: '2' });
        for (const o of ['u10+3', 'u20+3', 'u30+3']) await t.adim(c, o);
        await altSay(c, 3);
        assert.equal(await urunu(c), '1/0/2/0');
        await t.kararVer(c.alt.is, 20, karar);
        await altSay(c, 2, false);
        assert.equal(await urunu(c), sonuc(1, 2));
        await t.defter();
      });
      test(`iki alt iş aynı parçayı yapar, ötekinin sağlamı karşılar (${ad})`, async () => {
        const c = await kur(lotlu);
        await t.kardes(c.alt.is, c.ust, 3);
        await say6(c);
        await altSay(c, 5);
        assert.equal(await urunu(c), '4/0/2/0');
        await t.kararVer(c.alt.is, 20, karar);
        assert.equal(await urunu(c), sonuc(4, 2));
        await t.defter();
      });
      test(`ürünün 4'ü çıkmışken sayım durmaz, ret söyler (${ad})`, async () => {
        const c = await kur(lotlu);
        await say6(c);
        const [y] = await t.sql<{ p: number; k: number }>("SELECT parti_id::int AS p, konum_id::int AS k FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'serbest' AND miktar > 0", [c.ust.mamul]);
        await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: c.ust.mamul, konumId: y!.k, partiId: y!.p, miktar: '4', cikisNedeni: 'diger', aciklama: 'ORN sevk' }));
        await altSay(c, 5);
        assert.equal(await urunu(c), '0/0/2/0');
        const uyari = await t.kararVer(c.alt.is, 20, karar);
        assert.equal(await urunu(c), sonuc(0, 2));
        if (karar === 'onay') assert.equal(uyari, '');
        else assert.match(uyari ?? '', /Reddedilen alt parçadan \S+ işinde 3 adet yapılmıştı, bekleyenler arasında bulunamadı; bakın\.$/);
        await t.defter();
      });
    }
    test(`karar istemeyen sayım üst işe yazmaz (${akis})`, async () => {
      const c = await kur(lotlu);
      await say6(c);
      const once = await hareketler(c);
      await altSay(c, 5, false);
      assert.equal(await hareketler(c), once);
      assert.equal(await urunu(c), '6/0/0/0');
    });
    // Biri yazmış ama bitirmemişken öteki başlar: bekler, yoksa ikisi de ötekini görmeden geçerdi.
    for (const once of ['üst iş', 'alt iş'] as const) test(`iki sayım aynı anda, önce ${once} (${akis})`, async () => {
      const c = await kur(lotlu), operator = await t.kisi('operator'), ustun = { id: c.ust.is.id, op: await t.isEmriNo(c.ust.is.id, 10), adet: 6, ilkParca: 'gerekmez' as const }, altin = { id: c.alt.is.id, op: await t.isEmriNo(c.alt.is.id, 20), adet: 5, ilkParca: undefined };
      const say = (x: typeof ustun | typeof altin, yazilinca?: () => void): Promise<unknown> => kilitlenmedeYinele({ tx: (is) => t.tx(is) }, (db) => operatorTerminaliyle(db, async () => {
        await emirSayim(db, operator, x.id, sayimGovdesi.parse({ tur: 'saglam', adet: x.adet }), x.ilkParca === undefined ? { kararBekliyor: true, isEmriId: x.op } : { ilkParca: x.ilkParca, isEmriId: x.op });
        if (yazilinca === undefined) return;
        yazilinca();
        await new Promise((r) => { setTimeout(r, 400); });
      }));
      const [ilk, ikinci] = once === 'üst iş' ? [ustun, altin] : [altin, ustun];
      let yazildi = (): void => {};
      const bekle = new Promise<void>((r) => { yazildi = r; }), ilki = say(ilk, yazildi);
      await bekle;
      await Promise.all([ilki, say(ikinci)]);
      for (const o of ['u20+6', 'u30+6']) await t.adim(c, o);
      assert.equal(await urunu(c), '1/0/5/0');
      await t.kararVer(c.alt.is, 20, 'ret');
      assert.equal(await urunu(c), '1/0/0/5');
      await t.defter();
    });
  }
});
