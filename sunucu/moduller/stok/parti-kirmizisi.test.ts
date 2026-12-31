// 5737: payından fazla sayan parti, kardeşinin sağlamı dururken reddedilmiş parçayı almış görünür. Partiler operasyonu bitirince kırmızılık sayılmamış
// parçaya geçer. 35 parçanın 9'u OP 10'da reddedilir, 26'sı 10 ve 16 parçalık partilere (A, B) dağıtılır; B 19, A 7 sayar. Hâl [serbest, bekleyen, red, şartlı].
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, test } from 'node:test';
import { kilitlenmedeYinele } from '#cekirdek/kilitlenme.ts';
import { emirBitir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import type { BasIsi } from './bas-operasyon-ortak.test.ts';
import { dagitilanIsOrtami } from './dagitilan-is-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

const DOGRU = { op10: [0, 0, 9, 0], op20: [26, 0, 0, 0] }, BUGUNKU = { op10: [3, 0, 6, 0], op20: [23, 0, 3, 0] };
for (const [akis, lot] of [['lot akışı kapalı', {}], ['lot akışı açık', { lotlu: true }]] as const) describe(`5737 kırmızının yeri, ${akis} (gerçek PostgreSQL)`, { timeout: 380_000 }, () => {
  const t = dagitilanIsOrtami(`stok_parti_kirmizi_${'lotlu' in lot ? 'l' : 'd'}`);
  afterEach(async () => { if ('lotlu' in lot) await t.ayarla('stok.uretim-lotu-akisi', null); });
  const haller = async () => ({ op10: await t.halde(10), op20: await t.halde(20) });
  const urun = async (p: readonly Emir[]) => (await t.urunleri(p)).reduce((a, r) => a.map((v, i) => v + r[i]!), [0, 0, 0]);
  const kur = async (g: BasIsi = {}, adetler = [10, 16]): Promise<{ e: Emir; p: Emir[] }> => {
    const k = await t.kur(adetler, { ...g, ...lot });
    await t.yurut(k.e, '10ret');
    return k;
  };
  // Önce fazla sayan B sayar: o anda A'nın kendi payını sayıp saymayacağı bilinmez.
  const fazlaSayilmis = async (g: BasIsi = {}): Promise<{ e: Emir; a: Emir; b: Emir }> => {
    const { e, p } = await kur(g);
    await t.say(p[1]!, 20, 19);
    await t.say(p[0]!, 20, 7);
    return { e, a: p[0]!, b: p[1]! };
  };
  const bitir = async (op: number, ...l: Emir[]): Promise<void> => { for (const x of l) await t.bitirBekleyerek(x, op); };
  const bitisiGeriAl = async (x: Emir, op: number): Promise<void> => {
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(x.id)}/is-emirleri/${String(await t.isEmriNo(x.id, op))}/bitisi-geri-al`, { surum: await t.surumu(x.id), neden: 'ORN', gerekce: 'ORN' }));
  };
  const satiri = async (op: number, x: Emir): Promise<{ parti: number; konum: number }> => (await t.o().vt.tek<{ parti: number; konum: number }>(
    `SELECT b.parti_id::int AS parti, b.konum_id::int AS konum FROM stok_bakiye b LEFT JOIN stok_parti s ON s.id = b.parti_id
      WHERE b.malzeme_id = $1 AND b.statu_id = $2 AND b.kalite_durumu = 'serbest' AND b.miktar > 0 ORDER BY (s.uretim_emri_id = $3) DESC NULLS LAST, b.miktar DESC LIMIT 1`,
    [t.yer.hm, t.statu.get(op)!, x.id]))!;

  test('iki parti de bitirince sayılan sağlam, geride kalan kırmızıdır; bir parti bitirmemişken dokunulmaz', async () => {
    const { a, b } = await fazlaSayilmis();
    assert.deepEqual(await haller(), BUGUNKU);
    await bitir(20, b);
    assert.deepEqual(await haller(), BUGUNKU);
    await bitir(20, a);
    assert.deepEqual(await haller(), DOGRU);
    await t.say(b, 30, 19);
    await t.say(a, 30, 7);
    assert.deepEqual([await urun([a, b]), await t.halde(20)], [[26, 0, 0], [0, 0, 0, 0]]);
    await t.defter();
  });
  test('sonraki operasyon da sayılmışsa düzeltme üründedir', async () => {
    const { a, b } = await fazlaSayilmis();
    await t.say(b, 30, 19);
    await t.say(a, 30, 7);
    await bitir(20, a, b);
    assert.deepEqual([await urun([a, b]), await haller()], [[26, 0, 0], { op10: [0, 0, 9, 0], op20: [0, 0, 0, 0] }]);
  });
  test('ret, partiler bitirdikten sonra gelir', async () => {
    const { e, p } = await t.kur([10, 16], lot);
    await t.say(p[1]!, 20, 19);
    await t.say(p[0]!, 20, 7);
    await bitir(20, ...p);
    await t.yurut(e, '10ret');
    assert.deepEqual(await haller(), DOGRU);
  });
  test('elle serbest bırakılan üç parça serbest kalır', async () => {
    const { e, p } = await kur();
    assert.equal(await t.araCevir(e, 10, 'serbest', 3, 'red'), 3);
    await t.say(p[1]!, 20, 19);
    await t.say(p[0]!, 20, 7);
    await bitir(20, ...p);
    assert.deepEqual(await haller(), { op10: [3, 0, 6, 0], op20: [26, 0, 0, 0] });
  });
  test('sonraki operasyonda kırmızıdan şartlı kabul edilen şartlı kalır', async () => {
    const { e, a, b } = await fazlaSayilmis();
    assert.equal(await t.araCevir(e, 20, 'sartli', 3, 'red'), 3);
    await bitir(20, a, b);
    assert.deepEqual(await haller(), { op10: [3, 0, 6, 0], op20: [23, 0, 0, 3] });
  });
  test('sayım azaltılıp bitirilir; azaltılan önceki operasyonda sağlamdır', async () => {
    const { a, b } = await fazlaSayilmis();
    await t.adimaSay(b, 20, -2);
    await bitir(20, a, b);
    assert.deepEqual(await haller(), { op10: [2, 0, 9, 0], op20: [24, 0, 0, 0] });
  });
  test('bitiş geri alınıp yeniden bitirilir: ikinci kez çevrilmez; üç daha sayılırsa sayılan kırmızıdır', async () => {
    const { a, b } = await fazlaSayilmis();
    await bitir(20, a, b);
    await bitisiGeriAl(a, 20);
    await bitir(20, a);
    assert.deepEqual(await haller(), DOGRU);
    await bitisiGeriAl(a, 20);
    await t.adimaSay(a, 20, 3);
    await bitir(20, a);
    assert.deepEqual(await haller(), { op10: [0, 0, 6, 0], op20: [26, 0, 3, 0] });
  });
  test('açık uygunsuzluğun tuttuğu kırmızı onun kararını bekler', async () => {
    const { a, b } = await fazlaSayilmis();
    await t.uygunsuzlukAc(`ncr-parti-${'lotlu' in lot ? 'l' : 'd'}`, (await satiri(20, b)).parti, 19, b);
    const once = await haller();
    await bitir(20, b, a);
    assert.deepEqual(await haller(), once);
  });
  test('geride kalan sağlam yoldaysa ya da şartlıysa bugünkü gibi kalır', async () => {
    const x = await fazlaSayilmis(), y = await satiri(10, x.a);
    await t.olur(t.istek('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: t.yer.hm, miktar: '3', statuId: t.statu.get(10)!, partiId: y.parti, kaynak: { konumId: y.konum }, hedef: { konumId: t.yer.depo.konum }, uretimEmriId: x.a.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    await bitir(20, x.a, x.b);
    assert.deepEqual(await haller(), BUGUNKU);
    const s = await fazlaSayilmis();
    assert.equal(await t.araCevir(s.e, 10, 'sartli', 3, 'serbest'), 3);
    await bitir(20, s.a, s.b);
    assert.deepEqual(await haller(), { op10: [0, 0, 6, 3], op20: [23, 0, 3, 0] });
  });
  test('operasyonun kendi kırmızısı kırmızı kalır', async () => {
    const { e, p } = await kur();
    await t.say(p[0]!, 20, 7);
    assert.equal(await t.araCevir(e, 20, 'red', 2, 'serbest'), 2);
    await t.say(p[1]!, 20, 19);
    await bitir(20, ...p);
    assert.deepEqual(await haller(), { op10: [0, 0, 9, 0], op20: [24, 0, 2, 0] });
  });
  test('fazla sayılanın biri hurdaysa hurda çıkmıştır, geride kalan sağlam kırmızı olur', async () => {
    const { p } = await kur();
    await t.say(p[1]!, 20, 18);
    await t.yurut(p[1]!, '20h1');
    await t.say(p[0]!, 20, 7);
    await bitir(20, ...p);
    assert.deepEqual(await haller(), { op10: [0, 0, 9, 0], op20: [25, 0, 0, 0] });
  });
  test('kırmızısı iş emri verilerek elle fire yazılan işte geride kalan sağlam serbest kalır', async () => {
    const { e, p } = await kur(), y = (await t.o().vt.tek<{ parti: number; konum: number }>(
      "SELECT parti_id::int AS parti, konum_id::int AS konum FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND kalite_durumu = 'red' AND miktar > 0", [t.yer.hm, t.statu.get(10)!]))!;
    await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { malzemeId: t.yer.hm, konumId: y.konum, partiId: y.parti, statuId: t.statu.get(10)!, kaliteDurumu: 'red', miktar: '9', cikisNedeni: 'fire', uretimEmriId: e.id, aciklama: 'ORN' }));
    await t.say(p[1]!, 20, 16);
    await t.say(p[0]!, 20, 7);
    await bitir(20, ...p);
    assert.deepEqual(await haller(), { op10: [3, 0, 0, 0], op20: [23, 0, 0, 0] });
  });
  test('bilinen sınır: işin bütün sağlamından fazlası sayılıp azaltılırsa azaltma sağlamı geri verir, sayılan bir kırmızı yerinde kalır', async () => {
    const { p } = await kur({}, [7, 19]);
    await t.say(p[0]!, 20, 4);
    await t.say(p[1]!, 20, 23);
    await t.adimaSay(p[1]!, 20, -2);
    await bitir(20, ...p);
    assert.deepEqual(await haller(), { op10: [2, 0, 8, 0], op20: [24, 0, 1, 0] });
  });
  test('bilinen sınır: ham maddenin bir kısmı elle verilmişse kırmızı ondan karşılanmış görünür, geride kalan üç sağlam serbest kalır; ürün doğrudur', async () => {
    const e = await t.ac({ baslat: 10, ...lot });
    await t.elleVer(e, 5);
    await t.yurut(e, '10+26 10?9');
    await bitir(10, e);
    const p = await t.dagit(e, [10, 16]);
    await t.yurut(e, '10ret');
    await t.say(p[1]!, 20, 19);
    await t.say(p[0]!, 20, 7);
    await bitir(20, ...p);
    const son = await haller();
    await t.say(p[1]!, 30, 19);
    await t.say(p[0]!, 30, 7);
    assert.deepEqual([son, await urun(p)], [{ op10: [3, 0, 4, 0], op20: [23, 0, 0, 0] }, [26, 0, 0]]);
  });
  test('partiler iki operasyonu karışık sırayla sayar: sağlama dönen parça sayanın lotundadır, sonraki operasyonda sayılır', async () => {
    const { p: [a, b] } = await kur({}, [6, 20]);
    for (const [x, op, n] of [[a, 20, 4], [b, 20, 8], [b, 20, 4]] as const) await t.say(x!, op, n);
    await bitir(20, a!);
    for (const [x, op, n] of [[b, 20, 2], [a, 30, 4], [b, 30, 5]] as const) await t.say(x!, op, n);
    await bitir(30, a!);
    for (const [x, op, n] of [[b, 30, 6], [b, 20, 6], [b, 20, 1], [b, 20, 1]] as const) await t.say(x!, op, n);
    await bitir(20, b!);
    for (const n of [10, 1]) await t.say(b!, 30, n);
    await bitir(30, b!);
    assert.deepEqual([await t.urunleri([a!, b!]), await haller()], [[[4, 0, 0], [22, 0, 0]], { op10: [0, 0, 9, 0], op20: [0, 0, 0, 0] }]);
  });
  test('üç parti', async () => {
    const { p } = await kur({}, [8, 8, 10]);
    for (const [i, n] of [[2, 13], [0, 6], [1, 7]] as const) await t.say(p[i]!, 20, n);
    await bitir(20, ...p);
    assert.deepEqual(await haller(), DOGRU);
  });
  test('iki parti aynı anda bitirir', async () => {
    for (let i = 0; i < 4; i += 1) {
      const { a, b } = await fazlaSayilmis(), kisi = await t.kisi('operator');
      await Promise.all([a, b].map(async (x) => {
        const isEmri = await t.isEmriNo(x.id, 20);
        return kilitlenmedeYinele(t.o().vt, (db) => operatorTerminaliyle(db, () => emirBitir(db, kisi, x.id, undefined, undefined, isEmri)));
      }));
      assert.deepEqual(await haller(), DOGRU, `tur ${String(i)}`);
    }
  });
});
