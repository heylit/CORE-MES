import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Ozellik } from './kurallar.ts';
import { geometriSureciKur } from './surec.ts';
import type { GeometriSureci } from './surec.ts';
import { parcaUreticiKur } from './test-parca.ts';
import type { ParcaUretici } from './test-parca.ts';

// Kör ve geçiş deliğinin ayrılması (kart 4914): STEP üretilir, ayrı hesap süreci okur. Parça Ø80 x 40 disktir, ölçüler mm.
describe('geometri: kör ve geçiş deliği ayrımı (4914; gerçek hesap süreci)', () => {
  let u: ParcaUretici;
  let surec: GeometriSureci;
  before(async () => { u = await parcaUreticiKur(); surec = geometriSureciKur(); });
  after(() => { surec.kapat(); });

  const oku = async (sekil: unknown): Promise<Ozellik[]> => {
    const y = await surec.hesapla('step', new TextEncoder().encode(u.step(sekil)));
    assert.ok(y.tamam && y.ozellikler !== null, 'model okundu');
    return y.ozellikler;
  };
  // Çap, derinlik, geçiş, dip ve takımın eksen boyunca yönü (-1 üstten, 1 alttan).
  const delikler = (o: readonly Ozellik[]) => o.filter((x) => x.tur === 'delik').map((x) => [x.capMm, x.derinlikMm, x.gecis, x.dip, x.eksen![2]]);
  const disk = (): unknown => u.silindir([0, 0, 0], 40, 40);
  const delik = (x: number, z: number, boy: number, r = 3): unknown => u.silindir([x, 0, z], r, boy);
  const ustKor = (x = 25): unknown => delik(x, 30, 20), altKor = (x = 25): unknown => delik(x, -10, 20), boydanBoya = (x = 25): unknown => delik(x, -1, 60);
  // (25, 0) eksenindeki deliğin verilen yükseklikteki dairesel kenarı.
  const daire = (r: number, ...z: number[]) => (k: { x: readonly number[]; z: readonly number[] }): boolean =>
    k.x[0] === 25 - r && k.x[1] === 25 + r && z.some((q) => k.z[0] === q && k.z[1] === q);
  const USTTEN = [6, 10, false, 'duz', -1], ALTTAN = [6, 10, false, 'duz', 1], GECIS = [6, 40, true, null, 1];

  test('aynı eksende iki uçtan açılmış iki kör delik iki deliktir; aynı parçadaki boydan boya delik geçiş kalır', async () => {
    assert.deepEqual(delikler(await oku(u.kes(disk(), ustKor(), altKor(), boydanBoya(-25)))), [GECIS, ALTTAN, USTTEN]);
    assert.deepEqual(delikler(await oku(u.kes(disk(), ustKor(), delik(25, -10, 35)))), [[6, 25, false, 'duz', 1], USTTEN], 'araları 5 mm, derinlikler farklı');
    const yarik = (z: number): unknown => u.kutu([10, -50, z], [40, 100, 5]);
    assert.deepEqual(delikler(await oku(u.kes(disk(), delik(25, 20, 30), altKor(), yarik(20)))), [ALTTAN, [6, 15, true, null, 1]], 'yalnız alttaki kör: üstteki yarığa açılır');
    assert.deepEqual(delikler(await oku(u.kes(disk(), ustKor(), delik(25, -10, 30), yarik(15)))), [[6, 15, true, null, 1], USTTEN], 'yalnız üstteki kör');
  });

  test('matkap uçlu, dibi radyüslü ve bilya uçlu iki kör delik de iki deliktir', async () => {
    const matkap = u.kes(disk(), ustKor(), u.koni([25, 0, 28.2], 0, 3, 1.8), altKor(), u.koni([25, 0, 10], 3, 0, 1.8));
    assert.deepEqual(delikler(await oku(matkap)), [[6, 10, false, 'matkap', 1], [6, 10, false, 'matkap', -1]]);
    assert.deepEqual(delikler(await oku(u.radyus(u.kes(disk(), ustKor(), altKor()), 1, daire(3, 30, 10)))), [ALTTAN, USTTEN]);
    const bilya = u.kes(disk(), ustKor(), u.kure([25, 0, 30], 3), altKor(), u.kure([25, 0, 10], 3));
    assert.deepEqual(delikler(await oku(bilya)), [[6, 13, false, null, 1], [6, 13, false, null, -1]], 'derinlik bilyanın ucuna kadar');
  });

  test('dibi radyüslü tek kör delik geçiş sayılmaz, derinlik dibe kadardır; ağzı radyüslü geçiş deliği kör olmaz', async () => {
    const tek = await oku(u.radyus(u.kes(disk(), ustKor()), 1, daire(3, 30)));
    assert.deepEqual(delikler(tek), [USTTEN]);
    assert.deepEqual(tek.filter((x) => x.tur === 'radyus').map((x) => [x.yaricapMm, x.ic]), [[1, true]], 'radyüs satırı durur');
    assert.deepEqual(delikler(await oku(u.radyus(u.kes(disk(), ustKor()), 2, daire(3, 30)))), [USTTEN], 'yarıçapın yarısını aşan dip radyüsü (dönel yüzey yazılır)');
    assert.deepEqual(delikler(await oku(u.radyus(u.kes(disk(), boydanBoya()), 1, daire(3, 40)))).map((x) => x.slice(2, 4)), [[true, null]]);
  });

  test('gerçekten boydan boya olan delik tek kalır: çapraz delikle, dar yarıkla kesilen ve iki yanı faturalı', async () => {
    assert.deepEqual(delikler(await oku(u.kes(disk(), boydanBoya(), u.silindir([-50, 0, 20], 5, 100, [1, 0, 0])))).filter((x) => x[0] === 6), [GECIS]);
    assert.deepEqual(delikler(await oku(u.kes(disk(), boydanBoya(), u.kutu([10, -50, 15], [40, 100, 10])))), [GECIS], 'iki kulaktan geçen delik');
    const faturali = await oku(u.kes(disk(), delik(25, 30, 20, 5), delik(25, -10, 20, 5), boydanBoya()));
    assert.deepEqual([delikler(faturali), faturali.filter((x) => x.tur === 'kademe').length], [[GECIS], 2]);
  });

  test('dibi radyüslü fatura altındaki deliğin kademesidir, ayrı delik değildir', async () => {
    const o = await oku(u.radyus(u.kes(disk(), delik(25, 30, 20, 5), boydanBoya()), 1, daire(5, 30)));
    assert.deepEqual(delikler(o), [[6, 40, true, null, -1]]);
    assert.deepEqual(o.filter((x) => x.tur === 'kademe').map((x) => [x.capMm, x.derinlikMm, x.ust]), [[10, 10, 0]]);
  });
});
