import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { kapanisUyarilariAl, partiKaliteDurumuYap } from './disari.ts';
import { sartliYoldaOrtami } from './sartli-yolda-ortak.test.ts';
import { donenlerinEksisiniKapat } from './servis/teslim.ts';

// 5754: kararını bekleyen lot istasyonda durur, parçası lotsuz sayılmıştır; lot kabul edilince eksi kapanır, sayılan parça lotunun şartını alır.
// Olaylar sartli-yolda-ortak'tadır (b>k3: bekleyen 3 parça serbest olur).
const DENEMELER: readonly (readonly [string, string, string, BasIsi?])[] = [
  ['serbest', '10+3 B3 Gb3 20+1 A b>k3', 'OP10 serbest 2, OP20 serbest 1'],
  ['şartlı', '10+3 B3 Gb3 20+1 A b>s3', 'OP10 sartli 2, OP20 sartli 1'],
  ['kabulden sonra bir parça daha', '10+3 B3 Gb3 20+1 A b>k3 20+1', 'OP10 serbest 1, OP20 serbest 2'],
  ['ürün olmuş, şartlı', '10+3 B3 Gb3 20+3 30+3 A b>s3', 'ürün sartli 3'],
  ['ürün olmuş, serbest', '10+3 B3 Gb3 20+3 30+3 A b>k3', 'ürün serbest 3'],
  ['kısmi kabul yalnız kendi kadarını kapatır', '10+3 B3 Gb3 20+2 A b>k1', 'OP10 karar_bekliyor 2, OP10 lotsuz serbest -1, OP20 lotsuz serbest 1, OP20 serbest 1'],
  ['kalanı sonraki kabulde', '10+3 B3 Gb3 20+2 A b>k1 b>s1 b>k1', 'OP10 serbest 1, OP20 sartli 1, OP20 serbest 1'],
  ['sayılan, kabul edilenden çok', '10+5 B3 Gb3 G2 20+5 A b>k3', 'OP10 lotsuz serbest -2, OP10 serbest 2, OP20 lotsuz serbest 2, OP20 serbest 3'],
  ['kabulden sonra lotun kalanı reddedilir', '10+3 B3 Gb3 20+1 A b>k3 k>r2', 'OP10 red 2, OP20 serbest 1'],
  ['önceden serbest lotun kalanı reddedilir: aynısı', '10+3 G3 20+1 A k>r2', 'OP10 red 2, OP20 serbest 1'],
  ['kırmızının kalanı kabul edilir: sayılan, teslim alınınca kırmızı olmuştur (5771)', '10+3 R3 Gr3 20+1 A r>k2', 'OP10 serbest 2, OP20 red 1'],
  ['bekleyen lot reddedilir: sayılan da kırmızıdır (5771)', '10+3 B3 Gb3 20+2 A b>r3', 'OP10 red 1, OP20 red 2'],
  ['azaltılır ve yeniden sayılır', '10+3 B3 Gb3 20+1 A b>k3 20-1 20+3 30+3', 'ürün serbest 3'],
  ['hurda, gelen lotun parçasından düşer (5739)', '10+3 B3 Gb3 20h1 A b>s3', 'OP10 sartli 2'],
  ['1,3333 kg', '10+3 B4 Gb4 20+1 A b>k4', 'OP10 serbest 2.666, OP20 serbest 1.334', { birim: '1.3333' }],
  ['0,0175 kg', '10+400 B7 Gb7 20+1 A b>k7', 'OP10 serbest 6.982, OP20 serbest 0.018', { birim: '0.0175' }],
  // Eksik alınan teslim: alınmayan parça önceki istasyondadır, eksi onu bekler ve o gelince kapanır.
  ['eksik alınan teslim', '10+3 G3 20+3 A1', 'OP10 lotsuz serbest -2, OP10 serbest 2, OP20 lotsuz serbest 2, OP20 serbest 1'],
  ['eksik alınan teslimin kalanı gelir', '10+3 G3 20+3 A1 G2 A', 'OP20 serbest 3'],
];
describe('istasyonda bekleyen lot kabul edilir', { timeout: 600_000 }, () => {
  const t = sartliYoldaOrtami('stok_bekleyen_lot_kabulu');
  const partiye = async (e: { id: number }): Promise<{ partiId: number; statuId: number }> => (await t.o().vt.tek<{ partiId: number; statuId: number }>(
    `SELECT b.parti_id::int AS "partiId", b.statu_id::int AS "statuId" FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.konum_id = $2 AND b.statu_id = $3 AND b.miktar > 0`,
    [e.id, t.yer.freze.konum, t.statu.get(10)]))!;
  for (const [ad, olaylar, beklenen, g] of DENEMELER) test(ad, async () => {
    const r = await t.kos(olaylar, g);
    assert.equal(r.son, beklenen, r.iz.join('\n'));
    await t.defter();
    await t.gecisler();
  });

  test('ham maddenin bir bölümü elle verilmişse', async () => {
    const e = await t.ac({ lotlu: true, ayri: true, birim: '5' });
    await t.elleVer(e, 2, { konumId: e.ist.konum });
    await t.yurut(e, '10+1');
    const duran = await t.parcalar(e);
    await t.cevir(e, 10, 'serbest', 'karar_bekliyor', 5, 'ilk');
    const g = await t.gonder(e, 'karar_bekliyor', 5);
    await t.yurut(e, '20+1');
    await t.al(g);
    await t.cevir(e, 10, 'karar_bekliyor', 'sartli', 5, 'son');
    assert.deepEqual([duran, await t.parcalar(e)], ['OP10 serbest 5', 'OP20 sartli 5']);
    await t.gecisler();
  });

  test('ürün sevke ayrılmışken şartlı kabul: uyarı kararı verene döner', async () => {
    const { e } = await t.kos('10+3 B3 Gb3 20+3 30+3 A'), y = await t.urunYeri(e), { id } = await t.kisi('yonetici'), p = await partiye(e);
    await t.olur(t.istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: y.malzemeId, miktar: '1', statuId: null, partiId: y.partiId, kaynak: { konumId: y.konumId }, hedef: { konumId: t.yer.depo.konum }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    const uyarilar = await t.tx(async (db) => { await partiKaliteDurumuYap(db, id, { partiId: p.partiId, hedef: 'sartli', aciklama: 'ORN karar', uretimEmriId: e.id }); return kapanisUyarilariAl(db); });
    assert.match(uyarilar.join(' '), /yapılan 1 ürün sevke ayrılmış/);
    assert.equal(await t.parcalar(e), 'ürün sartli 2, ürün serbest 1');
  });

  test('aynı istasyonda başka işin eksisi kapanmaz', async () => {
    const { e: a } = await t.kos('10+3 B3 Gb3 A'), { e: b } = await t.kos('10+2 G2 20+1', { ortak: a });
    await t.cevir(a, 10, 'karar_bekliyor', 'serbest', 3, 'son');
    // Lotsuz satır iki işte de b'nin eksisidir.
    assert.equal(await t.parcalar(a), 'OP10 lotsuz serbest -1, OP10 serbest 3, OP20 lotsuz serbest 1');
    assert.equal(await t.parcalar(b), 'OP10 lotsuz serbest -1, OP10 serbest 2, OP20 lotsuz serbest 1');
  });

  // Ham maddede eksi ve bekleyen lot yan yana gelmez: bekleyen lot işe teslim edilmez, yoldaki teslimin kalitesi değişmez, istasyonda beklere alınanı sayım
  // eksi açmadan tüketir. Doğrudan istasyona alınan sahipsiz lot ise hiçbir işin eksisini kapatmaz.
  test('istasyona alınmış sahipsiz ham madde lotunun kabulü işin eksisine dokunmaz', async () => {
    const e = await t.ac({ lotlu: true, birim: '2.5' }), { id } = await t.kisi('yonetici'), konumId = t.yer.freze.konum;
    await t.yurut(e, '10+20');
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: t.yer.hm, miktar: '80', konumId }] }));
    const { partiId } = (await t.o().vt.tek<{ partiId: number }>('SELECT max(id)::int AS "partiId" FROM stok_parti WHERE malzeme_id = $1', [t.yer.hm]))!;
    const cevir = (kaliteDurumu: 'serbest' | 'karar_bekliyor', hedef: 'serbest' | 'karar_bekliyor'): Promise<unknown> =>
      t.tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef, aciklama: 'ORN karar', satirlar: [{ konumId, statuId: null, kaliteDurumu, miktar: '80' }] }));
    await cevir('serbest', 'karar_bekliyor');
    await cevir('karar_bekliyor', 'serbest');
    assert.equal(await t.parcalar(e), 'OP10 lotsuz serbest 10, OP10 serbest 40');
    await t.gecisler();
  });
  // Uygunsuzluk açılır, lotun 3 parçası kırmızı gönderilir; kapanış, listedeki her lottan `bırakılan` kadarını (null: hepsini) serbest bırakır.
  const uygunsuzluk = async (): Promise<{ e: Awaited<ReturnType<typeof t.kos>>['e']; g3: Awaited<ReturnType<typeof t.gonder>>; kapat: (mrb: string, birakilan: string | null) => Promise<void> }> => {
    const { e } = await t.kos('10+3'), kimlik = `orn-bk-${String(e.id)}`;
    const lot = (await t.o().vt.tek<{ no: string }>('SELECT lot_no AS no FROM stok_refakat_partisi WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [e.id]))!.no;
    const govde = { no: kimlik.toUpperCase(), durum: 'Açık', lot, emir: '' };
    await t.olur(t.istek('yonetici', 'POST', `/kalite-merkezi/kayitlar/ncr/${kimlik}/yaz`, { govde, surum: null }));
    return { e, g3: await t.gonder(e, 'red', 3), kapat: async (mrb, birakilan) => {
      const b = (await t.o().vt.tek<{ govde: Record<string, unknown>; surum: number }>("SELECT govde, surum FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = $1", [kimlik]))!;
      const yol = `/kalite-merkezi/kayitlar/ncr/${kimlik}/onayla`, g = { govde: { ...b.govde, durum: 'Kapalı', mrb, mrbGerekce: 'ORN' }, surum: b.surum };
      const soru = await t.istek<{ ayrinti: { karantinaPartileri: { partiId: number; redMiktar: string }[] } }>('yonetici', 'POST', yol, g);
      await t.olur(t.istek('yonetici', 'POST', yol, { ...g, serbestMiktarlar: soru.govde.ayrinti.karantinaPartileri.map((p) => ({ partiId: p.partiId, miktar: birakilan ?? p.redMiktar })) }));
    } };
  };
  test('uygunsuzluk 2 parçayı bırakarak kapanır: sayılanın bırakılan kadarı serbest, kalanı kırmızıdır', async () => {
    const { e, g3, kapat } = await uygunsuzluk();
    await t.yurut(e, '20+3');
    await t.al(g3);
    await kapat('Olduğu gibi kullan (müşteri onaylı)', '2');
    assert.equal(await t.parcalar(e), 'OP20 red 1, OP20 serbest 2');
    await t.gecisler();
  });
  // 5771: teslim alınınca kırmızıya dönen ürün de uygunsuzluğundur; sayım teslimden sonra yazılsa da sonuç aynıdır.
  for (const mrb of ['Olduğu gibi kullan (müşteri onaylı)', 'Tamir (müşteri onaylı)', 'Yeniden işle']) for (const once of ['sayım', 'teslim']) test(`uygunsuzluk ürünü de bırakır: ${mrb}, önce ${once}`, async () => {
    const { e, g3, kapat } = await uygunsuzluk();
    if (once === 'teslim') await t.al(g3);
    await t.yurut(e, '20+3 30+2');
    if (once === 'sayım') await t.al(g3);
    assert.equal(await t.parcalar(e), 'OP20 red 1, ürün red 2');
    await kapat(mrb, null);
    assert.equal(await t.parcalar(e), 'OP20 serbest 1, ürün serbest 2');
    await t.defter();
  });

  // Eksi satırı başka işlemde kilitliyken karar beklemez: eksi açık kalır, dakikalık iş kapatır.
  test('kararda kapanamayan eksiyi dakikalık iş kapatır', async () => {
    const { e } = await t.kos('10+3 B3 Gb3 20+1 A');
    await t.o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL FOR UPDATE', [t.yer.hm]);
      await t.cevir(e, 10, 'karar_bekliyor', 'sartli', 3, 'son');
    });
    assert.equal(await t.parcalar(e), 'OP10 lotsuz serbest -1, OP10 sartli 3, OP20 lotsuz serbest 1');
    await t.tx((db) => donenlerinEksisiniKapat(db));
    assert.equal(await t.parcalar(e), 'OP10 sartli 2, OP20 sartli 1');
    await t.gecisler();
  });

  // Karar stok satırlarını tutar, sayılan iş de onları bekliyor olabilir: kapanış öteki işin satırını beklerse ikisi kilitlenir.
  test('karar, o anda sayılan öteki işi beklemez; onun eksisini dakikalık iş kapatır', async (ctx) => {
    const { e: a } = await t.kos('10+3 B3 Gb3 A'), { e: b } = await t.kos('10+3 B3 Gb3 20+1 A', { ortak: a });
    await t.o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL FOR UPDATE', [t.yer.hm]);
      await t.cevir(b, 10, 'karar_bekliyor', 'serbest', 3, 'son');
    });
    const acik = 'OP10 lotsuz serbest -1, OP10 serbest 3, OP20 lotsuz serbest 1', gunluk = ctx.mock.method(process.stderr, 'write', () => true);
    await t.o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [b.id]);
      await t.cevir(a, 10, 'karar_bekliyor', 'serbest', 3, 'son');
    });
    const satirlar = gunluk.mock.calls.map((c) => String(c.arguments[0]));
    gunluk.mock.restore();
    assert.deepEqual([satirlar, await t.parcalar(b)], [[], acik]);
    await t.tx((db) => donenlerinEksisiniKapat(db));
    assert.equal(await t.parcalar(b), 'OP10 serbest 2, OP20 serbest 1');
    await t.gecisler();
  });

  test('ret kararında kapanamayan eksiyi dakikalık iş kırmızı lotla kapatır (5771)', async () => {
    const { e } = await t.kos('10+3 B3 Gb3 20+1 A');
    await t.o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NULL FOR UPDATE', [t.yer.hm]);
      await t.cevir(e, 10, 'karar_bekliyor', 'red', 3, 'son');
    });
    assert.equal(await t.parcalar(e), 'OP10 lotsuz serbest -1, OP10 red 3, OP20 lotsuz serbest 1');
    await t.tx((db) => donenlerinEksisiniKapat(db));
    assert.equal(await t.parcalar(e), 'OP10 red 2, OP20 red 1');
    await t.gecisler();
  });

  // İki uç da kilitlenmede yeniden koşar (kilitlenmedeYinele).
  test('karar ile sayım aynı anda: ikisi de yazılır, eksi kalmaz', async () => {
    const { id } = await t.kisi('yonetici');
    for (let i = 0; i < 8; i += 1) {
      const { e } = await t.kos('10+3 B3 Gb3 20+1 A'), { partiId } = (await t.o().vt.tek<{ partiId: number }>("SELECT parti_id::int AS \"partiId\" FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'karar_bekliyor' AND miktar > 0", [t.yer.hm]))!;
      const sayim = (): Promise<unknown> => kilitlenmedeYinele({ tx: (is) => is(t.o().vt) }, () => t.yurut(e, '20+1'));
      const karar = (): Promise<unknown> => kilitlenmedeYinele(t.o().vt, (db) => partiKaliteDurumuYap(db, id, { partiId, hedef: 'sartli', aciklama: 'ORN karar', uretimEmriId: e.id }));
      const r = await Promise.allSettled(i % 2 === 0 ? [sayim(), karar()] : [karar(), sayim()]), once = await t.parcalar(e);
      assert.deepEqual(r.flatMap((x) => x.status === 'rejected' ? [String(x.reason)] : []), [], `tur ${String(i)}`);
      await t.tx((db) => donenlerinEksisiniKapat(db));
      // Karar, satırları okuduktan sonra ilerleyen parçayı görmeyebilir; o parça OP 20'de kararını bekler.
      assert.match(await t.parcalar(e), /^OP10 sartli 1, (OP20 sartli 2|OP20 karar_bekliyor 1, OP20 sartli 1)$/, `tur ${String(i)}: ${once}`);
      await t.gecisler();
    }
  });

  // Parti 1 kararını bekleyen 2 parçayı alır ve sayar; parti 2'nin eksisi ona kapanmaz.
  test('bölünmüş iş: partinin eksisi kendi parçasıyla kapanır', async () => {
    const e = await t.ac({ lotlu: true, ayri: true, baslat: 10 });
    const c = await t.olur(t.istek<{ altEmirIdleri: number[] }>('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum: await t.surumu(e.id), partiler: [{ adet: 17 }, { adet: 18 }] }));
    const [a, b] = c.altEmirIdleri.map((id) => ({ ...e, id })) as [typeof e, typeof e];
    for (const x of [a, b]) for (const op of [10, 20]) {
      await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $3 WHERE uretim_emri_id = $1 AND op_no = $2', [x.id, op, await t.makineEkle(op === 10 ? e.ist.id : t.yer.freze.id)]);
      await t.adimaBasla(x, op);
    }
    for (const x of [a, b]) {
      await t.yurut(x, '10+3');
      await t.cevir(x, 10, 'serbest', 'karar_bekliyor', 3, 'ilk');
      const g = await t.gonder(x, 'karar_bekliyor', 3);
      await t.yurut(x, '20+2');
      await t.al(g);
    }
    await t.cevir(a, 10, 'karar_bekliyor', 'sartli', 3, 'son');
    assert.deepEqual([await t.parcalar(a), await t.parcalar(b)], ['OP10 lotsuz serbest -2, OP10 sartli 1, OP20 lotsuz serbest 2, OP20 sartli 2', 'OP10 karar_bekliyor 3, OP10 lotsuz serbest -2, OP20 lotsuz serbest 2']);
    await t.cevir(b, 10, 'karar_bekliyor', 'serbest', 3, 'son');
    assert.deepEqual([await t.parcalar(a), await t.parcalar(b)], ['OP10 sartli 1, OP20 sartli 2', 'OP10 serbest 1, OP20 serbest 2']);
    await t.gecisler();
  });

  test('üretim lotu akışı kapalı: parça alış lotuyla ilerler, sonuç aynıdır', async () => {
    await t.ayarla('stok.uretim-lotu-akisi', false);
    const e = await t.ac({ ayri: true }), { id } = await t.kisi('yonetici'), statuId = t.statu.get(10)!;
    const cevir = (konumId: number, kaliteDurumu: 'serbest' | 'karar_bekliyor', hedef: 'karar_bekliyor' | 'sartli'): Promise<unknown> =>
      t.tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef, aciklama: 'ORN karar', uretimEmriId: e.id, satirlar: [{ konumId, statuId, kaliteDurumu, miktar: '3' }] }));
    await t.yurut(e, '10+3');
    await cevir(e.ist.konum, 'serbest', 'karar_bekliyor');
    const { teslim } = await t.olur(t.istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: '3', statuId, partiId: e.parti, kaynak: { konumId: e.ist.konum }, hedef: { istasyonId: t.yer.freze.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(), kaliteDurumu: 'karar_bekliyor',
    }));
    await t.yurut(e, '20+1');
    await t.al({ id: teslim.id, surum: teslim.surum, miktar: '3' });
    assert.deepEqual([await t.halde(10), await t.halde(20)], [[-1, 3, 0, 0], [1, 0, 0, 0]]);
    await cevir(t.yer.freze.konum, 'karar_bekliyor', 'sartli');
    assert.deepEqual([await t.halde(10), await t.halde(20)], [[0, 0, 0, 2], [0, 0, 0, 1]]);
    await t.ayarla('stok.uretim-lotu-akisi', true);
    await t.gecisler();
  });
});
