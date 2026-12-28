import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import { yuvarlamaDisi } from './servis/miras.ts';

// 5443: önceki adımda da bu adımda da hurda yazılan işte sağlam, bu adımın hurdası ve önceki hurda ayrı ayrı yukarı yuvarlanır; üç yuvarlamanın
// toplamı eksik malzeme değildir. Malzemesi hesabı kadar olan iş son parçasına kadar sayılır, stok sıfıra iner, eksi satır ve uyarı çıkmaz.
// Dizide artı sağlam, eksi hurdadır. Her satır bir adımdır; bir parçalık ilk sayım adım açılırken yazılır.
type Dizisi = readonly (readonly number[])[];
describe('5443 iki adımda hurda ve yuvarlama (gerçek PostgreSQL)', () => {
  const t = hataliElleOrtami('stok_yuvarlama_iki_hurda');
  const { o, kanalSec, kur, dagit, basla, bitir, sayimYaz, say, hatali, karar, denkMi, uyarilar } = t;
  const adimiSay = async (e: number, op: number, dizi: readonly number[]): Promise<void> => {
    await basla(e, op);
    for (const [i, x] of dizi.entries()) {
      const adet = i === 0 ? x - 1 : Math.abs(x);
      if (adet > 0) await sayimYaz(e, adet, x < 0 ? 'hurda' : 'saglam');
    }
    await bitir(e);
  };
  const terminalde = async (kanal: 'ret' | 'terminal', is: () => Promise<void>): Promise<void> => {
    kanalSec(kanal);
    try { await is(); } finally { kanalSec('ret'); }
  };
  const TEK: readonly (readonly [string, number, string, Dizisi])[] = [
    ['0.0143', 20, '0.286', [[9, -2, 9], [9, -4, 5], [14]]],
    ['0.0143', 20, '0.286', [[18, -2], [14, -4], [12, -2]]],
    ['0.0143', 20, '0.286', [[9, -2, 9], [9, 5, -4], [10, -1, 3]]],
    ['0.0143', 20, '0.286', [[1, -2, 17], [1, -4, 13], [1, -1, 12]]],
    ['0.3333', 9, '3', [[4, -1, 4], [5, -1, 2], [6, -1]]],
    ['0.3333', 9, '3', [[4, -1, 4], [8], [7, -1]]],
    ['1.6667', 21, '35.001', [[21], [6, -2, 13], [5, -3, 11]]],
    ['0.0175', 25, '0.438', [[12, -1, 12], [10, -3, 11], [20, -1]]],
  ];
  for (const kanal of ['ret', 'terminal'] as const) for (const [birAdet, adet, stok, adimlar] of TEK) test(`${String(adet)} x ${birAdet}: ${adimlar.map((a) => a.join(' ')).join(' | ')} (${kanal})`, () => terminalde(kanal, async () => {
    const x = await kur({ adet, birAdet, stok });
    for (const [i, a] of adimlar.entries()) await adimiSay(x.id, (i + 1) * 10, a);
    await denkMi(x);
  }));

  // Her parti kendi hurdasını yazar; adımlar iş iş sayılır.
  const BOLUNEN: readonly (readonly [string, number, string, readonly number[], readonly Dizisi[]])[] = [
    ['0.0143', 20, '0.286', [9, 11], [[[8, -1], [7, -1], [6, -1]], [[5, -2, 4], [4, -2, 3], [6, -1]]]],
    ['0.3333', 9, '3', [4, 5], [[[3, -1], [2, -1], [2]], [[4, -1], [3, -1], [2, -1]]]],
    ['1.6667', 12, '20.001', [3, 4, 5], [[[2, -1], [1, -1], [1]], [[3, -1], [2, -1], [2]], [[4, -1], [3, -1], [3]]]],
  ];
  for (const kanal of ['ret', 'terminal'] as const) for (const [birAdet, adet, stok, bol, isler] of BOLUNEN) test(`${bol.join(' + ')} partiye bölünmüş ${birAdet}: her parti iki adımda hurda yazar (${kanal})`, () => terminalde(kanal, async () => {
    const x = await kur({ adet, birAdet, stok });
    const p = await dagit(x.id, [...bol]);
    for (const [i, op] of [10, 20, 30].entries()) for (const [n, e] of p.entries()) await adimiSay(e, op, isler[n]![i]!);
    await denkMi(x);
  }));

  // İlk adım bölünmeden sayılır ve hurda yazar, kalan sağlam partilere dağıtılır: ana işin hurdası partilerin adedinde yoktur. Çok küçük
  // birimde partiye bölmenin yuvarlaması bir binde bırakabilir (kalan).
  for (const kanal of ['ret', 'terminal'] as const) for (const [birAdet, adet, stok, ilk, bol, isler, kalan] of [
    ['1.6667', 10, '16.667', [1, -4, 5], [2, 2, 2], [[2], [1, -1], [2]]],
    ['0.0143', 19, '0.272', [11, -4, 4], [5, 5, 5], [[5], [3, -2], [4, -1]]],
    ['0.0033', 21, '0.07', [9, -4, 8], [9, 8], [[9], [5, -3]]],
    ['0.0175', 18, '0.315', [1, -3, 14], [5, 5, 5], [[3, -1, 1], [5], [2, -3]]],
    ['0.0014', 18, '0.026', [2, -2, 4, -2, 8], [7, 2, 5], [[7], [1, -1], [5]], 0.001],
  ] as const) test(`${String(adet)} x ${birAdet}: ${ilk.join(' ')} bölünmeden, sonra ${bol.join(' + ')} parti (${kanal})`, () => terminalde(kanal, async () => {
    const x = await kur({ adet, birAdet, stok });
    await adimiSay(x.id, 10, ilk);
    const p = await dagit(x.id, [...bol]);
    for (const [n, e] of p.entries()) await adimiSay(e, 20, isler[n]!);
    for (const [n, e] of p.entries()) await say(e, isler[n]!.reduce((t, a) => t + Math.max(0, a), 0), 0, 30);
    await denkMi(x, kalan);
  }));
  // Bir parti ötekiler başlamadan bütün adımlarını bitirir: ötekilerin hammaddesi boştadır ya da daha gelmemiştir.
  const ONDE = [
    ['0.3333', 14, '4.667', '1', [3, 11], [[2, -1], [2]]], ['0.0143', 20, '0.286', '0.215', [15, 5], [[14, -1], [14]]],
    ['0.0143', 16, '0.229', '0.186', [13, 3], [[5, -2, 6], [3, -6, 2]]], ['0.0033', 14, '0.047', '0.033', [10, 4], [[3, -4, 3], [2, -2, 2]]],
    ['0.0143', 23, '0.329', '0.215', [15, 8], [[3, -8, 4], [3, 4]]], ['0.0014', 21, '0.03', '0.007', [5, 16], [[1, -3, 1], [1, 1]]],
    ['0.0143', 21, '0.301', '0.086', [6, 2, 13], [[4, -2], [3, -1]]], ['0.0014', 21, '0.03', '0.023', [16, 5], [[11, -5], [3, -8]]],
  ] as const;
  for (const kanal of ['ret', 'terminal'] as const) for (const [birAdet, adet, stok, ilkin, bol, [op20, op30]] of ONDE) for (const gelmis of [true, false])
    test(`${bol.join(' + ')} parti, ${birAdet}: ilk parti öne geçer, ötekilerin hammaddesi ${gelmis ? 'boşta' : 'sonra gelir'} (${kanal})`, () => terminalde(kanal, async () => {
      const x = await kur({ adet, birAdet, stok: gelmis ? stok : ilkin });
      const [ilk, ...otekiler] = await dagit(x.id, [...bol]);
      await adimiSay(ilk!, 10, [bol[0]]);
      await adimiSay(ilk!, 20, op20);
      await adimiSay(ilk!, 30, op30);
      if (!gelmis) await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', $3::numeric - $4::numeric, now())", [x.ham, x.konum, stok, ilkin]);
      for (const [i, e] of otekiler.entries()) for (const op of [10, 20, 30]) await adimiSay(e, op, [bol[i + 1]!]);
      assert.deepEqual([Object.values(await t.stok(x.ham)).filter((m) => m < 0 || m > 0.001), uyarilar.splice(0)], [[], []]);
    }));
  test('öne geçen partinin parçası gerçekten eksikse ötekilerin boştaki hammaddesi onu örtmez', async () => {
    const x = await kur({ adet: 20, birAdet: '0.0143', stok: '0.5' });
    const [ilk] = await dagit(x.id, [15, 5]);
    await adimiSay(ilk!, 10, [15]);
    await adimiSay(ilk!, 20, [14, -1]);
    // Hurda, stokta kalan 0,014'ü aldı: bir binde yuvarlamanın payıdır, ikisi değildir.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 0.002 WHERE malzeme_id = $1 AND statu_id IS NOT NULL AND miktar > 0', [x.ham]);
    await assert.rejects(adimiSay(ilk!, 30, [14]), /eksik/);
  });
  test('ilk adımdan sonra bölünen işte bir partinin payı gerçekten eksilmişse o partinin sayımı durur', async () => {
    const x = await kur({ adet: 10, birAdet: '1.6667', stok: '16.667' });
    await adimiSay(x.id, 10, [1, -4, 5]);
    const p = await dagit(x.id, [2, 2, 2]);
    assert.deepEqual(Object.values(await t.stok(x.ham)), [10]);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 0.001 WHERE malzeme_id = $1', [x.ham]);
    await assert.rejects(async () => { for (const e of p) await say(e, 2, 0, 20); }, /eksik/);
  });

  // Hammaddesi yetmeyen hurda eksiğini sayılmış parçadan alır (4866); o pay sonraki adımın malzemesi sayılmaz.
  for (const [birAdet, adet, stok, ilk, bol, isler] of [
    ['0.3333', 12, '3.997', [10, -2], [6, 4], [[1, -5], [1, -3]]],
    ['0.0143', 19, '0.268', [15, -4], [7, 2, 6], [[3, -4], [1, -1], [1, -5]]],
  ] as const) test(`${String(adet)} x ${birAdet}, hammadde ${stok}: ilk adımın hurdası parçadan alınca gerçek eksik sonraki adımda durdurur`, async () => {
    const x = await kur({ adet, birAdet, stok });
    await adimiSay(x.id, 10, ilk);
    const p = await dagit(x.id, [...bol]);
    await assert.rejects(async () => {
      for (const [n, e] of p.entries()) await adimiSay(e, 20, isler[n]!);
      for (const [n, e] of p.entries()) await say(e, isler[n]![0], 0, 30);
    }, /eksik/);
  });

  // İkinci adımda ilk kez harcanan yan malzemeyi yalnız sağlam parça harcar (hurda taşınan parçayı düşürür): ne önceki adımın ne bu adımın
  // hurdası gerçek eksiği örter.
  const yanMalzemeli = async (stok: string): Promise<Dizi> => {
    const x = await kur({ adet: 20, stok: '100', adimlar: [{ op: 10, oncul: [], ham: '5' }, { op: 20, oncul: [10], ikinci: '0.0143' }, { op: 30, oncul: [20] }] });
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = $2 WHERE malzeme_id = $1', [x.ikinci, stok]);
    await say(x.id, 18, 2, 10);
    return x;
  };
  for (const dizi of [[9, -4, 5], [9, 5, -4]]) test(`iki adımda hurda yazan işte yan malzeme 14 sağlam parçaya tam yeter, 0,001 azı yetmez: ${dizi.join(' ')}`, async () => {
    const x = await yanMalzemeli('0.201');
    await adimiSay(x.id, 20, dizi);
    await say(x.id, 14, 0, 30);
    await denkMi(x); await denkMi(x, 0, x.ikinci);
    await assert.rejects(adimiSay((await yanMalzemeli('0.200')).id, 20, dizi), /0\.001 eksik/);
  });
  test('başlatma denetimi 18 parçalık yan malzemenin 0,001 eksiğini hurdadan önce de sonra da görür', async () => {
    const eksik = async (stok: string, hurda: boolean): Promise<number> => {
      const x = await yanMalzemeli(stok);
      const isEmriId = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [x.id]))!.id;
      if (hurda) { await basla(x.id, 20); await sayimYaz(x.id, 8); await sayimYaz(x.id, 4, 'hurda'); }
      return Number(await t.tx((db) => yuvarlamaDisi(db, { uretimEmriId: x.id, isEmriId }, { malzemeId: x.ikinci, statuId: null, hedefStatuId: null, birim: '0.0143' }, 1n, null)));
    };
    assert.deepEqual([await eksik('0.257', false), await eksik('0.257', true), await eksik('0.258', true)], [1, 1, 0]);
  });

  const ikinciAdimda = async (): Promise<Dizi> => {
    const x = await kur({ adet: 20, birAdet: '0.0143', stok: '0.286' });
    await say(x.id, 18, 2, 10);
    await basla(x.id, 20);
    return x;
  };
  test('ikinci adımın hurdası hatalı parça kararıyla yazılır; kalan parça önce ya da sonra sayılır', async () => {
    for (const once of [true, false]) {
      const x = await ikinciAdimda();
      await sayimYaz(x.id, 8);
      const h: Ayrilan = await hatali(x.id, 4);
      if (once) await karar(h, 'hurda');
      await sayimYaz(x.id, 5);
      if (!once) await karar(h, 'hurda');
      await bitir(x.id);
      await say(x.id, 14, 0, 30);
      await denkMi(x);
    }
  });
  test('ikinci adımın hurdası geri alınıp yeniden yazılınca da son parça sayılır', async () => {
    const x = await ikinciAdimda();
    await sayimYaz(x.id, 8); await sayimYaz(x.id, 4, 'hurda'); await sayimYaz(x.id, 5);
    await sayimYaz(x.id, -4, 'hurda'); await sayimYaz(x.id, 4, 'hurda');
    await bitir(x.id);
    await say(x.id, 14, 0, 30);
    await denkMi(x);
  });
  test('iki partili işte yalnız bir partinin yarı mamulü gerçekten eksikse o parti durur', async () => {
    const x = await kur({ adet: 20, birAdet: '0.0143', stok: '0.286' });
    const [a, b] = await dagit(x.id, [9, 11]);
    await say(a!, 8, 1, 10); await say(b!, 9, 2, 10);
    await say(a!, 7, 1, 20);
    const elde = await o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [b!, x.ham]);
    // Bölünen işlerin payı en çok üç binde olabilir; beş binde eksik onun dışındadır.
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar - 0.005 WHERE malzeme_id = $1 AND miktar = $2', [x.ham, elde[0]!.m]);
    await assert.rejects(adimiSay(b!, 20, [5, -2, 2]), /eksik/);
  });
  // OP 10'da önce sağlam sayılınca hurda bir binde eksik düşer: istasyonda o kadar fazla parça durur, onun gitmesi eksik değildir.
  test('gerçekten 0,001 eksilen yarı mamulde son sayım durur; terminalde eksi satır ve uyarı görünür kalır', async () => {
    for (const kanal of ['ret', 'terminal'] as const) await terminalde(kanal, async () => {
      const x = await ikinciAdimda();
      await sayimYaz(x.id, 8); await sayimYaz(x.id, 4, 'hurda');
      assert.deepEqual(Object.values(await t.stok(x.ham)), [0.071, 0.129]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 0.069 WHERE malzeme_id = $1 AND miktar = 0.071', [x.ham]);
      if (kanal === 'ret') await assert.rejects(sayimYaz(x.id, 5), /0\.003 eksik/);
      else {
        await sayimYaz(x.id, 5);
        assert.match(uyarilar.splice(0).join(), /0\.003 eksik; eksiye düştü/);
        assert.deepEqual(Object.values(await t.stok(x.ham)), [-0.003, 0.201]);
      }
    });
  });
});
