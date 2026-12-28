import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { malzemesizIlkAdimOrtami, ROTALAR, type Is } from './malzemesiz-ilk-adim-ortak.test.ts';

// Hatalı parça malzemesiz operasyonda da ham malzemeden gider: iş, adedi kadar parçanın malzemesini kullanır.
describe('stok: önünde malzemesiz operasyon olan işte hatalı parça (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const t = malzemesizIlkAdimOrtami('stok_malzemesiz_ilk_adim_hatali');
  const { sayAdim, oplar } = t;
  const bitti = async (x: Is, adet: number): Promise<void> => {
    assert.equal((await t.o().sahip.tek<{ m: number }>(
      'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [x.id]))!.m, adet);
    await t.denkMi(x);
  };
  const isKur = async (rota: Is['rota'], elle: string | undefined): Promise<Is> => {
    const x = await t.isAc(rota, '45', false);
    if (elle !== undefined) await t.verildi(x, elle);
    return x;
  };
  const elleAdi = (elle: string | undefined): string => (elle === undefined ? '' : `, ${elle} kg elle verilmiş`);
  for (const rota of ROTALAR) {
    const malzemeli = rota.adimlar.find((a) => a.ham !== undefined)!.op, hatalilar = oplar(rota).filter((p) => p <= malzemeli);
    for (const op of hatalilar) for (const elle of [undefined, '45'] as const) {
      for (const karar of ['kabul', 'rework', 'hurda'] as const) test(`${rota.ad}: OP ${String(op)} hatalısı, ${karar}${elleAdi(elle)}`, async () => {
        const x = await isKur(rota, elle);
        for (const p of oplar(rota).filter((q) => q < op)) await sayAdim(x, p, [9]);
        const [h] = await t.hataliylaBitir(x.id, 5, 4);
        await t.karar(h!, karar);
        if (h!.kolAcildi) await t.kalaniSay(h!.kol, 4);
        await t.kalaniSay(x.id, karar === 'hurda' ? 5 : 9);
        await bitti(x, karar === 'hurda' ? 5 : 9);
      });
      // Partideki tekrar adımının numarası da malzeme satırı da hatalı operasyonunkinden başkadır.
      test(`${rota.ad}: OP ${String(op)}'de hepsi hatalı, rework'te partilere dağıtılır${elleAdi(elle)}`, async () => {
        const x = await isKur(rota, elle);
        for (const p of oplar(rota).filter((q) => q < op)) await sayAdim(x, p, [9]);
        await t.karar(await t.hataliylaKolsuz(x.id), 'rework');
        for (const [i, p] of (await t.dagit(x.id, [5, 4])).entries()) await t.kalaniSay(p, i === 0 ? 5 : 4);
        await bitti(x, 9);
      });
    }
  }
  // İşin kalanı ilerleyince malzemenin girdiği operasyon bekleyen kola sonradan gelir; kolun hammadde payı bölmede geçmiştir.
  for (const rota of ROTALAR) test(`${rota.ad}: iki ayrı hatalı, kalan parça ileri gider, 45 kg elle verilmiş`, async () => {
    const x = await isKur(rota, '45');
    const a = await t.hataliylaKolsuz(x.id, 2), b = await t.hatali(x.id, 1), c = await t.hatali(x.id, 6);
    await t.karar(b, 'hurda');
    await t.karar(c, 'kabul');
    await t.kalaniSay(x.id, 6);
    await t.karar(a, 'kabul');
    await t.kalaniSay(a.kol, 2);
    await bitti(x, 8);
  });
});
