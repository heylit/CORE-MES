import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { malzemesizIlkAdimOrtami, ONCULLU, type Is, type Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { adimCiktisiCozucusuKaydet } from './servis.ts';
import { elleVerilenleriOku } from './servis/uretim-hazirligi.ts';

// 5483, 5492: öncüllü ve dallı rotada malzeme dalın ilk operasyonunda yazılı değilse de iş, malzemesi dal başında olan eşiyle aynı stoğu bırakır.
const IKI_DAL: Rota = {
  ad: 'iki dal', malzemesiz: [10],
  adimlar: [{ op: 10, dal: 'A', oncul: [] }, { op: 20, dal: 'A', ham: '5', oncul: [10] }, { op: 30, dal: 'B', ikinci: '2', oncul: [] }, { op: 40, oncul: [20, 30] }],
};
const AYRILAN: Rota = {
  ad: 'ortak baştan ayrılan dallar', malzemesiz: [10],
  adimlar: [{ op: 10, dal: 'A', oncul: [] }, { op: 20, dal: 'A', ham: '5', oncul: [10] }, { op: 30, dal: 'B', ikinci: '2', oncul: [10] }, { op: 40, oncul: [20, 30] }],
};
const GEC: Rota = {
  ad: 'iki dalda da malzeme geç', malzemesiz: [10, 15, 30],
  adimlar: [
    { op: 10, dal: 'A', oncul: [] }, { op: 15, dal: 'A', oncul: [10] }, { op: 20, dal: 'A', ham: '5', oncul: [15] },
    { op: 30, dal: 'B', oncul: [] }, { op: 35, dal: 'B', ikinci: '2', oncul: [30] }, { op: 40, oncul: [20, 35] },
  ],
};
// Dal, ana hatta malzeme girdikten sonra ayrılır; ana hattın parçası dala geçmez.
const YAN_DAL: Rota = {
  ad: 'ana hattan sonra ayrılan dal', malzemesiz: [30],
  adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, { op: 30, dal: 'B', oncul: [10] }, { op: 40, dal: 'B', ikinci: '2', oncul: [30] }, { op: 50, oncul: [20, 40] }],
};
describe('stok: dallı rotada malzemesiz dal başı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = malzemesizIlkAdimOrtami('stok_malzemesiz_dal_basi');
  const { sayAdim, duzelt, oplar, eslesir, o } = t;
  const sonOp = (r: Rota): number => oplar(r).at(-1)!;
  const urun = async (x: Is): Promise<number> => (await o().sahip.tek<{ m: number }>(
    'SELECT COALESCE(sum(b.miktar), 0)::float8 AS m FROM stok_bakiye b JOIN uretim_emri e ON e.malzeme_no = b.malzeme_id WHERE e.id = $1', [x.id]))!.m;
  const kanalda = async (kanal: 'ret' | 'terminal', fn: () => Promise<unknown>): Promise<void> => { t.kanalSec(kanal); try { await fn(); } finally { t.kanalSec('ret'); } };

  for (const rota of [ONCULLU, IKI_DAL, AYRILAN, GEC, YAN_DAL]) {
    for (const kanal of ['ret', 'terminal'] as const) test(`${rota.ad}: parça parça sayım ve azaltma (${kanal})`, () => kanalda(kanal, () => eslesir(rota, '100', [
      ...oplar(rota).filter((op) => op < sonOp(rota)).map((op) => (y: Is) => sayAdim(y, op, [4, 5])), (y) => duzelt(y, 20, -2), (y) => sayAdim(y, sonOp(rota), [4, 3]),
    ])));
    test(`${rota.ad}: malzeme operasyonunda hurda`, async () => { await eslesir(rota, '100', oplar(rota).map((op) => (y: Is) => sayAdim(y, op, [op === 20 || op === sonOp(rota) ? 8 : 9], op === 20 ? 1 : 0))); });
    test(`${rota.ad}: 20 kg önceden elle verilmiş`, async () => { await eslesir(rota, '100', [async (y) => { await t.verildi(y, '20'); }, ...oplar(rota).map((op) => (y: Is) => sayAdim(y, op, [4, 5]))]); });
    // Kol kendi parçasını, iş kalanını sayar; birleşen iş malzemeyi bir kez kullanmış olur.
    for (const [i, op] of oplar(rota).filter((p) => p < sonOp(rota)).entries()) test(`${rota.ad}: OP ${String(op)} öncesinden kol ayrılır`, async () => {
      const x = await t.isAc(rota, '100', false), kol = await t.kolAyir(x.id, i + 1, 4, sonOp(rota));
      const kolda = new Set((await o().sahip.sorgu<{ n: number }>('SELECT op_no AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [kol])).map((a) => a.n));
      for (const p of oplar(rota)) {
        if (kolda.has(p)) await sayAdim(x, p, [4], 0, kol);
        await sayAdim(x, p, [kolda.has(p) ? 5 : 9]);
      }
      assert.deepEqual([await t.toplam(x.ham), await t.toplam(x.ikinci), await urun(x)], [55, 0, 9]);
    });
  }

  // Malzemesiz dal başında bozulan parça, dalda ondan sonra giren malzemeden gider.
  for (const rota of [ONCULLU, IKI_DAL]) for (const elle of [undefined, '45'] as const) test(`${rota.ad}: dal başında hurda${elle === undefined ? '' : ', malzeme elle verilmiş'}`, async () => {
    const x = await t.isAc(rota, elle === undefined ? '45' : '90', false);
    if (elle !== undefined) await t.verildi(x, elle);
    await sayAdim(x, 10, [8], 1);
    // Başlatma denetimi ve İş malzemeleri, bozulan parçaya giden malzemeyi elle verilenden düşülmüş görür.
    if (elle !== undefined) assert.equal((await o().vt.okumaTx((db) => elleVerilenleriOku(db, [x.id]))).girdi(x.id, x.ham)?.sayilan, 5000n);
    for (const op of oplar(rota).slice(1)) await sayAdim(x, op, [8]);
    assert.equal(await urun(x), 8);
    await t.denkMi(x, elle === undefined ? 0 : 45);
  });
  for (const elle of [undefined, '45'] as const) {
    const ac = async (): Promise<Is> => { const x = await t.isAc(ONCULLU, '45', false); if (elle !== undefined) await t.verildi(x, elle); return x; };
    const elleAdi = elle === undefined ? '' : ', malzeme elle verilmiş';
    for (const op of [10, 20]) for (const karar of ['kabul', 'rework', 'hurda'] as const) test(`${ONCULLU.ad}: OP ${String(op)} hatalısı, ${karar}${elleAdi}`, async () => {
      const x = await ac(), kalan = karar === 'hurda' ? 5 : 9;
      if (op === 20) await sayAdim(x, 10, [9]);
      const [h] = await t.hataliylaBitir(x.id, 5, 4);
      await t.karar(h!, karar);
      if (h!.kolAcildi) await t.kalaniSay(h!.kol, 4);
      await t.kalaniSay(x.id, kalan);
      assert.equal(await urun(x), kalan);
      await t.denkMi(x);
    });
    test(`${ONCULLU.ad}: iki ayrı hatalı, kalan parça ileri gider${elleAdi}`, async () => {
      const x = await ac();
      const a = await t.hataliylaKolsuz(x.id, 2), b = await t.hatali(x.id, 1), c = await t.hatali(x.id, 6);
      await t.karar(b, 'hurda');
      await t.karar(c, 'kabul');
      await t.kalaniSay(x.id, 6);
      await t.karar(a, 'kabul');
      await t.kalaniSay(a.kol, 2);
      assert.equal(await urun(x), 8);
      await t.denkMi(x);
    });
  }

  // Üründe iki parça çıkan dalda bozulan parça yarım ürünlük malzeme götürür: 4 parça 10 kg.
  test('çarpanı 2 olan dalın başında hurda: elle verilenden parçanın payı kadar kullanılmış okunur ve geri alınamaz', async () => {
    const rota: Rota = {
      ad: 'iki dal, çarpan 2', malzemesiz: [10],
      adimlar: [{ op: 10, dal: 'A', carpan: 2, oncul: [] }, { op: 20, dal: 'A', carpan: 2, ham: '5', oncul: [10] }, { op: 30, dal: 'B', ikinci: '2', oncul: [] }, { op: 40, oncul: [20, 30] }],
    };
    const x = await t.isAc(rota, '90', false), h = await t.verildi(x, '90');
    await sayAdim(x, 10, [14], 4);
    assert.equal((await o().vt.okumaTx((db) => elleVerilenleriOku(db, [x.id]))).girdi(x.id, x.ham)?.sayilan, 10_000n);
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
    assert.equal(c.durum, 409);
    assert.match(c.govde.mesaj!, /10 kg kadarı sayımda kullanıldı; en çok 80 kg/);
  });

  for (const [ad, ham] of [['malzemesi sonra giren', '5'], ['hiç malzemesi olmayan', undefined]] as const) test(`${ad} dalın başındaki operasyonun çıktı kartı stoğa girer, sonraki operasyon onu alır`, async () => {
    const rota: Rota = {
      ad, malzemesiz: [],
      adimlar: [{ op: 10, dal: 'A', oncul: [] }, { op: 20, dal: 'A', ...(ham === undefined ? {} : { ham }), oncul: [10] }, { op: 30, dal: 'B', ham: '2', oncul: [] }, { op: 40, oncul: [20, 30] }],
    };
    const x = await t.isAc(rota, '100', false), oku = async (): Promise<number[]> => [await t.toplam(x.ikinci), await t.toplam(x.ham), await urun(x)];
    const once = await t.toplam(x.ikinci), kalan = ham === undefined ? 86 : 51;
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.uretimEmriId === x.id && g.opNo === 10 ? x.ikinci : null));
    try {
      await sayAdim(x, 10, [4, 5]);
      assert.deepEqual(await oku(), [once + 9, 100, 0]);
      await duzelt(x, 10, -2);
      assert.deepEqual(await oku(), [once + 7, 100, 0]);
      for (const op of [20, 30, 40]) await sayAdim(x, op, [7]);
      assert.deepEqual(await oku(), [once, kalan, 7]);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });
  // Yan dalın çıktısı: önünde ana hattın malzemesi olsa da dalda parça bu operasyonda başlar; girer, dalda ilerler ve birleşmede düşer.
  for (const [ad, yan, ciktili] of [['ilk', [30, 40], 30], ['ikinci', [30, 40, 45], 40]] as const) test(`ana hattan sonra ayrılan dalın ${ad} operasyonundaki çıktı kartı girer ve düşer, iş bitince yalnız ürün kalır`, async () => {
    const rota: Rota = {
      ad, malzemesiz: [],
      adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 20, oncul: [10] }, ...yan.map((op, i) => ({ op, dal: 'B', oncul: [i === 0 ? 10 : yan[i - 1]!] })), { op: 50, oncul: [20, yan.at(-1)!] }],
    };
    const x = await t.isAc(rota, '45', false), once = await t.toplam(x.ikinci);
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.uretimEmriId === x.id && g.opNo === ciktili ? x.ikinci : null));
    try {
      t.uyarilar.splice(0);
      for (const op of oplar(rota)) {
        await sayAdim(x, op, [4, 5]);
        assert.equal(await t.toplam(x.ikinci), op >= ciktili && op < 50 ? once + 9 : once, `OP ${String(op)}`);
      }
      assert.deepEqual([await t.toplam(x.ham), await urun(x), t.uyarilar.splice(0)], [0, 9, []]);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });
});
