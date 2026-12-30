import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import { sayarakBitirOrtami } from './sayarak-bitir-ortak.test.ts';

// Partinin ilk operasyonunun önceki operasyonu ana iştedir: eksiği ana iş sorar, partinin planı değil saydığı ölçülür.
for (const lotlu of [true, false]) describe(`5479: bölünen işte eksik adet, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = sayarakBitirOrtami(`stok_sayarak_bol_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);

  for (const r of [DUZ, ONCULLU]) for (const birlesme of [40, null]) test(`${r.ad} rota, kol ${birlesme === null ? 'ayrı ilerler' : 'sonra katılır'}: ana işin eksiği kolun saydığını da kapsar`, async () => {
    const x = await t.isAc(r);
    await t.baslaSay(x.id, 10, 4);
    const kol = await t.kolAyir(x.id, 2, 5, 40);
    if (birlesme === null) {
      const c = await t.istek<object>('planlama', 'POST', `/adimli-emirler/${String(kol)}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surum(kol) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    assert.equal(await t.eksik(x.id, 10), null, 'kol saymadan soru yok');
    // Kol, ana işin operasyonu bitmeden başlamaz: eksik bitirilmiş, kol saymış, sonra yeniden açılmıştır.
    await t.bitir(x.id, 10);
    await t.baslaSay(kol, 20, 5);
    await t.yenidenAc(x.id, 10);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 1, opNo: 20, sonrakinde: 5, burada: 4 });
    await t.baslaSay(x.id, 20, 4);
    assert.equal((await t.eksik(x.id, 10))?.adet, 5);
    await t.evet(x.id, 10, 5);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 9 });
    await t.baslat(kol, 30);
    assert.equal(await t.eksik(kol, 20), null);
    await t.say(kol, 30, 5);
    await t.bitir(kol, 20);
    await t.bitir(x.id, 20);
    // Öncüllü rotada bitmiş operasyondan sonra stokta bulunamayan parça hiç düşülmez (uyarı verilir); sonradan sayılan parça önceki operasyonda kalır.
    assert.deepEqual(await t.parcalar(x), r === ONCULLU ? { 'OP10 serbest': 1, 'OP20 serbest': 4, 'OP30 serbest': 4 } : { 'OP20 serbest': 4, 'OP30 serbest': 5 });
    assert.equal(await t.eksiler(x), 0);
  });

  test('iki kol ayrı parça alır: eksik ikisinin toplamıdır', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 4);
    const kollar = [await t.kolAyir(x.id, 2, 3, 40), await t.kolAyir(x.id, 2, 2, 40)];
    await t.bitir(x.id, 10);
    await t.baslaSay(kollar[0]!, 20, 3);
    await t.baslaSay(kollar[1]!, 20, 2);
    await t.baslaSay(x.id, 20, 4);
    await t.yenidenAc(x.id, 10);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 5, opNo: 20, sonrakinde: 9, burada: 4 });
    await t.evet(x.id, 10, 5);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 9 });
    await t.bitir(x.id, 20);
    assert.deepEqual(await t.parcalar(x), { 'OP20 serbest': 9 });
    assert.equal(await t.eksiler(x), 0);
  });

  test('dağıtılan işte soru doğmaz: ana işin operasyonu yeniden açılmaz', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 4);
    await t.bitir(x.id, 10);
    const partiler = await t.dagit(x.id, [2, 2]);
    await t.baslaSay(partiler[0]!, 20, 3);
    assert.equal(await t.eksik(x.id, 10), null, 'bitmiş operasyon');
    const c = await t.geriAl(x.id, 10);
    assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Bu emir partilere dağıtıldı; ana emir üretmez. İşlemi partilerden birinde yapın.']);
  });

  test('partinin kendi operasyonu ana işe, ana işinki partiye sorulmaz', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 9);
    await t.bitir(x.id, 10);
    const kol = await t.kolAyir(x.id, 2, 5, 40);
    await t.baslaSay(kol, 20, 2);
    await t.baslaSay(kol, 30, 5);
    await t.baslaSay(x.id, 20, 4);
    assert.equal(await t.eksik(x.id, 20), null);
    assert.deepEqual(await t.eksik(kol, 20), { adet: 3, opNo: 30, sonrakinde: 5, burada: 2 });
    await t.evet(kol, 20, 3);
    assert.deepEqual(await t.parcalar(x), { 'OP20 serbest': 4, 'OP30 serbest': 5 });
  });
});
