import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { emirAcildiYansit } from './disari.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import { artanSatirlari } from './servis/artan-kapisi.ts';

// 5439: iş son adımını, ayrılan hatalı parçanın kararını beklemeden bitirir; parça kalan adımları (son adım dahil) kendi kolunda yapar. İki malzeme:
// ilk adımda hammadde, ikinci ya da son adımda ikinci malzeme (2 kg/parça, 18 kg). 9 parça. Ölçü: hiçbir malzeme iki kez düşmez, artmaz, eksiye inmez.
// Veriler uydurmadır.
type Karar = 'kabul' | 'sartli_kabul' | 'rework' | 'hurda';
// Her kanal kendi dosyasında koşar.
export function sonAdimAcikTestleri(kanal: 'ret' | 'terminal'): void {
  describe(`5439 son adım hatalıyı beklemeden biter, ${kanal} kanalı (gerçek PostgreSQL)`, () => {
    const { basla, bitir, denkMi, hataliylaBitir, hataliylaKolsuz, kalaniSay, kanalSec, karar, kim, kur, o, say, sayimYaz, stok, toplam, tx, verildi } = hataliElleOrtami(`stok_hatali_son_acik_${kanal}`);
    type Is = Awaited<ReturnType<typeof kur>>;
    const durum = async (e: number): Promise<{ durum: string; saglam: number }> => (await o().sahip.tek('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [e]))!;
    const rezerve = async (malzemeId: number): Promise<Record<string, number>> => Object.fromEntries((await o().sahip.sorgu<{ e: number; m: number }>(
      'SELECT uretim_emri_id AS e, sum(miktar)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 GROUP BY 1', [malzemeId])).map((x) => [String(x.e), x.m]));
    // Sağlamlar son adıma kadar sayılır; hatalıların hiçbiri sonuçlanmamıştır.
    const saglamlariBitir = async (x: Is, adet: number, kalanAdim: number): Promise<void> => {
      for (let i = 0; i < kalanAdim; i += 1) await say(x.id, adet);
      assert.deepEqual(await durum(x.id), { durum: 'bitti', saglam: adet });
    };
    const adimlari = (e: number) => o().sahip.sorgu<{ op: number }>("SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira", [e]);
    const kolBitir = async (h: Ayrilan, k: Karar, adet: number): Promise<number> => {
      await karar(h, k);
      if (k === 'hurda') return 0;
      await kalaniSay(h.kol, adet);
      assert.equal((await durum(h.kol)).durum, 'bitti');
      return adet;
    };

    before(() => { kanalSec(kanal); });

    for (const ikinciOp of [20, 30]) for (const [k1, k2] of [['kabul', 'rework'], ['sartli_kabul', 'hurda'], ['rework', 'kabul'], ['hurda', 'hurda']] as const) {
      test(`ikinci malzeme OP${String(ikinciOp)} adımında; ilk adımda 2 (${k1}) ve 3 (${k2}) hatalı, 4 sağlam son adımı bitirir`, async () => {
        for (const elle of ikinciOp === 30 ? [null, '10', '45'] : ['10']) {
          const x = await kur({ ikinciOp });
          if (elle !== null) await verildi(x, elle);
          const [a, b] = await hataliylaBitir(x.id, 4, 2, 3) as [Ayrilan, Ayrilan];
          await saglamlariBitir(x, 4, 2);
          assert.equal(await toplam(x.ikinci), 18 - 4 * 2, 'son adım bitince yalnız sayılan parçanın malzemesi düşer');
          const donen = await kolBitir(a, k1, 2) + await kolBitir(b, k2, 3);
          assert.deepEqual(await durum(x.id), { durum: 'bitti', saglam: 4 }, 'işin kendi sayımı değişmez');
          await denkMi(x);
          await denkMi(x, 18 - (4 + donen) * 2, x.ikinci);
        }
      });
    }

    test('parça ikinci adımda ayrılır; ikinci malzemenin bir kısmı ya da hepsi elle verilmiş', async () => {
      for (const ikinciOp of [20, 30]) for (const elle of ['6', '18']) for (const k of ['kabul', 'rework'] as const) {
        const x = await kur({ ikinciOp });
        await verildi(x, '45');
        await verildi(x, elle, x.id, x.ikinci);
        await say(x.id, 9);
        const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
        await saglamlariBitir(x, 7, 1);
        await kolBitir(h, k, 2);
        await denkMi(x);
        await denkMi(x, 0, x.ikinci);
      }
    });

    test('kesirli girdi: parça başına 0,375 kg; kollar ayrılınca küsurat kaymaz', async () => {
      for (const elle of [null, '1.5']) for (const k of ['kabul', 'rework', 'hurda'] as const) {
        const x = await kur({ birAdet: '0.375', stok: '3.375', ikinciOp: 30 });
        if (elle !== null) await verildi(x, elle);
        const [a, b] = await hataliylaBitir(x.id, 6, 1, 2) as [Ayrilan, Ayrilan];
        await saglamlariBitir(x, 6, 2);
        const donen = await kolBitir(a, 'kabul', 1) + await kolBitir(b, k, 2);
        await denkMi(x);
        await denkMi(x, 18 - (6 + donen) * 2, x.ikinci);
      }
    });

    test('bölünmeyen küsurat (parça başına 0,333 kg): iş başına en çok bir binde yuvarlanır, eksi satır kalmaz', async () => {
      const x = await kur({ birAdet: '0.3333', stok: '3.01' });
      const [a, b] = await hataliylaBitir(x.id, 6, 1, 2) as [Ayrilan, Ayrilan];
      await saglamlariBitir(x, 6, 2);
      await kolBitir(a, 'kabul', 1); await kolBitir(b, 'rework', 2);
      const kalan = Object.values(await stok(x.ham));
      assert.ok(kalan.every((m) => m >= 0) && Math.abs(kalan.reduce((t, m) => t + m, 0) - 0.01) < 0.004, JSON.stringify(kalan));
    });

    test('önceden ayrılmış malzeme: bekleyen parçanın payı kolunda durur, artan diye istenmez; bitince ayrılan kalmaz', async () => {
      const x = await kur({ ikinciOp: 30 });
      await tx((db) => emirAcildiYansit(db, { uretimEmriId: x.id, kisiId: kim('yonetici').id, stoktanRezerve: true }));
      assert.deepEqual(await rezerve(x.ikinci), { [x.id]: 18 });
      const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
      await saglamlariBitir(x, 7, 2);
      assert.deepEqual(await rezerve(x.ikinci), { [h.kol]: 4 });
      assert.deepEqual((await tx((db) => artanSatirlari(db, [x.ham, x.ikinci]))).flatMap((s) => s.artanlar), []);
      await kolBitir(h, 'kabul', 2);
      await denkMi(x);
      await denkMi(x, 0, x.ikinci);
    });

    test('iş bitmişken bir kolun parçası son adımda ve tekrarında yeniden hatalı çıkar; öteki kol bekler, malzemenin bir kısmı elle verilmiş', async () => {
      for (const elle of ['5', '10', '30']) for (const k of ['kabul', 'rework', 'hurda'] as const) {
        const x = await kur({ ikinciOp: 30 });
        await verildi(x, elle);
        const [a, b] = await hataliylaBitir(x.id, 1, 4, 4) as [Ayrilan, Ayrilan];
        await saglamlariBitir(x, 1, 2);
        await karar(a, 'kabul');
        while ((await adimlari(a.kol)).length > 1) await say(a.kol, 4);
        const sonda = await hataliylaKolsuz(a.kol, 4);
        await karar(sonda, 'rework');
        await say(a.kol, 4);
        const [ic] = await hataliylaBitir(a.kol, 1, 3) as [Ayrilan];
        const donen = 1 + await kolBitir(ic, k, 3) + await kolBitir(b, 'kabul', 4);
        await denkMi(x);
        await denkMi(x, 18 - (1 + donen) * 2, x.ikinci);
      }
    });

    test('karar son adım sayılırken gelir; son adımın sayımı azaltılıp yeniden yazılır', async () => {
      const x = await kur({ ikinciOp: 30 });
      const [a, b] = await hataliylaBitir(x.id, 5, 2, 2) as [Ayrilan, Ayrilan];
      await say(x.id, 5);
      await basla(x.id); await sayimYaz(x.id, 3);
      await karar(a, 'kabul');
      await sayimYaz(x.id, -2); await sayimYaz(x.id, 3);
      await bitir(x.id);
      assert.deepEqual(await durum(x.id), { durum: 'bitti', saglam: 5 });
      await kalaniSay(a.kol, 2);
      await kolBitir(b, 'kabul', 2);
      await denkMi(x);
      await denkMi(x, 0, x.ikinci);
    });
  });
}
