import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import { bekleyenEmirler } from './servis/uretim.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5023, K20: parça fasona gidip dönerken malzeme yeniden istenmez. Ölçü [brüt, verilen, stoktan, alınacak]; 9 adet x 5 kg. Veriler uydurmadır.
describe('5023 emre verilen: ikinci adımı fasonda olan iş (gerçek PostgreSQL)', () => {
  const t = verilenOrtami(fasonOrtami('verilen_fason'));
  const { isKur, say, verildi, gidis, donusYazildi, tamamla, sonaErdir, olcu, tx } = t;

  test('K20: gidiş, kısmi dönüş ve bitiş; elle verilen fasona giderken stoğa çevrilse de', async () => {
    for (const elle of [null, '10']) {
      const x = await isKur();
      if (elle !== null) await verildi(x.k, elle);
      await olcu(x.k, elle === null ? [45, 0, 45, 0] : [45, 10, 35, 0]);
      await say(x.k.id, 9);
      await olcu(x.k, [45, 45, 0, 0], 'OP10 bitti');
      assert.equal(await gidis(x, 9), 0);
      await olcu(x.k, [45, 45, 0, 0], 'fasonda');
      assert.deepEqual(await tx((db) => bekleyenEmirler(db, x.k.ham, new Set([x.k.id]))), [], '5028: mal kabulde ayrılmaz');
      await donusYazildi(x, 4);
      await olcu(x.k, [45, 45, 0, 0], 'kısmi dönüş');
      await donusYazildi(x, 5);
      await olcu(x.k, [45, 45, 0, 0], 'döndü');
      assert.equal(await tamamla(x), 200);
      await sonaErdir(x, 9);
    }
  });
});
