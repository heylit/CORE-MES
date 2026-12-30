import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { donenParcaOrtami, type Kol, type Model } from './donen-parca-ortak.test.ts';
import type { Emir } from './sartli-fason-ortak.test.ts';

// 5578: girdisiz rotada iki kez fasona giden iş. OP 10 istasyon, OP 20 fason, OP 30 ara, OP 40 fason, OP 50 son; ara ile son aynı istasyondadır.
// Sayılan parça kabulden ya da raftan istasyona gelir; ilk turda gelmiş olan ikinci kez sayılmaz. Veriler uydurmadır (ORN-).
type Hareket = ['ist' | 'say' | 'hurda' | 'raf', number];
type Yer = Record<string, number>;
const ist = (n: number): Yer => ({ istasyon: n });

function kur(akis: boolean, bolum: 'yer' | 'dizi') {
  const t = donenParcaOrtami(`stok_donen_iki_fason_${bolum}_${akis ? 'acik' : 'kapali'}`);
  const adimi = (e: Emir, op: number): Promise<number> => t.ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, op]);
  let rafSirasi = 0;
  const raf = (): Promise<number> => t.ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), $1, 'ORN raf', 'depo_zemini' FROM stok_depo RETURNING id", [`ORN-5578-${String(rafSirasi += 1)}`]);
  const is = async (model: Model, ek: { ucuncu?: true; araYeri?: 'baska' } = {}): Promise<Emir> => {
    await t.o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('stok.uretim-lotu-akisi', $1, (SELECT min(id) FROM kisi)) ON CONFLICT (anahtar) DO UPDATE SET deger = excluded.deger", [String(akis)]);
    const e = await t.uretilen({ rota: 'girdisiz', model, firma: await t.firma(), araAdim: true, ikinciFirma: await t.firma(), ...(ek.ucuncu ? { ucuncuFirma: await t.firma() } : {}) }, 10, 0);
    if (ek.araYeri) await t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = 30', [e.id, e.ist.makine, (await t.sonIstasyon(e, 10)).istasyon]);
    await t.donmus(e, 10, model);
    return e;
  };
  const adimlar = async (e: Kol | Emir, op: number, dizi: readonly Hareket[], rafId = 0): Promise<Yer[]> => {
    const yerler: Yer[] = [];
    let basladi = false;
    for (const [n, m] of dizi) {
      if (n === 'ist') await t.istasyona(e, m, op);
      else if (n === 'raf') await t.rafa(e, rafId, m);
      else {
        if (!basladi) { await t.baslat(e); basladi = true; }
        await (n === 'say' ? t.say(e, m) : t.hurda(e, m));
      }
      yerler.push(await t.stokta(e));
    }
    if (basladi) await t.kapat(e);
    return yerler;
  };
  const gitDon = async (e: Emir, op: number, adet: number, model: Model): Promise<void> => { const f = await adimi(e, op); await t.git(e, f, adet, model); await t.bitir(e, f, model); };
  // Ara operasyonda parçanın tamamı istasyondadır, sonra hepsi ikinci fasona gidip döner.
  const ikinciden = async (model: Model, ara: readonly Hareket[] = [['ist', 10], ['say', 10]], adet = 10): Promise<Emir> => {
    const e = await is(model);
    await adimlar(e, 30, ara);
    await gitDon(e, 40, adet, model);
    assert.deepEqual(await t.stokta(e), { kabul: adet });
    return e;
  };
  return { t, adimi, raf, is, adimlar, gitDon, ikinciden };
}

