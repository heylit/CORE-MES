import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5103: 9 parçanın hepsi hatalı ayrılıp rework'e gönderildi, iş rework ya da tekrar adımından bölündü. Partideki adımlar kopyadır; rework
// sayımı malzemeyi oynatmaz, tekrar hatalı adımın yerine geçer. İş bitince hammadde tükenmiş, ürün sayılan kadardır. Veriler uydurmadır.
interface Bekleyen { opNo: number; sira: number; adet: number }
describe('5103 rework adımından bölünen parti (gerçek PostgreSQL)', () => {
  const { basla, bitir, dagit, hataliylaKolsuz, istek, kanalSec, karar, kur, o, say, sayimYaz, stok, verildi } = hataliElleOrtami('stok_rework_bolunen');
  before(() => { kanalSec('terminal'); });
  const bekleyenler = (id: number): Promise<Bekleyen[]> => o().sahip.sorgu<Bekleyen>(
    `SELECT i.op_no AS "opNo", i.sira, e.adet FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE e.id = $1 AND i.durum = 'bekliyor' AND e.durum NOT IN ('bitti', 'iptal') ORDER BY i.sira`, [id]);
  const hepsiniSay = async (id: number, adet?: number): Promise<void> => {
    for (let l = await bekleyenler(id); l.length > 0; l = await bekleyenler(id)) await say(id, adet ?? l[0]!.adet);
  };
  // op: hatalı adım. Döner: rework kararından sonra işin bekleyen adımları (rework, tekrar, varsa sonraki rota adımları).
  const reworkte = async (op: 100 | 200, elle: string | null): Promise<{ k: Awaited<ReturnType<typeof kur>>; adimlar: Bekleyen[] }> => {
    const k = await kur({ adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] });
    if (elle !== null) await verildi(k, elle);
    if (op === 200) await say(k.id, 9);
    await karar(await hataliylaKolsuz(k.id, 9), 'rework');
    return { k, adimlar: await bekleyenler(k.id) };
  };
  const bol = async (id: number, bas: Bekleyen, birlesme: Bekleyen): Promise<number> => {
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${id}/bol`, { adimSira: bas.sira, adet: 4, birlesmeOpNo: birlesme.opNo, surum });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (await o().sahip.tek<{ id: number }>('SELECT max(id) AS id FROM uretim_emri WHERE ust_emir_id = $1', [id]))!.id;
  };
  const bitti = async (k: { id: number; ham: number }, urun: number): Promise<void> => {
    assert.deepEqual(await stok(k.ham), {});
    assert.equal((await o().sahip.tek<{ m: number }>(
      'SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = (SELECT malzeme_no FROM uretim_emri WHERE id = $1)', [k.id]))!.m, urun);
  };

  for (const elle of [null, '10', '45']) {
    for (const op of elle === '45' ? [100] as const : [100, 200] as const) {
      const ad = `elle ${elle ?? 'yok'}, OP ${String(op)} hatalı`;
      test(`${ad}: parti yalnız rework adımını yapıp katılır`, async () => {
        const { k, adimlar } = await reworkte(op, elle);
        await hepsiniSay(await bol(k.id, adimlar[0]!, adimlar[1]!));
        await say(k.id, 5);
        await hepsiniSay(k.id);
        await bitti(k, 9);
      });

      test(`${ad}: parti rework ve tekrar adımını yapıp katılır`, async () => {
        const { k, adimlar } = await reworkte(op, elle);
        await hepsiniSay(await bol(k.id, adimlar[0]!, adimlar[2]!));
        await say(k.id, 5);
        await say(k.id, 5);
        await hepsiniSay(k.id);
        await bitti(k, 9);
      });

      test(`${ad}: iş rework adımında partilere dağıtılır`, async () => {
        const { k } = await reworkte(op, elle);
        for (const p of await dagit(k.id, [5, 4])) await hepsiniSay(p);
        await bitti(k, 9);
      });

      test(`${ad}: partinin bir parçası rework'te hurda olur`, async () => {
        const { k, adimlar } = await reworkte(op, elle);
        const p = await bol(k.id, adimlar[0]!, adimlar[1]!);
        await basla(p);
        await sayimYaz(p, 1, 'hurda');
        await sayimYaz(p, 2);
        await bitir(p);
        await say(k.id, 5);
        await hepsiniSay(k.id, 8);
        await bitti(k, 8);
      });
    }
  }

  // Dallı rota: OP 100, 200, 300 bir dal, OP 400 öteki dal, OP 500 birleşme. Partinin adımları hatalı daldandır.
  for (const elle of [null, '10']) {
    for (const op of [100, 200] as const) {
      test(`dallı rota, elle ${elle ?? 'yok'}, OP ${String(op)} hatalı: parti rework ve tekrar adımını yapıp katılır`, async () => {
        const k = await kur({ adimlar: [
          { op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, { op: 300, dal: 'A', oncul: [200] },
          { op: 400, dal: 'B', oncul: [], ikinci: '2' }, { op: 500, oncul: [300, 400] },
        ] });
        if (elle !== null) await verildi(k, elle);
        if (op === 200) await say(k.id, 9, 0, 100);
        await karar(await hataliylaKolsuz(k.id, 9), 'rework');
        const [rework, tekrar, sonraki] = await bekleyenler(k.id);
        await hepsiniSay(await bol(k.id, rework!, sonraki!));
        await say(k.id, 9, 0, 400);
        await say(k.id, 5, 0, rework!.opNo);
        await say(k.id, 5, 0, tekrar!.opNo);
        await hepsiniSay(k.id);
        await bitti(k, 9);
      });
    }
  }

  // Sistem OP 100'ün rework ve tekrar adımına 151 ve 152 numaralarını verir; partinin elle eklenen 152'si onların kopyası değildir.
  for (const elle of [null, '45']) {
    for (const once of ['adım', 'hatalı'] as const) {
      test(`elle ${elle ?? 'yok'}: partiye elle eklenen adım üstün tekrar adımı sayılmaz (önce ${once})`, async () => {
        const k = await kur({ adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] });
        if (elle !== null) await verildi(k, elle);
        const [ilk, , son] = await bekleyenler(k.id);
        const p = await bol(k.id, ilk!, son!);
        const adimEkle = async (): Promise<void> => {
          const x = (await o().sahip.tek<{ tip: number; surum: number }>(
            'SELECT i.operasyon_tipi_id AS tip, e.surum FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE e.id = $1 AND i.op_no = 100', [p]))!;
          const c = await istek('yonetici', 'POST', `/adimli-emirler/${p}/ek-adim`, {
            oncekiOpNo: 100, opNo: 152, tur: 'rework', ad: 'Ek', operasyonTipiId: x.tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null, aciklama: 'ORN', surum: x.surum,
          });
          assert.equal(c.durum, 200, JSON.stringify(c.govde));
        };
        if (once === 'adım') await adimEkle();
        await karar(await hataliylaKolsuz(k.id, 5), 'rework');
        if (once === 'hatalı') await adimEkle();
        assert.ok((await bekleyenler(k.id)).some((a) => a.opNo === 152));
        await hepsiniSay(p);
        while ((await bekleyenler(k.id)).length > 1) await say(k.id, 5);
        await say(k.id, 9);
        await bitti(k, 9);
      });
    }
  }

  // Durdur ayarında elle verilen partiye geçmezse sayım "yetmiyor" ile durur.
  test('Durdur ayarında, elle malzemeli işin partileri sayımda durmaz', async () => {
    kanalSec('ret');
    try {
      const { k } = await reworkte(100, '10');
      for (const p of await dagit(k.id, [5, 4])) await hepsiniSay(p);
      await bitti(k, 9);
    } finally { kanalSec('terminal'); }
  });
});
