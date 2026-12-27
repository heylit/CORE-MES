import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { kolFazlaOrtami } from './kol-fazla-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5092: hepsi ya da bir kısmı teslim almadan saymışken fazla sayan, ötekilerin karşılığını almaz.
for (const bolum of [0, 1]) describe(`stok: bölünen işte teslim almadan sayım varken fazla sayan ötekilerin parçasını almaz, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const { alinan, almadanSay, denetle, denge, getir, getirebildigi, hepsiSay, kisi, kolAyir, kur, PAY, statu, tx, yer } = kolFazlaOrtami(`stokkolfazlaalmadan_${bolum}`);
  test('F1: hepsi teslim almadan saymışken fazla sayanın eksisi, parçalar hangi sırayla gelirse gelsin ötekilerin karşılığını almaz', async () => {
    for (const [fazla, gelis] of [['kol', ['kol', 'kardes', 'ust']], ['kol', ['ust', 'kardes', 'kol']], ['kardes', ['kardes', 'kol', 'ust']], ['ust', ['ust', 'kol', 'kardes']]] as const) {
      const { e, ist, l } = await kur({ girisli: true });
      await hepsiSay(e, ['kol', 'kardes', 'ust'], { [fazla]: 1 });
      for (const n of gelis) await getirebildigi(e[n], PAY[n], ist, l);
      await getir(e.c, 3, ist, l);
      await almadanSay(e.c, 3);
      await denetle(e, { [fazla]: 1 }, `${fazla}: ${gelis.join()}`);
      await denge();
    }
  });
  test('F1: üst almadan fazla saymışken henüz saymamış kolların parçası üstün eksisini kapatmaz', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await almadanSay(e.ust, 4);
    for (const n of ['ust', 'kol', 'kardes', 'c'] as const) await getirebildigi(e[n], PAY[n], ist, l);
    await hepsiSay(e, ['kol', 'kardes', 'c'], {});
    await denetle(e, { ust: 1 }, 'yalnız üst saymış');
    await denge();
  });
  test('F1: kolun kolu da almadan saymışken kolun fazlası onun karşılığını almaz', async () => {
    const { e, ist, l } = await kur({ girisli: true, kolAdimi: true });
    const torun = { ...e.kol, id: await kolAyir(e.kol.id, 1) };
    await almadanSay(e.kol, 3);
    await almadanSay(torun, 1);
    await almadanSay(e.kardes, 2);
    for (const [x, n] of [[e.kol, 2], [torun, 1], [e.kardes, 2], [e.ust, 3]] as const) await getir(x, n, ist, l);
    await almadanSay(e.ust, 3);
    assert.deepEqual([await alinan(e.kol), await alinan(torun), await alinan(e.kardes), await alinan(e.ust)], [[2, 1], [1, 0], [2, 0], [3, 0]]);
    await denge();
  });
  test('F1: ailenin bir parçası reddedilmişse eksi, fazla sayım ile reddedilen kadardır', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'red', miktar: 1000n, aciklama: 'ORN' }));
    await hepsiSay(e, ['kol', 'kardes', 'ust'], { kol: 1 });
    await getirebildigi(e.kol, 3, ist, l);
    await getirebildigi(e.kardes, 2, ist, l);
    await getirebildigi(e.ust, 2, ist, l);
    const l3 = [await alinan(e.kol), await alinan(e.kardes), await alinan(e.ust)];
    assert.deepEqual([l3.reduce((t, x) => t + x[0], 0), l3.reduce((t, x) => t + x[1], 0), l3[0]![1] >= 1], [7, 2, true], JSON.stringify(l3));
    await denge();
  });
  test('F1: üç emir birden almadan fazla sayınca her birinin eksisi kendi fazlası kadardır', async () => {
    const fazla = { kol: 1, kardes: 2, ust: 1 };
    for (const sira of [['kol', 'kardes', 'ust'], ['ust', 'kardes', 'kol']] as const) {
      const { e, ist, l } = await kur({ girisli: true });
      await hepsiSay(e, sira, fazla);
      for (const n of sira) await getirebildigi(e[n], PAY[n], ist, l);
      await getir(e.c, 3, ist, l);
      await almadanSay(e.c, 3);
      await denetle(e, fazla, sira.join());
      await denge();
    }
  });
});
