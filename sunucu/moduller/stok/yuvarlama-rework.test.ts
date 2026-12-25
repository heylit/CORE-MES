import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5108: kesirli birimde (1,6666 kg) hatalı parça rework'ün ara adımında hurda olunca iş yuvarlamadan doğan 1-2 g yüzünden durmaz.
describe('5108 rework\'ün ara adımında hurda (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_yuvarlama_rework');
  // İlk adım bölünmeden ya da partide sayılır; son partinin hatalısı rework'te hurda olur, kolun kalan adımı parçasız biter.
  const yap = async (g: { bol: readonly number[]; butun: boolean; adet: number; elle?: string }, eksilt?: string): Promise<{ ham: number }> => {
    const x = await t.kur({ birAdet: '1.6666', stok: '15' });
    if (g.elle !== undefined) await t.verildi(x, g.elle);
    if (g.butun) await t.say(x.id, 9);
    const p = g.bol.length === 1 ? [x.id] : await t.dagit(x.id, [...g.bol]);
    if (!g.butun) for (const [i, e] of p.entries()) await t.say(e, g.bol[i]!, 0, 10);
    if (eksilt !== undefined) await t.o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - $2 WHERE malzeme_id = $1 AND miktar > 1', [x.ham, eksilt]);
    const son = p.length - 1;
    const n = g.bol.map((a, i) => (i === son ? a - g.adet : a));
    for (const [i, e] of p.entries()) if (i !== son) await t.say(e, n[i]!, 0, 20);
    const [h] = await t.hataliylaBitir(p[son]!, n[son]!, g.adet) as [Ayrilan];
    await t.karar(h, 'rework');
    const basla = async (): Promise<void> => { await t.makineVer(h.kol); await t.yolla((db) => emirBaslat(db, t.kim('operator'), h.kol)); };
    await basla(); await t.sayimYaz(h.kol, g.adet, 'hurda'); await t.bitir(h.kol);
    await basla(); await t.bitir(h.kol);
    for (const [i, e] of p.entries()) await t.say(e, n[i]!, 0, 30);
    return x;
  };
  for (const g of [
    { bol: [9], butun: true, adet: 2 }, { bol: [9], butun: true, adet: 2, elle: '5' }, { bol: [2, 2, 5], butun: true, adet: 2 }, { bol: [4, 5], butun: true, adet: 1, elle: '5' },
    { bol: [4, 5], butun: false, adet: 1 }, { bol: [2, 2, 5], butun: false, adet: 2, elle: '5' },
  ]) test(`${g.bol.join(' + ')}, ilk adım ${g.butun ? 'bölünmeden' : 'partide'}, ${String(g.adet)} hurda${g.elle === undefined ? '' : `, ${g.elle} kg elle`}`, async () => {
    const x = await yap(g);
    const artan = Object.values(await t.stok(x.ham)).map(Number);
    assert.ok(artan.every((m) => m > 0 && m <= 0.003), JSON.stringify(artan));
    assert.deepEqual(t.uyarilar.splice(0), []);
  });
  test('yarı mamul gerçekten 0,003 kg eksilmişse iş durur', async () => {
    await assert.rejects(yap({ bol: [9], butun: true, adet: 2 }, '0.003'), /eksik/);
  });
});
