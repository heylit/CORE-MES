import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kolFazlaOrtami } from './kol-fazla-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { rezerveDegistir } from './servis/uretim.ts';

describe('stok: bölünen işte fazla sayımın eksisi yalnız sayanındır; gönderilen, ayrılan ve reddedilen parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { alinan, alindi, almadanSay, bakiye, basla, denetle, denge, gecti, getir, hepsiSay, isAc, istek, kisi, kolAyir, kur, olur, PAY, say, statu, tx, yer, yolla } = kolFazlaOrtami('stokkolfazlagonderilen');
  test('K10: fazla sayan kolun eksisi için kardeşinin parçası gönderilemez', async () => {
    const { e, ist, l } = await kur();
    await almadanSay(e.kol, 4);
    const r = await yolla(e.kol.id, 1, l, { istasyonId: ist.id });
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    await alindi(await gecti(yolla(e.kardes.id, 2, l, { istasyonId: ist.id })), 2);
    assert.deepEqual([await alinan(e.kol), await bakiye(yer.freze.konum, l)], [[3, 1], 2]);
    await hepsiSay(e, ['kardes', 'ust', 'c'], {});
    await denetle(e, { kol: 1 }, 'gönderilmiş');
  });
  test('E9: kardeşinin kaldırılan ayrılanı fazla sayan kola geçmez', async () => {
    const { e } = await kur();
    await almadanSay(e.kol, 4);
    const k = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.kardes.id, miktar: '1', neden: 'Deneme' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.deepEqual(await alinan(e.kol), [3, 1]);
    for (const n of ['ust', 'c'] as const) await almadanSay(e[n], 3);
    assert.deepEqual([await alinan(e.ust), await alinan(e.c), await alinan(e.kol)], [[3, 0], [3, 0], [3, 1]]);
    await denge();
  });
  test('fazla sayım yokken üstün getirdiği parça kollara ayrılmış sayılmaz', async () => {
    for (const dilimler of [[3], [1, 2]]) {
      const { e, ist, l } = await kur({ girisli: true });
      await basla(e.ust.id);
      for (const n of dilimler) { await getir(e.ust, n, ist, l); await say(e.ust.id, n); }
      for (const n of ['kol', 'kardes', 'c'] as const) { await getir(e[n], PAY[n], ist, l); await almadanSay(e[n], PAY[n]); }
      await denetle(e, {}, dilimler.join());
      await denge();
    }
  });
  test('üst saydıktan sonra bir parçası reddedilirse eksi bir parçayı geçmez', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await getir(e.ust, 3, ist, l);
    await almadanSay(e.ust, 3);
    const yonetici = await kisi('yonetici');
    await tx((db) => kaliteDegistir(db, yonetici.id, { malzemeId: yer.hm, konumId: ist.konum, partiId: l, statuId: statu.get(10)!, uretimEmriId: e.ust.id, kaynak: 'serbest', hedef: 'red', miktar: 1000n, aciklama: 'ORN' }));
    await almadanSay(e.kol, 3);
    await getir(e.kol, 2, ist, l);
    await getir(e.kardes, 2, ist, l);
    await almadanSay(e.kardes, 2);
    assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 0], [2, 1], [2, 0]]);
    await denge();
  });
  test('kardeşe başka işten fazladan parça ayrılmışken kolun haklı eksisi kapanır', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.c.id, miktar: '1', neden: 'Deneme' }));
    // Rezerve ucu deneme ürününün rotasını tanımaz; aynı yazım servisle yapılır. Uç gibi, yalnız ayrılmamış kadarı ayrılır.
    await tx((db) => rezerveDegistir(db, { malzemeId: yer.hm, statuId: statu.get(10)!, uretimEmriId: e.kardes.id, fark: 1000n }));
    await almadanSay(e.kol, 3);
    await getir(e.ust, 3, ist, l);
    await getir(e.kardes, 2, ist, l);
    await almadanSay(e.ust, 3);
    await almadanSay(e.kardes, 2);
    assert.deepEqual([await alinan(e.kol), await alinan(e.ust), await alinan(e.kardes)], [[3, 0], [3, 0], [2, 0]]);
    await denge();
  });
  test('boşta kalan parça iki bölünmüş işe birden sayılmaz; ikinci işin fazla sayan kolu kardeşini kesmez', async () => {
    const { e, ist, l } = await kur({ girisli: true });
    const b = await isAc(8, ist, l);
    const bKol = { ...b, id: await kolAyir(b.id, 3) };
    const bKardes = { ...b, id: await kolAyir(b.id, 2) };
    await olur(istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId: yer.hm, statuId: statu.get(10), uretimEmriId: e.c.id, miktar: '1', neden: 'Deneme' }));
    await tx((db) => rezerveDegistir(db, { malzemeId: yer.hm, statuId: statu.get(10)!, uretimEmriId: e.kardes.id, fark: 1000n }));
    await almadanSay(e.kol, 4);
    await almadanSay(bKol, 4);
    for (const [x, n] of [[e.ust, 3], [e.kardes, 2], [b, 3], [bKardes, 2]] as const) { await getir(x, n, ist, l); await almadanSay(x, n); }
    assert.deepEqual([await alinan(e.ust), await alinan(e.kol), await alinan(e.kardes)], [[3, 0], [3, 1], [2, 0]]);
    assert.deepEqual([await alinan(b), await alinan(bKol), await alinan(bKardes)], [[3, 0], [3, 1], [2, 0]]);
    await denge();
  });
});
