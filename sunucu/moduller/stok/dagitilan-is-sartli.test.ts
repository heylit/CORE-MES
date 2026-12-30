// 5729: partilere dağıtılan işte şartlı kabul edilen parça, hangi parti sayarsa saysın şartını yitirmez. 35 parçanın 9'u reddedilip kabul edilir.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { dagitilanIsOrtami } from './dagitilan-is-ortak.test.ts';

const BOS = [0, 0, 0, 0];
for (const lotlu of [true, false]) describe(`5729 şartlı kabul, üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  const t = dagitilanIsOrtami(`dagitilan_sartli_${lotlu ? 'l' : 'e'}`);
  const { araCevir, ayrilanlar, defter, halde, kabulluKur, say, urunToplami, yurut } = t;
  const akis = lotlu ? { lotlu: true as const } : {};
  // Serbest kabul edilen 4 parça partilere payıyla ayrılır; payını eksik sayan partinin ayrılanı işi kapanana kadar durur.
  test('K1-K4: parti payından çok sayınca şart kaybolmaz', async () => {
    for (const [sartli, serbest, sira] of [[9, 0, [0, 1]], [9, 0, [1, 0]], [5, 4, [0, 1]], [5, 0, [1, 0]]] as const) {
      const { p } = await kabulluKur([10, 16], { ...akis, sartli, serbest });
      for (const op of [20, 30]) for (const i of sira) await say(p[i]!, op, [10, 25][i]!);
      assert.deepEqual([await urunToplami(p), await halde(10), await halde(20), serbest > 0 ? [0, 0] : await ayrilanlar(p), await ayrilanlar(p, 20)], [[26 + serbest, sartli, 0, 9 - sartli - serbest], BOS, BOS, [0, 0], [0, 0]], `${String(sartli)} şartlı, ${String(serbest)} serbest, sıra ${String(sira)}`);
      await defter();
    }
  });
  test('K5, K7: parti azar azar sayar, sayımını azaltıp yeniden yazar', async () => {
    const { p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    for (const [i, n] of [[1, 18], [0, 4], [1, 7], [0, 6]] as const) await say(p[i]!, 20, n);
    await yurut(p[1]!, '20-5');
    await say(p[1]!, 20, 5);
    for (const [i, n] of [[1, 25], [0, 10]] as const) await say(p[i]!, 30, n);
    assert.deepEqual([await urunToplami(p), await halde(10), await halde(20)], [[26, 9, 0, 0], BOS, BOS]);
  });
  test('K7: azaltılan sayım partinin kendi lotuna serbest döner, şartlısı üründe kalır', async () => {
    const { p } = await kabulluKur([10, 16], { ...akis, sartli: 9 });
    await say(p[0]!, 20, 10);
    await say(p[1]!, 20, 25);
    await yurut(p[1]!, '20-5');
    assert.deepEqual([await halde(10), await halde(20)], [[5, 0, 0, 0], [21, 0, 0, 9]]);
    await say(p[1]!, 20, 5);
    assert.deepEqual([await halde(10), await halde(20), await ayrilanlar(p)], [BOS, [26, 0, 0, 9], [0, 0]]);
  });
  test('K15: şartlı ile kararını bekleyen birbirinin yerine sayılmaz', async () => {
    for (const ne of ['onay', 'ret']) {
      const { e, p } = await t.kur([10, 16], akis);
      assert.equal(await araCevir(e, 10, 'sartli', 5, 'karar_bekliyor'), 5);
      if (ne === 'ret') await yurut(e, '10ret');
      await say(p[1]!, 20, 25);
      await say(p[0]!, 20, 10);
      assert.deepEqual([await halde(10), await halde(20)], [BOS, ne === 'ret' ? [26, 0, 4, 5] : [26, 4, 0, 5]]);
      for (const [i, n] of [[1, 25], [0, 10]] as const) await say(p[i]!, 30, n);
      if (ne === 'onay') await yurut(e, '10onay');
      assert.deepEqual(await urunToplami(p), ne === 'ret' ? [26, 5, 0, 4] : [30, 5, 0, 0], ne);
    }
  });
  test('K19: rastgele sırayla sayım', async () => {
    for (const tohum of lotlu ? [1, 2, 7, 11] : [7]) {
      let x = tohum * 7919;
      const zar = (n: number): number => { x = (x * 48271) % 2147483647; return x % n; };
      for (let i = 0; i < 5; i += 1) zar(2);
      const n = 5 + zar(16), sartli = 1 + zar(9), fazla = zar(2), { p } = await kabulluKur([n, 26 - n], { ...akis, sartli });
      const hedef = [n, 26 - n].map((a, i) => (i === fazla ? a + 9 : a)), sayilan = { 20: [0, 0], 30: [0, 0] }, iz: string[] = [];
      for (;;) {
        const l = hedef.flatMap((h, i) => ([[20, h - sayilan[20][i]!], [30, sayilan[20][i]! - sayilan[30][i]!]] as const).flatMap(([op, kalan]) => (kalan > 0 ? [{ i, op, kalan }] : [])));
        if (l.length === 0) break;
        const { i, op, kalan } = l[zar(l.length)]!, adet = 1 + zar(kalan);
        await say(p[i]!, op, adet);
        sayilan[op][i]! += adet;
        iz.push(`${String(i)}:${String(op)}+${String(adet)}`);
      }
      assert.deepEqual([await urunToplami(p), await halde(10), await halde(20)], [[26, sartli, 0, 9 - sartli], BOS, BOS], `tohum ${String(tohum)}, partiler ${hedef.join('/')}: ${iz.join(' ')}`);
    }
  });
});
