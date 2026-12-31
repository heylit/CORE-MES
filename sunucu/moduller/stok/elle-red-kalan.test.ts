import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { hareketYaz } from './sorgular.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { istasyondanBeklenen } from './kurallar.ts';
import { elleVerilenleriOku } from './servis/uretim-hazirligi.ts';
import { type Ayrilan, hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5735: 9 parçalık işin (parça başına 5 kg) malzemesinin bir kısmı elle verilmiştir. Reddedilen parçanın adedi işe geri döner, malzemesi hatalı
// lotunda kalır; elle verilen onun yerine saklanmaz, kalanın sayımı durmaz. Gerçek eksik yine söylenir. Veriler uydurmadır.
type Karar = 'kabul' | 'hurda' | 'red' | 'rework';
type Adim = { say: number } | { ayir: number } | { karar: Karar; kacinci: number } | { elle: string };
describe('5735: elle malzeme verilen işte ret', { timeout: 280_000 }, () => {
  const t = hataliElleOrtami('stok_elle_red_kalan', { lotlu: true });
  type Dizi = Awaited<ReturnType<typeof t.kur>>;
  const eksikler = (): number[] => t.uyarilar.splice(0).flatMap((u) => { const m = /istasyonda (\S+) eksik/.exec(u); return m === null ? [] : [Number(m[1])]; });
  const hali = async (x: Dizi): Promise<Record<string, number>> => Object.fromEntries((await t.o().sahip.sorgu<{ k: string; m: number }>(
    `SELECT CASE WHEN miktar < 0 THEN 'eksi' WHEN statu_id IS NULL AND kalite_durumu = 'serbest' THEN 'ham' WHEN statu_id IS NULL THEN kalite_durumu ELSE 'islenen' END AS k, sum(miktar)::float8 AS m
       FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 GROUP BY 1 ORDER BY 1`, [x.ham])).map((s) => [s.k, s.m]));
  const is = async (elle: string, stok = '45'): Promise<Dizi> => {
    t.kanalSec('ret');
    const x = await t.kur({ stok });
    if (elle !== '0') await t.verildi(x, elle);
    t.uyarilar.splice(0);
    return x;
  };
  const uygula = async (x: Dizi, adimlar: readonly Adim[], emir = x.id, ayrilan: Ayrilan[] = []): Promise<Ayrilan[]> => {
    for (const a of adimlar) {
      if ('say' in a) await t.sayimYaz(emir, a.say);
      else if ('ayir' in a) ayrilan.push(await t.hatali(emir, a.ayir));
      else if ('elle' in a) await t.verildi(x, a.elle);
      else await t.karar(ayrilan[a.kacinci]!, a.karar);
    }
    return ayrilan;
  };
  const IKI: Adim[] = [{ ayir: 1 }, { ayir: 1 }];

  for (const kanal of ['ret', 'terminal'] as const) for (const elle of ['0', '5', '15', '25']) test(`${kanal === 'ret' ? 'terminal dışı' : 'terminal'}, ${elle} kg elle: ret sonrası kalan sayılır, elle verilen biter`, async () => {
    const x = await is(elle);
    t.kanalSec(kanal);
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { say: 6 }]);
    assert.deepEqual([eksikler(), await hali(x)], [[], { islenen: 35 - Number(elle), karar_bekliyor: 5, red: 5 }]);
  });
  const DIZILER: [string, Adim[], Record<string, number>][] = [
    ['iki parçaya da ret', [...IKI, { karar: 'red', kacinci: 0 }, { karar: 'red', kacinci: 1 }, { say: 6 }], { islenen: 20, red: 10 }],
    ['ret sayımların arasında', [...IKI, { say: 2 }, { karar: 'red', kacinci: 0 }, { say: 1 }, { say: 3 }], { islenen: 20, karar_bekliyor: 5, red: 5 }],
    ['ret en sonda', [...IKI, { say: 6 }, { karar: 'red', kacinci: 0 }], { islenen: 20, karar_bekliyor: 5, red: 5 }],
    ['bir ret bir hurda', [...IKI, { karar: 'red', kacinci: 0 }, { karar: 'hurda', kacinci: 1 }, { say: 6 }], { islenen: 20, red: 5 }],
    ['elle verme retten sonra', [...IKI, { karar: 'red', kacinci: 0 }, { elle: '5' }, { say: 6 }], { islenen: 15, karar_bekliyor: 5, red: 5 }],
  ];
  for (const [ad, adimlar, beklenen] of DIZILER) test(ad, async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, adimlar);
    assert.deepEqual([eksikler(), await hali(x)], [[], beklenen]);
  });
  test('ret ve kabul: kabul edilenin malzemesi işe döner', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { karar: 'kabul', kacinci: 1 }, { say: 6 }]);
    const h = await hali(x);
    assert.deepEqual([eksikler(), h.eksi ?? 0, h.red, (h.islenen ?? 0) + (h.ham ?? 0)], [[], 0, 5, 25]);
  });

  test('sayımdan sonra gelen retin yerine yeni parça sayılırsa eksik tam bir parçalıktır', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { say: 6 }, { karar: 'red', kacinci: 0 }]);
    assert.deepEqual(eksikler(), []);
    await t.sayimYaz(x.id, 1);
    assert.deepEqual(eksikler(), [5]);
  });
  test('5 kg az verilmişse eksik gizlenmez', async () => {
    const x = await is('15', '40');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }, { say: 6 }]);
    assert.deepEqual(eksikler(), [5]);
  });
  test('sayım geri alınınca malzemenin 15 kilosu stoğa, 15 kilosu elle verilene döner; yeniden sayılınca aynı', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    const once = await hali(x);
    await t.sayimYaz(x.id, 6);
    const sonra = await hali(x);
    await t.sayimYaz(x.id, -6);
    assert.deepEqual([once, await hali(x)], [{ ham: 15, islenen: 5, karar_bekliyor: 5, red: 5 }, once]);
    await t.sayimYaz(x.id, 6);
    assert.deepEqual([await hali(x), eksikler()], [sonra, []]);
  });
  test('kırmızı parça stoktan çıkmış', async () => {
    const x = await is('15');
    t.kanalSec('terminal');
    await t.basla(x.id);
    await uygula(x, [...IKI, { karar: 'red', kacinci: 0 }]);
    const s = (await t.o().sahip.tek<{ konum: number; parti: number }>("SELECT konum_id AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND kalite_durumu = 'red' AND miktar > 0", [x.ham]))!;
    const c = await t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: x.ham, konumId: s.konum, partiId: s.parti, kaliteDurumu: 'red', miktar: '5', cikisNedeni: 'fire', aciklama: 'ORN' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.sayimYaz(x.id, 6);
    assert.deepEqual([eksikler(), await hali(x)], [[], { islenen: 20, karar_bekliyor: 5 }]);
  });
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

  let z = 5735;
  const zar = (n: number): number => { z = (Math.imul(z, 1664525) + 1013904223) >>> 0; return Math.floor((z / 2 ** 32) * n); };
  for (let n = 0; n < 16; n += 1) {
    const elle = 5 * (1 + zar(5)), adimlar: Adim[] = [], acik: number[] = [];
    let kalan = 8, ayirma = 0;
    while (kalan > 0) {
      const m = zar(4);
      if (m === 0 && ayirma < 3) { adimlar.push({ ayir: 1 }); acik.push(ayirma); ayirma += 1; kalan -= 1; }
      else if (m === 1 && acik.length > 0) adimlar.push({ karar: (['red', 'red', 'hurda'] as const)[zar(3)]!, kacinci: acik.splice(zar(acik.length), 1)[0]! });
      else { const a = 1 + zar(Math.min(3, kalan)); adimlar.push({ say: a }); kalan -= a; }
    }
    test(`rastgele ${String(n)}, ikinci operasyonda: ${String(elle)} kg elle`, async () => {
      const x = await is(String(elle));
      t.kanalSec('terminal');
      await t.say(x.id, 9);
      await t.basla(x.id);
      await uygula(x, adimlar);
      assert.deepEqual([eksikler(), (await hali(x)).eksi ?? 0], [[], 0], JSON.stringify(adimlar));
    });
    test(`rastgele ${String(n)}, bölünmüş işin partisinde: ${String(elle)} kg elle`, async () => {
      const x = await is(String(elle)), [p, q] = await t.dagit(x.id, [5, 4]) as [number, number];
      t.kanalSec('terminal');
      await t.basla(q);
      await t.sayimYaz(q, 1);
      await t.basla(p);
      // Partide dört parça kalır: dizinin ona sığan başı.
      const l: Adim[] = [];
      let yer = 4;
      for (const a of adimlar) { const m = 'say' in a ? Math.min(a.say, yer) : 'ayir' in a ? Math.min(a.ayir, yer) : 1; if (m === 0) break; if (!('karar' in a)) yer -= m; l.push('say' in a ? { say: m } : a); }
      await uygula(x, l, p);
      await t.sayimYaz(q, 2);
      assert.deepEqual([eksikler(), (await hali(x)).eksi ?? 0], [[], 0], JSON.stringify(l));
    });
    test(`rastgele ${String(n)}: ${String(elle)} kg elle`, async () => {
      for (const az of [0, 5]) {
        const x = await is(String(elle), String(45 - az));
        t.kanalSec('terminal');
        await t.basla(x.id);
        const uyari: number[] = [];
        for (const [i] of adimlar.entries()) { await uygula(x, adimlar.slice(i, i + 1), x.id, ayrilanlar(x)); uyari.push(...eksikler()); }
        const h = await hali(x);
        if (az === 0) assert.deepEqual([uyari, h.eksi ?? 0, h.ham ?? 0], [[], 0, 0], JSON.stringify(adimlar));
        else assert.ok(uyari.length > 0 || (h.red ?? 0) + (h.karar_bekliyor ?? 0) < 5 * adimlar.filter((a) => 'ayir' in a).length - 5 * adimlar.filter((a) => 'karar' in a && a.karar === 'hurda').length, `azken: ${JSON.stringify([adimlar, h])}`);
      }
    });
  }
  const isinAyrilanlari = new Map<number, Ayrilan[]>();
  const ayrilanlar = (x: Dizi): Ayrilan[] => { const l = isinAyrilanlari.get(x.id) ?? []; isinAyrilanlari.set(x.id, l); return l; };
});
