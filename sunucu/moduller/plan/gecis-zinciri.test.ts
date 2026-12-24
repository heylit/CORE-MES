import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { motoruSay, ortam, saatiSabitle, saatler, satirlari, siraDogru } from './gecis-zinciri-ortak.test.ts';

// 4821: tezgâh ve kişi adımları art arda değişen emirde, ilk tezgâh adımı sunucuda Kokpit'tekinden geç kalınca kayma zincirin sonuna kadar
// taşınır. Motorsuz yazılan (kişi) adımlar ile motorun dizdiği (tezgâh) adımlar ayrı kodla yerleşir. Saatler sabittir: motor yerleri çeyrek
// saatlik dilime göre verir. Veriler uydurmadır.


for (const [gecis, ters] of [[2, false], [6, false], [10, false], [16, true]] as const) {
  describe(`plan (gerçek PostgreSQL): ${String(gecis)} tezgâh-kişi geçişli emir canlıya sırası doğru yazılır (4821)`, () => {
    const { calismaOku, planKur, planiKaydet, kur, baslat, geriAl, onizle, taslakYaz, canliyaAl, planOku } = ortam();
    saatiSabitle();
    test('ilk tezgâh adımı sunucuda geç biter; kayma son adıma kadar taşınır; önizleme, taslak ve canlı aynı saattedir', async () => {
      const k = await kur(`GZ${String(gecis)}`, gecis, { ters });
      await baslat(k);
      const surum = await planiKaydet(geriAl(await planKur(), k, 20));
      const once = await calismaOku();
      const kosu = motoruSay();
      const oz = await onizle(surum);
      // Kayma tek yazımda zincirin sonuna taşınır: motor geçiş başına bir kez daha koşmaz (850 adımlık planda bir koşu saniyeler sürer).
      assert.ok(kosu() <= 3, `motor ${String(kosu())} kez koştu`);
      const yerler = satirlari(await taslakYaz(surum), k.b);
      siraDogru(yerler);
      assert.deepEqual(oz.ihlaller, []);
      assert.equal(oz.uyarilar, undefined);
      // Kayan her adım (tezgâh ve kişi) bir kez, son saatiyle.
      assert.deepEqual(oz.itilen!.map((x) => [x.opNo, x.yeni]).sort((x, y) => Number(x[0]) - Number(y[0])), yerler.slice(1).map((y) => [y.opNo, y.baslangic]));
      const r = await canliyaAl(surum);
      assert.equal(r.statusCode, 200, r.body);
      assert.deepEqual(saatler(satirlari(await planOku(), k.b)), saatler(yerler));
      assert.deepEqual(await calismaOku(), once, 'Kokpit planı değişmez');
    });
  });
}
