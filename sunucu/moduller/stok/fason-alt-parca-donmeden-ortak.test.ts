// 5842: fasondaki alt parça dönmeden sayılırsa üst işin ürünü, dönüşte verilecek kararı bekler. Yazım fason-alt-parca-ortak'tadır; s: üst işin iki
// operasyonu da sayar. Ürün: serbest/şartlı/bekler/red. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Cift } from './alt-parca-ortak.test.ts';
import { fasonAltParcaOrtami } from './fason-alt-parca-ortak.test.ts';

const DIZILER: readonly (readonly [string, string])[] = [
  ['g10 s10', '0/0/10/0'], ['s10', '0/0/10/0'], ['g10 s10 d10', '0/0/10/0'],
  ['g10 s10 d10 k0,0,10', '0/0/0/10'], ['s10 g10 d10 k0,0,10', '0/0/0/10'], ['g10 s10 d10 k10,0,0', '10/0/0/0'], ['g10 s10 d10 k6,1,3', '6/1/0/3'],
  ['g10 d6 s10 d4 k0,0,10', '0/0/0/10'], ['g10 d6 s10 k0,0,6 d4 k0,0,4', '0/0/0/10'], ['g10 d6 s10 k0,0,6 d4', '0/0/4/6'], ['g10 d6 s6 k0,0,6 d4 s4 k4,0,0', '4/0/0/6'],
  ['g10 s10 d4 k4,0,0', '4/0/6/0'], ['g10 s10 d5 k5,0,0 d5 k0,0,5', '5/0/0/5'], ['g10 s4 d10 k0,0,10 s6', '0/0/0/10'], ['g10 s5 d10 k5,0,5 s5', '5/0/0/5'],
  ['g10 u10+10 d10 k0,0,10 u20+10', '0/0/0/10'], ['g10 u10+10 u10-4 d10 k0,0,10 u10+4 u20+10', '0/0/0/10'],
  ['g10 u10?10 u20+10 d10 k10,0,0', '0/0/10/0'], ['g10 u10?10 u20+10 d10 k10,0,0 Uonay', '10/0/0/0'],
  // Kararı verilmiş parça varken bekleyecek bir şey yoktur.
  ['g10 d10 k10,0,0 s10', '10/0/0/0'],
];
export const donmedenSayilanDenemeleri = (lotlu: boolean): void => { describe(`fasondan dönmeden sayılan alt parça, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = fasonAltParcaOrtami(`fason_donmeden_${lotlu ? 'l' : 'k'}`);
  for (const [dizi, beklenen] of DIZILER) test(dizi, async () => {
    const c = await t.kur(lotlu), son = await t.kos(c, dizi);
    await t.sonuc(c, beklenen);
    assert.equal(son?.uyari, undefined);
  });
  test('dönüşünde yalnız adet ve hasara bakılan parça beklemez', async () => {
    const c = await t.kur(lotlu, { yalnizHasar: true });
    await t.kos(c, 'g10 s10');
    await t.sonuc(c, '10/0/0/0', 'dönmeden');
    await t.kos(c, 'd10');
    await t.sonuc(c, '10/0/0/0');
  });
  const SONU = { iptal: "durum = 'iptal', iptal = now(), bitis = NULL, saglam_adet = NULL", bitti: "durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 0" };
  for (const durum of ['iptal', 'bitti'] as const) test(`alt iş ${durum}: dönecek parça yoktur, beklemez`, async () => {
    const c = await t.kur(lotlu);
    await t.o().sahip.sorgu(`UPDATE uretim_emri SET ${SONU[durum]} WHERE id = $1`, [c.alt.is.id]);
    await t.kos(c, 's10');
    await t.sonuc(c, '10/0/0/0');
  });
  test('partilere dağıtılmış alt iş: bir partisi kabul edilmiş, öteki fasonda', async () => {
    await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
    const alt = await t.altKur({ sayilmamis: true }), c: Cift = { alt, ust: await t.ustKur(alt) };
    const { altEmirIdleri } = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(alt.is.id)}/partilere-dagit`, { surum: await t.surumu(alt.is.id), partiler: [{ adet: 6 }, { adet: 4 }] }));
    const [a, b] = altEmirIdleri.map((id): Cift => ({ ...c, alt: { ...alt, is: { ...alt.is, id } } }));
    for (const [p, adet] of [[a!, 6], [b!, 4]] as const) {
      await t.kolMakinesi(p.alt.is.id, 10, alt.is.ist);
      await t.adimaBasla(p.alt.is, 10);
      await t.adimaSay(p.alt.is, 10, adet);
      await t.kos(p, `g${String(adet)}`);
    }
    await t.kos(a!, 'd6 k6,0,0');
    await t.kos(c, 's10');
    await t.sonuc(c, '6/0/4/0', 'öteki parti dönmeden');
    await t.kos(b!, 'd4 k0,0,4');
    await t.sonuc(c, '6/0/0/4');
  });
  // Aynı parçayı yapan ikinci alt iş içeride bitirmiştir; sağlamı önce sayılır, yetmeyen fasondakidir.
  test('iki alt iş: ötekinin sağlamı beklemez, yalnız fasondan gelecek olan bekler', async () => {
    const c = await t.kur(lotlu);
    await t.kardes(c.alt.is, c.ust, 4);
    await t.kos(c, 'g10 s10');
    await t.sonuc(c, '4/0/6/0');
  });
  test('bölünmüş üst iş: kolun ürünü de bekler ve kararı alır', async () => {
    const c = await t.kur(lotlu, { opler: 3 }), ust = c.ust.is;
    await t.kos(c, 'g10 u10+10');
    await t.bitir(ust.id, await t.isEmriNo(ust.id, 10));
    const kol = { ...ust, id: await t.kolAyir(ust.id, 4, 30, 2, ust.ist) };
    for (const [e, adet] of [[kol, 4], [ust, 6]] as const) {
      await t.kolMakinesi(e.id, 20, ust.ist);
      await t.adimaBasla(e, 20);
      await t.adimaSay(e, 20, adet);
      await t.bitir(e.id, await t.isEmriNo(e.id, 20));
    }
    await t.adimaBasla(ust, 30);
    await t.adim(c, 'u30+10');
    await t.sonuc(c, '0/0/10/0', 'dönmeden');
    await t.kos(c, 'd10 k0,0,10');
    await t.sonuc(c, '0/0/0/10');
  });
  test('uyarı ayarı açıkken sayan kişiye söylenir', async () => {
    const c = await t.kur(lotlu);
    await t.kos(c, 'g10');
    await t.ayarla('uretim-emirleri.uyari-istasyonda-red', true);
    assert.match(await t.adimaSay(c.ust.is, 10, 10) ?? '', /Alt parçanın 10 adedi kalite kararını bekliyor; ürün de bekler\./);
    await t.ayarla('uretim-emirleri.uyari-istasyonda-red', null);
  });
  test('iki katlı montaj: karar en üst ürüne ulaşır', async () => {
    await t.ayarla('stok.uretim-lotu-akisi', lotlu ? true : null);
    const alt = await t.altKur(), ust = await t.ustKur(alt, { tur: 'yarimamul' }), c: Cift = { alt, ust };
    const en = await t.ustKur({ ...alt, is: ust.is, urun: ust.mamul }, { yer: ust.yer });
    await t.kos(c, 'g10 s10');
    for (const op of [10, 20]) await t.adimaSay(en.is, op, 10);
    assert.equal(await t.urunu(en.mamul), '0/0/10/0');
    await t.kos(c, 'd10 k0,0,10');
    assert.equal(await t.urunu(en.mamul), '0/0/0/10');
    await t.defter();
  });
  test('sayım ile dönüş aynı anda: sayılanın hepsi kararı alır', async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      const c = await t.kur(lotlu);
      await t.kos(c, 'g10 u10+5');
      await Promise.all([t.kos(c, 'd10'), t.adim(c, 'u10+5')]);
      await t.kos(c, 'u20+10 k0,0,10');
      await t.sonuc(c, '0/0/0/10', `tur ${String(tur)}`);
    }
  });
}); };
