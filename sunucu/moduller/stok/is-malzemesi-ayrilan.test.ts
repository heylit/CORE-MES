import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { hataliParcaOrtami } from './hatali-parca-ortak.test.ts';
import { komuttaIsMalzemeleri } from './servis/is-malzemesi.ts';

// 5437: ekranın istediği kadar malzeme geldikten sonra iş ayrılırsa (hatalı parça, hurda kararı, parti) sayım uyarısız biter; ekran da eksik
// göstermez. Veriler uydurmadır.
describe('5437 malzemesi tam gelmiş iş ayrılınca eksik göstermez: hatalı parça', { timeout: 600_000 }, () => {
  const { hazirla, istasyonaVer, baslat, terminal, hatali, karar, isMalzemesi, isMalzemesiIste } = hataliParcaOrtami();
  for (const [miktar, dizi] of [
    ['0.0175', ['b1']], ['0.0175', ['s2', 'b1', 's3']], ['0.0175', ['b3', 's2']], ['0.0033', ['b1', 'b1', 'b1']], ['0.0175', ['s2', 'r2', 'b5']],
    ['0.0175', ['h1', 'h1', 'h1']],
  ] as const) test(`${miktar}: ${dizi.join(' ')} (s sağlam, b bekleyen, r red, h hurda kararı)`, async () => {
    const x = await hazirla({ adim: 2, statulu: [10], miktar, stok: '1', teslim: '0.001' });
    const [, istenen] = await isMalzemesi(x.a.id, x.e, 10);
    await istasyonaVer(x, (Number(istenen) - 0.001).toFixed(3));
    await baslat(x.e);
    let kalan = 10;
    for (const a of dizi) {
      const n = Number(a.slice(1));
      if (a.startsWith('s')) assert.equal((await terminal(x.e, { tur: 'saglam', adet: n })).durum, 200);
      else {
        const h = await hatali(x.e, n);
        if (a.startsWith('r')) await karar(h.kayit, 'red');
        if (a.startsWith('h')) await karar(h.kayit, 'hurda');
      }
      kalan -= n;
      const [istasyonda, gereken, adet, eksik] = await isMalzemesi(x.a.id, x.e, 10);
      assert.deepEqual([adet, eksik], [kalan, false], a);
      assert.ok(Number(gereken) <= Number(istasyonda) + 1e-9, `${a}: gereken ${String(gereken)}, istasyonda ${String(istasyonda)}`);
    }
    assert.equal((await isMalzemesiIste(x.a.id, x.e, 10, x.hm, null)).durum, 400);
    const son = await terminal(x.e, { tur: 'saglam', adet: kalan });
    assert.deepEqual([son.durum, son.uyari], [200, null]);
  });
});

describe('5437 malzemesi tam gelmiş iş ayrılınca eksik göstermez: parti', { timeout: 600_000 }, () => {
  const { o, kim, tx, istasyon, kur, basla, sayimYaz, uyarilar, dagit } = ellePayiOrtami('stok_is_malzemesi_ayrilan');
  test('0,0175 x 20, dört parti: son partide de istek çıkmaz, sayım uyarısız biter', async () => {
    const k = await kur({ adet: 20, birAdet: '0.0175', stok: '0' });
    const oku = async (e: number) => (await tx((db) => komuttaIsMalzemeleri(db, kim('yonetici'), istasyon()))).isler.find((x) => x.uretimEmriId === e && x.opNo === 10)!.malzemeler.find((m) => m.malzemeId === k.ham)!;
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', $3, now())", [k.ham, k.konum, (await oku(k.id)).gereken]);
    const gorulen: string[] = [];
    for (const e of await dagit(k.id, [5, 5, 5, 5])) {
      const m = await oku(e);
      if (Number(m.gereken) > Number(m.istasyonda) + 1e-9) gorulen.push(`${m.istasyonda} / ${m.gereken}`);
      await basla(e);
      await sayimYaz(e, 4);
      assert.deepEqual(uyarilar.splice(0), []);
    }
    assert.deepEqual(gorulen, []);
  });
});
