import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { sartliYoldaOrtami } from './sartli-yolda-ortak.test.ts';

// 5771: reddedilmiş parça yoldayken sayılır; lotu teslim alınınca eksi kapanır, sayılan parça ve ürün kırmızı olur. Olaylar ortak dosyadadır.
const DENEMELER: readonly (readonly [string, string, string, BasIsi?])[] = [
  ['sağlam sayılan', '10+3 R3 Gr3 20+1 A', 'OP10 red 2, OP20 red 1'],
  ['hurda', '10+3 R3 Gr3 20h1 A', 'OP10 red 3'],
  ['hurda sonra azaltılır', '10+3 R3 Gr3 20h1 A 20y1', 'OP10 red 3'],
  ['ürün olmuş', '10+3 R3 Gr3 20+3 30+3 A', 'ürün red 3'],
  ['dört adımlı iş', '10+3 R3 Gr3 20+1 30+1 A', 'OP10 red 2, OP30 red 1', { adimlar: 4 }],
  ['ürün karar bekliyor, sonra onay', '10+3 R3 Gr3 20+1 30?1 A 30onay', 'OP10 red 2, ürün red 1'],
  ['ürün teslimden önce onaylanmış', '10+3 R3 Gr3 20+1 30?1 30onay A', 'OP10 red 2, ürün red 1'],
  ['karar bekliyor, onay', '10+3 R3 Gr3 20?1 A 20onay', 'OP10 red 2, OP20 red 1'],
  ['karar bekliyor, ret', '10+3 R3 Gr3 20?1 A 20ret', 'OP10 red 2, OP20 red 1'],
  ['azaltılır, hurda yazılır, yeniden sayılır', '10+3 R3 Gr3 20+1 A 20-1 20h1 20+2', 'OP20 red 2'],
  ['teslimden önce azaltılır', '10+3 R3 Gr3 20+1 20-1 A 20+3', 'OP20 red 3'],
  ['fazla sayım açık kalır', '10+3 R3 Gr3 20+5 A', 'OP10 lotsuz serbest -2, OP20 lotsuz serbest 2, OP20 red 3'],
  ['önceki sağlam ürün değişmez', '10+5 G2 A 20+2 30+2 R3 Gr3 20+3 30+3 A', 'ürün red 3, ürün serbest 2'],
  ['ürün olduktan sonra kabul', '10+3 R3 Gr3 20+3 30+3 A 30-3 20-3 r>k3 20+3 30+3', 'ürün serbest 3'],
  // Sayım önce sağlam, sonra bekleyen parçayı alır: onlar yoldayken kırmızı yalnız kalan eksiyi kapatır.
  ['sağlam da yolda, ona yetiyor', '10+5 R3 Gr3 G2 20+2 A A', 'OP10 red 3, OP20 serbest 2'],
  ['sağlam da yolda, yetmiyor', '10+5 R3 Gr3 G2 20+4 30+4 A A', 'OP10 red 1, ürün red 2, ürün serbest 2'],
  ['şartlı da yolda', '10+4 S2 Gs2 R2 Gr2 20+3 30+3 A A', 'OP10 red 1, ürün red 1, ürün sartli 2'],
  ['bekleyen istasyonda durur, kabul', '10+5 B2 Gb2 R3 Gr3 20+4 30+4 A A b>k2', 'OP10 red 1, ürün red 2, ürün serbest 2'],
  ['bekleyen istasyonda durur, ret', '10+5 B2 Gb2 R3 Gr3 20+4 30+4 A A b>r2', 'OP10 red 1, ürün red 4'],
  ['bekleyen istasyonda durur, karar yok', '10+5 B2 Gb2 R3 Gr3 20+2 A A', 'OP10 karar_bekliyor 2, OP10 lotsuz serbest -2, OP10 red 3, OP20 lotsuz serbest 2'],
  ['sağlam geri çekilir: duran kırmızı kapatır', '10+5 R3 Gr3 G2 20+2 A X M', 'OP10 red 1, OP10 serbest 2, OP20 red 2'],
  ['sağlam eksik alınır: duran kırmızı kapatır', '10+5 R3 Gr3 G2 20+4 A A1 M', 'OP10 serbest 1, OP20 red 3, OP20 serbest 1'],
  ['bekleyen lot sonradan reddedilir', '10+3 B3 Gb3 20+3 30+3 A b>r3', 'ürün red 3'],
  ['bekleyenin biri reddedilir, ikisi kabul', '10+3 B3 Gb3 20+3 30+3 A b>r1 b>k2', 'ürün red 1, ürün serbest 2'],
  ['kesirli birim', '10+3 R3 Gr3 20+3 30+3 A', 'ürün red 3', { birim: '1.3333' }],
  // Önceki operasyondan önce sayılan üç parçanın ikisi, orada duran iki sağlamı bekler.
  ['sırasız sayılır, sonra reddedilir', '20+3 10+5 R3 Gr3 A', 'OP10 lotsuz serbest -2, OP10 red 2, OP10 serbest 2, OP20 lotsuz serbest 2, OP20 red 1'],
  ['sırasız sayılır, sonra reddedilir, sağlam gelir', '20+3 10+5 R3 Gr3 A G2 A', 'OP10 red 2, OP20 red 1, OP20 serbest 2'],
  // Eksisi kırmızıdan önce kapanmış ya da geri alınmış sayım beklemez.
  ['eski sayım kapanmış', '20+2 10+2 G2 A 10+3 R3 Gr3 20+2 30+4 10+2 A M', 'OP10 red 1, OP10 serbest 2, ürün red 2, ürün serbest 2'],
  ['eski sayım kapanmış, bekleyen lot reddedilir', '20+2 10+2 G2 A 10+3 B3 Gb3 20+2 10+2 A b>r3 M', 'OP10 red 1, OP10 serbest 2, OP20 red 2, OP20 serbest 2'],
  ['eski sayım geri alınmış', '20+1 20-1 10+3 R3 Gr3 20+2 10+2 A M', 'OP10 red 1, OP10 serbest 2, OP20 red 2'],
  ['eski sayım açık, sonraki geri alınmış', '20+2 10+5 R3 Gr3 20+3 20-3 A M', 'OP10 lotsuz serbest -2, OP10 red 3, OP10 serbest 2, OP20 lotsuz serbest 2'],
  ['eski sayım açık, sonrakini kırmızı kapatır', '20+2 10+5 R3 Gr3 20+1 A M', 'OP10 lotsuz serbest -2, OP10 red 2, OP10 serbest 2, OP20 lotsuz serbest 2, OP20 red 1'],
  ['sağlam gönderilmemiş: sayım onu yerinden alır', '10+5 R3 Gr3 20+3 A', 'OP10 red 2, OP20 red 1, OP20 serbest 2'],
];
// Bütün teslimler ve kararlar sayımdan önce olsaydı aynı sonuç çıkardı.
const SIRASIZ: readonly (readonly [string, string])[] = [
  ['10+9 S2 B2 R3 Gr3 Gb2 G2 Gs2 20+7 30+7 A A A A b>r2', '10+9 S2 B2 R3 Gr3 Gb2 G2 Gs2 A A A A b>r2 20+7 30+7'],
  ['10+6 B3 R1 Gb3 Gr1 G2 20+4 20+1 A A A b>k1 b>r2 30+5', '10+6 B3 R1 Gb3 Gr1 G2 A A A b>k1 b>r2 20+5 30+5'],
];
describe('reddedilmiş parça yoldayken sayılır', { timeout: 600_000 }, () => {
  const t = sartliYoldaOrtami('stok_kirmizi_yolda');
  const liste = async (e: Emir): Promise<string[]> => (await t.o().vt.okumaTx((db) => bakilacakIsleriHesapla(db))).filter((s) => s.emirId === e.id).map((s) => `${s.neden} ${String(Number(s.miktar))}`);
  for (const [ad, olaylar, beklenen, g] of DENEMELER) test(ad, async () => {
    const r = await t.kos(olaylar, g);
    assert.equal(r.son, beklenen, r.iz.join('\n'));
    assert.deepEqual(r.uyarilar.filter((u) => u.includes('ürün')), []);
    await t.defter();
    await t.gecisler();
  });
  for (const [olaylar, sirali] of SIRASIZ) test(`sıra sonucu değiştirmez: ${olaylar}`, async () => {
    const r = await t.kos(olaylar);
    assert.equal(r.son, (await t.kos(sirali)).son, r.iz.join('\n'));
    await t.defter();
  });

  const kirmiziYolda = async (adet: number) => {
    const e = await t.ac({ lotlu: true, ayri: true });
    await t.yurut(e, `10+${String(adet)}`);
    await t.cevir(e, 10, 'serbest', 'red', adet, 'ilk');
    return { e, g: await t.gonder(e, 'red', adet) };
  };
  test('ürün stoktan çıkmışsa teslim alana söylenir, iş listede kalır', async () => {
    const { e, g } = await kirmiziYolda(3);
    await t.yurut(e, '20+3 30+3');
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { ...await t.urunYeri(e), miktar: '1', cikisNedeni: 'diger', aciklama: 'ORN çıkış' }));
    assert.deepEqual(await liste(e), ['atlanan-kirmizi 3']);
    assert.equal((await t.al(g)).uyari, 'Bu lotun reddedilmiş parçasından yapılan 1 ürün sevke ayrılmış ya da stoktan çıkmış; o ürün kırmızıya alınamadı, sevkten önce kontrol edin.');
    assert.deepEqual([await t.parcalar(e), await liste(e)], ['ürün red 2', ['atlanan-kirmizi 1']]);
  });
  for (const n of [1, 3]) test(`ürünün ${String(n)} tanesi yoldayken teslim alana söylenir, iş listede kalır`, async () => {
    const { e, g } = await kirmiziYolda(3);
    await t.yurut(e, '20+3 30+3');
    const y = await t.urunYeri(e);
    const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: y.malzemeId, miktar: String(n), statuId: null, partiId: y.partiId, kaynak: { konumId: y.konumId }, hedef: { konumId: t.yer.depo.konum }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    assert.match((await t.al(g)).uyari ?? '', new RegExp(`reddedilmiş parçasından yapılan ${String(n)} ürün sevke ayrılmış`));
    assert.deepEqual([await t.parcalar(e), await liste(e)], [n === 3 ? 'ürün serbest 3' : 'ürün red 2, ürün serbest 1', [`atlanan-kirmizi ${String(n)}`]]);
    // Depoya varan ürünün lotu kırmızıya alınınca satır kalkar.
    await t.olur(t.istek('yonetici', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: String(n) }));
    const { id } = await t.kisi('yonetici');
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: y.partiId, hedef: 'red', aciklama: 'ORN uygunsuzluk' }));
    assert.deepEqual([await t.parcalar(e), await liste(e)], ['ürün red 3', []]);
  });
  test('ürünü kırmızı olan ve sonra kabul edilen iş listede çıkmaz', async () => {
    const { e, son } = await t.kos('10+5 R3 Gr3 G2 20+5 30+5 A A');
    assert.deepEqual([son, await liste(e)], ['ürün red 3, ürün serbest 2', []]);
    const { id } = await t.kisi('yonetici'), y = await t.urunYeri(e);
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: y.partiId, hedef: 'serbest', aciklama: 'ORN olduğu gibi kullan', uretimEmriId: e.id, satirlar: [{ konumId: y.konumId, statuId: null, kaliteDurumu: 'red', miktar: '3' }] }));
    assert.deepEqual([await t.parcalar(e), await liste(e)], ['ürün serbest 5', []]);
  });
  test('ürün kırmızı olunca iş listeden çıkar', async () => {
    const { e, g } = await kirmiziYolda(3);
    await t.yurut(e, '20+2 30+2');
    assert.deepEqual(await liste(e), ['atlanan-kirmizi 2']);
    await t.al(g);
    assert.deepEqual([await t.parcalar(e), await liste(e)], ['OP10 red 1, ürün red 2', []]);
  });

  test('teslim alma ile sayım aynı anda: ikisi de biter, sonuç aynıdır', async () => {
    for (let i = 0; i < 6; i++) {
      const { e, g } = await kirmiziYolda(4);
      await t.yurut(e, '20+1');
      await Promise.all(i % 2 === 0 ? [t.al(g), t.adimaSay(e, 20, 1)] : [t.adimaSay(e, 20, 1), t.al(g)]);
      assert.equal(await t.parcalar(e), 'OP10 red 2, OP20 red 2', `tur ${String(i)}`);
    }
    await t.defter();
  });
  test('iki teslim aynı anda alınır: eksi bir kez kapanır', async () => {
    for (let i = 0; i < 6; i++) {
      const e = await t.ac({ lotlu: true, ayri: true });
      await t.yurut(e, '10+5');
      await t.cevir(e, 10, 'serbest', 'red', 3, 'ilk');
      const yolda = [await t.gonder(e, 'red', 3), await t.gonder(e, 'serbest', 2)];
      await t.yurut(e, '20+4 30+4');
      await Promise.all((i % 2 === 0 ? yolda : [...yolda].reverse()).map((g) => t.al(g)));
      await t.tx((db) => t.dakikalik(db));
      assert.equal(await t.parcalar(e), 'OP10 red 1, ürün red 2, ürün serbest 2', `tur ${String(i)}`);
    }
    await t.defter();
  });
  test('aynı istasyonda başka işin kırmızı parçasıyla eksi kapanmaz', async () => {
    const e = await t.ac({ lotlu: true, ayri: true }), oteki = await t.ac({ lotlu: true, ayri: true, ortak: e });
    for (const x of [e, oteki]) { await t.yurut(x, '10+2'); await t.cevir(x, 10, 'serbest', 'red', 2, 'ilk'); }
    const g = await t.gonder(oteki, 'red', 2), kendi = await t.gonder(e, 'red', 2);
    await t.yurut(e, '20+1');
    await t.al(g);
    assert.equal(await t.parcalar(oteki), 'OP10 lotsuz serbest -1, OP10 red 2, OP20 lotsuz serbest 1');
    await t.al(kendi);
    assert.deepEqual([await t.parcalar(e), await t.parcalar(oteki)], ['OP10 red 1, OP20 red 1', 'OP10 red 2']);
  });

  // Bölünmüş iş: üst işin adıyla yoldaki sağlam parça da kolun eksisini bekletir.
  const bolunmus = async () => {
    const e = await t.ac({ lotlu: true, ayri: true, baslat: 10 });
    await t.yurut(e, '10+5');
    await t.cevir(e, 10, 'serbest', 'red', 3, 'ilk');
    const kirmizi = await t.gonder(e, 'red', 3), saglam = await t.gonder(e, 'serbest', 2);
    await t.bitir(e.id);
    return { e, k: { ...e, id: await t.kolAyir(e.id, 2) }, kirmizi, saglam };
  };
  test('kol sayar, üst işin kırmızısı önce gelir: eksi üst işin sağlam parçasını bekler', async () => {
    const { e, k, kirmizi, saglam } = await bolunmus();
    await t.basla(k.id);
    await t.adimaBasla(e, 20);
    await t.adimaSay(k, 20, 2);
    await t.al(kirmizi);
    assert.doesNotMatch(await t.parcalar(e), /OP20 red/);
    await t.al(saglam);
    await t.bitir(k.id);
    await t.bitir(e.id);
    assert.equal(await t.parcalar(e), 'OP10 red 3, OP20 serbest 2');
    await t.defter();
    await t.gecisler();
  });
  test('kol sayar, üst işin sağlam parçası geri çekilir: dakikalık iş kırmızıyla kapatır', async () => {
    const { e, k, kirmizi, saglam } = await bolunmus();
    await t.basla(k.id);
    await t.adimaSay(k, 20, 2);
    await t.al(kirmizi);
    await t.geriCek(saglam);
    await t.tx((db) => t.dakikalik(db));
    assert.equal(await t.parcalar(e), 'OP10 red 1, OP10 serbest 2, OP20 red 2');
    await t.defter();
  });
  test('kol ve üst iş sayar: yoldaki sağlam parça iki eksiye birden sayılmaz', async () => {
    const { e, k, kirmizi, saglam } = await bolunmus();
    await t.basla(k.id);
    await t.adimaBasla(e, 20);
    await t.adimaSay(k, 20, 2);
    await t.yurut(e, '20+3');
    await t.al(kirmizi);
    await t.al(saglam);
    await t.bitir(k.id);
    await t.bitir(e.id);
    assert.equal(await t.parcalar(e), 'OP20 red 3, OP20 serbest 2');
    await t.defter();
  });
  test('kol üst işe katılmış: yoldaki sağlam parça iki emrin eksisine birden sayılmaz', async () => {
    const { e, k, kirmizi, saglam } = await bolunmus();
    await t.basla(k.id);
    await t.adimaBasla(e, 20);
    await t.adimaSay(k, 20, 2);
    await t.bitir(k.id);
    await t.yurut(e, '20+3');
    await t.al(kirmizi);
    assert.match(await t.parcalar(e), /OP10 lotsuz serbest -2/);
    await t.al(saglam);
    assert.equal(await t.parcalar(e), 'OP20 red 3, OP20 serbest 2');
    await t.defter();
  });
});
