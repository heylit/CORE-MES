import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { hataliKarariVer } from '../uretim-emirleri/disari.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';
import { sartliYoldaOrtami } from './sartli-yolda-ortak.test.ts';

// 5744: şartlı kabul edilmiş parça yoldayken sayılır; lotu teslim alınınca eksi kapanır, sayılan parça lotunun şartını alır. Olaylar ortak dosyadadır.
const DENEMELER: readonly (readonly [string, string, string, BasIsi?])[] = [
  ['sağlam', '10+3 S3 Gs3 20+1 A', 'OP10 sartli 2, OP20 sartli 1'],
  ['hurda', '10+3 S3 Gs3 20h1 A', 'OP10 sartli 2'],
  ['sağlam ve hurda', '10+3 S3 Gs3 20+1 20h1 A', 'OP10 sartli 1, OP20 sartli 1'],
  ['kalanı sonra sayılır', '10+3 S3 Gs3 20+1 A 20+2 30+3', 'ürün sartli 3'],
  ['eksik alınır', '10+3 S3 Gs3 20+2 A1', 'OP10 lotsuz serbest -1, OP10 sartli 2, OP20 lotsuz serbest 1, OP20 sartli 1'],
  ['OP 30’da hurda', '10+3 S3 Gs3 20+1 30h1 A', 'OP10 sartli 2'],
  ['OP 30’da sağlam, dört adımlı iş', '10+3 S3 Gs3 20+1 30+1 A', 'OP10 sartli 2, OP30 sartli 1', { adimlar: 4 }],
  ['ürün olmuş', '10+3 S3 Gs3 20+3 30+3 A', 'ürün sartli 3'],
  ['ürün olmuş, elle verilmiş', '10+3 S3 Gs3 20+3 30+3 A 30-1 30+1', 'ürün sartli 3'],
  ['ürün karar bekliyor, sonra onay', '10+3 S3 Gs3 20+1 30?1 A 30onay', 'OP10 sartli 2, ürün sartli 1'],
  ['ürün karar bekliyor, sonra ret', '10+3 S3 Gs3 20+1 30?1 A 30ret', 'OP10 sartli 2, ürün red 1'],
  ['ürün teslimden önce onaylanmış', '10+3 S3 Gs3 20+1 30?1 30onay A', 'OP10 sartli 2, ürün sartli 1'],
  ['ürün teslimden önce reddedilmiş', '10+3 S3 Gs3 20+1 30?1 30ret A', 'OP10 sartli 2, ürün red 1'],
  ['bekleyen beş ürünün üçü şartlıdan', '10+5 G2 S3 Gs3 20+5 30?5 A A 30onay', 'ürün sartli 3, ürün serbest 2'],
  ['bekleyen ürüne iki şartlı lot ayrı ayrı gelir', '10+5 G1 S4 Gs2 Gs2 20+5 30?5 A A A 30onay', 'ürün sartli 4, ürün serbest 1'],
  ['karar bekliyor, onay', '10+3 S3 Gs3 20?1 A 20onay', 'OP10 sartli 2, OP20 sartli 1'],
  ['karar bekliyor, ret', '10+3 S3 Gs3 20?1 A 20ret', 'OP10 sartli 2, OP20 red 1'],
  ['onay teslimden önce', '10+3 S3 Gs3 20?1 20onay A', 'OP10 sartli 2, OP20 sartli 1'],
  ['ret teslimden önce', '10+3 S3 Gs3 20?1 20ret A', 'OP10 sartli 2, OP20 red 1'],
  ['OP 20’de karar beklerken ürün olmuş, onay teslimden önce', '10+3 S3 Gs3 20?1 30+1 20onay A', 'OP10 sartli 2, ürün sartli 1'],
  ['OP 20’de karar beklerken ürün olmuş, onay teslimden sonra', '10+3 S3 Gs3 20?1 30+1 A 20onay', 'OP10 sartli 2, ürün sartli 1'],
  ['OP 20’de karar beklerken ürün olmuş, ret teslimden önce', '10+3 S1 Gs1 G2 20?1 30+1 20ret 20+2 30+2 A A', 'ürün red 1, ürün sartli 1, ürün serbest 1'],
  ['OP 20’de karar beklerken ürün olmuş, yanında serbest ürün, ret teslimden sonra', '10+3 S1 Gs1 G2 20?1 20+2 30+3 A A 20ret', 'ürün red 1, ürün sartli 1, ürün serbest 1'],
  ['önce şartlı lot gelir', '10+4 S2 Gs2 G2 20+3 A A', 'OP10 serbest 1, OP20 sartli 2, OP20 serbest 1'],
  ['önce serbest lot gelir', '10+4 S2 G2 Gs2 20+3 A A', 'OP10 sartli 1, OP20 sartli 1, OP20 serbest 2'],
  ['azaltılır, hurda yazılır, yeniden sayılır', '10+3 S3 Gs3 20+1 A 20-1 20h1 20+2', 'OP20 sartli 2'],
  ['teslimden önce azaltılır', '10+3 S3 Gs3 20+1 20-1 A 20+3', 'OP20 sartli 3'],
  ['bekleyen lot kapatmaz', '10+3 B3 Gb3 20+1 A', 'OP10 karar_bekliyor 3, OP10 lotsuz serbest -1, OP20 lotsuz serbest 1'],
  ['kırmızı lot kapatmaz', '10+3 R3 Gr3 20+1 A', 'OP10 lotsuz serbest -1, OP10 red 3, OP20 lotsuz serbest 1'],
  ['lot sonradan şartlı yapılır: sayılmış parça serbest kalır', '10+3 G3 20+1 A k>s2 20+2 30+3', 'ürün sartli 2, ürün serbest 1'],
  ['kesirli birim, birer birer', '10+3 S3 Gs3 20+1 20+1 A 20+1', 'OP20 sartli 3, OP20 serbest 1', { birim: '1.3333' }],
  ['kesirli birim, ürün', '10+3 S3 Gs3 20+3 30+3 A', 'ürün sartli 3', { birim: '1.3333' }],
  ['yarım payı şartlı olan ürün', '10+3 S3 Gs3 20+3 30h1 30+1 A 30+1', 'ürün sartli 2', { birim: '2.5' }],
];
// Serbest lotta sonuç bugünkü gibidir: aynı olaylar, şartsız.
const SERBEST: readonly (readonly [string, string])[] = [
  ['10+3 G3 20+1 20h1 A', 'OP10 serbest 1, OP20 serbest 1'],
  ['10+3 G3 20+3 30+3 A', 'ürün serbest 3'],
  ['10+3 G3 20+1 30?1 A 30onay', 'OP10 serbest 2, ürün serbest 1'],
];
describe('şartlı parça yoldayken sayılır', { timeout: 600_000 }, () => {
  const t = sartliYoldaOrtami('stok_sartli_yolda');
  for (const [ad, olaylar, beklenen, g] of DENEMELER) test(ad, async () => {
    const r = await t.kos(olaylar, g);
    assert.equal(r.son, beklenen, r.iz.join('\n'));
    assert.deepEqual(r.uyarilar.filter((u) => u.includes('ürün')), []);
    await t.defter();
    await t.gecisler();
  });
  for (const [olaylar, beklenen] of SERBEST) test(`serbest lot: ${olaylar}`, async () => {
    const r = await t.kos(olaylar);
    assert.equal(r.son, beklenen, r.iz.join('\n'));
    await t.gecisler();
  });

  for (const s of ['sartli', 'serbest'] as const) {
    const hazirla = async (adet: number) => {
      const e = await t.ac({ lotlu: true, ayri: true, baslat: 10 });
      await t.yurut(e, `10+${String(adet)}`);
      if (s === 'sartli') await t.cevir(e, 10, 'serbest', 'sartli', adet, 'ilk');
      await t.bitir(e.id);
      return e;
    };
    test(`bölünmüş iş, ${s}: her parti kendi teslimiyle kapanır`, async () => {
      const e = await hazirla(5), k = { ...e, id: await t.kolAyir(e.id, 2) };
      const kolun = await t.gonder(k, s, 2), ustun = await t.gonder(e, s, 3);
      await t.basla(k.id);
      await t.adimaBasla(e, 20);
      await t.adimaSay(k, 20, 1);
      await t.yurut(e, '20+1');
      await t.al(ustun);
      assert.match(await t.parcalar(k), new RegExp(`OP10 ${s} 2`), 'kolun yoldaki payına dokunulmaz');
      await t.al(kolun);
      assert.deepEqual([await t.parcalar(e), await t.parcalar(k)], [`OP10 ${s} 2, OP20 ${s} 1`, `OP10 ${s} 1, OP20 ${s} 1`]);
      await t.adimaSay(k, 20, 1);
      await t.yurut(e, '20+2');
      assert.deepEqual([await t.parcalar(e), await t.parcalar(k)], [`OP20 ${s} 3`, `OP20 ${s} 2`]);
      await t.defter();
      await t.gecisler();
    });
    for (const [karar, beklenen] of [['kabul', `OP10 ${s} 1, OP20 ${s} 2`], ['hurda', `OP10 ${s} 1, OP20 ${s} 1`]] as const) test(`teslimden önce hatalı ayrılan parça, ${s}, ${karar}`, async () => {
      const e = await hazirla(3), g = await t.gonder(e, s, 3);
      await t.adimaBasla(e, 20);
      await t.yurut(e, '20+1');
      const k = await t.ayir(e.id, 1), kisi = await t.kisi('yonetici');
      await t.al(g);
      await t.tx((db) => hataliKarariVer(db, kisi, k.kayit, { karar, not: 'ORN not', ncrKimlik: null }));
      assert.equal(await t.parcalar(e), beklenen);
      await t.defter();
      await t.gecisler();
    });
  }

  test('teslim alma ile sayım aynı anda: ikisi de biter, sonuç aynıdır', async () => {
    for (let i = 0; i < 8; i++) {
      const e = await t.ac({ lotlu: true, ayri: true });
      await t.yurut(e, '10+4');
      await t.cevir(e, 10, 'serbest', 'sartli', 4, 'ilk');
      const g = await t.gonder(e, 'sartli', 4);
      await t.yurut(e, '20+1');
      await Promise.all(i % 2 === 0 ? [t.al(g), t.adimaSay(e, 20, 1)] : [t.adimaSay(e, 20, 1), t.al(g)]);
      assert.equal(await t.parcalar(e), 'OP10 sartli 2, OP20 sartli 2', `tur ${String(i)}`);
    }
    await t.defter();
  });

  test('ürün stoktan çıkmışsa teslim alana söylenir, kalan ürün şartlı olur', async () => {
    const e = await t.ac({ lotlu: true, ayri: true });
    await t.yurut(e, '10+3');
    await t.cevir(e, 10, 'serbest', 'sartli', 3, 'ilk');
    const g = await t.gonder(e, 'sartli', 3);
    await t.yurut(e, '20+3 30+3');
    const y = await t.urunYeri(e);
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { ...y, miktar: '1', cikisNedeni: 'diger', aciklama: 'ORN çıkış' }));
    const { uyari } = await t.al(g);
    assert.equal(uyari, 'Bu lotun şartlı kabul edilmiş parçasından yapılan 1 ürün sevke ayrılmış ya da stoktan çıkmış; şart o ürüne yazılamadı.');
    assert.equal(await t.parcalar(e), 'ürün sartli 2');
  });

  // Bir adedin payı yukarı yuvarlanır; küçük kiloda fark birikir, son ürünler şartsız kalmamalıdır.
  for (const [birim, adet] of [['0.0175', 35], ['0.0051', 10], ['0.0051', 20], ['0.0001', 5], ['0.012', 35], ['1.3333', 25]] as const) test(`bütün malzemesi şartlı: ${birim} kg, ${String(adet)} ürünün hepsi şartlı`, async () => {
    const e = await t.ac({ lotlu: true, ayri: true, birim });
    await t.yurut(e, `10+${String(adet)}`);
    const m = Number(/OP10 serbest ([\d.]+)/.exec(await t.parcalar(e))![1]);
    await t.cevir(e, 10, 'serbest', 'sartli', m, 'ilk');
    const g = await t.gonder(e, 'sartli', m);
    await t.yurut(e, `20+${String(adet)} 30+${String(adet)}`);
    assert.equal((await t.al(g)).uyari ?? '', '');
    assert.match(await t.parcalar(e), new RegExp(`ürün sartli ${String(adet)}$`));
  });
  test('kesirli kiloda şart yalnız payı kadar ürüne geçer', async () => {
    const e = await t.ac({ lotlu: true, ayri: true, birim: '1.3333' });
    await t.yurut(e, '10+3');
    await t.cevir(e, 10, 'serbest', 'sartli', 2.667, 'ilk');
    const yolda = [await t.gonder(e, 'sartli', 2.667), await t.gonder(e, 'serbest', 1.333)];
    await t.yurut(e, '20+3 30+3');
    for (const g of yolda) await t.al(g);
    assert.equal(await t.parcalar(e), 'ürün sartli 2, ürün serbest 1');
  });
  for (const n of [1, 3]) test(`ürünün ${String(n)} tanesi sevke ayrılmışken teslim alana söylenir`, async () => {
    const e = await t.ac({ lotlu: true, ayri: true });
    await t.yurut(e, '10+3');
    await t.cevir(e, 10, 'serbest', 'sartli', 3, 'ilk');
    const g = await t.gonder(e, 'sartli', 3);
    await t.yurut(e, '20+3 30+3');
    const y = await t.urunYeri(e);
    await t.olur(t.istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: y.malzemeId, miktar: String(n), statuId: null, partiId: y.partiId, kaynak: { konumId: y.konumId }, hedef: { konumId: t.yer.depo.konum }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    assert.match((await t.al(g)).uyari ?? '', new RegExp(`yapılan ${String(n)} ürün sevke ayrılmış`));
    assert.equal(await t.parcalar(e), n === 3 ? 'ürün serbest 3' : 'ürün sartli 2, ürün serbest 1');
  });

  test('aynı istasyonda başka işin şartlı parçasıyla eksi kapanmaz', async () => {
    const e = await t.ac({ lotlu: true, ayri: true }), oteki = await t.ac({ lotlu: true, ayri: true, ortak: e });
    for (const x of [e, oteki]) { await t.yurut(x, '10+2'); await t.cevir(x, 10, 'serbest', 'sartli', 2, 'ilk'); }
    const g = await t.gonder(oteki, 'sartli', 2), kendi = await t.gonder(e, 'sartli', 2);
    await t.yurut(e, '20+1');
    await t.al(g);
    assert.equal(await t.parcalar(oteki), 'OP10 lotsuz serbest -1, OP10 sartli 2, OP20 lotsuz serbest 1');
    await t.al(kendi);
    assert.deepEqual([await t.parcalar(e), await t.parcalar(oteki)], ['OP10 sartli 1, OP20 sartli 1', 'OP10 sartli 2']);
  });

  // Lot geldiğinde sayılan parça yoldadır: eksi o parça alınınca, istasyonda duran lotla kapanır.
  for (const [ad, sartli, beklenen] of [
    ['şartlı lotla', 4, 'OP10 sartli 3, OP20 sartli 1'], ['önce serbest lotla, şart yayılmaz', 2, 'OP10 sartli 2, OP10 serbest 1, OP20 serbest 1'],
  ] as const) test(`sayılan parça da yoldayken lot gelir: sonra duran ${ad} kapanır`, async () => {
    const e = await t.ac({ lotlu: true, ayri: true });
    await t.yurut(e, '10+4');
    await t.cevir(e, 10, 'serbest', 'sartli', sartli, 'ilk');
    const yolda = [await t.gonder(e, 'sartli', sartli), ...(sartli < 4 ? [await t.gonder(e, 'serbest', 4 - sartli)] : [])];
    await t.yurut(e, '20+1');
    const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: '1', statuId: t.statu.get(20), partiId: null, kaynak: { konumId: t.yer.freze.konum }, hedef: { istasyonId: e.ist.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    for (const g of yolda) await t.al(g);
    assert.match(await t.parcalar(e), /OP10 lotsuz serbest -1/);
    await t.al({ id: teslim.id, surum: teslim.surum, miktar: '1' });
    assert.equal(await t.parcalar(e), beklenen);
    await t.gecisler();
  });

  test('bir kısmı elle verilmiş iş: kalan sayım durmaz, şart yalnız yola çıkan parçadadır', async () => {
    const e = await t.ac({ lotlu: true, ayri: true });
    await t.elleVer(e, 1, { konumId: e.ist.konum });
    await t.yurut(e, '10+4');
    await t.cevir(e, 10, 'serbest', 'sartli', 3, 'ilk');
    const g = await t.gonder(e, 'sartli', 3);
    await t.yurut(e, '20+2');
    await t.al(g);
    assert.equal(await t.parcalar(e), 'OP10 sartli 2, OP20 sartli 1, OP20 serbest 1');
    await t.yurut(e, '20+2 30+4');
    assert.equal(await t.parcalar(e), 'ürün sartli 3, ürün serbest 1');
    await t.gecisler();
  });

  test('şartlı ham madde yoldayken OP 10 sayılır: parça lotuna ve şartına kavuşur', async () => {
    const e = await t.ac({ lotlu: true, birim: '2.5' }), { id } = await t.kisi('yonetici'), konumId = t.yer.depo.konum;
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: t.yer.hm, miktar: '40', konumId }] }));
    const { partiId } = (await t.o().vt.tek<{ partiId: number }>('SELECT max(id)::int AS "partiId" FROM stok_parti WHERE malzeme_id = $1', [t.yer.hm]))!;
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef: 'sartli', aciklama: 'ORN karar', satirlar: [{ konumId, statuId: null, kaliteDurumu: 'serbest', miktar: '40' }] }));
    const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: '40', statuId: null, partiId, kaynak: { konumId }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), kaliteDurumu: 'sartli',
    }));
    await t.yurut(e, '10+20');
    assert.equal(await t.parcalar(e), 'OP10 lotsuz serbest 10, OP10 serbest 40');
    await t.al({ id: teslim.id, surum: teslim.surum, miktar: '40' });
    assert.equal(await t.parcalar(e), 'OP10 sartli 10, OP10 serbest 40');
    await t.gecisler();
  });
});
