// 5563: partiler operasyonu bitirince kırmızılık sayılmış parçadan geride kalana geçer (5737); onu tutan kayıt da birlikte geçer. 35 parçanın 9'u OP 10'da
// reddedilir, 26'sı 10 ve 16 parçalık partilere (A, B) dağıtılır; B 19, A 7 sayar. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { dagitilanIsOrtami } from './dagitilan-is-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { dilimOzeti, tutanlarTamam } from './tutan-olcum-ortak.test.ts';

describe('5563 partiler arasında yer değiştiren kırmızının kaydı (gerçek PostgreSQL)', { timeout: 380_000 }, () => {
  const t = dagitilanIsOrtami('stok_tutan_parti');
  const kur = async (): Promise<{ a: Emir; b: Emir }> => {
    const { e, p } = await t.kur([10, 16], {});
    await t.yurut(e, '10ret');
    return { a: p[0]!, b: p[1]! };
  };
  const bitir = async (op: number, ...l: Emir[]): Promise<void> => { for (const x of l) await t.bitirBekleyerek(x, op); };
  const kayit = (): Promise<string[]> => dilimOzeti(t.o(), t.yer.hm, { statu: t.statu, ret: true });

  test('sayılmış parçanın tutanı geride kalan parçaya geçer', async () => {
    const { a, b } = await kur();
    await t.say(b, 20, 19);
    await t.say(a, 20, 7);
    assert.deepEqual(await kayit(), ['10:red 6 [ilk_parca 10:ret]', '20:red 3 [ilk_parca 10:ret]']);
    await bitir(20, a, b);
    assert.deepEqual(await kayit(), ['10:red 9 [ilk_parca 10:ret]']);
    await tutanlarTamam(t.o());
  });
  test('parça ürüne geçmişse ürünü artık hiçbir kayıt tutmaz', async () => {
    const { a, b } = await kur();
    for (const op of [20, 30]) { await t.say(b, op, 19); await t.say(a, op, 7); }
    await bitir(20, a, b);
    assert.deepEqual(await kayit(), ['10:red 9 [ilk_parca 10:ret]']);
    await tutanlarTamam(t.o());
  });
  test('hurdaya çıkan parçanın yerine kırmızı olanı reddeden karar tutar', async () => {
    const { a, b } = await kur();
    await t.say(b, 20, 18);
    await t.yurut(b, '20h1');
    await t.say(a, 20, 7);
    await bitir(20, a, b);
    assert.deepEqual(await kayit(), ['10:red 9 [ilk_parca 10:ret]']);
    await tutanlarTamam(t.o());
  });
});
