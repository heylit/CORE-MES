import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5086: hatalı parça son adımda değil, ilk ya da orta adımda ayrılır. Kalite, rework ve tekrar adımı araya eklenir; parça hatalı adımdan
// geçmediği için hurdası o adımın girdiğinden çeker, çıktısından değil. 9 parça, 5 kg/parça, 45 kg stok. Veriler uydurmadır.
// Sayım kanalları ayrı dosyada koşar: tek dosyada on dakikaya yaklaşıyordu.
type Karar = Parameters<typeof hataliKarariVer>[3]['karar'];
const ELLE = [null, '10', '45'] as const;

export const araAdimDenemeleri = (kanal: 'ret' | 'terminal', vt: string): Promise<void> => describe('5086 ara adımda hatalı parça, elle malzeme (gerçek PostgreSQL)', () => {
  const { denkMi, hataliylaBitir, hataliylaKolsuz, kanalSec, kim, kur, o, say, stok, tx, verildi } = hataliElleOrtami(vt);
  const kararVer = (kayit: number, karar: Karar, beklenenAdet?: number, adet?: number) => tx((db) => hataliKarariVer(db, kim('yonetici'), kayit, {
    karar, not: 'ORN not', ncrKimlik: null, ...(beklenenAdet === undefined ? {} : { beklenenAdet }), ...(adet === undefined ? {} : { adet }),
  }));
  const isler = async (id: number): Promise<number[]> => (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1 ORDER BY id DESC', [id])).map((x) => x.id);
  const bekleyen = async (id: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    "SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum IN ('bekliyor', 'calisiyor')", [id]))!.n;
  const hazirla = async (elle: string | null, gecilen: number): Promise<Awaited<ReturnType<typeof kur>>> => {
    const k = await kur({ adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] });
    if (elle !== null) await verildi(k, elle);
    for (let i = 0; i < gecilen; i += 1) await say(k.id, 9);
    return k;
  };

  describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    for (const [ad, gecilen] of [['ilk', 0], ['orta', 1]] as const) {
      test(`${ad} adımda hepsi hatalı, hurda kararı: malzemenin tamamı düşer, eksi satır kalmaz`, async () => {
        for (const elle of ELLE) {
          const k = await hazirla(elle, gecilen);
          await kararVer((await hataliylaKolsuz(k.id)).kayit, 'hurda');
          await denkMi(k);
        }
      });

      test(`${ad} adımda hepsi hatalı, karar kısım kısım: bir kısmı hurda, kalanı kabul ya da rework`, async () => {
        for (const elle of ELLE) for (const sonraki of ['kabul', 'rework'] as const) {
          const k = await hazirla(elle, gecilen);
          const { kalan } = await kararVer((await hataliylaKolsuz(k.id)).kayit, 'hurda', 9, 4);
          await kararVer(kalan!.kayitId, sonraki, 5);
          for (const e of await isler(k.id)) while (await bekleyen(e) > 0) await say(e, 5);
          await denkMi(k);
        }
      });

      test(`${ad} adımda 7 sağlam, 2 hatalı, hurda kararı: sağlam parça sona kadar gider`, async () => {
        for (const elle of ELLE) {
          const k = await hazirla(elle, gecilen);
          await kararVer((await hataliylaBitir(k.id, 7, 2))[0]!.kayit, 'hurda');
          // Kalan yalnız sağlam parçanın elle verilmeyen kısmıdır.
          assert.deepEqual(Object.values(await stok(k.ham)), elle === '45' ? [] : [35], `elle ${String(elle)}`);
          while (await bekleyen(k.id) > 0) await say(k.id, 7);
          await denkMi(k);
        }
      });

      test(`${ad} adımda hepsi rework görür, tekrar adımında yeniden hatalı çıkar, hurda kararı`, async () => {
        for (const elle of ELLE) {
          const k = await hazirla(elle, gecilen);
          await kararVer((await hataliylaKolsuz(k.id)).kayit, 'rework');
          await say(k.id, 9);
          await kararVer((await hataliylaKolsuz(k.id)).kayit, 'hurda');
          await denkMi(k);
        }
      });

      test(`${ad} adımda hatalı ayrılıp hurda kararı ile doğrudan hurda sayımı aynı sonucu verir`, async () => {
        for (const elle of ELLE) {
          const [karar, sayim] = [await hazirla(elle, gecilen), await hazirla(elle, gecilen)];
          await kararVer((await hataliylaBitir(karar.id, 1, 8))[0]!.kayit, 'hurda');
          await say(sayim.id, 1, 8);
          for (const k of [karar, sayim]) {
            while (await bekleyen(k.id) > 0) await say(k.id, 1);
            await denkMi(k);
          }
        }
      });
    }
  });
});
