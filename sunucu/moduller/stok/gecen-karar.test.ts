import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';

// 5401: ilk parça kararı beklenirken sonraki adımda sayılan parça, karar verilince orada da bulunur. Adetler [serbest, bekleyen, red].
describe('5401 kararını beklerken sonraki adıma geçmiş parça, izlenen rota (gerçek PostgreSQL)', () => {
  const { ac, adimaSay, denge, dogru, gecir, karar, kararVer, lotun, olc, olur } = gecenKararOrtami('stok_gecen_karar');
  // OP 10'da 4 parça karar bekler, OP 20 üçünü sayar.
  const ucuGecmis = async (op20Bekler: boolean) => {
    const e = await ac();
    await adimaSay(e, 10, 4, true);
    await gecir(e, 3, 'karar_bekliyor');
    await adimaSay(e, 20, 3, op20Bekler);
    return e;
  };
  const halleri = async (e: { parti: number }): Promise<number[][]> => [await lotun(e.parti), await lotun(e.parti, 20)];

  test('G1: sonraki adım karar istemezse OP 10 un kararı parçayı orada bulur', async () => {
    const r = await ucuGecmis(false);
    assert.deepEqual(await halleri(r), [[0, 1, 0], [0, 3, 0]]);
    assert.equal(await kararVer(r, 10, 'ret'), '3 adet sonraki adıma geçmişti; orada kırmızıya alındı.');
    assert.deepEqual(await halleri(r), [[0, 0, 1], [0, 0, 3]]);
    const s = await ucuGecmis(false);
    assert.equal(await kararVer(s, 10, 'onay'), '');
    assert.deepEqual(await halleri(s), [[1, 0, 0], [3, 0, 0]]);
    await denge();
  });
  test('G2: OP 10 reddedildikten sonra OP 20 onayı parçayı serbest bırakmaz', async () => {
    const e = await ucuGecmis(true);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 0, 3]]);
    await kararVer(e, 20, 'onay');
    assert.deepEqual(await halleri(e), [[0, 0, 1], [0, 0, 3]]);
    await denge();
  });
  test('G3: OP 20 onayı OP 10 kararını bekleyen parçayı serbest bırakmaz, OP 10 kararı çözer', async () => {
    for (const [ne, sonuc] of [['ret', [[0, 0, 1], [0, 0, 3]]], ['onay', [[1, 0, 0], [3, 0, 0]]]] as const) {
      const e = await ucuGecmis(true);
      assert.equal(await kararVer(e, 20, 'onay'), '3 adet başka adımın kararını da bekliyor (OP 10); o karar verilince serbest olur.');
      assert.deepEqual(await halleri(e), [[0, 1, 0], [0, 3, 0]]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await halleri(e), sonuc, ne);
    }
    await denge();
  });
  test('G4: OP 10 onayından sonra parça yalnız OP 20 kararını bekler', async () => {
    for (const [ne, sonuc] of [['onay', [3, 0, 0]], ['ret', [0, 0, 3]]] as const) {
      const e = await ucuGecmis(true);
      assert.equal(await kararVer(e, 10, 'onay'), '3 adet başka adımın kararını da bekliyor (OP 20); o karar verilince serbest olur.');
      assert.deepEqual(await halleri(e), [[1, 0, 0], [0, 3, 0]]);
      await kararVer(e, 20, ne);
      assert.deepEqual(await halleri(e), [[1, 0, 0], sonuc], ne);
    }
    await denge();
  });
  test('G5: karışık sayımda yalnız kararı bekleyen parça bekler', async () => {
    const e = await ac();
    await adimaSay(e, 10, 3);
    await adimaSay(e, 10, 4, true);
    await gecir(e, 3);
    await gecir(e, 2, 'karar_bekliyor');
    await adimaSay(e, 20, 5, true);
    assert.deepEqual(await halleri(e), [[0, 2, 0], [0, 5, 0]]);
    await kararVer(e, 20, 'onay');
    assert.deepEqual(await halleri(e), [[0, 2, 0], [3, 2, 0]]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await halleri(e), [[0, 0, 2], [3, 0, 2]]);
    await denge();
  });
  test('ölçüm yüzünden ayrılan 8 parçanın 3\'ü sonraki adımda sayılmış: sağlam denince orada da serbest olur, o adımın kararını bekliyorsa bekler', async () => {
    for (const op20Bekler of [false, true]) {
      const e = await ac();
      await adimaSay(e, 10, 8);
      const a = await dogru(await olc(e, false));
      await gecir(e, 3, 'karar_bekliyor');
      await adimaSay(e, 20, 3, op20Bekler);
      assert.deepEqual(await halleri(e), [[0, 5, 0], [0, 3, 0]]);
      const { uyari } = await olur(karar(a.id, { karar: 'saglam', adet: 8 }));
      assert.equal(uyari, op20Bekler ? '3 adet başka adımın kararını da bekliyor (OP 20); o karar verilince serbest olur.' : null);
      assert.deepEqual(await halleri(e), [[5, 0, 0], op20Bekler ? [0, 3, 0] : [3, 0, 0]]);
    }
    await denge();
  });
  test('aynı adımda ölçüm yüzünden ayrılan 3 ve ilk parça bekleyen 4 birlikte ilerlemiş: biri çözülünce öteki kadarı bekler', async () => {
    const e = await ac(), toplami = async () => (await halleri(e)).reduce((x, y) => x.map((m, i) => m + y[i]!));
    await adimaSay(e, 10, 3);
    const a = await dogru(await olc(e, false));
    await olc(e, true);
    await adimaSay(e, 10, 4, true);
    await gecir(e, 5, 'karar_bekliyor');
    await adimaSay(e, 20, 5);
    assert.deepEqual(await halleri(e), [[0, 2, 0], [0, 5, 0]]);
    await olur(karar(a.id, { karar: 'saglam', adet: 3 }));
    assert.deepEqual(await toplami(), [3, 4, 0]);
    await kararVer(e, 10, 'ret');
    assert.deepEqual(await toplami(), [3, 0, 4]);
    await denge();
  });
});
