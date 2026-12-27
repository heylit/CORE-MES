import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ortakLotsuzOrtami } from './ortak-lotsuz-satir-ortak.test.ts';
import { uclar } from './uclar.ts';

// 5247 K31: parçanın sahibi kaydı daha hiçbir ekranda, listede ve sınırda kullanılmaz: uygulamanın kayıt tablolarını okuma yetkisi kaldırılınca stok ve
// işin bütün okuma uçları aynı cevabı verir. Kaydı okuyacak ekran ikinci kararla gelir.
describe('5247 parçanın sahibi: kaydı okuyan ekran yok (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { yer, basla, istek, lotsuzParcali, o, say, yeniFreze } = ortakLotsuzOrtami('stok_pay_okuyan');

  test('K31: kayıt tabloları okunamazken okuma uçları değişmez', async () => {
    await yeniFreze();
    const { e } = await lotsuzParcali(6);
    await basla(e.id);
    await say(e.id, 2);
    // Yolunda kimlik olan uç; malzemenin, işin ve ilk kaydın kimliğiyle okunur.
    const yollar = uclar.filter((u) => u.yontem === 'GET').flatMap((u) => (u.yol.includes(':') ? [yer.hm, e.id, 1].map((id) => u.yol.replaceAll(/:[a-zA-Z]+/g, String(id))) : [u.yol, `${u.yol}?malzemeId=${String(yer.hm)}`]));
    yollar.push('/uretim-emirleri', `/uretim-emirleri/${String(e.id)}`, `/adimli-emirler/${String(e.id)}`);
    const oku = async (): Promise<[string, number][]> => { const l: [string, number][] = []; for (const y of new Set(yollar)) l.push([y, (await istek('yonetici', 'GET', y)).durum]); return l; };
    const once = await oku();
    assert.ok(once.filter(([, durum]) => durum === 200).length > 100);
    const uygulama = (await o().vt.tek<{ ad: string }>('SELECT current_user::text AS ad'))!.ad;
    for (const t of ['stok_pay', 'stok_pay_devri', 'stok_pay_acilis', 'stok_pay_acilis_satiri']) {
      await o().sahip.sorgu(`REVOKE SELECT ON ${t} FROM "${uygulama}"`);
      await assert.rejects(o().vt.sorgu(`SELECT 1 FROM ${t}`), { code: '42501' });
    }
    assert.deepEqual(await oku(), once);
  });
});
