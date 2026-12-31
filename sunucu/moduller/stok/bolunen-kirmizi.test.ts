import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import { bolunenKirmiziOrtami } from './bolunen-kirmizi-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5772: kırmızı parça üst işin lotunda dururken kol onu sayar; kolun sonraki operasyonu ve ürünü de kırmızı kalır, eksi doğmaz.
describe('bölünen işte üst işin kırmızı parçası', { timeout: 420_000 }, () => {
  const t = bolunenKirmiziOrtami('stok_bolunen_kirmizi');
  const liste = async (e: Emir): Promise<unknown[]> => (await t.o().vt.okumaTx((db) => bakilacakIsleriHesapla(db))).filter((s) => s.emirId === e.id && s.neden === 'atlanan-kirmizi').map((s) => [s.opNo, Number(s.miktar)]);
  for (const [ad, once, teslim] of [
    ['bölünmeden önce kırmızı', true, false], ['bölünmeden önce kırmızı, teslim alınır', true, true],
    ['bölündükten sonra kırmızı', false, false], ['bölündükten sonra kırmızı, teslim alınır', false, true],
  ] as const) test(ad, async () => {
    const { ust, kol } = await t.bol(once);
    if (teslim) await (await t.gonder(kol, 3))();
    await t.say(kol, 20, 3);
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 32, OP20 red 3');
    await t.say(kol, 30, 3);
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 32, ürün red 3');
    await t.defter();
  });

  test('kol önce kendi lotundan sayar', async () => {
    const { ust, kol } = await t.bol(false);
    await t.say(kol, 20, 3);
    assert.equal(await t.parcalar(ust), 'OP10 red 5');
  });

  test('azaltılan sayım kırmızıyı yerine döndürür', async () => {
    const { ust, kol } = await t.bol(true);
    await t.say(kol, 20, 3);
    await t.say(kol, 30, 3);
    await t.yurut(kol, '30-2 20-1');
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 33, OP20 red 1, ürün red 1');
    await t.defter();
  });

  test('üst iş kolun saydığını almaz', async () => {
    const { ust, kol } = await t.bol(true);
    await t.say(kol, 20, 3);
    await t.say(ust, 20, 2);
    await t.say(ust, 30, 2);
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 30, OP20 red 3, ürün red 2');
    await t.say(kol, 30, 3);
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 30, ürün red 5');
    await t.defter();
  });

  // Hatalı ayırma üst işin lotunu ayırır; kolun önceden saydığı parça yeni partiye üst işin adıyla geçer. baska: OP 30 başka istasyondadır.
  for (const [ad, sira, baska] of [
    ['kol sayar', 'k25 k>28 u5 u>5', false], ['üst iş önce sayar', 'k25 u5 u>5 k>28', false], ['iki kez ayrılır', 'k10 a k15 k>28 u5 u>5', false],
    ['kol kısım kısım sayar', 'k>2 k25 k>26 u5 u>5', false], ['OP 30 başka istasyonda', 'k25 u5 u>5 k>28', true], ['OP 30 başka istasyonda, kısım kısım', 'k>2 k25 k>26 u5 u>5', true],
  ] as const) test(`kolda parça hatalı ayrılınca kolun saydığı kırmızı kalır: ${ad}`, async () => {
    const { ust, kol } = await t.bol(true);
    const ayir = async (): Promise<void> => {
      await t.olur(t.istek('operator', 'POST', `/uretim-emirleri/${String(kol.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 1, isEmriId: await t.isEmriNo(kol.id, 20) }));
      const { id } = (await t.o().vt.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [kol.id]))!, kisi = await t.kisi('yonetici');
      await t.tx((db) => hataliKarariVer(db, kisi, id, { karar: 'red', not: 'ORN', ncrKimlik: null, beklenenAdet: 1 }));
    };
    const yer = baska ? await t.istasyon('talasli') : undefined;
    await t.say(kol, 20, 3);
    await ayir();
    for (const x of sira.split(' ')) {
      const m = /^([ku])(>?)(\d+)$/.exec(x);
      if (m === null) await ayir();
      else await t.say(m[1] === 'k' ? kol : ust, m[2] === '' ? 20 : 30, Number(m[3]), m[2] === '' ? undefined : yer);
    }
    assert.equal(await t.parcalar(ust, kol), 'OP10 red 2, ürün red 33');
    await t.defter();
  });

  test('kolda parça hatalı ayrılınca kolun saydığı bekleyen parça beklemede kalır', async () => {
    const { ust, kol } = await t.bol(false, async (e) => {
      const { id } = await t.kisi('yonetici');
      await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef: 'karar_bekliyor', aciklama: 'ORN karar' }));
    });
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol.id)}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surumu(kol.id) }));
    await t.say(kol, 20, 3);
    await t.olur(t.istek('operator', 'POST', `/uretim-emirleri/${String(kol.id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet: 1, isEmriId: await t.isEmriNo(kol.id, 20) }));
    await t.say(kol, 30, 3);
    assert.equal(await t.parcalar(ust, kol), 'OP10 karar_bekliyor 32, ürün karar_bekliyor 3');
    await t.defter();
  });

  test('yoldaki kırmızıyı sayan kol "Bakılacak işler"e yazılır', async () => {
    const { kol } = await t.bol(true);
    await t.gonder(kol, 35);
    await t.say(kol, 20, 3);
    assert.deepEqual(await liste(kol), [[20, 3]]);
  });

  // 5777: eksi kolda, serbest ürün kolun katıldığı işte; satır ürün kırmızıya alınana kadar durur.
  test('birleşen kolun atladığı kırmızı, üst iş bitince de listede', async () => {
    const { id } = await t.kisi('yonetici'), statuId = t.statu.get(10)!;
    const { ust, kol } = await t.bol(false, async (e) => {
      await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef: 'red', aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId: e.ist.konum, statuId, kaliteDurumu: 'serbest', miktar: '10' }] }));
      await t.gonder(e, 10);
      await t.gonder(e, 25, 'serbest');
    });
    await t.say(kol, 20, 30);
    await t.say(ust, 20, 5);
    assert.deepEqual(await liste(kol), [[20, 10]]);
    for (const e of [kol, ust]) await t.bitir(e, 20);
    await t.say(ust, 30, 35);
    assert.deepEqual(await liste(kol), [[20, 10]]);
  });

  // Kolun parçası, üst işin eksisinin olduğu istasyonda durur ya da orada ürün olmuştur: kapanış onu yerinden oynatmaz.
  for (const [ad, once] of [['hepsi sağlam', 'serbest'], ['bir kısmı kırmızı', 'red']] as const) test(`kol ürününü verdikten sonra üst iş operasyonu bitirir: ${ad}`, async () => {
    const { id } = await t.kisi('yonetici'), statuId = t.statu.get(10)!;
    const { ust, kol } = await t.bol(false, async (e) => {
      if (once === 'red') await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef: 'red', aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId: e.ist.konum, statuId, kaliteDurumu: 'serbest', miktar: '10' }] }));
      await (await t.gonder(e, once === 'red' ? 10 : 3, once))();
    });
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(kol.id)}/birlesme-plani`, { birlesmeOpNo: null, surum: await t.surumu(kol.id) }));
    await t.say(kol, 20, 12);
    await t.say(ust, 20, 5);
    await t.say(kol, 20, 18);
    for (const op of [20, 30]) {
      if (op === 30) await t.say(kol, 30, 30);
      await t.bitir(kol, op);
    }
    await t.bitir(ust, 20);
    await t.say(ust, 30, 5);
    await t.bitir(ust, 30);
    assert.equal(await t.parcalar(ust, kol), once === 'red' ? 'ürün red 10, ürün serbest 25' : 'ürün serbest 35');
    await t.defter();
  });
});
