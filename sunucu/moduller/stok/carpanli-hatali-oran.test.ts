import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { carpanliHataliOrtami, HURDA, rota } from './carpanli-hatali-ortak.test.ts';
import type { Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5069: işin bütün parçaları hatalı (5066 ile) ve dalda çarpanın değiştiği işte ayırma (5065 ile).
describe('5069 çarpanlı dalda bütün parçalar ve değişen çarpan (gerçek PostgreSQL)', () => {
  const t = carpanliHataliOrtami('stok_carpanli_oran');
  const { kanalSec, kur, karar, kararVer, hataliylaBitir, hataliylaKolsuz, say, bitti, adet, hedefler, verildi } = t;
  before(() => { kanalSec('ret'); });

  for (const elle of ['0', '45'] as const) for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) test(`27 parçanın tamamı hatalı: kol açılmaz, ${k}, elle ${elle} kg`, async () => {
    const x = await kur({ adimlar: rota(3) });
    if (elle !== '0') await verildi(x, elle);
    const h = await hataliylaKolsuz(x.id, 27);
    assert.equal(h.kolAcildi, false);
    await karar(h, k);
    if (k === 'rework') { await say(x.id, 27); await say(x.id, 27); }
    assert.deepEqual(await hedefler(x.id, 20, 60), [27, 9]);
    await say(x.id, 27, 0, 20); await say(x.id, 9, 0, 40); await say(x.id, 9, 0, 60);
    await bitti(x);
  });

  // [OP10, OP20 çarpanı], ayrılan parça, hatalı adım. Üç parçadan bir mamul çıkan adımdan sonra kolun parçası üçer üçer mamul olur.
  for (const k of ['kabul', 'rework', 'hurda'] as const) for (const [bir, iki, op, n] of [[3, 1, 10, 9], [3, 1, 20, 3], [1, 3, 10, 3], [1, 3, 20, 9]] as const)
    test(`çarpan ${String(bir)} ve ${String(iki)}, OP ${String(op)} adımında ${String(n)} parça, ${k}`, async () => {
      const x = await kur({ adimlar: rota(bir, iki) });
      if (op === 20) await say(x.id, 9 * bir);
      const c = op === 10 ? bir : iki;
      const [h] = await hataliylaBitir(x.id, 9 * c - n, n) as [Ayrilan];
      await kararVer(h, k, n);
      const mamul = HURDA[k] ? 9 - n / c : 9;
      if (c > 1) assert.equal(await adet(x.id), 9);
      if (op === 10) await say(x.id, mamul * iki, 0, 20);
      await say(x.id, 9, 0, 40); await say(x.id, mamul, 0, 60);
      if (!HURDA[k]) await bitti(x);
    });
});
