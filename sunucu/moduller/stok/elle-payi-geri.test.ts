import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { UST_KAYIT_ISLEM } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5010: verme ve geri alma. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul maddeleridir.
describe('5010 elle verilen malzemenin payı: verme ve geri alma (gerçek PostgreSQL)', () => {
  const { kanalSec, o, istek, kur, ver, verildi, dagit, sayimYaz, basla, say, stok, pay, denkMi } = ellePayiOrtami('stok_elle_payi_geri');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K4: bütünüyle dağıtılmış ana işe malzeme verilmez (çıkış, sepetten stoktan düşme); çalışan adımda dağıtılmışta verilir', async () => {
      const k = await kur();
      const [a] = await dagit(k.id, [5, 4]) as [number, number];
      const once = await stok(k.ham);
      const c = await ver(k, '10');
      assert.deepEqual([c.durum, c.govde.mesaj], [409, UST_KAYIT_ISLEM]);
      const sepete = await istek('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: k.ham, miktar: '10', kaynakKonumId: k.konum });
      assert.equal(sepete.durum, 200, JSON.stringify(sepete.govde));
      const d = await istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/sepet/stoktan-dus', { cikisNedeni: 'uretime_sarf', uretimEmriId: k.id });
      assert.deepEqual([d.durum, d.govde.mesaj], [409, UST_KAYIT_ISLEM]);
      assert.deepEqual(await stok(k.ham), once);
      const partiye = await istek('yonetici', 'POST', '/stok/sepet/stoktan-dus', { cikisNedeni: 'uretime_sarf', uretimEmriId: a });
      assert.equal(partiye.durum, 200, JSON.stringify(partiye.govde));
      // Emre bağlı olmayan ya da üretime sarf olmayan çıkış etkilenmez.
      const diger = await istek('yonetici', 'POST', '/stok/cikis', { malzemeId: k.ham, konumId: k.konum, miktar: '1', cikisNedeni: 'diger', aciklama: 'ORN' });
      assert.equal(diger.durum, 200, JSON.stringify(diger.govde));

      const m = await kur();
      await say(m.id, 9);
      await basla(m.id); await sayimYaz(m.id, 2);
      await dagit(m.id, [4, 2]);
      await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', 5, now())", [m.ham, m.konum]);
      await verildi(m, '5');
    });

    test('K5: dağıtıldıktan sonra partiye verilen yalnız o partinindir', async () => {
      // İlk adım partide sayılacak.
      const k = await kur();
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      await verildi(k, '10', a);
      for (let op = 10; op <= 30; op += 10) { await say(b, 4); await say(a, 5); }
      await denkMi(k);
      // Bölmeden önce 10 ana işe, sonra 5 partiye; ilk adım partide.
      const m = await kur();
      await verildi(m, '10');
      const [c, d] = await dagit(m.id, [5, 4]) as [number, number];
      await verildi(m, '5', c);
      assert.deepEqual([await pay(c, m.ham), await pay(d, m.ham)], [5.556, 4.444]);
      for (let op = 10; op <= 30; op += 10) { await say(c, 5); await say(d, 4); }
      await denkMi(m);
      // Aynısı, ilk adım bölmeden önce sayılmış: verilen 5 fazladır, hiçbir partide eksi doğurmaz.
      const n = await kur({ stok: '50' });
      await verildi(n, '10');
      await say(n.id, 9);
      const [e, f] = await dagit(n.id, [5, 4]) as [number, number];
      await verildi(n, '5', e);
      for (let op = 20; op <= 30; op += 10) { await say(f, 4); await say(e, 5); }
      await denkMi(n);
    });

    test('K15: elle verilenin geri alınması; kullanılmamış pay geri çekilir, sayımda kullanılmışsa ret ve hangi iş olduğu', async () => {
      const geriAl = (id: number) => istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/hareketler/${id}/geri-al`, {});
      const topluGeriAl = (...hareketIdler: number[]) => istek<{ mesaj?: string }>('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler });
      const emirNo = async (id: number): Promise<string> => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
      // (a) ve (c): 6 + 4 verilmiş, ilk adım partide, parti 1 bitmiş.
      for (const toplu of [false, true]) {
        const k = await kur();
        const alti = await verildi(k, '6'), dort = await verildi(k, '4');
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        for (let op = 10; op <= 30; op += 10) await say(a, 5);
        const once = await stok(k.ham);
        const red = await topluGeriAl(alti, dort);
        assert.equal(red.durum, 409); assert.match(red.govde.mesaj!, new RegExp(`${await emirNo(a)}: 5\\.556`));
        assert.deepEqual([await stok(k.ham), await pay(b, k.ham)], [once, 4.444], 'toplu geri alma hepsi ya da hiçbiri');
        const c = toplu ? await topluGeriAl(dort) : await geriAl(dort);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        assert.deepEqual([await pay(a, k.ham), await pay(b, k.ham)], [5.556, 0.444]);
        for (let op = 10; op <= 30; op += 10) await say(b, 4);
        await denkMi(k);
      }
      // Hiçbir parti başlamamışken kullanılmamış pay en son açılan partiden başlayarak çekilir.
      const s = await kur();
      await verildi(s, '6');
      const sonraki = await verildi(s, '4');
      const [s1, s2] = await dagit(s.id, [5, 4]) as [number, number];
      assert.equal((await geriAl(sonraki)).durum, 200);
      assert.deepEqual([await pay(s1, s.ham), await pay(s2, s.ham)], [5.556, 0.444]);
      for (let op = 10; op <= 30; op += 10) { await say(s1, 5); await say(s2, 4); }
      await denkMi(s);
      // (b): tek 10, 5,556'sı kullanılmış; tamamı ret, kullanılan kadara düzeltilir. İlk adım bölmeden önce de sayılmış olabilir.
      for (const once of [false, true]) {
        const k = await kur(once ? { stok: '49.444' } : {});
        const on = await verildi(k, '10');
        if (once) await say(k.id, 9);
        const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
        for (let op = once ? 20 : 10; op <= 30; op += 10) await say(a, 5);
        const red = await geriAl(on);
        assert.equal(red.durum, 409); assert.match(red.govde.mesaj!, new RegExp(`${await emirNo(a)}: 5\\.556`));
        // 5070: ilk adımı ana işte sayılmış partiye doğrusu önce verilir, sonra ana işinki azaltılır.
        if (once) {
          const onceki = await stok(k.ham);
          assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${on}/akis-duzelt`, { eylem: 'miktar', miktar: '5.556', neden: 'ORN düzeltme' })).durum, 409);
          assert.deepEqual(await stok(k.ham), onceki);
          await verildi(k, '4.444', b);
        }
        const d = await istek('yonetici', 'POST', `/stok/hareketler/${on}/akis-duzelt`, { eylem: 'miktar', miktar: '5.556', neden: 'ORN düzeltme' });
        assert.equal(d.durum, 200, JSON.stringify(d.govde));
        assert.deepEqual([await pay(a, k.ham), await pay(b, k.ham)], [5.556, 0]);
        // Geri dönen 4,444 hammaddedir; ilk adımı partide sayılacaksa sayım stoktan alır.
        for (let op = once ? 20 : 10; op <= 30; op += 10) await say(b, 4);
        await denkMi(k, once ? 4.444 : 0);
      }
      // (d): partiye verilenin geri alınması öteki partiyi etkilemez; bölmeden önce geri alma bugünkü gibidir.
      const m = await kur();
      const ilk = await verildi(m, '7');
      assert.equal((await geriAl(ilk)).durum, 200);
      await verildi(m, '10');
      const [p, r] = await dagit(m.id, [5, 4]) as [number, number];
      const bes = await verildi(m, '5', p);
      await say(r, 4);
      assert.equal((await geriAl(bes)).durum, 200);
      assert.deepEqual([await pay(p, m.ham), await pay(r, m.ham)], [5.556, 4.444]);
      await say(p, 5); for (let op = 20; op <= 30; op += 10) { await say(p, 5); await say(r, 4); }
      await denkMi(m);
      // (e): parti yeniden bölünmüşse kullanılmamış pay alttaki partilerden de geri çekilir.
      const n = await kur();
      const hepsi = await verildi(n, '10');
      const [n1, n2] = await dagit(n.id, [5, 4]) as [number, number];
      const [n3, n4] = await dagit(n1, [3, 2]) as [number, number];
      assert.equal(await pay(n3, n.ham) + await pay(n4, n.ham), 5.556);
      assert.equal((await geriAl(hepsi)).durum, 200);
      for (const e of [n.id, n1, n2, n3, n4]) assert.equal(await pay(e, n.ham), 0);
      for (let op = 10; op <= 30; op += 10) { await say(n3, 3); await say(n4, 2); await say(n2, 4); }
      await denkMi(n);
      // (f): ilk adım ana işte sayılmış: verilenin bir kısmı geri alınmaz; partiye doğrusu verilince alınır (5070).
      const t = await kur({ stok: '49' });
      await verildi(t, '6');
      const dort = await verildi(t, '4');
      await say(t.id, 9);
      const [t1, t2] = await dagit(t.id, [5, 4]) as [number, number];
      const onceki = await stok(t.ham);
      assert.equal((await geriAl(dort)).durum, 409);
      assert.deepEqual(await stok(t.ham), onceki);
      await verildi(t, '4', t2);
      assert.equal((await geriAl(dort)).durum, 200);
      await say(t1, 5); await say(t2, 4); await say(t1, 5); await say(t2, 4);
      await denkMi(t, 4);
    });
  });
});
