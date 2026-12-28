import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { FasonMalzemeKalemi } from '#paylasilan/sozlesme/stok.ts';
import { ilkAdimOrtami, type Karar } from './fason-ilk-adim-ortak.test.ts';

// 5464 kural 7: Üretim girişi tablosundan yazılan dönüş mal kabulle aynı soruyu sorar; cevap kontrolde ve kayıtta aynı gövdede gider.
describe('ilk operasyonu fason iş: Üretim girişi tablosu', () => {
  const t = ilkAdimOrtami('stok_fason_ilk_tablo');
  type Is = Awaited<ReturnType<typeof t.isKur>>;
  type Hucre = { eski: number | null; yeni: number };
  type Ret = { kod?: string; mesaj?: string; alan?: string; uyarilar?: string[]; stok?: { malzemeId: number; fark: string }[]; ayrinti?: { secim?: { tur: string; isEmriId: number; kalem: FasonMalzemeKalemi } } };
  const yolla = (uc: 'kontrol' | 'kaydet', x: Is, op: Record<string, unknown>, ek: object = {}, kim: Parameters<typeof t.istek>[0] = 'yonetici') => t.istek<Ret>(kim, 'POST', `/stok/uretim-girisi-tablosu/${uc}`, {
    operasyonlar: [{ isEmriId: x.isEmriId, ...op }], operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, ...(uc === 'kaydet' ? { onaylanan: [] } : {}), ...ek,
  });
  const h = (eski: number | null, yeni: number): Hucre => ({ eski, yeni });
  const sor = async (x: Is, op: Record<string, unknown>, ek: object = {}): Promise<FasonMalzemeKalemi['malzemeler']> => {
    const c = await yolla('kontrol', x, op, ek);
    assert.deepEqual([c.durum, c.govde.alan, c.govde.ayrinti?.secim?.tur, c.govde.ayrinti?.secim?.isEmriId], [400, 'malzemeler', 'malzeme', x.isEmriId], JSON.stringify(c.govde));
    return c.govde.ayrinti!.secim!.kalem.malzemeler;
  };
  const yaz = async (x: Is, op: Record<string, unknown>, karar: Karar | null, ek: object = {}): Promise<Ret> => {
    const dolu = karar === null ? op : { ...op, malzemeler: t.cevapla(await sor(x, op, ek), karar) };
    const k = await yolla('kontrol', x, dolu, ek);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    const c = await yolla('kaydet', x, dolu, ek);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return { ...c.govde, stok: k.govde.stok ?? [] };
  };

  test('giden ve dönen aynı kayıtta: malzeme gidişle firmaya geçer, dönüşle düşer; sorulmaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await yaz(x, { giden: h(null, 9), saglam: h(null, 9) }, null);
    assert.deepEqual(await t.stokOzeti(x), [['KABUL', 10, 'serbest', 45]]);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('malzemesi firmaya geçmemiş gidişin dönüşü: malzeme sorulur, cevapsız kayıt yazılmaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    const op = { saglam: h(0, 9) };
    const c = await yolla('kaydet', x, op);
    assert.deepEqual([c.durum, c.govde.ayrinti?.secim?.tur], [400, 'malzeme'], JSON.stringify(c.govde));
    assert.equal(await t.toplam(x.k.ham), 45);
    await yaz(x, op, 'dussun');
    assert.deepEqual(await t.stokOzeti(x), [['KABUL', 10, 'serbest', 45]]);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
    assert.equal(await t.urunAdedi(x), 9);
  });
  test('kısmi dönüş 3 ve 9: ikinci kayıtta yalnız kalanı sorulur; "zaten düşüldü" diyene uyarı çıkmaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.gidis(x, 9);
    await yaz(x, { saglam: h(0, 3) }, 'dussun');
    const op = { saglam: h(3, 9) };
    assert.deepEqual((await sor(x, op)).map((m) => m.gereken), ['30']);
    assert.doesNotMatch(((await yaz(x, op, 'dusuldu')).uyarilar ?? []).join(' '), /düşülmedi/);
    assert.equal(await t.dusulmemis(x), 30);
  });
  test('elle verilen yetiyorsa sorulmaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.verildi(x.k, '45');
    await yaz(x, { giden: h(null, 9), saglam: h(null, 9) }, null);
    await t.bitirKalani(x, 9);
    await t.denkMi(x.k);
  });
  test('firması seçilmeden gidip dönen', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '45' });
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, fason_firmasiz = true WHERE id = $1', [x.isEmriId]);
    await yaz(x, { giden: h(null, 9), saglam: h(null, 9), firmasiz: true }, null);
    assert.deepEqual(await t.stokOzeti(x), [['KABUL', 10, 'serbest', 45]]);
  });
  test('malzemesi yazılmamış işte sorulmaz', async () => {
    const x = await t.isKur({ fasonOp: 10, stok: '0', adimlar: [{ op: 10 }, { op: 20 }] });
    await yaz(x, { giden: h(null, 9), saglam: h(null, 9) }, null);
    await t.say(x.k.id, 9, 0, 20);
    assert.equal(await t.urunAdedi(x), 9);
  });
});
