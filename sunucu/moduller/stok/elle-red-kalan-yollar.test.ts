import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hareketYaz } from './sorgular.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { istasyondanBeklenen } from './kurallar.ts';
import { elleVerilenleriOku } from './servis/uretim-hazirligi.ts';
import { elleRedOrtami, IKI } from './elle-red-kalan-ortak.test.ts';

describe('5735: elle malzeme verilen işte ret, öteki yollar', { timeout: 280_000 }, () => {
  const { t, eksikler, hali, is, uygula } = elleRedOrtami('stok_elle_red_kalan_y');
  type Dizi = Awaited<ReturnType<typeof t.kur>>;
  // Pay, hatalının ayrıldığı partinindir; kardeşinin hesabı değişmez.
  for (const kacinci of [0, 1]) test(`bölünmüş iş, ret ${kacinci === 0 ? 'ilk' : 'ikinci'} partide; sonra öteki parti sayılır`, async () => {
    const x = await is('15');
    const partiler = await t.dagit(x.id, [5, 4]) as [number, number], [p, q] = kacinci === 0 ? partiler : [partiler[1], partiler[0]], adet = kacinci === 0 ? 5 : 4;
    t.kanalSec('terminal');
    await t.basla(p);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { say: adet - 3 }], p);
    await t.basla(q);
    await t.sayimYaz(q, 8 - adet);
    const h = await hali(x);
    assert.deepEqual([eksikler(), h.eksi ?? 0, h.red], [[], 0, 5]);
  });
  for (const elle of ['5', '15', '25']) test(`ikinci operasyonda ret, ${elle} kg elle`, async () => {
    const x = await is(elle);
    t.kanalSec('terminal');
    await t.say(x.id, 9);
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { say: 6 }]);
    assert.deepEqual([eksikler(), (await hali(x)).eksi ?? 0], [[], 0]);
  });
  test('yeniden işlemede ikinci kez hatalı, ret', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    const [a] = await uygula(x, [...IKI, { karar: 'rework', kacinci: 0 }]);
    await t.karar(await t.hataliylaKolsuz(a!.kol, 1), 'red');
    await t.sayimYaz(x.id, 6);
    assert.deepEqual([eksikler(), (await hali(x)).eksi ?? 0], [[], 0]);
  });

  // Kırmızı pay lotta durmasa da işe verilmiştir; yalnız geldiği lota dönen düşülür. Kayıt, ekranın yazdığı transfer satırının aynısıdır.
  const tasi = async (x: Dizi, hedef: 'baska yer' | 'serbest' | 'geldigi lot'): Promise<void> => {
    const vt = t.o().sahip;
    const s = (await vt.tek<{ konum: number; parti: number; ust: number }>(`SELECT b.konum_id AS konum, b.parti_id::int AS parti, u.id::int AS ust
      FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_uretim_lotu_soyu y ON y.alt_refakat_partisi_id = p.refakat_partisi_id AND y.tur = 'karantina'
      JOIN stok_parti u ON u.refakat_partisi_id = y.ust_refakat_partisi_id AND u.malzeme_id = b.malzeme_id WHERE b.malzeme_id = $1 AND b.kalite_durumu = 'red' AND b.miktar > 0 LIMIT 1`, [x.ham]))!;
    const konum = hedef === 'baska yer' ? await t.depoGozu() : s.konum, kalite = hedef === 'baska yer' ? 'red' : 'serbest', parti = hedef === 'geldigi lot' ? s.ust : s.parti;
    await t.tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: x.ham, partiId: s.parti, partiSecimi: 'kisi', ...(parti === s.parti ? {} : { hedefPartiId: parti }), miktar: '5', kisiId: t.kim('yonetici').id, uretimEmriId: x.id,
        kaynakKonumId: s.konum, kaynakKaliteDurumu: 'red', hedefKonumId: konum, hedefKaliteDurumu: kalite }));
      await bakiyeDegistir(db, { malzemeId: x.ham, konumId: s.konum, partiId: s.parti, statuId: null, kaliteDurumu: 'red', fark: -5000n });
      await bakiyeDegistir(db, { malzemeId: x.ham, konumId: konum, partiId: parti, statuId: null, kaliteDurumu: kalite, fark: 5000n });
    });
  };
  for (const [hedef, adet] of [['baska yer', 6], ['serbest', 6], ['geldigi lot', 7]] as const) test(`kırmızı parça: ${hedef}`, async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    await tasi(x, hedef);
    // Dönen parça yeniden stoktan çekilir: dört parça sayılınca istasyonda ham malzeme kalmaz.
    if (hedef === 'geldigi lot') { await t.sayimYaz(x.id, 4); assert.equal((await hali(x)).ham ?? 0, 0); }
    await t.sayimYaz(x.id, hedef === 'geldigi lot' ? adet - 4 : adet);
    const h = await hali(x);
    assert.deepEqual([eksikler(), h.eksi ?? 0, h.islenen], [[], 0, hedef === 'geldigi lot' ? 25 : 20]);
  });
  test('kırmızı parça geldiği lota döndü, malzeme bir parça az: eksik söylenir', async () => {
    const x = await is('15', '40');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    await tasi(x, 'geldigi lot');
    await t.sayimYaz(x.id, 7);
    assert.deepEqual(eksikler(), [5]);
  });
  // -H'de ne kadar varsa o kadar sayılır: elle verilen 40, lotta 5 iken ikinci hatalının payı doğmaz.
  for (const elle of ['40', '45']) test(`malzemenin ${elle} kilosu elle`, async () => {
    const x = await is(elle);
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { say: 6 }]);
    const h = await hali(x);
    assert.deepEqual([eksikler(), h.eksi ?? 0], [[], 0]);
  });
  test('ret ve şartlı kabul', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    const a = await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    await t.karar(a[1]!, 'sartli_kabul');
    await t.sayimYaz(x.id, 6);
    const h = await hali(x);
    assert.deepEqual([eksikler(), h.eksi ?? 0, h.red], [[], 0, 5]);
  });
  test('ret sonrası elle verilenin geri alınan kısmı gerçek eksiktir', async () => {
    const x = await is('10');
    const ek = await t.verildi(x, '5');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    const g = await t.istek('yonetici', 'POST', `/stok/hareketler/${ek}/geri-al`, { neden: 'ORN geri alma' });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await t.sayimYaz(x.id, 6);
    const h = await hali(x);
    assert.deepEqual([eksikler(), h.eksi ?? 0, h.islenen], [[], 0, 25]);
  });
  test('iki malzemeli adımda her malzemenin hesabı ayrı', async () => {
    for (const elleOlan of ['ham', 'ikinci'] as const) {
      t.kanalSec('ret');
      const x = await t.kur({ adimlar: [{ op: 10, ham: '5', ikinci: '2' }, { op: 20 }, { op: 30 }] });
      await t.verildi(x, elleOlan === 'ham' ? '15' : '6', x.id, x[elleOlan]);
      t.uyarilar.splice(0);
      t.kanalSec('terminal');
      await t.basla(x.id);
      await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { say: 6 }]);
      const eksi = await t.o().sahip.sorgu('SELECT malzeme_id, miktar FROM stok_bakiye WHERE malzeme_id = ANY($1::int[]) AND miktar < 0', [[x.ham, x.ikinci]]);
      assert.deepEqual([eksikler(), eksi], [[], []], elleOlan);
    }
  });
  test('ret ile kalanın sayımı aynı anda', async () => {
    for (let n = 0; n < 4; n += 1) {
      const x = await is('15');
      t.kanalSec('terminal');
      await t.basla(x.id);
      const [a] = await uygula(x, IKI);
      await Promise.all([t.karar(a!, 'red'), t.sayimYaz(x.id, 6)]);
      assert.deepEqual([eksikler(), await hali(x)], [[], { islenen: 20, karar_bekliyor: 5, red: 5 }]);
    }
  });
  for (const op of [10, 20]) test(`OP${String(op)}: başlatma ve malzeme isteği, istasyondan yalnız orada olması gerekeni bekler`, async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    if (op === 20) await t.say(x.id, 9);
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    const statu = op === 10 ? null : (await t.o().sahip.tek<{ s: number }>("SELECT max(statu_id) AS s FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red'", [x.ham]))!.s;
    // Altı parça 30 kg ister: 15'i istasyonda durur, 15'i elle verilmiştir.
    const o = await t.tx((db) => elleVerilenleriOku(db, [x.id]));
    assert.equal(istasyondanBeklenen(30_000n, o.tasinan(x.id, x.ham, statu)), 15_000n);
  });
});
