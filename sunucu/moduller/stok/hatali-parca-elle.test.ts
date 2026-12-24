import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5058: işe elle malzeme verilmişken ayrılan hatalı parça kabul edilir, reworke gider ya da hurda olur. 9 adet, 3 adım, hammadde OP10'da 5 kg
// (stok 45). Ölçü: iş biter, stok sıfıra iner, eksi satır ve ayrılan kalmaz, terminal eksik uyarısı vermez. Veriler uydurmadır.
type Karar = 'kabul' | 'sartli_kabul' | 'rework' | 'hurda';
describe('5058 elle malzeme verilmiş işte hatalı parça (gerçek PostgreSQL)', () => {
  const { kanalSec, o, kim, tx, istek, kur, verildi, dagit, sayimYaz, basla, bitir, say, stok, denkMi, makineVer } = ellePayiOrtami('stok_hatali_elle');
  interface Ayrilan { kayit: number; kol: number; kolAcildi: boolean }
  const hatali = async (e: number, adet: number): Promise<Ayrilan> => {
    const h = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return { kayit: h.govde.kayitId, kol: h.govde.hedefEmir.id, kolAcildi: h.govde.kolAcildi };
  };
  const karar = (h: Ayrilan, k: Karar) => tx((db) => hataliKarariVer(db, kim('yonetici'), h.kayit, { karar: k, not: 'ORN not', ncrKimlik: null }));
  const bekleyen = async (e: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    "SELECT count(*)::int AS n FROM uretim_emirleri_is_emri i JOIN uretim_emri u ON u.id = i.uretim_emri_id WHERE i.uretim_emri_id = $1 AND i.durum = 'bekliyor' AND u.durum <> 'iptal'", [e]))!.n;
  const kalaniSay = async (e: number, adet: number): Promise<void> => { while (await bekleyen(e) > 0) await say(e, adet); };
  // Adım açılır, saglam sayılır, hatalılar ayrılır, adım biter.
  const hataliylaBitir = async (e: number, saglam: number, ...hatalilar: number[]): Promise<Ayrilan[]> => {
    await basla(e);
    if (saglam > 1) await sayimYaz(e, saglam - 1);
    const sonuc: Ayrilan[] = [];
    for (const n of hatalilar) sonuc.push(await hatali(e, n));
    await bitir(e);
    return sonuc;
  };

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    // 45: hepsi elle; 27 ve 10: bir kısmı stoktan; 0: elle verilmemiş (karşılaştırma).
    for (const elle of ['45', '40', '27', '10', '3', '0']) for (const k of ['kabul', 'sartli_kabul', 'rework'] as const) test(`K1: OP10'da 2 hatalı, karar ${k}, elle ${elle} kg`, async () => {
      const x = await kur();
      if (elle !== '0') await verildi(x, elle);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, k);
      await kalaniSay(h.kol, 2);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const k of ['kabul', 'rework'] as const) for (const elle of ['45', '10']) test(`K2: hatalı parça OP20'de ayrılır, karar ${k}, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      await say(x.id, 9);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, k);
      await kalaniSay(h.kol, 2);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const [a, b] of [['kabul', 'kabul'], ['kabul', 'rework'], ['rework', 'sartli_kabul']] as const) for (const elle of ['45', '10']) test(`K3: iki kayıt, kararlar ${a} ve ${b}, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      const [h1, h2] = await hataliylaBitir(x.id, 6, 2, 1) as [Ayrilan, Ayrilan];
      await karar(h1, a); await karar(h2, b);
      await kalaniSay(h1.kol, 2); await kalaniSay(h2.kol, 1);
      await kalaniSay(x.id, 9);
      await denkMi(x);
    });

    for (const elle of ['45', '10']) for (const once of [true, false]) test(`K4: partilere dağıtılmış iş, ilk adım ${once ? 'dağıtmadan önce' : 'partide'}, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      if (once) await say(x.id, 9);
      const [a, b] = await dagit(x.id, [5, 4]) as [number, number];
      const [h] = await hataliylaBitir(a, 3, 2) as [Ayrilan];
      await karar(h, 'kabul');
      await kalaniSay(a, 5); await kalaniSay(b, 4);
      await denkMi(x);
    });

    for (const elle of ['45', '10']) test(`K5: hurda kararı, elle ${elle} kg`, async () => {
      const x = await kur();
      await verildi(x, elle);
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await karar(h, 'hurda');
      await kalaniSay(x.id, 7);
      await denkMi(x);
    });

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
  async function hataliylaKolsuz(e: number, adet = 9): Promise<Ayrilan> {
    await makineVer(e);
    await tx((db) => emirBaslat(db, kim('operator'), e));
    return hatali(e, adet);
  }
});
