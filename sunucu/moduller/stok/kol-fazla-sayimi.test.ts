import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Ad } from './kol-fazla-ortak.test.ts';
import { kolFazlaOrtami } from './kol-fazla-ortak.test.ts';

describe('stok: bölünen işte fazla sayımın eksisi yalnız sayanındır (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { alinan, alindi, almadanSay, bakiye, basla, bitir, denetle, denge, gecti, girissiz, hepsiSay, kolAyir, kur, say, yer, yolla } = kolFazlaOrtami('stokkolfazla');
  test('K1, K2: kol bir fazla sayar; kardeşi, üstü ve öteki iş hangi sırayla sayarsa saysın kendi parçasını alır', async () => {
    for (const sira of [['kol', 'kardes', 'ust', 'c'], ['kol', 'c', 'ust', 'kardes'], ['ust', 'kol', 'kardes', 'c']] as const) {
      const { e } = await kur();
      await hepsiSay(e, sira, { kol: 1 });
      await denetle(e, { kol: 1 }, sira.join());
      await denge();
    }
  });
  test('K3, E2: üst fazla sayınca da, iki emir birden fazla sayınca da eksi yalnız onlarındır', async () => {
    for (const fazla of [{ ust: 1 }, { kol: 2, kardes: 1 }] as Partial<Record<Ad, number>>[]) {
      const { e } = await kur();
      await hepsiSay(e, ['ust', 'kol', 'kardes', 'c'], fazla);
      await denetle(e, fazla, JSON.stringify(fazla));
    }
  });
  test('K8: başka iş de eksideyken fazla sayan kol kardeşini kesmez', async () => {
    const { e } = await kur({ baskaEksi: true });
    await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], { kol: 1 });
    await denetle(e, { kol: 1 }, 'başka iş ekside');
  });
  test('K4: fazla sayan kol adımını bitirip eksisi üste geçse de üst kendi üçünü lotuyla sayar', async () => {
    const { e } = await kur();
    await almadanSay(e.kol, 4);
    await bitir(e.kol.id);
    await almadanSay(e.kardes, 2);
    await bitir(e.kardes.id);
    await almadanSay(e.ust, 3);
    const l = [await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)];
    assert.deepEqual(l, [[3, 0], [3, 1], [2, 0]]);
    await denge();
  });
  test('E3: fazlanın biri hurdaysa da eksi yalnız o koldadır', async () => {
    const { e } = await kur();
    await basla(e.kol.id);
    await say(e.kol.id, 1, 'hurda');
    await say(e.kol.id, 3);
    await hepsiSay(e, ['kardes', 'ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'hurda');
  });
  test('E1: üstün teslim alınan parçası fazla sayan kolun eksisini kapatmaz', async () => {
    const { e, ist, l } = await kur();
    await almadanSay(e.kardes, 4);
    await alindi(await gecti(yolla(e.ust.id, 2, l, { istasyonId: ist.id })), 2);
    assert.deepEqual([await alinan(e.kardes), await bakiye(yer.freze.konum, l)], [[2, 2], 2]);
    await hepsiSay(e, ['kol', 'ust', 'c'], {});
    await denetle(e, { kardes: 2 }, 'üst getirmiş');
    await denge();
  });
  test('K9: fazla sayım düzeltilince yalnız kolun eksisi kapanır', async () => {
    const { e } = await kur();
    await hepsiSay(e, ['kol', 'kardes', 'ust', 'c'], { kol: 1 });
    await say(e.kol.id, -1);
    await denetle(e, {}, 'düzeltildi');
    assert.equal(await bakiye(yer.freze.konum, null), 0);
    await denge();
  });
  test('E7: kol fazla, kardeşi payı kadar aynı anda sayar', async () => {
    const { e } = await kur();
    for (const n of ['kol', 'kardes'] as const) await basla(e[n].id);
    await Promise.all([say(e.kol.id, 4), say(e.kardes.id, 2)]);
    await hepsiSay(e, ['ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'aynı anda');
  });
  test('K7: kolun kolu fazla sayınca kolun, üstün ve kardeşin parçası onlarındır', async () => {
    const { e } = await kur({ kolAdimi: true });
    const torun = await girissiz({ ...e.kol, id: await kolAyir(e.kol.id, 1) });
    await almadanSay(torun, 2);
    for (const [n, adet] of [['kol', 2], ['kardes', 2], ['ust', 3], ['c', 3]] as const) await almadanSay(e[n], adet);
    assert.deepEqual([await alinan(torun), await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust), await alinan(e.c)], [[1, 1], [2, 0], [2, 0], [3, 0], [3, 0]]);
    await denge();
  });
});
