import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { IsMalzemeleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { emirdeKullanilan, emirlereVerilen, emirlerinNetSarfi } from './disari.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5010: payı okuyan ekran ve planlama, pay kaydının kısıtları. Kurulum ve ölçü elle-payi-ortak.test.ts dosyasındadır; K numaraları kabul
// maddeleridir.
describe('5010 elle verilen malzemenin payı: iş malzemeleri ekranı, planlamanın verileni ve kaydı (gerçek PostgreSQL)', () => {
  const { kanalSec, o, istek, kur, verildi, dagit, kolAyir, say, denkMi, yonetici, istasyon } = ellePayiOrtami('stok_elle_payi_planlama');

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K19: iş malzemeleri ekranı ve başlatma partide yalnız stoktan beklenene bakar; malzeme isteği doğmaz', async () => {
      for (const once of [true, false]) {
        const k = await kur();
        await verildi(k, '10');
        if (once) await say(k.id, 9);
        const partiler = await dagit(k.id, [5, 4]) as [number, number];
        const c = await istek<IsMalzemeleriCevabi>('yonetici', 'GET', `/stok/teslim-kutusu/is-malzemeleri?istasyonId=${istasyon()}`);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const l = c.govde.isler.filter((x) => partiler.includes(x.uretimEmriId) && x.siradaki === true).flatMap((x) => x.malzemeler.map((y) => [x.uretimEmriId, y.malzemeId, y.emreVerilen, y.eksik])).sort((x, y) => Number(x[0]) - Number(y[0]));
        assert.deepEqual(l, [[partiler[0], k.ham, '5.556', false], [partiler[1], k.ham, '4.444', false]], JSON.stringify(c.govde));
        for (let op = once ? 20 : 10; op <= 30; op += 10) { await say(partiler[1], 4); await say(partiler[0], 5); }
        await denkMi(k);
        assert.deepEqual(await o().sahip.sorgu('SELECT no FROM stok_malzeme_istegi WHERE malzeme_id = $1', [k.ham]), []);
      }
    });

    test('K21: elle malzeme verilmemiş işte pay yazılmaz; dağıtma, kol ve birleşme eskisi gibi', async () => {
      const k = await kur();
      await say(k.id, 9);
      const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
      const c = await kolAyir(a, 2, 2);
      await say(c, 2); await say(a, 3); await say(b, 4); await say(a, 5); await say(b, 4);
      await denkMi(k);
      assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_elle_payi WHERE malzeme_id = $1', [k.ham]))!.n, 0);
    });
  });

  test('planlamanın verileni: bölmede toplam değişmez, pay partide görünür; hareket ana işte kalır, kart ikamesi iki işte de engellenir', async () => {
    const oku = async (ids: number[], malzemeId: number): Promise<number[]> => {
      const l = await emirlereVerilen(o().vt, ids);
      return ids.map((id) => Number(l.find((x) => x.emirId === id && x.malzemeId === malzemeId)?.miktar ?? '0'));
    };
    const k = await kur();
    await verildi(k, '10');
    assert.deepEqual(await oku([k.id], k.ham), [10]);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    assert.deepEqual(await oku([k.id, a, b], k.ham), [0, 5.556, 4.444]);
    assert.deepEqual((await emirlerinNetSarfi(o().vt, [k.id, a, b])).map((x) => [x.emirId, Number(x.miktar)]), [[k.id, 10]]);
    assert.deepEqual([await emirdeKullanilan(o().vt, k.id, k.ham), await emirdeKullanilan(o().vt, a, k.ham)].map(Number), [10, 5.556]);
    for (const op of [10, 20, 30]) { await say(a, 5); await say(b, 4); assert.equal((await oku([k.id, a, b], k.ham))[0], 0, `op ${String(op)}`); }
    await denkMi(k);
    assert.deepEqual(await oku([k.id, a, b], k.ham), [0, 25, 20], 'bitince verilen, partinin ihtiyacıdır: elle payı artı stoktan düşen');
  });

  test('pay kaydı: sıfır miktar, aynı iş ve boş neden yazılmaz; satır değişmez, silinmez', async () => {
    const k = await kur(), m = await kur();
    const ekle = (hedef: number, miktar: string, neden: string) => o().sahip.sorgu(
      'INSERT INTO stok_elle_payi (malzeme_id, kaynak_emir_id, hedef_emir_id, miktar, geri, neden, kisi_id) VALUES ($1, $2, $3, $4, false, $5, $6)', [k.ham, k.id, hedef, miktar, neden, yonetici()]);
    await assert.rejects(ekle(m.id, '0', 'Deneme'), /stok_elle_payi_miktar_arti/);
    await assert.rejects(ekle(k.id, '1', 'Deneme'), /stok_elle_payi_iki_emir/);
    await assert.rejects(ekle(m.id, '1', ' '), /stok_elle_payi_neden_dolu/);
    await ekle(m.id, '1', 'Deneme');
    await assert.rejects(o().sahip.sorgu('UPDATE stok_elle_payi SET miktar = 2 WHERE malzeme_id = $1', [k.ham]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM stok_elle_payi WHERE malzeme_id = $1', [k.ham]));
  });
});
