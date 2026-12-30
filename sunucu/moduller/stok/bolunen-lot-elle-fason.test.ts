import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { elleFasonOrtami } from './bolunen-lot-elle-fason-ortak.test.ts';

// 5607: elle malzeme verilip bölünen işin partisi fasona gider. Parça gidişten sayıma kadar partinin kendi lotundadır; stokta artık kalmaz.
// Veriler uydurmadır.
describe('elle malzeme verilip bölünen işin fason dönüşü (lot akışı açık)', () => {
  const t = elleFasonOrtami('stok_bolunen_elle_fason');
  const { dagit, say, gidis, donusYazildi, tamamla, kolIsi, lotlar, kartlar, eskiGibi, kurIki: kur, bitirIki: bitir } = t;

  for (const kanal of ['ret', 'terminal'] as const) describe(`sayım kanalı: ${kanal}`, () => {
    t.kanaliAyarla(kanal);
    for (const elle of ['45', '10']) for (const once of [true, false]) for (const eski of [false, true]) {
      test(`elle ${elle} kg, ilk operasyondan ${once ? 'önce' : 'sonra'} bölünmüş, ${eski ? 'düzeltmeden önceki' : 'yeni'} gidiş: iki parti döner, sayar, stokta artık kalmaz`, async () => {
        const g = await kur(elle, once);
        const gonder = async (): Promise<void> => { assert.deepEqual([await gidis(g.xa, 5), await gidis(g.xb, 4)], [0, 0]); };
        if (eski) await eskiGibi(g.x, gonder); else await gonder();
        if (elle === '45') assert.deepEqual(await lotlar(g.x), eski ? [[g.x.k.id, 'firma', 'serbest', 45]] : [[g.a, 'firma', 'serbest', 25], [g.b, 'firma', 'serbest', 20]]);
        await donusYazildi(g.xa, 5);
        if (elle === '45') assert.deepEqual(await lotlar(g.x), [...eski ? [[g.x.k.id, 'firma', 'serbest', 20]] : [], [g.a, 'giris', 'serbest', 25], ...eski ? [] : [[g.b, 'firma', 'serbest', 20]]]);
        await donusYazildi(g.xb, 4);
        await bitir(g);
      });
    }
  });

  for (const eski of [false, true]) test(`kısım kısım gidiş ve dönüş, ${eski ? 'düzeltmeden önceki' : 'yeni'} gidiş: parti tek kart alır, kart partinin adedini yazar`, async () => {
    const g = await kur();
    const gonder = async (): Promise<void> => { await gidis(g.xa, 3); await gidis(g.xa, 2); await gidis(g.xb, 4); };
    if (eski) await eskiGibi(g.x, gonder); else await gonder();
    await donusYazildi(g.xa, 1); await donusYazildi(g.xa, 4); await donusYazildi(g.xb, 4);
    assert.deepEqual([await kartlar(g.a), await kartlar(g.b)], [[5], [4]]);
    await bitir(g);
  });
  test('gidiş sıfıra düzeltilip yeniden yazılır: parça partinin lotunda kalır, iş kapanır', async () => {
    const g = await kur();
    await gidis(g.xa, 5);
    const c = await t.gidisDuzelt(g.xa, 0);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await lotlar(g.x), [[g.a, 'istasyon', 'serbest', 25]]);
    assert.equal(await gidis(g.xa, 5), 0);
    await gidis(g.xb, 4);
    await donusYazildi(g.xa, 5); await donusYazildi(g.xb, 4);
    await bitir(g);
  });
  test('düzeltmeden önceki gidiş, bir kısmı döndükten sonra azaltılır: kalan firmadan çıkar', async () => {
    const g = await kur();
    await eskiGibi(g.x, () => gidis(g.xa, 5));
    await donusYazildi(g.xa, 2);
    const c = await t.gidisDuzelt(g.xa, 2);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await t.firmada(g.x), []);
    assert.equal((await lotlar(g.x)).reduce((n, r) => n + Number(r[3]), 0), 25);
  });
  test('partiden yeniden bölünen: lot iki üstteki işindir, parça bölünenin lotuna geçer', async () => {
    const x = await t.isKur();
    await t.verildi(x.k, '45');
    const [a, b] = await dagit(x.k.id, [5, 4]) as [number, number];
    const [c, d] = await dagit(a, [3, 2]) as [number, number];
    for (const [e, n] of [[c, 3], [d, 2], [b, 4]] as const) { await say(e, n); assert.equal(await gidis(await kolIsi(x, e), n), 0); }
    assert.deepEqual(await lotlar(x), [[b, 'firma', 'serbest', 20], [c, 'firma', 'serbest', 15], [d, 'firma', 'serbest', 10]]);
    for (const [e, n] of [[c, 3], [d, 2], [b, 4]] as const) { const xe = await kolIsi(x, e); await donusYazildi(xe, n); assert.equal(await tamamla(xe), 200); }
    await t.istasyonaAl(x);
    await say(c, 3); await say(d, 2); await say(b, 4);
    await t.denkMi(x.k);
  });
  test('ayrılan kol fasona gider, ana işe katılır; ikisinin parçası kendi lotundan gider', async () => {
    const x = await t.isKur();
    await t.verildi(x.k, '10');
    await say(x.k.id, 9);
    const c = await t.kolAyir(x.k.id, 2, 4), xc = await kolIsi(x, c);
    assert.deepEqual([await gidis(xc, 4), await gidis(x, 5)], [0, 0]);
    await donusYazildi(xc, 4); await donusYazildi(x, 5);
    assert.deepEqual([await tamamla(xc), await tamamla(x)], [200, 200]);
    await t.istasyonaAl(x);
    await say(x.k.id, 9);
    // Kart okutulmadan sayılan iki lotlu işte lotu program seçer ve söyler.
    assert.ok(t.uyarilar.splice(0).every((u) => u.startsWith('Sayımın lotu bilinmiyordu')));
    await t.denkMi(x.k);
  });
  test('iki partinin gidişi ve dönüşü aynı anda, yirmi tur: kilitlenme yok, miktar iki kez kullanılmaz', async () => {
    for (let i = 0; i < 20; i += 1) {
      const g = await kur(i % 2 === 0 ? '45' : '10', i % 3 !== 0);
      const c = await Promise.all([t.gidisYaz(g.xa, 5), t.gidisYaz(g.xb, 4)]);
      assert.deepEqual(c.map((y) => [y.durum, y.govde.tasinamayan ?? 0]), [[200, 0], [200, 0]], JSON.stringify(c));
      const siparis = [await t.hizmetSiparisi(g.xa.firma), await t.hizmetSiparisi(g.xb.firma)];
      const d = await Promise.all([t.donus(g.xa, 5, { siparisSatirId: siparis[0]! }), t.donus(g.xb, 4, { siparisSatirId: siparis[1]! })]);
      assert.deepEqual(d.map((y) => y.durum), [200, 200], JSON.stringify(d));
      await bitir(g);
    }
  });
});
