// 5771: bölünen işte ilk parça reddi. Bölmeden önce reddedilen parça sonradan sayılınca ürünü kırmızı olur; kolun kendi reddi o ürünleri azaltmaz.
// u üst iş, k kol; 20?2 karar bekleyen sayım, 20ret ret. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5771 bölünen işte aynı redle kırmızı olan ürün (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = urunHesabiOrtami('stok_ayni_red_bolunmus');
  // Üst işin ve kolun ürünü [serbest, bekleyen, red].
  const kos = async (lotlu: boolean, once: string, kolda: number, sonra: string): Promise<number[][]> => {
    const e = await t.ac({ baslat: 10, ...(lotlu ? { lotlu: true } : {}) });
    await t.yurut(e, once);
    await t.bitir(e.id);
    const k: Emir = { ...e, id: await t.kolAyir(e.id, kolda) };
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surumu(k.id) }));
    await t.kolMakinesi(k.id, 30);
    await t.basla(k.id);
    await t.adimaBasla(e, 20);
    await t.adimaBasla(e, 30);
    await t.adimaBasla(k, 30);
    for (const olay of sonra.split(' ')) await t.yurut(olay.startsWith('k') ? k : e, olay.slice(1));
    return [await t.urunu(e), await t.urunu(k)];
  };
  for (const lotlu of [false, true]) test(`ret bölmeden önce, kolun reddi sonra (${lotlu ? 'lot akışı' : 'eski akış'})`, async () => {
    assert.deepEqual(await kos(lotlu, '10?3 10ret 10+5', 3, 'u30+3 k20?2 k30+1 k20+1 k30+1 u20+5 k20ret u30+2 k30+1'), [[2, 0, 3], [1, 0, 2]]);
  });
});
