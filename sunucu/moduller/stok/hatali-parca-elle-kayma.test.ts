import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5058: işe elle malzeme verilmişken ayrılan hatalı parça kabul edilir, reworke gider ya da hurda olur. 9 adet, 3 adım, hammadde OP10'da 5 kg
// (stok 45). Ölçü: iş biter, stok sıfıra iner, eksi satır ve ayrılan kalmaz, terminal eksik uyarısı vermez. Veriler uydurmadır.
describe('5058 elle malzeme verilmiş işte hatalı parça: kayan birleşme, azaltma ve kolsuz karar (gerçek PostgreSQL)', () => {
  const { o, kim, tx, kanalSec, kur, verildi, dagit, sayimYaz, basla, bitir, say, stok, denkMi, karar, kalaniSay, hataliylaBitir, hataliylaKolsuz } = hataliElleOrtami('stok_hatali_elle_kayma');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    // Birleşme ileri kayar: ana iş sonraki adımı parça gelmeden bitirir, parça o adımı kendi kolunda yapar.
    for (const ikinci of ['18', '10', '0']) for (const k of ['kabul', 'rework'] as const) test(`K6: ana iş OP20'yi beklemeden bitirir, OP20 malzemesinin ${ikinci} kg'ı elle, karar ${k}`, async () => {
      const x = await kur({ ikinciOp: 20 });
      await verildi(x, '45');
      if (ikinci !== '0') await verildi(x, ikinci, x.id, x.ikinci);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await say(x.id, 7);
      await karar(h, k);
      await kalaniSay(h.kol, 2);
      await kalaniSay(x.id, 9);
      await denkMi(x);
      await denkMi(x, 0, x.ikinci);
    });

    test('K7: karar ana iş OP20\'yi sayarken gelir', async () => {
      const x = await kur();
      await verildi(x, '45');
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await basla(x.id); await sayimYaz(x.id, 6);
      await karar(h, 'kabul');
      await sayimYaz(x.id, 2); await bitir(x.id);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const k of ['kabul', 'rework'] as const) for (const elle of ['45', '10']) test(`K2: hatalı parça son adımda ayrılır, karar ${k}, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      await say(x.id, 9); await say(x.id, 9);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, k);
      await kalaniSay(h.kol, 2);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const elle of ['45', '10']) test(`K9: kabulden sonra sonraki adımın sayımı azaltılıp yeniden artırılır, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, 'kabul');
      await basla(x.id); await sayimYaz(x.id, 8);
      const dolu = await stok(x.ham);
      await sayimYaz(x.id, -3); await sayimYaz(x.id, 3);
      assert.deepEqual(await stok(x.ham), dolu);
      await bitir(x.id);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    // Bütün parçalar hatalıysa kol açılmaz: kalite, rework ve tekrar adımları işin kendisindedir.
    for (const k of ['kabul', 'rework'] as const) for (const elle of ['45', '10']) test(`K8: kol açılmadan karar ${k}, elle ${elle} kg`, async () => {
      const x = await kur({ adet: 9 });
      await verildi(x, elle);
      const m = await hataliylaKolsuz(x.id);
      assert.equal(m.kolAcildi, false);
      await karar(m, k);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const elle of ['45', '10']) test(`K8: kol açılmadan 9 parçanın 4'ü kabul, 5'i rework, elle ${elle} kg`, async () => {
      const x = await kur({ adet: 9 });
      await verildi(x, elle);
      const h = await hataliylaKolsuz(x.id);
      const kismi = (kayit: number, k: 'kabul' | 'rework', adet?: number, beklenenAdet = 9) =>
        tx((db) => hataliKarariVer(db, kim('yonetici'), kayit, { karar: k, not: 'ORN not', ncrKimlik: null, ...(adet === undefined ? {} : { adet }), beklenenAdet }));
      const { kalan } = await kismi(h.kayit, 'kabul', 4);
      await kismi(kalan!.kayitId, 'rework', undefined, 5);
      const kalanAdim = async (): Promise<boolean> => (await o().sahip.sorgu("SELECT 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' AND op_no NOT IN (20, 30)", [x.id])).length > 0;
      while (await kalanAdim()) await say(x.id, 5);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const k of ['kabul', 'rework'] as const) for (const elle of ['45', '10']) test(`K8: ikinci adımda bütün parçalar hatalı, karar ${k}, elle ${elle} kg`, async () => {
      const x = await kur({ adet: 9 });
      await verildi(x, elle);
      await say(x.id, 9);
      const m = await hataliylaKolsuz(x.id);
      assert.equal(m.kolAcildi, false);
      await karar(m, k);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    test('K8: partinin tamamı hatalı, kabul ve rework', async () => {
      for (const k of ['kabul', 'rework'] as const) {
        const x = await kur();
        await verildi(x, '20');
        const [a, b] = await dagit(x.id, [5, 4]) as [number, number];
        const h = await hataliylaKolsuz(a, 5);
        await karar(h, k);
        await kalaniSay(a, 5); await kalaniSay(b, 4);
        await denkMi(x);
      }
    });
  });
});
