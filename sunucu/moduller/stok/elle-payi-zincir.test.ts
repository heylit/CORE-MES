import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5010: yeniden bölme, birim, dallı rota ve fason. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: yeniden bölme, birim, dallı rota ve fason (gerçek PostgreSQL)', () => {
  const { kanalSec, o, istek, kur, verildi, dagit, kolAyir, sayimYaz, basla, bitir, say, hizmetSiparisi, pay, denkMi, yonetici } = ellePayiOrtami('stok_elle_payi_zincir');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K13, K28: parti yeniden dağıtılır, sayarken bölünür, partiden kol ayrılır; pay zinciri izler', async () => {
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      const [a1, a2] = await dagit(a, [3, 2]) as [number, number];
      const c = await kolAyir(a1, 2, 1);
      await say(c, 1);
      await basla(b); await sayimYaz(b, 1);
      const [b1, b2] = await dagit(b, [1, 1]) as [number, number];
      await say(b2, 1); await say(a2, 2); await say(a1, 2); await say(b1, 1); await bitir(b);
      await say(a1, 3); await say(b, 2); await say(a2, 2); await say(b1, 1); await say(b2, 1);
      await denkMi(k);

      const h = await kur();
      await verildi(h, '10');
      const [x, y] = await dagit(h.id, [5, 4]) as [number, number];
      const [x1, x2] = await dagit(x, [2, 3]) as [number, number];
      assert.deepEqual([await pay(x1, h.ham) + await pay(x2, h.ham), await pay(x, h.ham)], [5.556, 0]);
      for (let op = 10; op <= 30; op += 10) { await say(x1, 2); await say(x2, 3); await say(y, 4); }
      await denkMi(h);
    });

    test('K14: küsuratlı kg ve adet birimi; payların toplamı tamdır', async () => {
      for (const once of [true, false]) {
        const k = await kur({ birAdet: '0.333', stok: '2.997' });
        await verildi(k, '1');
        if (once) await say(k.id, 9);
        const partiler = await dagit(k.id, [4, 4, 1]);
        for (let op = once ? 20 : 10; op <= 30; op += 10) for (const [i, n] of [4, 4, 1].entries()) await say(partiler[i]!, n);
        await denkMi(k);

        const a = await kur({ birim: 'adet' });
        await verildi(a, '10');
        if (once) await say(a.id, 9);
        const [p, r] = await dagit(a.id, [5, 4]) as [number, number];
        for (let op = once ? 20 : 10; op <= 30; op += 10) { await say(p, 5); await say(r, 4); if (op === 20) assert.deepEqual([await pay(p, a.ham), await pay(r, a.ham)], [6, 4]); }
        await denkMi(a);
      }
      // Üç eşit partide bölünmeyen adet: ayrılan, partinin stoktan beklediğiyle aynı bölünür; önce sayılan parti ötekine ayrılmışa takılmaz.
      const u = await kur({ birim: 'adet' });
      await verildi(u, '10');
      await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 35)', [u.ham, u.id]);
      const uc = await dagit(u.id, [3, 3, 3]);
      assert.deepEqual([await pay(uc[0]!, u.ham), await pay(uc[1]!, u.ham), await pay(uc[2]!, u.ham)], [4, 3, 3]);
      assert.deepEqual((await o().sahip.sorgu<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 ORDER BY uretim_emri_id', [u.ham])).map((x) => x.m), [11, 12, 12]);
      for (const e of uc) for (let op = 10; op <= 30; op += 10) await say(e, 3);
      await denkMi(u);
    });

    test('K16: ikinci malzeme elle verilir; yalnız onun payı geçer', async () => {
      for (const ikinciOp of [10, 20, 30]) for (const kolu of [false, true]) {
        const k = await kur({ ikinciOp });
        await verildi(k, '7', k.id, k.ikinci);
        if (ikinciOp > 10) await say(k.id, 9);
        if (kolu && ikinciOp === 20) { const c = await kolAyir(k.id, 2, 5); await say(k.id, 4); await say(c, 5); await say(k.id, 9); }
        else { const [a, b] = await dagit(k.id, [5, 4]) as [number, number]; for (let op = ikinciOp > 10 ? 20 : 10; op <= 30; op += 10) { await say(a, 5); await say(b, 4); } }
        await denkMi(k); await denkMi(k, 0, k.ikinci);
      }
    });

    test('K17: dallı rotada ilk adımlar sayılmadan dağıtma; pay dalın hammaddesinde de geçer', async () => {
      for (const malzeme of ['ham', 'ikinci'] as const) {
        const k = await kur({ dalli: true, ikinciOp: 20 });
        await verildi(k, '10', k.id, k[malzeme]);
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        for (let i = 0; i < 3; i += 1) { await say(a, 5); await say(b, 4); }
        await denkMi(k); await denkMi(k, 0, k.ikinci);
      }
    });

    test('K18: fason adımı olan işte ikinci malzeme elle verilir, dağıtılır, fasona gidip döner', async () => {
      const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${kanal}`, yonetici()]))!.id;
      for (const once of [true, false]) {
        testAcilisKontrolModeli('rota');
        const k = await kur({ fasonFirma: firma, ikinciOp: 10 }).finally(() => testAcilisKontrolModeli('karantina'));
        await verildi(k, '7', k.id, k.ikinci);
        if (once) await say(k.id, 9);
        const partiler = await dagit(k.id, [5, 4]);
        for (const [i, n] of [5, 4].entries()) {
          const e = partiler[i]!;
          if (!once) await say(e, n);
          const ie = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e]))!.id;
          const g = await istek<{ tasinamayan?: number }>('yonetici', 'POST', `/adimli-emirler/${e}/is-emirleri/${ie}/fason-gidis`, { adet: n });
          assert.deepEqual([g.durum, g.govde.tasinamayan], [200, 0], JSON.stringify(g.govde));
          const d = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: k.ham, miktar: String(n), siparisSatirId: await hizmetSiparisi(firma), fasonIsi: { isEmriId: ie } }] });
          assert.equal(d.durum, 200, JSON.stringify(d.govde));
          const t = await istek('yonetici', 'POST', `/adimli-emirler/${e}/is-emirleri/${ie}/fason-tamamla`);
          assert.equal(t.durum, 200, JSON.stringify(t.govde));
          // Dönen parça mal kabuldedir; son adımın istasyonuna taşınması bu testin konusu değildir.
          await o().sahip.sorgu("UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND miktar <> 0 AND konum_id = (SELECT id FROM stok_konum WHERE kod = 'KABUL')", [k.ham, k.konum]);
          await say(e, n);
        }
        await denkMi(k); await denkMi(k, 0, k.ikinci);
      }
    });

    test('adım hâli açılmamış rotada (parça hep hammadde) dağıtma ve kol', async () => {
      const k = await kur({ statusuz: true });
      await verildi(k, '10');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      for (let op = 20; op <= 30; op += 10) { await say(a, 5); await say(b, 4); }
      await denkMi(k);
      const m = await kur({ statusuz: true });
      await verildi(m, '10');
      await say(m.id, 9);
      const c = await kolAyir(m.id, 2, 5);
      await say(m.id, 4); await say(c, 5); await say(m.id, 9);
      await denkMi(m);
    });
  });
});