for (const akis of [false, true]) describe(`stok: iki kez fasona giden işin parçası, parçanın yeri, lot akışı ${akis ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const { t, adimi, raf, is, adimlar, gitDon, ikinciden } = kur(akis, 'yer');

  // K1: dizinin her adımından sonra parçanın yeri.
  for (const [ad, dizi, yerler] of [
    ['bir kısmı istasyona alınır, iki sayım', [['ist', 4], ['say', 7], ['say', 3]], [{ istasyon: 4, kabul: 6 }, { istasyon: 7, kabul: 3 }, ist(10)]],
    ['hurda ortada', [['ist', 6], ['say', 3], ['hurda', 1], ['say', 6]], [{ istasyon: 6, kabul: 4 }, { istasyon: 6, kabul: 4 }, { istasyon: 5, kabul: 4 }, ist(9)]],
    ['sayım azaltılıp yeniden sayılır', [['ist', 4], ['say', 7], ['say', -2], ['say', 5]], [{ istasyon: 4, kabul: 6 }, { istasyon: 7, kabul: 3 }, { istasyon: 5, kabul: 5 }, ist(10)]],
    ['hurda başta', [['ist', 5], ['hurda', 2], ['say', 8]], [{ istasyon: 5, kabul: 5 }, { istasyon: 3, kabul: 5 }, ist(8)]],
    ['hurda sonda', [['ist', 4], ['say', 8], ['hurda', 2]], [{ istasyon: 4, kabul: 6 }, { istasyon: 8, kabul: 2 }, ist(8)]],
    ['hiç taşınmadan sayılır', [['say', 4], ['say', 6]], [{ istasyon: 4, kabul: 6 }, ist(10)]],
  ] as [string, Hareket[], Yer[]][]) for (const model of akis ? ['rota'] as const : ['rota', 'karantina'] as const) test(`K1 ${model}: ${ad}`, async () => {
    const e = await ikinciden(model);
    assert.deepEqual(await adimlar(e, 50, dizi), yerler);
  });

  test('K2: ara operasyona birkaç taşımayla gelen parça', async () => {
    const e = await ikinciden('rota', [['ist', 3], ['ist', 5], ['say', 6], ['ist', 2], ['say', 4]]);
    assert.deepEqual((await adimlar(e, 50, [['ist', 4], ['say', 7], ['say', 3]])).at(-1), ist(10));
  });

  test('K3: ikinci fasona iki partide gidiş; dönenler yerinden oynatılmadan kalan gönderilir', async () => {
    for (const ardArda of [true, false]) {
      const e = await is('rota');
      await adimlar(e, 30, [['ist', 10], ['say', 10]]);
      const f = await adimi(e, 40);
      if (ardArda) { await t.gonder(e.id, f, 6); await t.gonder(e.id, f, 4); await t.don(e, f, 6); await t.don(e, f, 4); }
      else { await t.git(e, f, 6); await t.git(e, f, 4); }
      await t.bitir(e, f);
      assert.deepEqual(await adimlar(e, 50, [['ist', 4], ['say', 3], ['say', 7]]), [{ istasyon: 4, kabul: 6 }, { istasyon: 4, kabul: 6 }, ist(10)]);
    }
  });

  test('K4: ilk turda istasyondan rafa kalkıp raftan ikinci fasona giden parça; dönüşte rafa konan bitmiş sayılmaz', async () => {
    const e = await is('rota'), r = await raf();
    await adimlar(e, 30, [['ist', 10], ['say', 10]]);
    await (await t.yolla(e, (await t.sonIstasyon(e, 30)).konum, { konumId: r }, 10))();
    assert.deepEqual(await t.stokta(e), { depo_zemini: 10 });
    await gitDon(e, 40, 10, 'rota');
    assert.deepEqual((await adimlar(e, 50, [['raf', 6], ['ist', 2], ['say', 7], ['say', 3]], r)).at(-1), ist(10));
  });

  test('K4: dönenin hepsi raftayken parçalı sayım ve hurda', async () => {
    const e = await ikinciden('rota', [['ist', 10], ['say', 9], ['hurda', 1]], 9);
    assert.deepEqual((await adimlar(e, 50, [['raf', 9], ['say', 5], ['say', 2], ['hurda', 1], ['say', 1]], await raf())).at(-1), ist(8));
  });

  test('K4: istasyondan rafa kalkan parça bitmiştir; hurda istasyonda kalandan düşer', async () => {
    const r = await raf();
    const e = await ikinciden('rota');
    await t.istasyona(e, 10, 50);
    await t.baslat(e);
    await t.say(e, 6);
    await (await t.yolla(e, (await t.sonIstasyon(e, 50)).konum, { konumId: r }, 6))();
    await t.hurda(e, 1);
    assert.deepEqual(await t.stokta(e), { istasyon: 3, depo_zemini: 6 });
    await t.kapat(e);
    const ilkTur = await is('rota');
    await adimlar(ilkTur, 30, [['ist', 10], ['say', 10]]);
    await (await t.yolla(ilkTur, (await t.sonIstasyon(ilkTur, 30)).konum, { konumId: r }, 10))();
    await gitDon(ilkTur, 40, 10, 'rota');
    assert.deepEqual((await adimlar(ilkTur, 50, [['ist', 4], ['say', 4], ['hurda', 1]])).at(-1), { istasyon: 4, kabul: 5 }, 'ilk turda rafa kalkan bu turda çıkmış sayılmaz');
  });

  test('K5: ara operasyonda hurda; ikinci turda bir eksik sayılır', async () => {
    const e = await ikinciden('rota', [['ist', 10], ['say', 6], ['hurda', 1], ['say', 3]], 9);
    assert.deepEqual((await adimlar(e, 50, [['ist', 4], ['say', 7], ['say', 2]])).at(-1), ist(9));
  });

  test('K6: ikinci gidişin bir kısmı geri alınır, sonra yeniden gider', async () => {
    const e = await is('rota');
    await adimlar(e, 30, [['ist', 10], ['say', 10]]);
    const f = await adimi(e, 40), h = await t.gonder(e.id, f, 10);
    await t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(f)}/fason-gidis/${String(h)}/duzelt`, { dogruAdet: 6, gerekce: 'ORN deneme' }));
    await t.don(e, f, 6);
    await gitDon(e, 40, 4, 'rota');
    assert.deepEqual(await adimlar(e, 50, [['ist', 4], ['say', 7], ['say', 3]]), [{ istasyon: 4, kabul: 6 }, { istasyon: 7, kabul: 3 }, ist(10)]);
  });

  test('K6: istasyona taşıma geri alınınca gelmiş sayılmaz', async () => {
    const e = await ikinciden('rota');
    await t.istasyona(e, 4, 50);
    const h = await t.ekle("SELECT max(id)::int AS id FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'transfer'", [e.id]);
    await t.olur(t.istek('yonetici', 'POST', '/stok/hareketler/geri-al', { hareketIdler: [h], aciklama: 'ORN deneme' }));
    assert.deepEqual(await t.stokta(e), { kabul: 10 });
    assert.deepEqual(await adimlar(e, 50, [['ist', 4], ['say', 7], ['say', 3]]), [{ istasyon: 4, kabul: 6 }, { istasyon: 7, kabul: 3 }, ist(10)]);
  });

  test('K8: ara operasyon başka istasyonda', async () => {
    const e = await is('rota', { araYeri: 'baska' });
    await adimlar(e, 30, [['ist', 10], ['say', 10]]);
    await gitDon(e, 40, 10, 'rota');
    assert.deepEqual(await adimlar(e, 50, [['ist', 4], ['say', 7], ['say', 3]]), [{ istasyon: 4, kabul: 6 }, { istasyon: 7, kabul: 3 }, ist(10)]);
  });
});

