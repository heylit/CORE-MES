import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5386: karar, işi ve kollarını birlikte kilitler; aynı anda gelen istekler birbirini bekler, sonuç sıradan bağımsızdır. Adetler [serbest, bekleyen, kırmızı].
describe('5386 kolun kararı başka istekle aynı anda (gerçek PostgreSQL)', { timeout: 400_000 }, () => {
  const {
    adimaBasla, adimaSay, adimiBitir, birlikte, defter, dogru, ekle, emriTut, halleri, istek, karar, katildigi, katilmis, kararVer, kolu, olc, olur, op10Bitmis, sayim, surumu, urunu, yanYana, yurut,
  } = kolKarariOrtami('stok_gecen_kol_yaris');
  type Is = () => Promise<unknown>;
  // İki iş, verilen emrin satırı tutulurken önce biri, sonra öteki gelecek biçimde.
  const ikiSirada = (ad: string, dene: (yaris: (tutulan: Pick<Emir, 'id'>, a: Is, b: Is) => Promise<void>) => Promise<void>): void => {
    for (const ters of [false, true]) test(`${ad}${ters ? ', ters sırada' : ''}`, async () => {
      await dene((tutulan, a, b) => birlikte(emriTut(tutulan), ...(ters ? [b, a] : [a, b])));
      await defter();
    });
  };

  for (const [ne, sonuc] of [['ret', [[0, 0, 1], [17, 0, 2]]], ['onay', [[1, 0, 0], [19, 0, 0]]]] as const) {
    ikiSirada(`K19: katılmış kolun ${ne} kararı ile ana işin sayımı`, async (yaris) => {
      const { e, kol } = await katilmis();
      await yaris(e, () => kararVer(kol, 20, ne), () => adimaSay(e, 30, 19));
      assert.deepEqual(await halleri(e), sonuc);
    });
  }
  ikiSirada('K19: kolun kararı ile ana işin kararı', async (yaris) => {
    const e = await op10Bitmis(), k = await kolu(e, 8);
    await yurut({ e, k }, 'k20bas k20+5 k20?+3 k20bit e20bas e20+10 e20?+2 e20bit e30bas e30+18');
    await yaris(e, () => kararVer(k, 20, 'ret'), () => kararVer(e, 20, 'onay'));
    const [duran, urun] = await halleri(e);
    assert.deepEqual([duran![1], urun![1], duran![2]! + urun![2]!, duran![0]! + urun![0]!], [0, 0, 3, 17]);
  });

  for (const ne of ['ret', 'onay'] as const) ikiSirada(`K19b: kolun ${ne} kararı ile kolun bitip katılması`, async (yaris) => {
    const e = await op10Bitmis(), k = await kolu(e, 8);
    await yurut({ e, k }, 'k20bas k20+5 k20?+3 e20bas e20+12 e20bit');
    await yaris(e, () => kararVer(k, 20, ne), () => adimiBitir(k, 20));
    assert.equal(await katildigi(k), e.id);
    assert.deepEqual(await halleri(e), [ne === 'ret' ? [17, 0, 3] : [20, 0, 0], [0, 0, 0]]);
    await yurut({ e }, 'e30bas e30+20');
    assert.deepEqual(await urunu(e), ne === 'ret' ? [17, 0, 3] : [20, 0, 0]);
  });

  // Partilere dağıtılmış iş; içinde 3 reddi ve ölçümle ayrılmış parçası olan parti, OP 30'da kardeşine elle birleştirilir. Kardeşin kimliği küçük de büyük de olabilir.
  for (const [kucuk, hedefAdedi] of [[true, 12], [false, 8]] as const) ikiSirada(`K19c: elle birleşmiş partide ayrılanın kararı ile ana partinin sayımı, ana partinin kimliği ${kucuk ? 'küçük' : 'büyük'}`, async (yaris) => {
    const e = await op10Bitmis(), adedi = 20 - hedefAdedi;
    const { altEmirIdleri } = await olur(istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await surumu(e.id), partiler: [{ adet: 12 }, { adet: 8 }] }));
    const [a, b] = (kucuk ? altEmirIdleri : altEmirIdleri.toReversed()).map((id) => ({ ...e, id })) as [Emir, Emir];
    assert.equal(a.id < b.id, kucuk);
    for (const p of [a, b]) await yanYana(p, 20);
    await yurut({ a, b }, `b20?+3 b20ret b20+${String(adedi - 3)} a20+${String(hedefAdedi)} a20bit`);
    const { id } = await dogru(await olc(b, false, { op: 20, makine: await ekle('SELECT makine_id::int AS id FROM uretim_sayimi WHERE emir_id = $1 AND makine_id IS NOT NULL ORDER BY id DESC LIMIT 1', [b.id]) }));
    await adimiBitir(b, 20);
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(a.id)}/birlestir`, { kaynakEmirId: b.id, surum: await surumu(a.id), kaynakSurum: await surumu(b.id) }));
    assert.deepEqual([await katildigi(b), await sayim(b, 20), await halleri(a)], [a.id, [0, 0, adedi - 3, 3, 0], [[hedefAdedi, adedi - 3, 3], [0, 0, 0]]]);
    await yanYana(a, 30);
    const toplami = async (): Promise<number[]> => { const [duran, urun] = await halleri(a); return duran!.map((n, i) => n + urun![i]!); };
    await yaris(a, () => olur(karar(id, { karar: 'saglam', adet: 2 })), () => adimaSay(a, 30, 15));
    assert.deepEqual(await toplami(), [hedefAdedi + 2, adedi - 5, 3]);
    await olur(karar(id, { karar: 'saglam', adet: adedi - 5 }));
    assert.deepEqual(await toplami(), [17, 0, 3]);
  });

  // Ana işin 2'si, kolun 3'ü bekler; kol henüz katılmamıştır.
  const suren = async (): Promise<{ e: Emir; k: Emir }> => {
    const e = await op10Bitmis(), k = await kolu(e, 8);
    await yanYana(e, 20);
    await yanYana(k, 20);
    await yurut({ e, k }, 'e20+10 e20?+2 k20+4 k20?+3');
    return { e, k };
  };
  ikiSirada('K19d: ana işin kararı ile katılmamış kolun sayımı', async (yaris) => {
    const { e, k } = await suren();
    await yaris(k, () => kararVer(e, 20, 'ret'), () => adimaSay(k, 20, 1));
    assert.deepEqual(await halleri(e), [[15, 3, 2], [0, 0, 0]]);
  });
  ikiSirada('K19d: ana işin kararı ile katılmamış kolun sayımının azaltılması', async (yaris) => {
    const { e, k } = await suren();
    await yaris(k, () => kararVer(e, 20, 'ret'), () => adimaSay(k, 20, -1, true));
    assert.deepEqual(await halleri(e), [[14, 2, 2], [0, 0, 0]]);
  });
  ikiSirada('K19d: ana işin kararı ile kolun bitip katılması', async (yaris) => {
    const { e, k } = await suren();
    await adimaSay(k, 20, 1);
    await yaris(k, () => kararVer(e, 20, 'ret'), () => adimiBitir(k, 20));
    assert.equal(await katildigi(k), e.id);
    assert.deepEqual(await halleri(e), [[15, 3, 2], [0, 0, 0]]);
    await adimiBitir(e, 20);
    await adimaBasla(e, 30);
    await adimaSay(e, 30, 20);
    assert.deepEqual(await urunu(e), [15, 3, 2]);
    await kararVer(k, 20, 'ret');
    assert.deepEqual(await urunu(e), [15, 0, 5]);
  });
});
