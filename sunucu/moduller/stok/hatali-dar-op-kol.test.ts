import { describe, test } from 'node:test';
import { hal, tekrarOrtami } from './hatali-dar-op-yan-ortak.test.ts';

describe('5085 tekrar adımından ayrılan kollar ve sırası (gerçek PostgreSQL)', () => {
  const t = tekrarOrtami('stok_hatali_dar_op_kol');
  const { sayimYaz, bitir, basla, denkMi, karar, hatali, kalaniSay, op20Tekrari, kismi } = t;

  for (const elle of [null, '10', '45']) {
    for (const [bir, iki] of [['hurda', 'kabul'], ['rework', 'hurda']] as const) test(`KN-8 ${hal(elle)}: ayrılan 4 parçanın 2'si ${bir}, 2'si ${iki}`, async () => {
      const k = await op20Tekrari(elle);
      const h = await hatali(k.id, 4);
      const c = await kismi(h.kayit, bir, 4, 2);
      await kismi(h.kayit, iki, 2);
      if (bir === 'rework') await kalaniSay(c.kayit.hedefEmir.id, 2);
      await sayimYaz(k.id, 4); await bitir(k.id);
      await kalaniSay(k.id, 7);
      await denkMi(k);
    });
    for (const [bir, iki, ustOnce] of [['rework', 'rework', true], ['rework', 'rework', false], ['kabul', 'rework', true], ['hurda', 'rework', false], ['hurda', 'hurda', true]] as const) {
      test(`KN-9 ${hal(elle)}: aynı tekrar adımından önce 4 (${bir}), sonra 2 (${iki}) ayrılır; ${ustOnce ? 'ana iş' : 'ayrılanlar'} önce biter`, async () => {
        const k = await op20Tekrari(elle);
        const [a, b] = [await hatali(k.id, 4), await hatali(k.id, 2)];
        await karar(a, bir); await karar(b, iki);
        const kollar = async () => { if (bir === 'rework') await kalaniSay(a.kol, 4); if (iki === 'rework') await kalaniSay(b.kol, 2); };
        if (!ustOnce) await kollar();
        await sayimYaz(k.id, 2); await bitir(k.id);
        if (ustOnce) await kollar();
        await kalaniSay(k.id, 9 - (bir === 'hurda' ? 4 : 0) - (iki === 'hurda' ? 2 : 0));
        await denkMi(k);
      });
    }
    for (const kanal of ['ret', 'terminal'] as const) test(`KN-10 ${hal(elle)}, ${kanal} kanalı: ana iş sonraki adımı 4 parça ayrıyken saymaya başlar`, async () => {
      t.kanalSec(kanal);
      try {
        const k = await op20Tekrari(elle);
        const h = await hatali(k.id, 4);
        await karar(h, 'rework');
        await sayimYaz(k.id, 4); await bitir(k.id);
        await basla(k.id); await sayimYaz(k.id, 4);
        await kalaniSay(h.kol, 4);
        await sayimYaz(k.id, 4); await bitir(k.id);
        await denkMi(k);
      } finally { t.kanalSec('ret'); }
    });
  }
});
