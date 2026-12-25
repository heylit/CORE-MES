import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5073: son adımda parçaların hepsi hatalı ayrılır, kararı kısım kısım verilir. Kalite, rework ve tekrar adımı son adımın arkasına eklenir; elle
// verilen hammaddenin hesabı yine son adımdan yürür. 9 parça, 5 kg/parça, 45 kg stok. Veriler uydurmadır.
type Karar = Parameters<typeof hataliKarariVer>[3]['karar'];

describe('5073 son adımda hepsi hatalı, kısmi karar, elle malzeme (gerçek PostgreSQL)', () => {
  const { basla, bitir, denkMi, hataliylaBitir, hataliylaKolsuz, istek, kanalSec, kim, kur, o, say, sayimYaz, stok, tx, verildi } = hataliElleOrtami('stok_hatali_elle_son');
  const kararVer = (kayit: number, karar: Karar, beklenenAdet: number, adet?: number) => tx((db) => hataliKarariVer(db, kim('yonetici'), kayit, {
    karar, not: 'ORN not', ncrKimlik: null, beklenenAdet, ...(adet === undefined ? {} : { adet }),
  }));
  const isler = async (id: number): Promise<number[]> => (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1 ORDER BY id DESC', [id])).map((x) => x.id);
  // Bekleyen rework, tekrar ve kolun kopya adımları; adet kaydınkidir.
  const kalanlariSay = async (id: number): Promise<void> => {
    for (const e of await isler(id)) for (let adet = 0; ;) {
      const b = await o().sahip.tek<{ adet: number | null }>(`SELECT h.adet FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_hatali_kaydi h ON i.id IN (h.rework_is_emri_id, h.tekrar_is_emri_id)
        WHERE i.uretim_emri_id = $1 AND i.durum = 'bekliyor' ORDER BY i.sira LIMIT 1`, [e]);
      if (b === undefined || b === null) break;
      adet = b.adet ?? adet;
      await say(e, adet);
    }
  };
  const bekleyen = async (id: number): Promise<number> => (await o().sahip.tek<{ n: number }>(
    "SELECT count(*)::int AS n FROM uretim_emirleri_is_emri WHERE uretim_emri_id = ANY($1) AND durum IN ('bekliyor', 'calisiyor')", [await isler(id)]))!.n;

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    for (const [ilk, sonraki] of [['kabul', 'sartli_kabul'], ['kabul', 'rework'], ['rework', 'kabul'], ['rework', 'rework'], ['kabul', 'hurda'], ['hurda', 'kabul']] as const) {
      test(`4 ${ilk}, 5 ${sonraki}: elle malzemesiz, bir kısmı ve hepsi elle; eksi kalmaz, iş durmaz, stok biter`, async () => {
        for (const elle of [null, '10', '45']) {
          const k = await kur();
          if (elle !== null) await verildi(k, elle);
          await say(k.id, 9); await say(k.id, 9);
          const h = await hataliylaKolsuz(k.id);
          const { kalan } = await kararVer(h.kayit, ilk, 9, 4);
          await kararVer(kalan!.kayitId, sonraki, 5);
          await kalanlariSay(k.id);
          assert.equal(await bekleyen(k.id), 0, `elle ${String(elle)}`);
          await denkMi(k);
        }
      });
    }

    test('dört ayrı kısım; her karardan sonra stokta yalnız karar bekleyenin stoktan gelen kısmı durur', async () => {
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9); await say(k.id, 9);
      let kayit = (await hataliylaKolsuz(k.id)).kayit;
      for (const [once, kalanStok] of [[9, 25], [7, 15], [5, 5]] as const) {
        const { kalan } = await kararVer(kayit, 'kabul', once, 2);
        kayit = kalan!.kayitId;
        assert.deepEqual(Object.values(await stok(k.ham)), [kalanStok], `${String(once)} parçadan 2'si`);
      }
      await kararVer(kayit, 'kabul', 3);
      await denkMi(k);
    });

    test('bir kısmı sağlam; ayrılanın kararı kısım kısım', async () => {
      for (const elle of ['10', '45']) {
        const k = await kur();
        await verildi(k, elle);
        await say(k.id, 9); await say(k.id, 9);
        const [h] = await hataliylaBitir(k.id, 5, 4);
        const { kalan } = await kararVer(h!.kayit, 'kabul', 4, 1);
        await kararVer(kalan!.kayitId, 'rework', 3);
        await kalanlariSay(k.id);
        await denkMi(k);
      }
    });

    for (const yol of ['kolda', 'ana işte', 'hepsi birden ana işte'] as const) test(`reworktan dönen parça son adımda yeniden hatalı (${yol}); kararı yine kısım kısım`, async () => {
      for (const elle of [null, '10', '45']) {
        const k = await kur();
        if (elle !== null) await verildi(k, elle);
        await say(k.id, 9); await say(k.id, 9);
        const h = await hataliylaKolsuz(k.id);
        let [emir, adet] = [k.id, 9];
        if (yol === 'hepsi birden ana işte') await kararVer(h.kayit, 'rework', 9);
        else {
          const { kalan } = await kararVer(h.kayit, 'rework', 9, 4);
          await kararVer(kalan!.kayitId, yol === 'kolda' ? 'kabul' : 'rework', 5);
          [emir, adet] = yol === 'kolda' ? [(await isler(k.id))[0]!, 4] : [k.id, 5];
        }
        await say(emir, adet);
        const yine = await hataliylaKolsuz(emir, adet);
        const { kalan } = await kararVer(yine.kayit, 'kabul', adet, 2);
        await kararVer(kalan!.kayitId, 'sartli_kabul', adet - 2);
        await kalanlariSay(k.id);
        assert.equal(await bekleyen(k.id), 0, `elle ${String(elle)}`);
        await denkMi(k);
      }
    });

    test('iki kez rework gören parça: ikinci tekrarın sayımı ve düzeltmesi asıl son adımındır', async () => {
      for (const elle of [null, '10', '45']) {
        const k = await kur();
        if (elle !== null) await verildi(k, elle);
        await say(k.id, 9); await say(k.id, 9);
        await kararVer((await hataliylaKolsuz(k.id)).kayit, 'rework', 9);
        await say(k.id, 9);
        await kararVer((await hataliylaKolsuz(k.id)).kayit, 'rework', 9);
        await say(k.id, 9);
        await basla(k.id); await sayimYaz(k.id, 4); await sayimYaz(k.id, -5);
        assert.deepEqual(Object.values(await stok(k.ham)), elle === '45' ? [] : [elle === null ? 45 : 35], `elle ${String(elle)}, sayım geri alındı`);
        await sayimYaz(k.id, 9);
        // Bir parçalık düzeltme önce elle verileni açar; stoğa yalnız elle malzemesiz işte döner.
        await sayimYaz(k.id, -1);
        assert.deepEqual(Object.values(await stok(k.ham)), elle === null ? [5] : [], `elle ${String(elle)}, bir parça geri alındı`);
        await sayimYaz(k.id, 1);
        await bitir(k.id);
        await denkMi(k);
      }
    });

    test('kısmi karardan önce de sonra da elle verilen geri alınamaz; hepsi kullanılmıştır', async () => {
      const k = await kur();
      const h = await verildi(k, '45');
      await say(k.id, 9); await say(k.id, 9);
      const { kalan } = await kararVer((await hataliylaKolsuz(k.id)).kayit, 'kabul', 9, 4);
      const once = await stok(k.ham);
      const reddedilir = async (): Promise<void> => {
        const c = await istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
        assert.equal(c.durum, 409, JSON.stringify(c.govde)); assert.match(c.govde.mesaj ?? '', /sayımında kullanıldı/);
        assert.deepEqual(await stok(k.ham), once);
      };
      await reddedilir();
      await kararVer(kalan!.kayitId, 'kabul', 5);
      await reddedilir();
      await denkMi(k);
    });
  });
});
