// 5836: kararını bekleyen ya da şartlı ham maddeyi ortak alan iki iş, satırlarını ters sırada isteyerek aynı anda sayılır. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

describe('bekleyen malzemeden iki iş ters sırada sayılır (gerçek PostgreSQL)', { timeout: 280_000 }, () => {
  const t = urunHesabiOrtami('stok_bekleyen_ham_ters');
  // Biri 20'yi, öteki 30'u önden saymıştır: satırlarını ters sırada ister. Terminaldeki gibi kilitlenen sayım yeniden denenir.
  for (const [kalite, urun] of [['karar_bekliyor', [0, 11, 0]], ['sartli', [0, 0, 0]]] as const) test(`${kalite} malzeme, iki iş ters sırada sayılır`, async () => {
    for (let tur = 0; tur < 4; tur += 1) {
      const a = await t.ac({}), b = await t.ac({ ortak: a });
      await t.hamHali(b, kalite, 22);
      await t.hamKalsin(b, 0);
      await t.yurut(a, '20+5');
      await t.yurut(b, '30+5');
      const yinele = (e: Emir, olay: string): Promise<unknown> => kilitlenmedeYinele({ tx: (is) => is(t.o().vt) }, () => t.yurut(e, olay));
      await Promise.all([...['10+4', '30+6', '20+6', '10+2'].map((o) => yinele(a, o)), ...['20+3', '10+6', '30+6', '20+8'].map((o) => yinele(b, o))]);
      for (const olay of ['30+5', '10+5']) await t.yurut(a, olay);
      await t.yurut(b, '10+5');
      for (const e of [a, b]) assert.deepEqual(await t.urunu(e), urun, `tur ${String(tur)}`);
    }
    await t.denge();
  });
});
