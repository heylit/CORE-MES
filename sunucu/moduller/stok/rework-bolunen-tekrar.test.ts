import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// Rework'teyken partilere dağıtılan işte hatalı adım yoktur, yerinde tekrar adımının kopyası durur. Hesap o adımı kopyasından tanır.
describe('5139 5140 rework\'teyken dağıtılan iş (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_rework_tekrar');
  const toplam = async (malzemeId: number): Promise<number> => Object.values(await t.stok(malzemeId)).reduce((a, m) => a + Number(m), 0);
  for (const kanal of ['ret', 'terminal'] as const) for (const yer of ['rework', 'tekrar'] as const)
    test(`5139: 1,6666 kg, iş ${yer} adımında 4 + 5 dağıtılır (${kanal}): yuvarlama eksiği işi durdurmaz, uyarı çıkmaz`, async () => {
      t.kanalSec(kanal);
      try {
        const k = await t.kur({ adimlar: [{ op: 10, ham: '1.6666' }, { op: 20 }, { op: 30 }], birAdet: '1.6666', stok: '15' });
        await t.say(k.id, 9);
        await t.karar(await t.hataliylaKolsuz(k.id, 9), 'rework');
        if (yer === 'tekrar') await t.say(k.id, 9);
        const [a, b] = await t.dagit(k.id, [4, 5]) as [number, number];
        await t.kalaniSay(a, 4); await t.kalaniSay(b, 5);
        // 4'ün payı aşağı yuvarlanır; bir gram, rework'süz dağıtmadaki gibi stokta kalır.
        assert.ok(await toplam(k.ham) <= 0.001);
        assert.deepEqual(t.uyarilar.splice(0), []);
      } finally { t.kanalSec('ret'); }
    });
  for (const [kg, elle] of [['5', undefined], ['5', '5'], ['1.6666', undefined]] as const)
    test(`5140: ${kg} kg, elle ${elle ?? '0'} kg: 5'lik partinin hepsi tekrar adımında yeniden ayrılır, 1'i hurda: iş biter`, async () => {
      const k = await t.kur({ adimlar: [{ op: 1000, ham: kg }, { op: 5000 }, { op: 9900 }], birAdet: kg, stok: kg === '5' ? '45' : '15' });
      if (elle !== undefined) await t.verildi(k, elle);
      await t.say(k.id, 9);
      await t.karar(await t.hataliylaKolsuz(k.id, 9), 'rework');
      await t.say(k.id, 9);
      const [a, b] = await t.dagit(k.id, [4, 5]) as [number, number];
      await t.karar(await t.hataliylaKolsuz(b, 5), 'rework');
      const once = await toplam(k.ham);
      await t.say(b, 4, 1);
      assert.equal(Math.round((once - await toplam(k.ham)) * 1000), kg === '5' ? 5000 : 1667);
      await t.kalaniSay(b, 4); await t.kalaniSay(a, 4);
      assert.ok(await toplam(k.ham) <= 0.001);
      assert.deepEqual(t.uyarilar.splice(0), []);
    });
});
