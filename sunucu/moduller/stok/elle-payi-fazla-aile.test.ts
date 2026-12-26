import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimFarkiOnayla, sayimYap } from './servis/hareket.ts';
import { fazlaAileOrtami } from './elle-payi-fazla-aile-ortak.test.ts';
import { PAY } from './elle-payi-fazla-ortak.test.ts';

// 5106: fazla sayanın eksiği hatalı parça koluna ya da katılmış kolun kardeşine geçmez.
describe('5106 bölünmüş işte fazla sayım: hatalı parça ve katılmış kol (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { o, kim, tx, uyarilar, sayimYaz, bitir, karar, kalaniSay, hataliylaBitir, aileKur, payiSay, fazlaSay, eksi } = fazlaAileOrtami('stok_elle_payi_fazla_aile');

  for (const fazla of ['kol', 'ust'] as const) test(`L16: hepsi elle verilmişken ${fazla} fazla sayar; reworke ayrılmış parçanın payı durur`, async () => {
    const a = await aileKur('45');
    const [h] = await hataliylaBitir(a.kardes, 1, 1);
    await karar(h!, 'rework');
    uyarilar.splice(0);
    await payiSay(a[fazla], PAY[fazla], fazla);
    await fazlaSay(a[fazla]);
    const oteki = fazla === 'kol' ? 'ust' : 'kol';
    await payiSay(a[oteki], PAY[oteki], oteki);
    await kalaniSay(h!.kol, 1);
    assert.doesNotMatch(uyarilar.splice(0).join(), /eksik/, 'rework kolu');
    assert.equal(await eksi(a.ham), -5);
  });

  for (const elle of [null, '10'] as const) test(`L3: sayıp katılan koldan sonra üst fazla sayar, elle ${elle ?? 'yok'}; son sayan kardeş payını alır`, async () => {
    const a = await aileKur(elle);
    await payiSay(a.kol, PAY.kol, 'kol');
    await bitir(a.kol);
    uyarilar.splice(0);
    await payiSay(a.ust, PAY.ust, 'ust');
    await fazlaSay(a.ust);
    await payiSay(a.kardes, PAY.kardes, 'kardes');
    assert.equal(await eksi(a.ham), -5);
  });

  test('L3: fazla sayıp katılan kolun fazlası bir kez sayılır; üst ve kardeş payını alır', async () => {
    const a = await aileKur(null);
    await payiSay(a.kol, PAY.kol, 'kol');
    await sayimYaz(a.kol, 1);
    await bitir(a.kol);
    uyarilar.splice(0);
    await payiSay(a.ust, PAY.ust, 'ust');
    await payiSay(a.kardes, PAY.kardes, 'kardes');
    assert.equal(await eksi(a.ham), -5);
  });

  for (const katil of [true, false]) test(`L3: fazla sayan kol ${katil ? 'katılmışken' : 'açıkken'} stok sayımı 5 kg eksik bulur; kardeş yalnız gerçek eksiği görür`, async () => {
    const a = await aileKur(null, '45', undefined, { kol: 2, kardes: 3 });
    await payiSay(a.kol, 2, 'kol');
    await sayimYaz(a.kol, 1);
    if (katil) await bitir(a.kol);
    uyarilar.splice(0);
    await payiSay(a.ust, PAY.ust, 'ust');
    await payiSay(a.kardes, 1, 'kardes');
    const satirlar = await o().sahip.sorgu<{ konum: number; statuId: number; miktar: string }>("SELECT konum_id AS konum, statu_id AS \"statuId\", miktar::text FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 ORDER BY statu_id", [a.ham]);
    await tx((db) => sayimYap(db, kim('yonetici'), { konumId: satirlar[0]!.konum, satirlar: satirlar.map((x, i) => ({
      malzemeId: a.ham, partiId: null, statuId: x.statuId, kaliteDurumu: 'serbest', sayilanMiktar: String(Number(x.miktar) - (i === 0 ? 5 : 0)), beklenenMiktar: x.miktar, beklenenYolda: '0',
    })) }));
    const fark = await o().sahip.tek<{ id: number; surum: number }>('SELECT id, surum FROM stok_sayim_farki WHERE malzeme_id = $1', [a.ham]);
    await tx((db) => sayimFarkiOnayla(db, kim('planlama').id, fark!.id, { surum: fark!.surum }));
    await sayimYaz(a.kardes, 2);
    assert.match(uyarilar.splice(0).join(), / 5 eksik/);
    assert.equal(await eksi(a.ham), -10);
  });

  test('L3: iki fazla sayıp katılan kol, payı bir parça olan üst; son sayan kardeş payını alır', async () => {
    const a = await aileKur(null, '45', undefined, { kol: 3, kardes: 5 });
    await payiSay(a.kol, 3, 'kol');
    await sayimYaz(a.kol, 2);
    await bitir(a.kol);
    uyarilar.splice(0);
    await payiSay(a.ust, 1, 'ust');
    await payiSay(a.kardes, 5, 'kardes');
    assert.equal(await eksi(a.ham), -10);
  });
});
