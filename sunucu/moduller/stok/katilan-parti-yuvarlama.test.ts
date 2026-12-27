import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { emirBaslat, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';

// 5211: kesirli kiloda ailenin yuvarlama payı adımın toplam hedefinden bulunur; işe katılmış partinin parçası hem partide hem işte sayılmaz.
const ADET = 8, PARTI = 5;
for (const bolum of [0, 1]) describe(`5211 katılan partili işte yuvarlama, ${bolum + 1}. bölüm (gerçek PostgreSQL)`, { timeout: 900_000 }, () => {
  const test = bolumunTesti(bolum, 2);
  const t = hataliElleOrtami(`stok_katilan_yuvarlama_${bolum}`);
  const tamKilo = (kg: string): string => String(Math.ceil(Number(kg) * ADET * 1000 - 1e-6) / 1000);
  const kur = (kg: string, stok = tamKilo(kg)) => t.kur({ adet: ADET, birAdet: kg, stok, adimlar: [{ op: 10, ham: kg }, { op: 20 }, { op: 30 }, { op: 40 }, { op: 50 }] });
  const hataliAyir = async (e: number, n: number): Promise<Ayrilan> => {
    await t.makineVer(e);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), e));
    return t.hatali(e, n);
  };
  // Yeniden sayılan ilk parça karar bekler; onaylanınca kalan sayılır ve adım biter.
  const partiyiBitir = async (e: number, adet: number): Promise<void> => {
    await t.sayimYaz(e, 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), e, 'onay'));
    if (adet > 1) await t.sayimYaz(e, adet - 1);
    await t.bitir(e);
  };
  const temiz = async (ham: number): Promise<void> => {
    assert.deepEqual(await t.stok(ham), {});
    assert.deepEqual(t.uyarilar.splice(0), []);
  };

  for (const kg of ['1.6666', '0.3334', '5']) for (const once of [false, true]) for (const [n, karar] of [[1, 'hurda'], [2, 'hurda'], [1, 'kabul']] as const) for (const anaOnce of [false, true]) {
    test(`${kg} kg, parti ${once ? 'üretildikten' : 'üretilmeden'} ayrılır, ${String(n)} hatalı ${karar}, ana iş ${anaOnce ? 'önce' : 'sonra'}`, async () => {
      t.uyarilar.splice(0);
      const x = await kur(kg);
      if (once) await t.say(x.id, ADET);
      const p = await t.kolAyir(x.id, 2, PARTI, 50);
      if (!once) await t.say(x.id, ADET);
      const kalan = PARTI - (karar === 'hurda' ? n : 0), biten = ADET - (karar === 'hurda' ? n : 0);
      if (anaOnce) await t.say(x.id, 3);
      await t.karar(await hataliAyir(p, n), karar);
      await partiyiBitir(p, PARTI - n);
      await t.say(p, kalan);
      if (anaOnce) await t.say(x.id, 3);
      await t.say(p, kalan);
      for (const adet of anaOnce ? [3, biten] : [3, 3, 3, biten]) await t.say(x.id, adet);
      await temiz(x.ham);
    });
  }
  for (const once of [false, true]) test(`parti ${once ? 'üretildikten' : 'üretilmeden'} ayrılır, 1 hatalı rework'ten geçer`, async () => {
    const x = await kur('1.6666');
    if (once) await t.say(x.id, ADET);
    const p = await t.kolAyir(x.id, 2, PARTI, 50);
    if (!once) await t.say(x.id, ADET);
    const h = await hataliAyir(p, 1);
    await t.karar(h, 'rework');
    await partiyiBitir(p, PARTI - 1);
    await t.kalaniSay(h.kol, 1);
    for (let i = 0; i < 2; i += 1) await t.say(p, PARTI);
    for (const adet of [3, 3, 3, ADET]) await t.say(x.id, adet);
    await temiz(x.ham);
  });
  test('parti içinde parti, bir hurda: uyarısız biter', async () => {
    const x = await kur('1.6666');
    await t.say(x.id, ADET);
    const p = await t.kolAyir(x.id, 2, PARTI, 50);
    const q = await t.kolAyir(p, 2, 2, 40);
    await t.karar(await hataliAyir(p, 1), 'hurda');
    await partiyiBitir(p, 2);
    for (let i = 0; i < 2; i += 1) await t.say(q, 2);
    await t.say(p, 2);
    await t.say(p, 4);
    for (const adet of [3, 3, 3, 7]) await t.say(x.id, adet);
    await temiz(x.ham);
  });
  test('iki gram ve bir parça eksik stokta sayım yine durur', async () => {
    for (const stok of ['13.331', '11.666']) {
      const x = await kur('1.6666', stok);
      await assert.rejects(t.say(x.id, ADET), /yetmiyor/u);
    }
    t.uyarilar.splice(0);
  });
  test('bir parça, parti katıldıktan sonra stoktan çıkarsa ana iş durur', async () => {
    const x = await kur('1.6666');
    await t.say(x.id, ADET);
    const p = await t.kolAyir(x.id, 2, PARTI, 50);
    await t.karar(await hataliAyir(p, 1), 'hurda');
    await partiyiBitir(p, 4);
    for (let i = 0; i < 2; i += 1) await t.say(p, 4);
    await t.say(x.id, 3);
    const dusen = await t.o().sahip.sorgu(
      'UPDATE stok_bakiye SET miktar = miktar - 1.666 WHERE malzeme_id = $1 AND miktar = 4.999 RETURNING statu_id', [x.ham]);
    assert.equal(dusen.length, 1);
    await assert.rejects(t.say(x.id, 3), /yetmiyor|eksik/u);
    t.uyarilar.splice(0);
  });
});
