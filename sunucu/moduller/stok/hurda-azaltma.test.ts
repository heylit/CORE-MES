import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5653: bırakmayan kararla (Hurda, tedarikçiye iade) kapanmış uygunsuzluğun parçası, sayım azaltılınca geri dönmez; aynı işin başka uygunsuzluğu
// bırakılınca da kırmızı kalır.
describe('5653: hurda denmiş parça varken sayımın azaltılması (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = gecenKararOrtami('stok_5653');
  const { adimaSay, alindi, ayarla, basla, defter, emirAc, gonder, kapat, op10, sorulan, tamir, uygunsuzlukAc, yeniFreze, yer, yerdeki } = t;
  let sira = 0;
  const kimlik = (): string => `ORN-HA-${String(sira += 1)}`;
  const halleri = async (e: Emir): Promise<number[][]> => {
    const konumlar = [e.ist.konum, yer.freze.konum];
    return [await yerdeki(konumlar, 10), await yerdeki(konumlar, 20)];
  };
  // OP 20'de `ilk` parça sayılıp uygunsuzluğu verilen kararla kapanır; sonra bir parça daha sayılır, ikinci uygunsuzluk biri OP 20'de biri OP 10'da iki parçayı alır.
  const kur = async (karar: string, ilk = 1): Promise<{ e: Emir; b: string }> => {
    await yeniFreze();
    const e = await emirAc(12), a = kimlik(), b = kimlik();
    await op10(e, 12);
    await alindi(await gonder(e, ilk + 2), ilk + 2);
    await basla(e.id);
    await adimaSay(e, 20, ilk);
    await uygunsuzlukAc(a, e.parti, ilk, e);
    await kapat(a, karar);
    await adimaSay(e, 20, 1);
    await uygunsuzlukAc(b, e.parti, 2, e);
    return { e, b };
  };

  for (const akis of [true, false]) {
    for (const karar of ['Hurda', 'Tedarikçiye iade']) {
      test(`lot akışı ${akis ? 'açık' : 'kapalı'}, ${karar}: sayılıp azaltılan parça ikinci uygunsuzluğundur, o bırakılınca serbest olur`, async () => {
        await ayarla('stok.uretim-lotu-akisi', akis);
        const duz = await kur(karar);
        const once = await halleri(duz.e);
        await tamir(duz.b);
        const beklenen = await halleri(duz.e);
        assert.deepEqual(beklenen.map((x) => x[2]), [0, 1], 'hurda kırmızı kalır');

        const { e, b } = await kur(karar);
        await adimaSay(e, 20, 1);
        await adimaSay(e, 20, -1);
        assert.deepEqual(await halleri(e), once);
        await tamir(b);
        assert.deepEqual(await halleri(e), beklenen);
        await defter();
      });
    }
  }

  test('sayım ikinci uygunsuzluğun parçasından çok azaltılırsa hurdanınki en son eksilir', async () => {
    const { e, b } = await kur('Hurda', 2);
    const once = (await halleri(e)).map((x) => x[2]!);
    await adimaSay(e, 20, -2);
    const sonra = (await halleri(e)).map((x) => x[2]!);
    assert.equal(sonra[0]! + sonra[1]!, once[0]! + once[1]!);
    await sorulan(b);
    await tamir(b);
    assert.equal((await halleri(e)).reduce((s, x) => s + x[2]!, 0), 2, 'hurdanın iki parçası kırmızı kalır');
    await defter();
  });
});
