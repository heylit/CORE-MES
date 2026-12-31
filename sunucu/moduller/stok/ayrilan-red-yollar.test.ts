import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { smartesHataliKaydi } from '../uretim-emirleri/disari.ts';
import { bolunenKararOrtami } from './bolunen-karar-ortak.test.ts';
import { DUZ } from './gec-karar-ortak.test.ts';
import type { Is } from './malzemesiz-ilk-adim-ortak.test.ts';

// 5717: ayrılıp reddedilen parçanın işe ve kırmızıya başka yollardan gelmesi. Parça başına 5 birim, iş 9 parça. Veriler uydurmadır.
describe('stok: lotsuz işte reddedilen parçanın öteki yolları (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = bolunenKararOrtami('ayrilan_red_yol', false);
  const ac = (stok: string): Promise<Is> => { t.kanalSec('ret'); return t.miktarlaAc(DUZ, stok); };

  test("SmartES'ten gelen hatalı parça reddedilir: payı terminalden ayrılan gibi kırmızı olur", async () => {
    const x = await ac('45');
    await t.basla(x.id);
    await t.sayimYaz(x.id, 2);
    const { kayitId } = await t.tx((db) => smartesHataliKaydi(db, t.kim('operator').id, x.id, { hurdaNedeniKodu: 'EP-H', adet: 2, aciklama: null }, 2));
    await t.kararVer({ kayit: kayitId, kol: x.id, kolAcildi: false }, 'red');
    assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 3, 'ham red': 2, 'ham serbest': 4 });
  });

  for (const stok of ['45', '0']) test(`hiç sağlam sayılmadan bütünü ayrılıp biten iş, malzeme ${stok === '0' ? 'karardan sonra gelir' : 'başta'}: 9 parça kırmızı`, async () => {
    const x = await ac(stok);
    const h = await t.hataliylaKolsuz(x.id);
    const { uyari } = await t.kararVer(h, 'red');
    if (stok === '0') { assert.match(uyari ?? '', /45 kg kadarı/); await t.lotluVer(x.id, x.ham, '45'); }
    assert.deepEqual(await t.parcalar(x), { 'ham red': 9 });
  });

  test('kırmızı parçanın lotuna uygunsuzluk açılıp "Olduğu gibi kullan" ile kapanınca reddedilen parça kırmızı kalır, ötekiler serbest kalır', async () => {
    const x = await ac('0');
    await t.lotluVer(x.id, x.ham, '40');
    await t.basla(x.id);
    await t.kararVer(await t.hatali(x.id, 2), 'red');
    const lot = (await t.o().sahip.tek<{ no: string }>("SELECT p.lot_no AS no FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE b.malzeme_id = $1 AND b.kalite_durumu = 'red'", [x.ham]))!.no;
    const govde = { no: 'orn-ncr-5717', durum: 'Açık', lot, emir: '', parcaNo: '' };
    interface Cevap { surum?: number; ayrinti?: { karantinaPartileri?: { partiId: number; redMiktar: string }[] } }
    const yolla = async (yol: 'yaz' | 'onayla', ek: object, durum: number): Promise<Cevap> => {
      const c = await t.istek<Cevap>('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${govde.no}/${yol}`, ek);
      assert.equal(c.durum, durum, JSON.stringify(c.govde));
      return c.govde;
    };
    const { surum } = await yolla('yaz', { govde, surum: null }, 200);
    assert.deepEqual(await t.parcalar(x), { 'OP10 red': 1, 'ham red': 7 });
    const kapanis = { govde: { ...govde, durum: 'Kapalı', mrb: 'Olduğu gibi kullan', mrbGerekce: 'ORN gerekçe', kokNeden: 'ORN', duzeltici: 'ORN', sorumlu: 'ORN' }, surum };
    const sorulan = (await yolla('onayla', kapanis, 409)).ayrinti!.karantinaPartileri!;
    assert.deepEqual(sorulan.map((r) => r.redMiktar), ['30'], 'reddedilen 10 birim sorulmaz');
    await yolla('onayla', { ...kapanis, serbestMiktarlar: sorulan.map((r) => ({ partiId: r.partiId, miktar: r.redMiktar })) }, 200);
    assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 1, 'ham red': 2, 'ham serbest': 5 });
    await t.lotluVer(x.id, x.ham, '5');
    assert.deepEqual(await t.parcalar(x), { 'OP10 serbest': 1, 'ham red': 2, 'ham serbest': 6 });
  });
});

describe('stok: bir malzemesi üretim lotu numaralı, öteki lotsuz iş (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const t = bolunenKararOrtami('ayrilan_red_karma', true);
  test('ikisinin de payı kırmızı olur: numaralı malzeme kaydın lotunda, lotsuz yerinde', async () => {
    t.kanalSec('ret');
    const x = await t.miktarlaAc({ ad: 'iki malzemeli', malzemesiz: [], adimlar: [{ op: 10, ham: '5', ikinci: '2' }, { op: 20 }] }, '45');
    await t.o().sahip.sorgu("UPDATE stok_bakiye SET parti_id = NULL WHERE malzeme_id = $1 AND miktar > 0", [x.ikinci]);
    const [h] = await t.hataliylaBitir(x.id, 7, 2);
    assert.equal((await t.kararVer(h!, 'red')).uyari, null);
    assert.deepEqual(await t.o().sahip.sorgu(
      `SELECT b.malzeme_id = $1 AS numarali, COALESCE(p.lot_no LIKE '%-H%', false) AS "kendiLotunda", sum(b.miktar)::float8 AS m FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE b.malzeme_id IN ($1, $2) AND b.kalite_durumu = 'red' AND b.miktar <> 0 GROUP BY 1, 2 ORDER BY 1`, [x.ham, x.ikinci]),
    [{ numarali: false, kendiLotunda: false, m: 4 }, { numarali: true, kendiLotunda: true, m: 10 }]);
  });
});
