import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import type { Teslim } from './karar-eksisi-ortak.test.ts';
import { lotsuz, yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// 5252: lotsuz parça yoldayken aynı işin saydığı kadarı, teslim alınınca yerine döner; sonuç lotlu parçadakiyle aynıdır. Veriler uydurmadır.
describe('stok: yoldayken sayılan lotsuz parça (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { al, basla, denge, elleCikar, istek, kolAyir, kur, say, sonuc, yola, yeniFreze } = yoldakiLotsuzOrtami('stok_yoldaki_lotsuz');
  beforeEach(yeniFreze);

  for (const [tur, freze] of [['saglam', [[20, 1]]], ['hurda', []]] as const) for (const lotlu of [false, true]) test(`${lotlu ? 'lotlu' : 'lotsuz'} 10 yoldayken 1 ${tur} sayılır: 10 alınır, hedefte 9`, async () => {
    const lot = lotlu ? {} : lotsuz;
    const e = await kur(10, lot);
    const t = await yola(e, 10, lot);
    await basla(e.id); await say(e.id, 1, tur);
    assert.equal((await al(t, 10)).durum, 200);
    assert.deepEqual(await sonuc(), { freze, hedef: [[10, 9]] });
    assert.equal((await denge()).toplam, tur === 'hurda' ? '39.000' : '40.000');
  });
  for (const ters of [false, true]) test(`iki teslim yolda, ${ters ? 'ikincisi' : 'ilki'} önce alınır`, async () => {
    const e = await kur(10);
    const l = [[await yola(e, 6), 6], [await yola(e, 4), 4]] as [Teslim, number][];
    await basla(e.id); await say(e.id, 2);
    for (const [t, n] of ters ? l.reverse() : l) assert.equal((await al(t, n)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 2]], hedef: [[10, 8]] });
  });
  test('geri alınan sayım hesaba girmez; sonradan geri alınan parça frezeye döner', async () => {
    const e = await kur(10);
    const t = await yola(e, 10);
    await basla(e.id); await say(e.id, 2); await say(e.id, -1);
    assert.equal((await al(t, 10)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 9]] });
    await say(e.id, -1);
    assert.deepEqual(await sonuc(), { freze: [[10, 1]], hedef: [[10, 9]] });
    await say(e.id, 1);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 9]] });
  });
  for (const sayanOnce of [true, false]) test(`aynı satırda iki iş: ${sayanOnce ? 'sayan' : 'öteki'} önce alır`, async () => {
    const [sayan, oteki] = [await kur(5), await kur(5)];
    const l = [[await yola(sayan, 5), 5], [await yola(oteki, 5), 5]] as [Teslim, number][];
    await basla(sayan.id); await say(sayan.id, 1);
    for (const [t, n] of sayanOnce ? l : l.reverse()) assert.equal((await al(t, n)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 9]] });
  });
  test('üst işin gönderdiğini parti sayar', async () => {
    const e = await kur(10);
    const t = await yola(e, 10);
    const kol = await kolAyir(e.id, 4);
    await basla(kol); await say(kol, 1);
    assert.equal((await al(t, 10)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 9]] });
  });
  test('eksik alma duranla yetinir; fazlası bugünkü ret', async () => {
    const e = await kur(10);
    const t = await yola(e, 10);
    await basla(e.id); await say(e.id, 3);
    assert.equal((await al(t, 11, { fazlaOnayi: true })).durum, 400);
    assert.equal((await al(t, 7)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 3]], hedef: [[10, 7]] });
  });
  test('yola çıkmadan önceki sayım hesaba girmez', async () => {
    const e = await kur(10);
    await basla(e.id); await say(e.id, 1);
    const t = await yola(e, 9);
    await say(e.id, 1);
    assert.equal((await al(t, 9)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 2]], hedef: [[10, 8]] });
  });
  test('sayım dışı çıkış geri dönmez; bir sayım iki teslimi karşılamaz', async () => {
    const ret = (n: number) => [400, `Kaynakta yeterli stok yok (mevcut ${String(n)}); gönderen teslimi iptal edip düzeltmeli.`];
    const cevap = async (t: Teslim, n: number) => { const r = await al(t, n); return [r.durum, r.govde.mesaj]; };
    const tek = await kur(10);
    const t = await yola(tek, 10);
    await basla(tek.id); await say(tek.id, 1); await elleCikar(1);
    assert.deepEqual(await cevap(t, 10), ret(9));
    assert.equal((await al(t, 9)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 8]] });
  });
  for (const [ad, yoldaki, sayilan] of [['9 ve 1 yolda', [9, 1], 1], ['4, 4 ve 2 yolda', [4, 4, 2], 2]] as const) test(`${ad}, ${String(sayilan)} sayım ve ${String(sayilan)} elle çıkış: sonuncu alınamaz`, async () => {
    const e = await kur(10);
    const l: [Teslim, number][] = [];
    for (const n of yoldaki) l.push([await yola(e, n), n]);
    await basla(e.id); await say(e.id, sayilan); await elleCikar(sayilan);
    const kodlar: number[] = [];
    for (const [t, n] of l) kodlar.push((await al(t, n)).durum);
    assert.deepEqual(kodlar, yoldaki.map((_, i) => (i === yoldaki.length - 1 ? 400 : 200)));
    assert.deepEqual(await sonuc(), { freze: [[20, sayilan]], hedef: [[10, 10 - 2 * sayilan]] });
  });
  test('iptal edilen teslim: 9 yeniden gönderilir', async () => {
    const e = await kur(10);
    const t = await yola(e, 10);
    await basla(e.id); await say(e.id, 1);
    assert.equal((await istek('yonetici', 'POST', `/stok/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum })).durum, 200);
    assert.equal((await al(await yola(e, 9), 9)).durum, 200);
    assert.deepEqual(await sonuc(), { freze: [[20, 1]], hedef: [[10, 9]] });
  });
});
