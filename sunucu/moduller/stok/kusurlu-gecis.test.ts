// 5612: sonraki operasyon öncekinden önce sayılmış işte ara operasyonun kırmızı ya da bekleyen parçası serbest ürün olmaz. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { vtGeciciCakisma } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { KILITLENME_YINELEME_SAYISI } from '#cekirdek/kilitlenme.ts';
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
  // Kilitlenmede veritabanı ikisinden herhangi birini keser; uçlar komutu aynı sayıda yeniden dener.
  const yinele = async (is: () => Promise<unknown>, kalan = KILITLENME_YINELEME_SAYISI): Promise<unknown> =>
    is().catch((h: unknown) => { if (!vtGeciciCakisma(h) || kalan === 0) throw h; return yinele(is, kalan - 1); });
  // OP 10'un parçası tutulurken ikisi de sırayla başlar ve onu bekler.
  const yarisan = async (e: Emir, ...isler: (() => Promise<unknown>)[]): Promise<void> =>
    birlikte((db) => db.sorgu("SELECT id FROM stok_bakiye WHERE statu_id = $1 AND miktar > 0 ORDER BY id FOR UPDATE", [statu.get(10)]), ...isler.map((is) => () => yinele(is)));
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
    // Kilitlenmede kesilen sonraya kaldığından kimin önce geçtiğini başlama sırası değil, kararın cevabı söyler: sayım önce geçtiyse
    // OP 10'da kırmızıya alınacak parça kalmamıştır ve karar geri çevrilir. Başka hata yutulmaz.
    const c = await ac();
    let cevrilen = 0;
    const cevir = async (): Promise<void> => {
      cevrilen = await araCevir(c, 10, 'red', 3).catch((h: unknown) => { if (h instanceof UygulamaHatasi && h.kod === 'GECERSIZ') return 0; throw h; });
    };
    await elleYurut(c, '10+7 30+7');
    await yarisan(c, ...sirala<() => Promise<unknown>>(() => elleYurut(c, '20+7'), cevir));
    assert.deepEqual([await halde(10), await halde(20), await urunu(c)], [BOS, BOS, cevrilen === 0 ? [7, 0, 0] : [4, 0, 3]]);
    await defter();
  });
});
