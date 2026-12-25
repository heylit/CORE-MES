import { describe, test } from 'node:test';
import { DUZ, hal, tekrarOrtami } from './hatali-dar-op-yan-ortak.test.ts';

describe('5085 tekrar adımından ayrılan parça: ikinci malzeme, sayım düzeltmesi (gerçek PostgreSQL)', () => {
  const t = tekrarOrtami('stok_hatali_dar_op_malzeme');
  const { sayimYaz, bitir, denkMi, karar, hatali, kalaniSay, op20Tekrari } = t;

  for (const elle of [null, '10', '45']) {
    for (const son of ['rework', 'kabul'] as const) for (const yer of [20, 30]) test(`KN-11 ${hal(elle)}: ikinci malzeme OP ${String(yer)} adımında, OP 20 tekrarında 4 parça ${son}`, async () => {
      const k = await op20Tekrari(elle, { adimlar: DUZ.map((a) => (a.op === yer ? { ...a, ikinci: '2' } : a)) });
      const h = await hatali(k.id, 4);
      await karar(h, son);
      if (son === 'rework') await kalaniSay(h.kol, 4);
      await sayimYaz(k.id, 4); await bitir(k.id);
      await kalaniSay(k.id, 9);
      await denkMi(k);
      await denkMi(k, 0, k.ikinci);
    });
    test(`KN-12 ${hal(elle)}: tekrar adımındaki sayım azaltılıp yeniden yazılır`, async () => {
      const k = await op20Tekrari(elle);
      const h = await hatali(k.id, 4);
      await karar(h, 'rework');
      await sayimYaz(k.id, 4); await sayimYaz(k.id, -3); await sayimYaz(k.id, 3); await bitir(k.id);
      await kalaniSay(h.kol, 4);
      await kalaniSay(k.id, 9);
      await denkMi(k);
    });
  }
});
