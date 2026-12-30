import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { DUZ, ONCULLU } from './gec-karar-ortak.test.ts';
import { sayarakBitirOrtami } from './sayarak-bitir-ortak.test.ts';

// Arka arkaya sayılmamış operasyonlar, tekrar operasyonu, fasondan dönen iş ve ilk parça kararı.
for (const lotlu of [true, false]) describe(`5479: sayılmamış operasyon sırası, lot akışı ${lotlu ? 'açık' : 'kapalı'}`, { timeout: 280_000 }, () => {
  const t = sayarakBitirOrtami(`stok_sayarak_sira_${lotlu ? 'lotlu' : 'lotsuz'}`, lotlu);

  for (const r of [DUZ, ONCULLU]) test(`${r.ad} rota: arka arkaya iki operasyon sayılmamışsa ikisi de sorulur, sonda yalnız ürün kalır`, async () => {
    const x = await t.isAc(r);
    await t.baslaSay(x.id, 10, 2);
    await t.baslaSay(x.id, 20, 0);
    await t.baslaSay(x.id, 30, 9);
    assert.deepEqual(await t.eksik(x.id, 10), { adet: 7, opNo: 30, sonrakinde: 9, burada: 2 });
    await t.evet(x.id, 10, 7);
    assert.deepEqual(await t.eksik(x.id, 20), { adet: 9, opNo: 30, sonrakinde: 9, burada: 0 });
    await t.evet(x.id, 20, 9);
    assert.equal(await t.bitir(x.id, 30), null);
    await t.baslaSay(x.id, 40, 9);
    await t.bitir(x.id, 40);
    assert.deepEqual(await t.parcalar(x), { 'ürün serbest': 9 });
    assert.equal(await t.eksiler(x), 0);
  });

  test('sonraki operasyon eksik bitmişse yalnız onun aldığı sorulur', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 5);
    await t.bitir(x.id, 10);
    await t.baslaSay(x.id, 20, 5);
    await t.bitir(x.id, 20);
    await t.baslaSay(x.id, 30, 7);
    await t.yenidenAc(x.id, 10);
    assert.equal(await t.eksik(x.id, 10), null);
  });

  test('tekrar operasyonu sayılmadan sonraki sayılırsa soru tekrar operasyonunda çıkar', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 9);
    await t.bitir(x.id, 10);
    await t.baslaSay(x.id, 20, 7);
    const h = await t.hatali(x.id, 2);
    await t.karar(h, 'rework');
    assert.ok(h.kolAcildi);
    const [ilk, sonraki] = await t.s().sorgu<{ op: number }>("SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira", [h.kol]);
    await t.baslaSay(h.kol, ilk!.op, 0);
    await t.baslaSay(h.kol, sonraki!.op, 2);
    assert.deepEqual(await t.eksik(h.kol, ilk!.op), { adet: 2, opNo: sonraki!.op, sonrakinde: 2, burada: 0 });
    await t.evet(h.kol, ilk!.op, 2);
    assert.equal(await t.eksiler(x), 0);
  });

  test('fason operasyonda soru çıkmaz', async () => {
    const x = await t.fasonluAc(20);
    await t.baslaSay(x.id, 10, 9);
    await t.bitir(x.id, 10);
    const c = await t.istek<object>('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/is-emirleri/${String(await t.adimId(x.id, 20))}/fason-gidis`, { adet: 9 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.baslaSay(x.id, 30, 3).catch(() => undefined);
    assert.equal(await t.eksik(x.id, 20), null);
  });

  test('önceki operasyonda sonraki hurdadan çok parça sayıldıysa soru çıkmaz', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 0);
    await t.baslaSay(x.id, 20, 0);
    await t.say(x.id, 20, 2, 'hurda');
    assert.equal((await t.eksik(x.id, 10))?.adet, 2);
    await t.say(x.id, 10, 5);
    assert.equal(await t.eksik(x.id, 10), null);
    assert.equal(await t.bitir(x.id, 10), null);
  });

  test('ilk parça kararı isteyen operasyonda "Evet" kararı atlamaz: iş bitmez, sayım yazılmaz, neden söylenir', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 0);
    await t.baslaSay(x.id, 20, 4);
    await t.s().sorgu("UPDATE rota_adimi SET ilk_parca = 'her_kurulum' WHERE op_no = 10 AND revizyon_id = (SELECT kaynak_rota_revizyonu_id FROM uretim_emri WHERE id = $1)", [x.id]);
    const c = await t.sayarakBitir(x.id, 10, 4);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /karar|ilk parça/i);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'calisiyor', saglam: 0 });
  });

  test('işin önceki kaydı daha işlenmediyse "Evet" yazmaz: sayım da bitiş de kalmaz, yeniden basınca bir kez yazılır', async () => {
    const x = await t.isAc(DUZ);
    await t.baslaSay(x.id, 10, 0);
    await t.baslaSay(x.id, 20, 4);
    const kim = t.kim('operator').id;
    const k = (await t.s().tek<{ id: number }>(
      "INSERT INTO arkon_kayit (tur, cid, govde, zaman, kisi_id) VALUES ('counts', $1, '{}'::jsonb, now(), $2) RETURNING id", [randomUUID(), kim]))!.id;
    await t.s().sorgu("INSERT INTO arkon_tmi_yansima (kayit_id, kayit_zaman, emir_id, kisi_id, sonuc, deneme, son_deneme) SELECT id, zaman, $2, $3, 'bekliyor', 9, now() FROM arkon_kayit WHERE id = $1", [k, x.id, kim]);
    const g = await t.kayitlar(x.id, 10, 4);
    const c = await t.yolla(g);
    assert.deepEqual([c.durum, c.govde.mesaj], [409, 'İş bitirilemedi, eksik adet de sayılmadı. Ekranı yenileyip yeniden deneyin.']);
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'calisiyor', saglam: 0 });
    await t.s().sorgu("UPDATE arkon_tmi_yansima SET sonuc = 'eslenemedi', neden = 'deneme' WHERE kayit_id = $1", [k]);
    const d = await t.yolla(g);
    assert.deepEqual([d.durum, d.govde.sonuc], [200, 'yazildi'], JSON.stringify(d.govde));
    assert.deepEqual(await t.hal(x.id, 10), { durum: 'tamam', saglam: 4 });
  });
});
