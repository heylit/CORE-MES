import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5087: kesirli birimde (1,6666 kg) elle verilen hammadde bütün partilere yeter: her parti fasona tam gider, tam döner, birkaç gramdan çok artmaz.
describe('5087 elle verilen kesirli malzeme, dağıtılmış iş ve fason (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_yuvarlama_elle');
  const TEK = [1, 1, 1, 1, 1, 1, 1, 1, 1];
  for (const [kanal, elle, bol, ters] of [
    ['ret', '15', TEK, false], ['ret', '15', [1, 1, 1, 1, 1, 4], true], ['ret', '5', TEK, false], ['ret', '5', [1, 1, 1, 1, 1, 4], false],
    ['terminal', '5', TEK, true], ['terminal', '15', [1, 1, 1, 1, 1, 4], false],
  ] as const) test(`${kanal}: 15 kg'ın ${elle} kg'ı elle, ${bol.join(' + ')} parti${ters ? ', sondan başa gider' : ''}`, async () => {
    t.kanalSec(kanal);
    try {
      const x = await t.isKur({ fasonOp: 20, birAdet: '1.6666', stok: '15' });
      await t.verildi(x.k, elle);
      await t.say(x.k.id, 9);
      const isler = await Promise.all((await t.dagit(x.k.id, [...bol])).map(async (id, i) => ({ id, adet: bol[i]!, y: { ...x, isEmriId: await t.adimi(id, 20) } })));
      for (const { y, adet } of ters ? [...isler].reverse() : isler) assert.equal(await t.gidis(y, adet), 0, 'taşınamayan parça');
      for (const { id, y, adet } of isler) {
        await t.donusYazildi(y, adet);
        assert.equal(await t.tamamla(y), 200);
        await t.istasyonaAl(x);
        await t.say(id, adet);
      }
      const kalan = Object.values(await t.stok(x.k.ham));
      assert.ok(kalan.every((m) => m > 0 && m <= 0.005), JSON.stringify(kalan));
      assert.deepEqual(t.uyarilar.splice(0), []);
    } finally { t.kanalSec('ret'); }
  });
  // 5101: ilk partide ilk adımda bir parça hurda. Partinin kendi payından giden malzeme ötekine bırakılmak için kısılmaz; dönüşten sonra sayım durmaz.
  for (const [kanal, elle, ters] of [['ret', '5', false], ['terminal', '5', true], ['ret', '15', true]] as const) test(`${kanal}: ${elle} kg elle, 4 + 5 parti, ilk partide bir hurda${ters ? ', sondan başa gider' : ''}`, async () => {
    t.kanalSec(kanal);
    try {
      const x = await t.isKur({ fasonOp: 20, birAdet: '1.6666', stok: '15' });
      await t.verildi(x.k, elle);
      const [ilk, son] = await t.dagit(x.k.id, [4, 5]);
      await t.say(ilk!, 3, 1);
      await t.say(son!, 5);
      const isler = [{ id: ilk!, adet: 3, y: { ...x, isEmriId: await t.adimi(ilk!, 20) } }, { id: son!, adet: 5, y: { ...x, isEmriId: await t.adimi(son!, 20) } }];
      for (const { y, adet } of ters ? [...isler].reverse() : isler) assert.equal(await t.gidis(y, adet), 0, 'taşınamayan parça');
      for (const { id, y, adet } of isler) {
        await t.donusYazildi(y, adet);
        assert.equal(await t.tamamla(y), 200);
        await t.istasyonaAl(x);
        await t.say(id, adet);
      }
      assert.deepEqual(Object.values(await t.stok(x.k.ham)), []);
      assert.deepEqual(t.uyarilar.splice(0), []);
    } finally { t.kanalSec('ret'); }
  });
});
