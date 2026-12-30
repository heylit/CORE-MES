// 5612: sonraki operasyon öncekinden önce sayılmış işte ara operasyonun kırmızı ya da bekleyen parçası serbest ürün olmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { urunHesabiOrtami } from './urun-hesabi-ortak.test.ts';

const BOS = [0, 0, 0, 0];
describe('5612 ara operasyonda eksi ve kırmızı (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = urunHesabiOrtami('kusurlu_gecis');
  const { ac, araCevir, birlikte, defter, elleYurut, halde, hareketleri, istek, kapat, kararVer, o, olur, sorulan, statu, urunu, urunuCevir, urunYeri, ustEmir, uygunsuzlukAc, yer } = t;
  const urunCik = async (e: Emir, n: number): Promise<unknown> =>
    olur(istek('yonetici', 'POST', '/stok/cikis', { ...await urunYeri(e), miktar: String(n), cikisNedeni: 'numune', aciklama: 'ORN' }));
  type Kurulum = NonNullable<Parameters<typeof ac>[0]>;
  const say = async (olaylar: string, g: Kurulum = {}) => {
    const e = await ac(g), { red, uyarilar } = await elleYurut(e, olaylar), haller: number[][] = [];
    for (const op of g.adimlar === 4 ? [10, 20, 30] : [10, 20]) haller.push(await halde(op));
    return { e, haller, red, urun: await urunu(e), uyarilar };
  };
  for (const [akis, g] of [['eski akış', {}], ['lot akışı', { lotlu: true }]] as const) {
    test(`K1-K4: ara operasyonda kırmızıya alınan, sayım sırası ne olursa olsun üründe kırmızıdır (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['10+7 E10r3 20+7 30+7', [4, 0, 3]],
        ['10+7 E10r3 30+7 20+7', [4, 0, 3]],
        ['10+7 E10r3 30+4 20+4 20+3 30+3', [4, 0, 3]],
        ['10+4 20+1 30+2 E10r3 10+3 20+6 30+5', [4, 0, 3]],
        ['10+7 20+5 30+6 10+3 20+5 E20r3 30+4', [7, 0, 3]],
        // Kapanıştan sonra fazla sağlam sayılır.
        ['10+7 E10r3 30+7 20+7 10+3 20+3 30+3', [7, 0, 3]],
        // Eksik kısmı sonra gelen ara operasyon: o an bilinmez, güvenli yön kırmızı üründür.
        ['10+10 20+7 E20r3 30+7 20+3 30+3', [7, 0, 3]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`5668: sayılmadan ilerletilen sağlam parça, yanındaki ret yüzünden kırmızı olmaz; sonradan gelen ret ona işlenir (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['10+4 E10r3 20+7 10+3 30+7', [4, 0, 3]],
        ['10+3 E10r1 20+6 10+4 30+6 20+1 30+1', [6, 0, 1]],
        ['10+2 E10r2 20+10 30+10 10+8', [8, 0, 2]],
        ['10+4 E10r3 20+7 30+7 10?3 10ret', [1, 0, 6]],
        ['10+4 E10r3 20+7 30+7 10?3', [1, 3, 3]],
        ['10+4 E10b3 20+7 10+3 30+7', [4, 3, 0]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`K7, K8: kararın reddettiği ikinci kez yazılmaz, elle kırmızı ona eklenir (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['30+7 10+4 10?3 10ret 20+7', [4, 0, 3]],
        ['10+7 20+3 10?2 30+9 10ret E10r2 20+6', [5, 0, 4]],
        ['10+6 E10r5 30+7 20+1 10+1 20+5 20?1 20ret', [2, 0, 5]],
        // Üründe bekleyip onaylanan, sonra geçen kırmızının yerine sayılmaz.
        ['10?3 10+1 30+5 30+2 E10r1 30+1 10onay 10+4 20+8', [7, 0, 1]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`bekleyen parça da serbest ürün olmaz; kırmızıyla birlikteyse kararı ikisini de doğru çözer (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['10+7 E10b3 30+7 20+7', [4, 3, 0]],
        ['30+7 10+4 10?3 20+7', [4, 3, 0]],
        ['30+7 10+4 10?3 20+7 10onay', [7, 0, 0]],
        ['30+7 10+4 10?3 20+7 10ret', [4, 0, 3]],
        ['10+4 10?3 E10r3 30+7 20+7', [1, 3, 3]],
        ['10+4 10?3 E10r3 30+7 20+7 10onay', [4, 0, 3]],
        ['10+4 10?3 E10r3 30+7 20+7 10ret', [1, 0, 6]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`hurdalı ve azaltılmış sayımda da çift kalmaz (${akis})`, async () => {
      for (const [olaylar, ara, urun] of [
        ['10?3 10ret 20+2 30+7 30-3 30-2 30h1 30+7 10+6 20+7', BOS, [6, 0, 3]],
        // Son operasyon öncekinden bir fazla sayılmıştır: eksik gelene kadar dokunulmaz.
        ['10?4 20+2 10+7 10ret 30h1 30+4 20+6 30+2 20+3 30+5', [-3, 0, 2, 0], [8, 0, 3]],
        ['10?4 20+2 10+7 10ret 30h1 30+4 20+6 30+2 20+3 30+5 10+1 20+1', BOS, [8, 0, 3]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, ara], urun], olaylar);
      }
      await defter();
    });
    test(`K12: dört operasyonlu işte kırmızı ürüne kadar varır (${akis})`, async () => {
      for (const olaylar of ['10+7 E10r3 40+7 30+7 20+7', '10+7 E10r3 40+7 20+7 30+7', '10+7 E10r3 30+7 40+7 20+7', '10+7 20+7 E20r3 40+7 30+7', '10+5 30+4 40+1 30+3 40+4 E10r3 10+2 20+7 40+2']) {
        const s = await say(olaylar, { ...g, adimlar: 4 });
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS, BOS], [4, 0, 3]], olaylar);
      }
      await defter();
    });
    test(`K20: iki operasyonda karar varken aradaki hâlde olmayan parça görünmez (${akis})`, async () => {
      for (const [olaylar, urun] of [
        ['20?1 20ret 30+1 10?1 10ret', [0, 0, 1]], ['20?1 20ret 30+1 10?1 10onay', [0, 0, 1]], ['20?1 20ret 30+2 10?2 10ret 20+1', [0, 0, 2]], ['20?1 20ret 30+2 10?2 10onay 20+1', [1, 0, 1]],
        ['20?1 30+2 20ret 10?2 10ret 20+1', [0, 0, 2]], ['20?1 30+2 20ret 10?2 10onay 20+1', [1, 0, 1]],
      ] as const) {
        const s = await say(olaylar, g);
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS], urun], olaylar);
      }
      await defter();
    });
    test(`K17: üründe yazılı kırmızı ikinci kez yazılmaz, parçası birkaç operasyon ilerlemiş geçiş çift bırakmaz (${akis})`, async () => {
      for (const [olaylar, op30, urun] of [
        ['10?3 40+3 10+2 10ret 30+2 20+5 40+2 30+3', BOS, [2, 0, 3]], ['10?3 40+2 10+2 10ret 40+2 30+2 20+5 40+1 30+3', BOS, [2, 0, 3]],
        ['10?2 30+2 40+2 20+2 10ret', BOS, [0, 0, 2]], ['10?2 30+2 40+2 20+2 10onay', BOS, [2, 0, 0]], ['10?2 30+2 40+2 20+2 10onay 40-2', [2, 0, 0, 0], [0, 0, 0]],
        ['10?2 30+2 40+2 20+2 10ret 10+3 20+3 30+3 40+3', BOS, [3, 0, 2]], ['30+2 10?1 10ret 10+1 40+2 20+2', BOS, [1, 0, 1]], ['30+2 10?1 10onay 10+1 40+2 20+2', BOS, [2, 0, 0]],
        ['10?1 30+2 10onay 10+1 40+2 20+2', BOS, [2, 0, 0]], ['10?3 40+1 30+5 10ret 30+1 40+4 20+6 40+1 10+3', BOS, [3, 0, 3]],
        ['10+4 10?3 20+3 40+2 E20r2 30+2 10ret 40+5 20+4 30+5', BOS, [2, 0, 5]], ['10+4 10?3 20+3 40+2 E20r2 30+2 30+2 20+3 10ret 20+1 40+5 30+3', BOS, [2, 0, 5]],
        ['10?3 30+3 10ret 20+3', [0, 0, 3, 0], [0, 0, 0]], ['10?2 40+4 40+4 30+5 10ret 10?3 40+2 10onay 10+5 30+5 20+10', BOS, [8, 0, 2]],
      ] as const) {
        const s = await say(olaylar, { ...g, adimlar: 4 });
        assert.deepEqual([s.haller, s.urun], [[BOS, BOS, op30], urun], olaylar);
      }
      for (const [olaylar, urun] of [
        ['10?8 30+2 10onay 30-2 10?2 10-5 10ret 20+2 30+11 10+2 10+2 20+8 10?1 20+1 10onay 10?1 10ret', [8, 0, 3]],
        ['10+2 E10r2 10+4 30+5 20?3 30+1 30+1 20ret 10+1 20+4', [2, 0, 5]],
        ['10?2 10+1 30+2 30+3 E10r3 20+4 10+2 30+1 20+2 10+1 10onay', [5, 0, 1]],
      ] as const) assert.deepEqual((await say(olaylar, g)).urun, urun, olaylar);
      await defter();
    });
  }
  test('K21: üründe elle kırmızıya alınanın partisi sonra onaylanırsa öndeki kırmızı yine de ürüne geçer', async () => {
    const e = await ac({ adimlar: 4 });
    await elleYurut(e, '10?2 20+2 30+2 40+2');
    await urunuCevir(e, 'red', 'karar_bekliyor', 2);
    await elleYurut(e, '10onay 10+5 20+3 40+5 E20r1 30+3 20+2 30+2');
    assert.deepEqual(await urunu(e), [4, 0, 3]);
    await defter();
  });
  test('K6: ara operasyon eksik sayılmışken dokunulmaz; tamamlandıkça yalnız kesin olan kadar kapanır', async () => {
    const e = await ac(), iz: number[][][] = [];
    await elleYurut(e, '30+7 10+7 E10r3');
    for (const olay of ['20+4', '20+1', '20+1', '20+1']) {
      await elleYurut(e, olay);
      iz.push([await halde(20), await urunu(e)]);
    }
    assert.deepEqual(iz.at(-1), [BOS, [4, 0, 3]]);
    for (const [ara, urun] of iz.slice(0, -1)) assert.deepEqual([ara![0]! + ara![2]! < 0, urun], [true, [7, 0, 0]]);
  });
  test('K5: düzgün sıralı işin hareketleri değişmez, kırmızı kendi hareketiyle ilerler', async () => {
    const { e } = await say('10+7 E10r3 20+7 30+7');
    assert.deepEqual((await hareketleri(e)).filter((h) => h.includes('sonradan sayıldı') || h.startsWith('geri_alma')), []);
  });
  test('kapanış bir kez yazılır: sonraki sayım ve karar yeni hareket açmaz', async () => {
    const { e } = await say('10+7 E10r3 30+7 20+7'), yazilan = async (): Promise<number> => (await hareketleri(e)).filter((h) => h.includes('sonradan sayıldı')).length;
    const once = await yazilan();
    await elleYurut(e, '10?2 10onay 20+2 30+2');
    assert.deepEqual([once > 0, await yazilan(), await urunu(e)], [true, once, [6, 0, 3]]);
  });
  test('sayana söylenir', async () => {
    assert.match((await say('10+7 E10r3 30+7 20+7')).uyarilar.at(-1)!, /3 adet serbest üründen kırmızıya alındı\./);
    assert.match((await say('10+7 E10b3 30+7 20+7')).uyarilar.at(-1)!, /3 adet önceki adımın kararını bekliyor\./);
  });
  // Son operasyonun kendi beklemesi onaylanmışsa kusurlu geçenin yerine sayılmaz.
  for (const son of ['30+7', '30?7 30onay']) test(`K9: ürün stoktan çıkmışsa duran kadarı alınır, bulunamayan söylenir (${son})`, async () => {
    const e = await ac();
    await elleYurut(e, `10+7 E10r3 ${son}`);
    await urunCik(e, 5);
    const { uyarilar } = await elleYurut(e, '20+7');
    assert.deepEqual([await halde(20), await urunu(e)], [BOS, [0, 0, 2]]);
    assert.match(uyarilar.at(-1)!, /2 adet serbest üründen kırmızıya alındı\. 1 adet stokta bulunamadı/);
    await defter();
  });
  test('yoldaki ürün alınmaz, teslimi söylenir', async () => {
    const e = await ac();
    await elleYurut(e, '10+7 E10r3 30+7');
    const y = await urunYeri(e);
    const { teslim } = await olur(istek<{ teslim: { no: string } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: y.malzemeId, miktar: '5', statuId: null, partiId: y.partiId, kaynak: { konumId: y.konumId }, hedef: { konumId: yer.depo.konum }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    const { uyarilar } = await elleYurut(e, '20+7');
    assert.deepEqual([await halde(20), await urunu(e)], [BOS, [5, 0, 2]]);
    assert.ok(uyarilar.at(-1)!.includes(`2 adet serbest üründen kırmızıya alındı. 1 adet yolda (${teslim.no}); reddedildi, teslimi durdurun.`), uyarilar.at(-1));
    await defter();
  });
  test('K10: kapanıştan sonra azaltma ve hurda düzgün sıradaki gibidir, kırmızı serbest dönmez', async () => {
    for (const son of ['30-2', '30-7', '30h2 30-2']) {
      const [sirasiz, duz] = [await say(`10+7 E10r3 30+7 20+7 ${son}`), await say(`10+7 E10r3 20+7 30+7 ${son}`)];
      assert.deepEqual([sirasiz.haller, sirasiz.urun], [duz.haller, duz.urun], son);
    }
  });
  test('K11: sonradan kabul edilen ürün yeniden kırmızı olmaz', async () => {
    const { e } = await say('10+7 E10r3 30+7 20+7');
    await urunuCevir(e, 'serbest', 'red', 3);
    await elleYurut(e, '10+3 20+3 30+3');
    assert.deepEqual([await halde(20), await urunu(e)], [BOS, [10, 0, 0]]);
    await elleYurut(e, '10+5 E10r1 30+5 20+5');
    assert.deepEqual([await halde(20), await urunu(e)], [BOS, [14, 0, 1]]);
  });
  test('K13: ortak lottaki başka işin parçasına dokunulmaz', async () => {
    const a = await ac(), b = await ac({ ortak: a });
    // Ötekinin eksiye yazılmış geçişi daha yenidir.
    await elleYurut(a, '10+5 E10r3 30+5');
    await elleYurut(b, '30+4');
    await elleYurut(a, '20+5');
    await elleYurut(b, '20+4 10+4');
    assert.deepEqual([await halde(20), await urunu(a), await urunu(b)], [BOS, [2, 0, 3], [4, 0, 0]]);
    assert.equal((await o().vt.sorgu("SELECT 1 FROM stok_hareketi WHERE uretim_emri_id = $1 AND 'red' IN (kaynak_kalite_durumu, hedef_kalite_durumu)", [b.id])).length, 0);
    assert.equal((await o().vt.sorgu('SELECT 1 FROM stok_hareketi g JOIN stok_hareketi h ON h.id = g.geri_alinan_id WHERE h.uretim_emri_id = $1', [b.id])).length, 0);
    await defter();
  });
  test('K15: parça başına 0,333 kg işte miktar parça sayısı kadardır', async () => {
    const s = await say('10+7 E10r1 30+7 20+7', { birim: '0.333' });
    // Elle kırmızıya alınan 1 kg, 3 parçadır.
    assert.deepEqual([s.haller[1], s.urun], [BOS, [4, 0, 3]]);
  });
  test('önceki istasyondan teslim alınmadan sayılan işte de kapanır', async () => {
    const s = await say('10+7 E10r3 30+7 20+7', { ayri: true });
    assert.deepEqual([s.haller, s.urun], [[BOS, BOS], [4, 0, 3]]);
  });
  test('uygunsuzluğun kırmızısı da ürüne varır, kapanışı düzgün sıradaki gibidir', async () => {
    let no = 5612;
    for (const mrb of ['Hurda', 'Olduğu gibi kullan', 'Tamir (müşteri onaylı)']) {
      const sonuclar: unknown[] = [];
      for (const kalan of ['30+7 20+7', '20+7 30+7']) {
        const e = await ac(), n = `ORN-NCR-${String(no += 1)}`;
        await elleYurut(e, '10+7');
        await uygunsuzlukAc(n, e.parti, 40);
        await elleYurut(e, kalan);
        assert.deepEqual([await halde(20), await urunu(e)], [BOS, [0, 0, 7]], mrb);
        const soru = (await sorulan(n)).map((p) => p.redMiktar);
        await kapat(n, mrb, (await sorulan(n)).map((p) => ({ partiId: p.partiId, miktar: p.redMiktar })));
        sonuclar.push([soru, await halde(20), await urunu(e)]);
      }
      assert.deepEqual(sonuclar[0], sonuclar[1], mrb);
    }
  });
  test('üst işe ayrılmış ürün de kırmızıya alınır', async () => {
    const e = await ac();
    await ustEmir(e, 7);
    await elleYurut(e, '10+7 E10r3 30+7 20+7');
    assert.deepEqual([await halde(20), await urunu(e)], [BOS, [4, 0, 3]]);
  });
  // Kilitlenmede veritabanı birini keser; uçlar komutu yeniden dener.
  const yinele = (is: () => Promise<unknown>) => (): Promise<unknown> => is().catch((h: { code?: string }) => { if (h.code !== '40P01') throw h; return is(); });
  // OP 10'un parçası tutulurken ikisi de sırayla başlar ve onu bekler.
  const yarisan = async (e: Emir, ...isler: (() => Promise<unknown>)[]): Promise<void> =>
    birlikte((db) => db.sorgu("SELECT id FROM stok_bakiye WHERE statu_id = $1 AND miktar > 0 ORDER BY id FOR UPDATE", [statu.get(10)]), ...isler);
  for (const once of ['sayım', 'öteki'] as const) test(`K14: sayımla aynı anda gelen karar, sayım ya da elle kırmızı; önce ${once}`, async () => {
    const sirala = <T>(a: T, b: T): [T, T] => once === 'sayım' ? [a, b] : [b, a];
    const a = await ac();
    await elleYurut(a, '30+7 10+4 10?3');
    await yarisan(a, ...sirala<() => Promise<unknown>>(() => elleYurut(a, '20+7'), () => kararVer(a, 10, 'ret')));
    assert.deepEqual([await halde(20), await urunu(a)], [BOS, [4, 0, 3]]);
    const b = await ac();
    await elleYurut(b, '10+7 E10r3 30+7');
    await yarisan(b, ...sirala<() => Promise<unknown>>(() => elleYurut(b, '20+4'), () => elleYurut(b, '20+3')));
    assert.deepEqual([await halde(20), await urunu(b)], [BOS, [4, 0, 3]]);
    // Sayım önce gelirse OP 10'da kırmızıya alınacak parça kalmamıştır.
    const c = await ac();
    await elleYurut(c, '10+7 30+7');
    await yarisan(c, ...sirala<() => Promise<unknown>>(yinele(() => elleYurut(c, '20+7')), () => araCevir(c, 10, 'red', 3).catch(() => 0)));
    assert.deepEqual([await halde(10), await halde(20), await urunu(c)], [BOS, BOS, once === 'sayım' ? [7, 0, 0] : [4, 0, 3]]);
    await defter();
  });
});
