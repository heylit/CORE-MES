import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5010: iptal, payı kaydedilmemiş eski iş ve hatalı parça. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: iptal, eski iş ve hatalı parça (gerçek PostgreSQL)', () => {
  const { kanalSec, o, kim, tx, istek, surum, kur, verildi, dagit, sayimYaz, basla, bitir, say, stok, pay, denkMi, yonetici } = ellePayiOrtami('stok_elle_payi_iptal');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K23, K24: payı kaydedilmeden bölünmüş eski iş', async () => {
      const eskit = async (id: number): Promise<void> => {
        await o().sahip.sorgu('ALTER TABLE stok_elle_payi DISABLE TRIGGER USER');
        await o().sahip.sorgu('DELETE FROM stok_elle_payi WHERE kaynak_emir_id = $1 OR hedef_emir_id = $1', [id]);
        await o().sahip.sorgu('ALTER TABLE stok_elle_payi ENABLE TRIGGER USER');
      };
      // İlk adım bölmeden önce sayılmış: sıradaki sayımda kendiliğinden açılır.
      const k = await kur();
      await verildi(k, '10');
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      assert.equal(await pay(a, k.ham), 0);
      for (let op = 20; op <= 30; op += 10) { await say(a, 5); await say(b, 4); }
      await denkMi(k);
      // Geri alınıp partilere yeniden verilir. İlk adım bölmeden önce sayılmışsa önce partilere verilir (5070), partide sayılacaksa sonra.
      for (const once of [true, false]) {
        const m = await kur(once ? { stok: '55' } : {});
        const on = await verildi(m, '10');
        if (once) await say(m.id, 9);
        const [c, d] = await dagit(m.id, [5, 4]) as [number, number];
        await eskit(m.id);
        const partilere = async (): Promise<void> => { await verildi(m, '5.556', c); await verildi(m, '4.444', d); };
        if (once) {
          const onceki = await stok(m.ham);
          assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${on}/geri-al`, {})).durum, 409);
          assert.deepEqual(await stok(m.ham), onceki);
          await partilere();
        }
        const g = await istek('yonetici', 'POST', `/stok/hareketler/${on}/geri-al`, {});
        assert.equal(g.durum, 200, JSON.stringify(g.govde));
        if (!once) await partilere();
        for (let op = once ? 20 : 10; op <= 30; op += 10) { await say(c, 5); await say(d, 4); }
        await denkMi(m, once ? 10 : 0);
      }
    });

    test('K25: partilerden biri biter, öteki iptal olur; kullanılmayan stoğa alınır', async () => {
      for (const once of [true, false]) {
        const k = await kur();
        const alti = await verildi(k, '5.556'), dort = await verildi(k, '4.444');
        if (once) await say(k.id, 9);
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        for (let op = once ? 20 : 10; op <= 30; op += 10) await say(a, 5);
        const i = await istek('yonetici', 'POST', `/adimli-emirler/${b}/iptal`, { surum: await surum(b) });
        assert.equal(i.durum, 200, JSON.stringify(i.govde));
        assert.equal(await pay(b, k.ham), 0);
        assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${alti}/geri-al`, {})).durum, 409);
        assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${dort}/geri-al`, {})).durum, 200);
        await denkMi(k, 20);
      }
    });

    test('K26: gelen malzemeyi bekleyen işte partilere fazladan ayrılmaz', async () => {
      const k = await kur({ stok: '10' });
      await o().sahip.sorgu('INSERT INTO stok_emir_rezerve_istegi (uretim_emri_id, kisi_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [k.id, yonetici()]);
      await verildi(k, '10');
      const partiler = await dagit(k.id, [5, 4]);
      const kabul = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: k.ham, miktar: '60' }] });
      assert.equal(kabul.durum, 200, JSON.stringify(kabul.govde));
      const ayrilan = (await o().sahip.sorgu<{ e: number; m: number }>('SELECT uretim_emri_id AS e, sum(miktar)::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 GROUP BY 1 ORDER BY 1', [k.ham]));
      assert.deepEqual(ayrilan, [{ e: partiler[0], m: 19.444 }, { e: partiler[1], m: 15.556 }]);
    });

    test('K29: hatalı kaydın iptalinde kola geçen pay üste döner', async () => {
      // Sayım da kol da önce stoktakini alır: elle verilen 27 ise 18 kg stoktandır;
      // 15 kg sayılan 3 adede, 3 kg kola gider, kolun kalan 2 kg paydandır. Sonraki adımda pay ancak kolun sayımında geçer.
      for (const [elle, op, gecen] of [[45, 10, 5], [27, 10, 2], [45, 20, 0]] as const) {
        const k = await kur();
        await verildi(k, String(elle));
        if (op > 10) await say(k.id, 9);
        await basla(k.id); await sayimYaz(k.id, 2);
        const h = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${k.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
        assert.deepEqual([h.durum, h.govde.kolAcildi], [200, true], JSON.stringify(h.govde));
        const kol = h.govde.hedefEmir.id;
        assert.equal(await pay(kol, k.ham), gecen);
        const i = await istek('operator', 'POST', `/uretim-emirleri/${k.id}/hatali-kayitlari/${h.govde.kayitId}/iptal`);
        assert.equal(i.durum, 200, JSON.stringify(i.govde));
        assert.deepEqual([await pay(kol, k.ham), await pay(k.id, k.ham)], [0, 0]);
        await sayimYaz(k.id, 6);
        await bitir(k.id);
        for (let sonraki = op + 10; sonraki <= 30; sonraki += 10) await say(k.id, 9);
        await denkMi(k);
      }
    });

    test('K29: hatalı parça kolu; bitişin geri alınıp yeniden bitirilmesi', async () => {
      const hataliKol = async (e: number): Promise<number> => {
        const h = await istek<{ kayitId: number; hedefEmir: { id: number }; kolAcildi: boolean }>('operator', 'POST', `/uretim-emirleri/${e}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
        assert.equal(h.durum, 200, JSON.stringify(h.govde));
        assert.equal(h.govde.kolAcildi, true);
        await tx((db) => hataliKarariVer(db, kim('yonetici'), h.govde.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
        return h.govde.hedefEmir.id;
      };
      // İlk adım bölmeden önce sayılmış ya da sayılmamış; hatalı parça ilk, orta ya da son adımda ayrılır.
      for (const op of [20, 10, 30]) {
        const k = await kur();
        await verildi(k, '10');
        if (op > 10) await say(k.id, 9);
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        if (op === 30) { await say(a, 5); await say(b, 4); }
        await basla(a); await sayimYaz(a, 2);
        const kol = await hataliKol(a);
        await sayimYaz(a, 1); await bitir(a);
        await say(kol, 1); await say(kol, 1);
        const ie = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [b, op]))!.id;
        await basla(b); await sayimYaz(b, 2); await bitir(b);
        const dolu = [await stok(k.ham), await pay(b, k.ham)];
        const g = await istek('yonetici', 'POST', `/adimli-emirler/${b}/is-emirleri/${ie}/bitisi-geri-al`);
        assert.equal(g.durum, 200, JSON.stringify(g.govde));
        assert.deepEqual([await stok(k.ham), await pay(b, k.ham)], dolu);
        await sayimYaz(b, 1); await bitir(b);
        for (let sonraki = op + 10; sonraki <= 30; sonraki += 10) { await say(a, 5); await say(b, 4); }
        await denkMi(k);
      }
    });
  });
});
