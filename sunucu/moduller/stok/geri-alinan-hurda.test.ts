import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// Fazla yazılan hurda geri alınınca öteki partinin sayımı da doğru kalır: ne stokta olmayan parça ne de haksız eksi (5174).
describe('geri alınan fazla hurdadan sonra kalan stok (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { o, kanalSec, kur, dagit, verildi, uyarilar, sayimYaz, basla, bitir, say, stok, hatali, karar } = hataliElleOrtami('stok_geri_alinan_hurda');
  before(() => { kanalSec('terminal'); });
  const uclu = [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20], ikinci: '2' }];
  const sessiz = async (is: () => Promise<void>): Promise<void> => { uyarilar.splice(0); await is(); assert.deepEqual(uyarilar.splice(0), []); };

  for (const elle of [0, 2]) test(`5174: OP 30'da fazla hurdalar geri alınınca stokta parça kalmaz${elle > 0 ? ', bir kısmı elle verilmiş işte de' : ''}`, async () => {
    const k = await kur({ adimlar: uclu, adet: 3, stok: '15' });
    if (elle > 0) await verildi(k, String(elle));
    await say(k.id, 3, 0, 10);
    const [a, b] = await dagit(k.id, [2, 1]) as [number, number];
    for (const [id, n] of [[a, 2], [b, 1]] as const) await say(id, n, 0, 20);
    await basla(a, 30);
    await basla(b, 30);
    const kalan = async (): Promise<number> => Object.values(await stok(k.ham)).reduce((x, y) => x + y, 0);
    const adimlar = [[a, 1, 'hurda', 0], [b, 1, 'hurda', -5], [a, 1, 'saglam', -10], [a, -1, 'hurda', -5], [b, -1, 'hurda', 0]] as const;
    for (const [id, n, akis, toplam] of adimlar) {
      await sayimYaz(id, n, akis);
      assert.equal(await kalan(), toplam, `${id === a ? 'A' : 'B'} ${String(n)} ${akis}`);
    }
    await sessiz(async () => { await bitir(a); await bitir(b); });
    assert.deepEqual(await stok(k.ham), {});
  });
  test('5174: kararı hurda olan parçadan sonra fazla hurda geri alınınca sağlamın çektiği yerinde kalır', async () => {
    const k = await kur({ adimlar: uclu, adet: 4, stok: '30' });
    await verildi(k, '5');
    const [a, b] = await dagit(k.id, [3, 1]) as [number, number];
    await say(b, 1, 0, 10);
    await basla(a, 10);
    await karar(await hatali(a, 1), 'hurda');
    await sayimYaz(a, 1, 'hurda');
    await sayimYaz(a, 1);
    await sessiz(() => sayimYaz(a, -1, 'hurda'));
    assert.deepEqual(Object.values(await stok(k.ham)), [10, 10], 'iki sağlamın payı OP 10 çıkışında kalır');
    await sessiz(async () => { await bitir(a); for (const op of [20, 30]) for (const [id, n] of [[a, 2], [b, 1]] as const) await say(id, n, 0, op); });
    assert.deepEqual(Object.values(await stok(k.ham)), [10]);
  });
  test('5174: tek adımlı işte hurda geri alınırken bölünen sağlam çıkışının kalanı sağlam sayımı olarak kalır', async () => {
    const k = await kur({ adimlar: [{ op: 10, ham: '5', oncul: [] }], adet: 4, stok: '20' });
    await verildi(k, '6');
    const [a, b] = await dagit(k.id, [2, 2]) as [number, number];
    await basla(b);
    await sayimYaz(b, 1, 'hurda');
    await sayimYaz(b, 1);
    await basla(a);
    await sayimYaz(a, 1);
    await sessiz(() => sayimYaz(b, -1, 'hurda'));
    assert.deepEqual(await stok(k.ham), {});
    const kalan = await o().vt.sorgu<{ aciklama: string }>(
      "SELECT split_part(aciklama, ' · ', 1) AS aciklama FROM stok_hareketi WHERE malzeme_id = $1 AND cikis_nedeni = 'uretime_sarf' AND uretim_emri_id = $2 ORDER BY id DESC LIMIT 1", [k.ham, b]);
    assert.deepEqual(kalan.map((x) => x.aciklama), ['Üretim sayımı']);
  });
});
