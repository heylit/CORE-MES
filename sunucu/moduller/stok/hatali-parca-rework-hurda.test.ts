import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5097: 9 parçanın 8'i kabul edildi, 1'i rework'te. Rework ve tekrar adımında o 1 parçadan fazla hurda sayılırsa öteki parçaların malzemesi
// düşer; sağlamdaki gibi sayım yazılır, operatör uyarılır. Rota adımında da uyarılır (5153). Veriler uydurmadır.
describe('5097 rework adımında parçadan fazla hurda (gerçek PostgreSQL)', () => {
  const { basla, bitir, hatali, hataliylaKolsuz, kanalSec, karar, kur, o, say, sayimYaz, uyarilar } = hataliElleOrtami('stok_hatali_rework_hurda');
  before(async () => {
    kanalSec('ret');
    await o().sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-girenden-fazla', 'true', (SELECT min(id) FROM kisi))
      ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });
  const reworkte = async (): Promise<number> => {
    const k = await kur({ adimlar: [{ op: 100, ham: '5' }, { op: 200 }, { op: 300 }] });
    const h = await hataliylaKolsuz(k.id, 8), u = await hatali(k.id, 1);
    await karar(h, 'kabul');
    await karar(u, 'rework');
    uyarilar.length = 0;
    return k.id;
  };

  test('rework adımında 1 parçanın yerine 2 hurda sayılınca uyarır, sayım yazılır', async () => {
    const id = await reworkte();
    await basla(id);
    assert.deepEqual(uyarilar, []);
    await sayimYaz(id, 1, 'hurda');
    assert.match(uyarilar.join(' '), /sayılan 2, önceki adımdan gelen 1; 1 fazla/);
  });

  test('parça tekrar adımında hurda olursa uyarmaz', async () => {
    const id = await reworkte();
    await basla(id);
    await bitir(id);
    await basla(id);
    await sayimYaz(id, -1);
    await sayimYaz(id, 1, 'hurda');
    assert.deepEqual(uyarilar, []);
  });

  test('rota adımında gelenden fazla hurda uyarır, sağlamı azaltmayı söyler; gelen kadarı uyarmaz', async () => {
    const k = await kur({ adimlar: [{ op: 100 }, { op: 200 }] });
    await say(k.id, 5);
    uyarilar.length = 0;
    await basla(k.id);
    await sayimYaz(k.id, 4, 'hurda');
    assert.deepEqual(uyarilar, []);
    await sayimYaz(k.id, 2, 'hurda');
    assert.match(uyarilar.join(' '), /sayılan 7, önceki adımdan gelen 5; 2 fazla.*Sayılmış parça hurdaya çıktıysa sağlam sayıyı azaltın\./);
  });
});
