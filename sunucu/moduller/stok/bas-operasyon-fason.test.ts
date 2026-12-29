// 5487: parçanın stokta başladığı operasyon fasondaysa; baştaki malzemesiz operasyonda ölçümle ayrılan ve sonradan hatalı ayrılan parça. İş ve
// hâller bas-operasyon.test.ts'teki gibidir; "eş" iş, ham maddesi OP 10'da olandır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type BasIsi, basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

const IKI_IS = [{}, { es: true }] as const;
type Kaynak = { malzemeler: { malzemeId: number; satirlar: { konumId: number; partiId: number | null; kaliteDurumu: string; miktar: string }[] }[] };

describe('5487 malzemesiz operasyonun kararı: fason, ölçüm ve hatalı parça (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = basOperasyonOrtami('stok_basop_fason');
  const { adimaBasla, defter, dogru, girisKarari, isEmriNo, istek, karar, olc, olur, op20, sayim, urunu, yurut } = t;
  const ac = async (is: BasIsi): Promise<Emir> => t.ac({ ...is, fason: await t.fasonFirma() });
  // Firmanın dönüşü. Fason operasyonun ham maddesi dönüşte işten düşer; ekran satırları sorar, hepsi onaylanır.
  const dondu = async (e: Emir, adet: number): Promise<void> => {
    const soru = await t.fasondanDondu(e.id, adet) as unknown as { durum: number; govde: { ayrinti?: { fasonMalzemesi?: Kaynak[] } } };
    if (soru.durum === 200) return;
    const kaynak = soru.govde.ayrinti?.fasonMalzemesi?.[0];
    assert.ok(kaynak, JSON.stringify(soru.govde));
    await olur(t.fasondanDondu(e.id, adet, undefined, kaynak.malzemeler.map((m) => ({
      malzemeId: m.malzemeId, karar: 'dussun', satirlar: m.satirlar.map(({ konumId, partiId, kaliteDurumu, miktar }) => ({ konumId, partiId, kaliteDurumu, miktar })) }))));
  };
  const gidis = async (e: Emir, adet: number): Promise<number> => (await istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(await isEmriNo(e.id, 20))}/fason-gidis`, { adet })).durum;
  const gorunen = async (e: Emir): Promise<number[][]> => [await op20(), await urunu(e), (await sayim(e, 10))];

  test('K23: bekleyen ve reddedilen parça firmaya gitmez, dönüş serbest girer; eş işle aynı', async () => {
    for (const ne of ['ret', 'onay'] as const) {
      const izler: unknown[][] = [];
      for (const is of IKI_IS) {
        const e = await ac(is), iz: unknown[] = [];
        await yurut(e, '10+6 10?4');
        iz.push(await gidis(e, 10), await gidis(e, 6));
        await dondu(e, 6);
        await girisKarari(e.id, { serbest: 6 });
        iz.push(await gorunen(e));
        await adimaBasla(e, 30);
        await yurut(e, '30+6');
        iz.push(await gorunen(e), await yurut(e, `10${ne}`), await gorunen(e));
        izler.push(iz);
        assert.deepEqual([iz[0], iz[1], await urunu(e)], [409, 200, [6, 0, 0]], `${JSON.stringify(is)} ${ne}`);
      }
      assert.deepEqual(izler[0], izler[1], ne);
    }
    await defter();
  });
  test('K23b: firmaya gitmemiş parça ölçümle ayrılır; "hatalı" dönüşten önce ya da sonra verilse de eş işle aynı', async () => {
    for (const donusOnce of [false, true]) {
      const izler: unknown[][] = [];
      for (const is of IKI_IS) {
        const e = await ac(is), iz: unknown[] = [];
        await yurut(e, '10+10');
        assert.equal(await gidis(e, 8), 200);
        const a = await dogru(await olc(e, false));
        iz.push(a.ayrilacak, a.kalan.map((k) => k.adet));
        const hatali = async () => { const c = await karar(a.id, { karar: 'hatali', adet: 2, hurdaNedeniKodu: 'ORN-HN' }); iz.push(c.durum, await gorunen(e)); };
        if (!donusOnce) await hatali();
        await dondu(e, 8);
        await girisKarari(e.id, { serbest: 8 });
        iz.push(await gorunen(e));
        if (donusOnce) await hatali();
        await adimaBasla(e, 30);
        await yurut(e, '30+8');
        iz.push(await gorunen(e));
        izler.push(iz);
        assert.deepEqual([iz[0], await urunu(e)], [2, [8, 0, 0]], `${JSON.stringify(is)} ${String(donusOnce)}`);
      }
      assert.deepEqual(izler[0], izler[1], String(donusOnce));
    }
    await defter();
  });

  test('K25: malzemesiz operasyonda ölçümle ayrılan parça, ham maddesi hiç yazılmamış işteki gibi sonuçlanır', async () => {
    for (const sayilan of [0, 8, 20]) for (const ne of ['saglam', 'hatali'] as const) {
      const izler: unknown[][] = [];
      for (const is of [{}, { izlenmeyen: true }] as const) {
        const e = await t.ac(is), iz: unknown[] = [];
        await yurut(e, `10+20${sayilan > 0 ? ` 20+${String(sayilan)}` : ''}`);
        const a = await dogru(await olc(e, false));
        iz.push(a.ayrilacak, a.kalan.map((k) => k.adet), a.neden);
        const c = await karar(a.id, { karar: ne, adet: a.ayrilacak, ...(ne === 'hatali' ? { hurdaNedeniKodu: 'ORN-HN' } : {}) } as Parameters<typeof karar>[1]);
        iz.push(c.durum, (c.govde as { uyari?: string }).uyari ?? null, await sayim(e, 10));
        await yurut(e, `${sayilan < 20 ? `20+${String(20 - sayilan)} ` : ''}30+20`);
        iz.push(await urunu(e));
        izler.push(iz);
      }
      assert.deepEqual(izler[0], izler[1], `${String(sayilan)} ${ne}`);
    }
    await defter();
  });

  // Hesap, kola ayrılan parçayı sağlam sayar (ham maddesi yazılmamış işte de): kolun parçası reddedilenlerdense ürün eş işten o kadar fazla
  // kırmızı görünür. Reddedilmiş parça serbest kalmaz.
  test('K26: OP 20\'de hatalı ayrılan parçadan sonra OP 10\'un ve kolun kararı', async () => {
    const DIZILER: [string, 'kabul' | 'hurda' | null, string, number[], number[]][] = [
      ['10ret', null, 'kol kararsız', [14, 0, 4], [16, 0, 2]],
      ['10onay', null, 'kol kararsız', [18, 0, 0], [18, 0, 0]],
      ['10ret', 'kabul', 'kol kabul', [16, 0, 4], [16, 0, 4]],
      ['10onay', 'kabul', 'kol kabul', [20, 0, 0], [20, 0, 0]],
      ['10ret', 'hurda', 'kol hurda', [14, 0, 4], [14, 0, 4]],
    ];
    for (const [ne, kolun, ad, beklenen, esinki] of DIZILER) for (const is of IKI_IS) {
      const e = await t.ac({ ...is, baslat: 20 }), m = `${ad}, ${ne} ${JSON.stringify(is)}`;
      await yurut(e, '10+16 10?4 20+18');
      const { kayitId, hedefEmir } = await olur(istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, {
        hurdaNedeniKodu: 'ORN-HN', adet: 2, isEmriId: await isEmriNo(e.id, 20), sayilmayanNedeni: 'ORN parça karar bekliyor' }));
      if (kolun !== null) await t.hataliKarari({ kayit: kayitId, kol: hedefEmir.id }, kolun);
      await adimaBasla(e, 30);
      await yurut(e, `30+${kolun === 'kabul' ? '20' : '18'} ${ne}`);
      assert.deepEqual([await urunu(e), await op20()], ['es' in is ? esinki : beklenen, [0, 0, 0]], m);
    }
    await defter();
  });
});
