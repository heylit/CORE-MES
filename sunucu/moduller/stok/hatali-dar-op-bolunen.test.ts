import { describe, test } from 'node:test';
import { DUZ, hal, tekrarOrtami } from './hatali-dar-op-yan-ortak.test.ts';

describe('5085 tekrar adımından ayrılan parça: partiye ve kola bölünmüş iş (gerçek PostgreSQL)', () => {
  const t = tekrarOrtami('stok_hatali_dar_op_bolunen');
  const { kur, verildi, say, sayimYaz, bitir, denkMi, karar, hatali, kalaniSay, tekrardaBasla } = t;

  for (const elle of [null, '10', '45']) {
    for (const son of ['rework', 'kabul', 'hurda'] as const) {
      test(`KN-13 ${hal(elle)}: partilere dağıtılmış işte 5'lik partinin tekrarında 2 parça ${son}`, async () => {
        const k = await kur({ adimlar: DUZ });
        if (elle !== null) await verildi(k, elle);
        const [a, b] = await t.dagit(k.id, [5, 4]) as [number, number];
        await say(a, 5);
        await tekrardaBasla(a, 5);
        const h = await hatali(a, 2);
        await karar(h, son);
        if (son === 'rework') await kalaniSay(h.kol, 2);
        await sayimYaz(a, 2); await bitir(a);
        await kalaniSay(a, son === 'hurda' ? 3 : 5);
        await kalaniSay(b, 4);
        await denkMi(k);
      });
      test(`KN-14 ${hal(elle)}: planlamanın ayırdığı 5'lik kolun tekrarında 2 parça ${son}`, async () => {
        const k = await kur({ adimlar: DUZ });
        if (elle !== null) await verildi(k, elle);
        const kol = await t.kolAyir(k.id, 1, 5);
        await tekrardaBasla(kol, 5);
        const h = await hatali(kol, 2);
        await karar(h, son);
        if (son === 'rework') await kalaniSay(h.kol, 2);
        await sayimYaz(kol, 2); await bitir(kol);
        await kalaniSay(kol, son === 'hurda' ? 3 : 5);
        await say(k.id, 4); await say(k.id, 4);
        await kalaniSay(k.id, son === 'hurda' ? 7 : 9);
        await denkMi(k);
      });
    }
  }
});
