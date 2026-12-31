// 5476 ve 5720: partilere dağıtılan işte kararını bekleyen parçanın kararı partilerin ürününe ulaşır; partiler yalnız kendi parçalarını tutar.
// 35 parçanın 26'sı sağlam, 9'u bekler. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { dagitilanIsOrtami } from './dagitilan-is-ortak.test.ts';

const BOS = [0, 0, 0, 0];
const GECTI = ['9 adet sonraki adıma geçmişti; orada kırmızıya alındı.'];
for (const [ad, is] of Object.entries({ izlenen: {}, izlenmeyen: { izlenmeyen: true }, 'üretim lotlu': { lotlu: true } } as const)) {
  describe(`5476 dağıtılan işin kararı, ${ad} iş (gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
    const t = dagitilanIsOrtami(`dagitilan_karar_${ad.charAt(2)}${String(ad.length)}`);
    const { ayrilanlar, dagit, defter, halde, say, urunleri, yap, yurut } = t;
    const kur = (adetler: readonly number[], olaylar?: string) => t.kur(adetler, { ...is, ...(olaylar === undefined ? {} : { olaylar }) });
    // Ara operasyonlarda parça kalmaz, partilerin ürünü verilendir.
    const bitti = async (l: Parameters<typeof urunleri>[0], urun: number[][], ne?: string): Promise<void> => {
      assert.deepEqual([await urunleri(l), await halde(10), await halde(20)], [urun, BOS, BOS], ne);
      await defter();
    };
    test('D1, D2, D13: karar partiler bittikten sonra gelir', async () => {
      const a = await kur([10, 16]);
      assert.deepEqual(await ayrilanlar([a.e, ...a.p]), [0, 10, 16]);
      await yap(a.p[0]!, 10);
      await yap(a.p[1]!, 25);
      assert.deepEqual(await yurut(a.e, '10ret'), GECTI);
      await bitti(a.p, [[10, 0, 0], [16, 0, 9]]);
      const b = await kur([10, 16]);
      await yap(b.p[0]!, 10);
      await yap(b.p[1]!, 25);
      assert.deepEqual(await yurut(b.e, '10onay'), []);
      // Hepsi sayılmışsa ayrılacak parça kalmamıştır.
      assert.deepEqual(await ayrilanlar([b.e, ...b.p]), [0, 0, 0]);
      await bitti(b.p, [[10, 0, 0], [25, 0, 0]]);
    });
    test('D13, E1: ret dağıtımdan önce ya da sonra bilinir, reddedilen de sayılır', async () => {
      const a = await kur([10, 16], '10ret');
      assert.deepEqual(await ayrilanlar([a.e, ...a.p]), [0, 10, 16]);
      await yap(a.p[0]!, 14);
      await yap(a.p[1]!, 21);
      await bitti(a.p, [[10, 0, 4], [16, 0, 5]]);
      const b = await kur([10, 16]);
      await yurut(b.e, '10ret');
      await yap(b.p[0]!, 10);
      await yap(b.p[1]!, 25);
      await bitti(b.p, [[10, 0, 0], [16, 0, 9]]);
    });
    test('E1, E2: reddedilen sayılmazsa istasyonda kırmızı durur', async () => {
      const { e, p } = await kur([10, 16]);
      await yurut(e, '10ret');
      await yap(p[0]!, 10);
      await yap(p[1]!, 16);
      assert.deepEqual([await urunleri(p), await halde(10), await halde(20)], [[[10, 0, 0], [16, 0, 0]], [0, 0, 9, 0], BOS]);
    });
    test('E3: onaylanan parça süren partilere ayrılır, hangisi sayarsa saysın takılmaz', async () => {
      const a = await kur([10, 16]);
      await yurut(a.e, '10onay');
      assert.deepEqual(await ayrilanlar([a.e, ...a.p]), [0, 13, 22]);
      await yap(a.p[0]!, 13);
      await yap(a.p[1]!, 22);
      await bitti(a.p, [[13, 0, 0], [22, 0, 0]]);
      const b = await kur([10, 16]);
      await say(b.p[0]!, 20, 10);
      await t.bitirBekleyerek(b.p[0]!, 20);
      await say(b.p[0]!, 30, 10);
      await t.bitirBekleyerek(b.p[0]!, 30);
      await yurut(b.e, '10onay');
      assert.deepEqual(await ayrilanlar([b.e, ...b.p]), [0, 0, 25]);
      await yap(b.p[1]!, 25);
      await bitti(b.p, [[10, 0, 0], [25, 0, 0]]);
    });
    // İzlenmeyen işte ara operasyonun parçası stokta görünmez, orada kabul edilecek kırmızı yoktur.
    if (ad !== 'izlenmeyen') test('D10: ara operasyonda reddedilip sonra kabul edilen parça partilere ayrılır, hangi sırada sayılırsa sayılsın kırmızı ürün çıkmaz', async () => {
      for (const sira of [[0, 1], [1, 0]]) {
        const { e, p } = await kur([10, 16]);
        await yurut(e, '10ret');
        assert.equal(await t.araCevir(e, 10, 'serbest', 9, 'red'), 9);
        assert.deepEqual([await ayrilanlar([e, ...p]), await halde(10)], [[0, 13, 22], [35, 0, 0, 0]]);
        for (const op of [20, 30]) for (const i of sira) await say(p[i]!, op, [10, 25][i]!);
        await bitti(p, [[10, 0, 0], [25, 0, 0]], String(sira));
      }
      const { e, p } = await kur([10, 16]);
      await yurut(e, '10ret');
      await t.araCevir(e, 10, 'serbest', 5, 'red');
      for (const op of [20, 30]) for (const [i, n] of [10, 25].entries()) await say(p[i]!, op, n);
      await bitti(p, [[10, 0, 0], [21, 0, 4]], 'beşi kabul edildi');
    });
    test('D3, D4, D15: karar partilerin arasında gelir', async () => {
      const a = await kur([10, 16]);
      await say(a.p[0]!, 20, 10);
      await say(a.p[1]!, 20, 12);
      await say(a.p[1]!, 30, 5);
      await yurut(a.e, '10ret');
      await say(a.p[1]!, 20, 13);
      await say(a.p[0]!, 30, 10);
      await say(a.p[1]!, 30, 20);
      await bitti(a.p, [[10, 0, 0], [16, 0, 9]]);
      const b = await kur([8, 8, 10]);
      await yap(b.p[0]!, 8);
      await yurut(b.e, '10ret');
      assert.deepEqual([await urunleri(b.p), await halde(10)], [[[8, 0, 0], [0, 0, 0], [0, 0, 0]], [18, 0, 9, 0]]);
      await yap(b.p[1]!, 17);
      await yap(b.p[2]!, 10);
      await bitti(b.p, [[8, 0, 0], [8, 0, 9], [10, 0, 0]]);
    });
    test('D16: parti yeniden dağıtılmış', async () => {
      for (const ne of ['önce ret', 'sonra ret', 'önce onay'] as const) {
        const { e, p } = await kur([10, 16]), q = await dagit(p[1]!, [6, 10]), l = [...p, ...q];
        assert.deepEqual(await ayrilanlar([e, ...l]), [0, 10, 0, 6, 10], ne);
        if (ne !== 'sonra ret') await yurut(e, ne === 'önce ret' ? '10ret' : '10onay');
        assert.deepEqual(await ayrilanlar([e, ...l]), ne === 'önce onay' ? [0, 13, 0, 8, 14] : [0, 10, 0, 6, 10], ne);
        await yap(p[0]!, 10);
        await yap(q[0]!, 6);
        await yap(q[1]!, 19);
        if (ne === 'sonra ret') await yurut(e, '10ret');
        await bitti(l, [[10, 0, 0], [0, 0, 0], [6, 0, 0], ne === 'önce onay' ? [19, 0, 0] : [10, 0, 9]], ne);
      }
    });
    test('D19: retten sonra sayım azaltılır ve yeniden yazılır', async () => {
      const { e, p } = await kur([10, 16]);
      await yap(p[0]!, 10);
      await yap(p[1]!, 25);
      await yurut(e, '10ret');
      await yurut(p[1]!, '30-5');
      assert.deepEqual([await urunleri(p), await halde(20)], [[[10, 0, 0], [11, 0, 9]], [5, 0, 0, 0]]);
      await say(p[1]!, 30, 5);
      await bitti(p, [[10, 0, 0], [16, 0, 9]]);
    });
  });
}