for (const akis of [false, true]) describe(`stok: iki kez fasona giden işin parçası, bölünen iş ve diziler, lot akışı ${akis ? 'açık' : 'kapalı'} (gerçek PostgreSQL)`, { timeout: 240_000 }, () => {
  const { t, adimi, raf, is, adimlar, gitDon, ikinciden } = kur(akis, 'dizi');

  test('K9: ikinci fasondan önce bölünen iş; kollar ayrı gider, döner, sayılır', async () => {
    const e = await is('rota');
    await adimlar(e, 30, [['ist', 10], ['say', 10]]);
    const kollar = await t.bolunmus(e, [6, 4]);
    for (const k of kollar) await gitDon(k, 40, k.adet, 'rota');
    assert.deepEqual(await t.stokta(e), { kabul: 10 });
    for (const [i, k] of kollar.entries()) {
      await t.sayKapat(k, k.adet);
      assert.deepEqual(await t.stokta(e), i === 0 ? { istasyon: 6, kabul: 4 } : ist(10));
    }
  });

  test('K10: ara operasyondan sonra art arda iki fason', async () => {
    const e = await is('rota', { ucuncu: true });
    await adimlar(e, 30, [['ist', 10], ['say', 10]]);
    await gitDon(e, 40, 10, 'rota');
    await gitDon(e, 50, 10, 'rota');
    assert.deepEqual(await adimlar(e, 60, [['ist', 4], ['say', 7], ['say', 3]]), [{ istasyon: 4, kabul: 6 }, { istasyon: 7, kabul: 3 }, ist(10)]);
  });

  for (const [k, sonra, son] of [['kabul', { istasyon: 6, kabul: 4 }, ist(10)], ['hurda', { istasyon: 3, kabul: 5 }, ist(8)], ['rework', { istasyon: 4, kabul: 6 }, null]] as const) test(`K13: son operasyonda ayrılan hatalı parça, ${k}`, async () => {
    const dizi = async (e: Emir, op: number): Promise<Yer> => {
      await t.istasyona(e, 4, op);
      await t.baslat(e);
      await t.say(e, 3);
      const h = await t.hatali(e.id, 2);
      await t.karar(h, k);
      assert.deepEqual(await t.stokta(e), sonra);
      if (k === 'rework') await t.kolAdimi(h.kol, e, 2);
      await t.say(e, 5);
      await t.kapat(e);
      return t.stokta(e);
    };
    // Yeniden işlenen parçanın yeri tek fasonlu işteki gibidir; ikinci fason onu değiştirmez.
    assert.deepEqual(await dizi(await ikinciden('rota'), 50), son ?? await dizi(await t.hazir(), 30));
  });

  // 5564 ile birlikte: ikinci turda ayrılan partinin bitirdiği depoya (oradan başka depoya) gidince geri alınmaz; ilk turda aynı raftan geçmiş olmak bunu değiştirmez.
  for (const ilkTurRafta of [false, true]) test(`ikinci turda bitip depoya giden parça orada kalır${ilkTurRafta ? '; ilk turda aynı raftan geçmiş' : ''}`, async () => {
    const e = await is('rota'), r = await raf(), r2 = await raf(), konum = (await t.sonIstasyon(e, 30)).konum;
    await adimlar(e, 30, [['ist', 10], ['say', 10]]);
    if (ilkTurRafta) await (await t.yolla(e, konum, { konumId: r }, 10))();
    await gitDon(e, 40, 10, 'rota');
    assert.deepEqual(await t.stokta(e), { kabul: 10 });
    await t.istasyona(e, 6, 50);
    await t.baslat(e);
    await t.hurda(e, 3);
    await t.karar(await t.hatali(e.id, 4), 'kabul');
    await (await t.yolla(e, konum, { konumId: r }, 2))();
    await (await t.yolla(e, r, { konumId: r2 }, 1))();
    await t.say(e, 3);
    await t.kapat(e);
    assert.deepEqual(await t.stokta(e), { istasyon: 5, depo_zemini: 2 });
  });

  test('K14: azaltma, istasyona ilk gelişin altına iner', async () => {
    const e = await ikinciden('rota');
    assert.deepEqual(await adimlar(e, 50, [['ist', 4], ['say', 9], ['say', -8], ['say', 9]]), [{ istasyon: 4, kabul: 6 }, { istasyon: 9, kabul: 1 }, { istasyon: 4, kabul: 6 }, ist(10)]);
  });

  test('K15: ikinci fasonda bir parça firmada hurda olur', async () => {
    const e = await is('rota');
    await adimlar(e, 30, [['ist', 10], ['say', 10]]);
    const f = await adimi(e, 40);
    await t.gonder(e.id, f, 10);
    await t.olur(t.kabul(e, f, 9, { hasarAdet: 1 }));
    await t.bitir(e, f);
    assert.deepEqual(await adimlar(e, 50, [['ist', 4], ['say', 7], ['say', 2]]), [{ istasyon: 4, kabul: 5 }, { istasyon: 7, kabul: 2 }, ist(9)]);
  });

  // Bilinen sınır: dönen parça son istasyondayken kalan gönderilirse program rafta kalanı değil dönmüş olanı alabilir; 3 parça rafta kalır.
  test('dönen istasyona konduktan sonra kalan gönderilir: toplam doğru kalır', async () => {
    const e = await is('rota'), r = await raf();
    await adimlar(e, 30, [['ist', 10], ['say', 10]]);
    await (await t.yolla(e, (await t.sonIstasyon(e, 30)).konum, { konumId: r }, 4))();
    const f = await adimi(e, 40);
    await t.git(e, f, 6);
    await t.istasyona(e, 3, 50);
    await t.git(e, f, 4);
    await t.bitir(e, f);
    const son = (await adimlar(e, 50, [['say', 4], ['say', 6]])).at(-1)!;
    assert.deepEqual([await t.toplam(e), (son['istasyon'] ?? 0) >= 7], [10, true], JSON.stringify(son));
  });

  // K11: sabit tohumlu diziler; ikinci fasona tek seferde gidiş. Toplam hiçbir adımda bozulmaz.
  test('K11: rastgele taşıma, sayım, azaltma, hurda ve raf', async () => {
    const r = await raf();
    let sayim = 0, geri = 0;
    for (const tohum of [3, 11, 19, 27]) {
      let z = tohum * 7919 + 13;
      const zar = (n: number): number => { z = (z * 48271) % 2147483647; return z % n; };
      for (let i = 0; i < 3; i += 1) zar(2);
      const e = await ikinciden('rota', zar(2) ? [['ist', 10], ['say', 10]] : [['ist', 6], ['say', 4], ['ist', 4], ['say', 6]]);
      let sayilan = 0, hurda = 0;
      const iz: string[] = [];
      await t.baslat(e);
      const yap = async (ad: string, f: () => Promise<unknown>): Promise<void> => {
        await f();
        iz.push(ad);
        assert.equal(await t.toplam(e), 10 - hurda - (ad.startsWith('hurda') ? 1 : 0), iz.join(', '));
      };
      for (let i = 0; i < 9; i += 1) {
        const kalan = 10 - hurda - sayilan, n = zar(6);
        const kabulde = (await t.stokta(e))['kabul'] ?? 0;
        if (n < 2 && kabulde > 0) {
          const m = 1 + zar(kabulde);
          await yap(`${n ? 'raf' : 'ist'} ${String(m)}`, () => (n ? t.rafa(e, r, m) : t.istasyona(e, m, 50)));
        } else if (n === 2 && sayilan > 0) {
          const m = 1 + zar(sayilan);
          await yap(`say -${String(m)}`, () => t.say(e, -m));
          sayilan -= m; geri += 1;
        } else if (n === 3 && kalan > 1 && hurda < 2) {
          await yap('hurda 1', () => t.hurda(e, 1));
          hurda += 1;
        } else if (kalan > 0) {
          const m = 1 + zar(kalan);
          await yap(`say ${String(m)}`, () => t.say(e, m));
          sayilan += m; sayim += 1;
        }
      }
      if (10 - hurda > sayilan) await t.say(e, 10 - hurda - sayilan);
      await t.kapat(e);
      assert.deepEqual(await t.stokta(e), ist(10 - hurda), `tohum ${String(tohum)}: ${iz.join(', ')}`);
    }
    assert.ok(sayim >= 8 && geri >= 2, `dizi zayıf: ${String(sayim)} sayım, ${String(geri)} azaltma`);
  });
});
