// 5635, 5684: önceki partinin elle kırmızısı ya da kabul edilmiş reddi, sonraki partinin reddi yerine geçmez. Adetler [serbest, bekleyen, red].
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('5635, 5684 elle kırmızı ve sonraki parti (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { ac, denge, elleVer, kos } = urunHesabiOrtami('urun_hesabi_elle_parti');
  // Düzgün sıralı, ham maddesi depodan gelen iş ürün hesabının dışındadır; ret orada stoktaki kırmızıdan düşer.
  test('5635: onaylanmış partinin elle kırmızısı, sonraki partinin reddi yerine geçmez', async () => {
    for (const lotlu of [false, true]) for (const [olaylar, urun] of [
      ['10+1 20?1 30+1 R1 20onay 10+2 20?2 30+2 K2 20ret', [0, 0, 3]],
      ['10?1 20+1 30+1 R1 10onay 10+2 20?2 30+2 K2 20ret', [0, 0, 3]],
      ['10+2 20?2 30+2 R2 20onay 10+2 20?2 30+2 K1 20ret', [0, 0, 4]],
      ['10+3 20?3 30+3 R1 20onay 10+2 20?2 30+2 K2 20ret 10+1 20+1 30+1', [3, 0, 3]],
      ['10+2 20?2 30+2 R1 20ret 10+2 20?2 30+2 K2 20ret', [0, 0, 4]],
      ['10+2 20?2 30+2 R2 20onay A1 10+2 20?2 30+2 K2 20ret', [1, 0, 3]],
      ['10+2 20?2 30+2 R2 20onay 10+2 20?2 30+2 K2 20onay', [2, 0, 2]],
      ['10+3 20?3 30+3 R1 20onay A1 10+3 20?3 30+3 R3 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 R2 20onay A1 10+3 20?3 30+3 R1 20ret', [2, 0, 4]],
    ] as const) for (const elle of [false, true]) {
      const e = await ac(lotlu ? { lotlu } : {});
      if (elle) await elleVer(e, 35);
      assert.deepEqual(await kos(e, olaylar), urun, `${olaylar}${lotlu ? ', lot akışı' : ''}${elle ? ', elle verilen' : ''}`);
    }
    await denge();
  });
  test('5684: reddedilip kabul edilmiş ürün, sonraki partinin elle kırmızısını eski reddin yerine saydırmaz', async () => {
    for (const lotlu of [false, true]) for (const [olaylar, urun] of [
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 R1 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 R3 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 20ret A1 10+3 20?3 30+3 R1 20ret', [1, 0, 5]],
      ['10+3 20?3 30+3 R1 20ret A2 10+3 20?3 30+3 R2 20ret', [2, 0, 4]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 R1 20onay', [5, 0, 1]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 K1 20ret', [3, 0, 3]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 R1 20onay 10+3 20?3 30+3 R1 20ret', [5, 0, 4]],
      ['10+2 20?2 30+2 20ret A2 10+2 20?2 30+2 R2 20onay 10+2 20?2 30+2 R2 20ret', [2, 0, 4]],
      ['10+3 20?3 30+3 20ret A3 10+3 20?3 30+3 20ret A1 10+2 20?2 30+2 R1 20ret', [4, 0, 4]],
    ] as const) for (const elle of [false, true]) {
      const e = await ac(lotlu ? { lotlu } : {});
      if (elle) await elleVer(e, 35);
      assert.deepEqual(await kos(e, olaylar), urun, `${olaylar}${lotlu ? ', lot akışı' : ''}${elle ? ', elle verilen' : ''}`);
    }
    await denge();
  });
});
