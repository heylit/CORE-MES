import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import type { Rota } from './malzemesiz-ilk-adim-ortak.test.ts';
import { sayarakBitirOrtami } from './sayarak-bitir-ortak.test.ts';

// Eksik adedin ölçüsü sonraki operasyona göre değişir: iki ardıl, parça başına adet, fason, kararını bekleyen parça, iki makineye bölünmüş operasyon.
const IKI_ARDIL: Rota = { ad: 'iki ardıl', malzemesiz: [], adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 20, dal: 'A', oncul: [10] }, { op: 30, dal: 'B', oncul: [10] }, { op: 40, oncul: [20, 30] }] };
const CIFT: Rota = { ad: 'parça başına iki', malzemesiz: [], adimlar: [{ op: 10, dal: 'A', ham: '5', carpan: 2, oncul: [] }, { op: 20, oncul: [10] }, { op: 30, oncul: [20] }] };
const YARIM: Rota = { ad: 'birinden iki parça', malzemesiz: [], adimlar: [{ op: 10, ham: '5', oncul: [] }, { op: 20, dal: 'A', carpan: 2, oncul: [10] }, { op: 30, oncul: [20] }] };

for (const lotlu of [true, false]) describe(`5479: sonraki operasyona göre eksik adet, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = sayarakBitirOrtami(`stok_sayarak_ardil_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);

  test('iki ardılda en çok alan ölçülür, toplanmaz', async () => {
    const x = await t.isAc(IKI_ARDIL);
    await t.baslaSay(x.id, 10, 2);
    await t.baslaSay(x.id, 20, 3);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 1, opNo: 20, sonrakinde: 3, burada: 2 });
    await t.baslaSay(x.id, 30, 7);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 5, opNo: 30, sonrakinde: 7, burada: 2 });
    // En çok alan sırada önce gelen de olabilir.
    await t.say(x.id, 20, 6);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 7, opNo: 20, sonrakinde: 9, burada: 2 });
    await t.evet(x.id, 10, 7);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 9 });
  });

  test('bitmiş operasyonda soru yoktur, sonraki operasyon fazla almış olsa da', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 2);
    await t.baslaSay(x.id, 20, 5);
    assert.equal((await t.eksik(x.id, 10))?.adet, 3);
    await t.bitir(x.id, 10);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 2 });
    assert.equal(await t.eksik(x.id, 10), null);
  });

  test('parça başına iki sayılan operasyonda adet bu operasyonun birimiyledir', async () => {
    const x = await t.isAc(CIFT);
    await t.baslaSay(x.id, 10, 7);
    await t.baslaSay(x.id, 20, 9);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 11, opNo: 20, sonrakinde: 9, burada: 7 });
    await t.evet(x.id, 10, 11);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 18 });
    await t.bitir(x.id, 20);
    assert.deepEqual(await t.parcalar(x), { 'OP20 serbest': 9 });
    await t.baslaSay(x.id, 30, 9);
    await t.bitir(x.id, 30);
    assert.deepEqual(await t.parcalar(x), { 'ürün serbest': 9 });
    assert.equal(await t.eksiler(x), 0);
  });

  test('bir parçadan iki çıkıyorsa yarım kalan yukarı yuvarlanır', async () => {
    const x = await t.isAc(YARIM);
    await t.baslaSay(x.id, 10, 1);
    await t.baslaSay(x.id, 20, 5);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 2, opNo: 20, sonrakinde: 5, burada: 1 });
    await t.evet(x.id, 10, 2);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 3 });
  });

  test('sonraki operasyon fasonsa onayla fazla gönderilen ölçülür, dönen değil', async () => {
    const x = await t.fasonluAc(20);
    await t.baslaSay(x.id, 10, 3);
    await t.s().sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.elle-engel-fason-gidis-asimi', '\"uyar\"', $1)", [t.yonetici()]);
    const c = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/is-emirleri/${String(await t.adimId(x.id, 20))}/fason-gidis`, { adet: 5, engelOnayi: true });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 2, opNo: 20, sonrakinde: 5, burada: 3 });
    await t.evet(x.id, 10, 2);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 5 });
  });

  for (const r of [DUZ, ONCULLU]) test(`${r.ad} rota: kararını bekleyen parça eksik sayılmaz`, async () => {
    const x = await t.isAc(r);
    await t.baslaSay(x.id, 10, 4);
    const id = await t.adimId(x.id, 10);
    await t.tx((db) => emirSayim(db, t.kim('operator'), x.id, { tur: 'saglam', adet: 1 }, { isEmriId: id, ilkParca: 'gerekmez', kararBekliyor: true }));
    await t.baslaSay(x.id, 20, 5);
    assert.equal(await t.eksik(x.id, 10), null);
    await t.say(x.id, 20, 2);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 2, opNo: 20, sonrakinde: 7, burada: 4 });
  });

  test('iki makineye bölünmüş operasyonda yalnız son pay bitirirken sorulur', async () => {
    const x = await t.isAc(DUZ), id = await t.adimId(x.id, 10);
    const makineler = await t.ikiPay(x.id, 10, [5, 4]);
    const olay = async (pay: number, state: string): Promise<void> => {
      const c = await t.istek<{ reddedilen: { ileti: string }[] }>('operator', 'POST', '/arkon/kayitlar/events/ekle', {
        satirlar: [{ cid: randomUUID(), at: Date.now(), ...makineler[pay - 1]!, pkgId: `tmi-ie-${String(id)}-p${String(pay)}`, state }], kaynak: 'orn',
      });
      assert.deepEqual([c.durum, c.govde.reddedilen], [200, []], JSON.stringify(c.govde));
    };
    const payEksigi = async (pay: number) => (await t.istek<{ eksik: { adet: number } | null }>('operator', 'GET', `/arkon/bitis-eksigi?paket=tmi-ie-${String(id)}-p${String(pay)}`)).govde.eksik?.adet ?? null;
    await olay(1, 'running');
    await olay(2, 'running');
    await t.say(x.id, 10, 4);
    await t.baslaSay(x.id, 20, 6);
    assert.deepEqual([await payEksigi(1), await payEksigi(2)], [null, null]);
    await olay(2, 'done');
    assert.equal(await payEksigi(1), 2);
  });
});
