// 5771: son operasyonu önden sayılmış işte ürün reddi kendi parçasından önce öğrenir; kırmızı parça sonra gelince bir ürün daha kırmızı olmaz.
// 20?3 karar bekleyen sayım, 20ret ret, E30r1 OP 30'da hatalı ayrılıp reddedilen 1. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5771 dört operasyonda aynı redle kırmızı olan ürün (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = urunHesabiOrtami('stok_ayni_red_dort');
  // Ürün [serbest, bekleyen, red].
  for (const [olaylar, urun] of [
    ['10?2 20+5 40+1 40+2 40+2 10ret 30+5', [3, 0, 2]],
    ['10?1 20+5 E20r1 40+2 30+1 10+1 20?1 E20r1 20ret 40+4 10+4 30+5', [4, 1, 1]],
    ['10?3 10ret E30r3 20?3 40+2 E10r1 40+3 20+1 20onay 30+5', [2, 0, 3]],
    ['10+3 E30r1 20?3 20+4 20+1 40+5 20ret 40+1 40+2 10+5 30+8', [5, 0, 3]],
    ['20?2 40+1 10+5 20+3 10+2 40+5 E20r1 40+1 20ret 30+7', [4, 0, 3]],
  ] as const) for (const lotlu of [false, true]) test(`${olaylar} (${lotlu ? 'lot akışı' : 'eski akış'})`, async () => {
    const e = await t.ac({ ...(lotlu ? { lotlu: true } : {}), adimlar: 4 });
    for (const olay of olaylar.split(' ')) await t.elleYurut(e, olay);
    assert.deepEqual(await t.urunu(e), urun);
  });
});
