import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';

// 5443: ikinci adım fasondaysa: OP 10'da da fason dönüşünde de hurda (kırmızı) çıkan küsuratlı iş, dönüş iki kısımda gelse de durmadan biter.
describe('5443 iki adımda hurda ve fason (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_yuvarlama_iki_hurda_fason');
  const { o } = t;
  for (const [birAdet, adet, stok, h1, donusler] of [
    ['0.0143', 20, '0.286', 2, [[8, 1], [6, 3]]], ['0.3333', 9, '3', 1, [[3, 1], [3, 1]]], ['1.6667', 17, '28.334', 3, [[4, 2], [7, 1]]],
  ] as const) test(`${String(adet)} x ${birAdet}: OP 10'da ${String(h1)} hurda, fasondan ${donusler.map(([s, k]) => `${String(s)} sağlam ${String(k)} kırmızı`).join(', sonra ')}`, async () => {
    const x = await t.isKur({ kontrol: 'karantina', adet, birAdet, stok });
    await t.karantinaAc();
    await t.say(x.k.id, adet - h1, h1, 10);
    assert.equal(await t.gidis(x, adet - h1), 0, 'taşınamayan parça');
    for (const [serbest, red] of donusler) {
      await t.donusYazildi(x, serbest + red);
      await t.fasonKarari(x, { serbest, red });
    }
    await t.istasyonaAl(x);
    const saglam = donusler.reduce((n, [s]) => n + s, 0);
    await t.say(x.k.id, saglam, 0, 30);
    // Yalnız karantinadaki kırmızı parça kalır; öteki yerde ne artı ne eksi satır vardır.
    const kirmizi = donusler.reduce((n, [, r]) => n + r, 0) * Number(birAdet);
    const [kalan, ...fazla] = await t.stokOzeti(x);
    assert.deepEqual([kalan!.slice(0, 3), fazla, t.uyarilar.splice(0)], [['EP-KRN', 20, 'red'], [], []]);
    assert.ok(Math.abs(kalan![3] - kirmizi) < 0.002, String(kalan![3]));
  });

  test('5430: 300 x 0,0033 çubuk fasona iki kez gider, üç kez döner; hiçbir parça taşınamadı denmez, iş biter', async () => {
    const x = await t.isKur({ adet: 300, birAdet: '0.0033', stok: '0.99', birim: 'adet' });
    await t.say(x.k.id, 298, 2, 10);
    assert.deepEqual([await t.gidis(x, 75), await t.gidis(x, 223)], [0, 0]);
    const siparisSatirId = await t.hizmetSiparisi(x.firma);
    await o().sahip.sorgu('UPDATE satin_alma_siparis_satiri SET miktar = 298 WHERE id = $1', [siparisSatirId]);
    for (const n of [1, 74, 223]) await t.donusYazildi(x, n, { siparisSatirId });
    assert.equal(await t.tamamla(x), 200);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 298, 0, 30);
    await t.denkMi(x.k);
    assert.deepEqual(t.uyarilar.splice(0), []);
  });
});
