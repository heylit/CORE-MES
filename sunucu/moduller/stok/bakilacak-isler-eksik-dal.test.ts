import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BakilacakIs } from '#paylasilan/sozlesme/stok.ts';
import { ayriIlerleyenOrtami, DALLI, IKI_ADIMLI } from './ayri-ilerleyen-ortak.test.ts';
import { bakilacakIsleriHesapla } from './bakilacak-isler.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';

// 5623. 9 parçalık iş, 4'lük parti "Ayrı ilerler"; B dalı OP 27 (iki adımlıda 27, 28), birleşme OP 30. Veriler uydurmadır.
describe('5623 bakılacak işler: eksik adetle bitmiş öteki dal', { timeout: 280_000 }, () => {
  const temel = hataliElleOrtami('stok_bakilacak_eksik_dal'), t = ayriIlerleyenOrtami(temel);
  const satirlar = (e: number): Promise<BakilacakIs[]> => t.o().vt.okumaTx(async (db) => (await bakilacakIsleriHesapla(db)).filter((s) => s.neden === 'eksik-dal' && s.emirId === e));
  const liste = async (e: number) => (await satirlar(e)).map((s) => [s.opNo, Number(s.miktar)]);
  const eksikSay = async (e: number, op: number, adet: number, hurda = 0): Promise<void> => { await temel.say(e, adet, hurda, op); };
  const devam = async (e: number, op: number, adet: number): Promise<void> => {
    const a = (await t.adimlari(e)).find((x) => x.op === op)!;
    const c = await t.istek<object>('yonetici', 'POST', `/adimli-emirler/${String(e)}/is-emirleri/${String(a.id)}/bitisi-geri-al`, {});
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.sayimYaz(e, adet);
    await t.bitir(e);
  };
  // 5532'den önce ayrılmış parti: birleşme operasyonu öncülsüz kopyalanmıştır.
  const eskiPlan = async (kol: number): Promise<void> => {
    await t.plan(kol);
    await t.o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri_onculu WHERE is_emri_id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30)', [kol]);
  };
  // Eski kopya önceki operasyonun parçasını düşmez, fazlası Stok > Sayım'da düzeltilir (5532); burada yalnız ürün ölçülür.
  const urunDokuz = async (k: Dizi): Promise<void> => { assert.equal((await t.stokta(k))['ürün'], 9); };
  // sayilan: öteki dalda sayılan; parti sonra "Ayrı ilerler" olur.
  const eksikDalli = async (sayilan = 5, hurda = 0, rota = DALLI): Promise<{ k: Dizi; kol: number }> => {
    const x = await t.partili(rota, 20, 30);
    await eksikSay(x.k.id, 27, sayilan, hurda);
    await eskiPlan(x.kol);
    return x;
  };

  test('madde 1, 3, 10: ikisi de sürerken tek satır; Devam et ile sayılınca düşer; liste bir şey yazmaz', async () => {
    const { k, kol } = await eksikDalli(5);
    const no = (await t.o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [kol]))!.no;
    const [s, ...oteki] = await satirlar(k.id);
    assert.equal(oteki.length, 0);
    assert.deepEqual([s!.opNo, Number(s!.miktar), s!.once, s!.sevkEdildi, s!.ayrinti], [27, 4, false, false, ['Sayılan 5, gereken 9', `Ayrı ilerleyen parti: ${no}`]]);
    assert.deepEqual(await liste(kol), []);
    await devam(k.id, 27, 4);
    assert.deepEqual(await liste(k.id), []);
    await t.hepsi(kol);
    await t.hepsi(k.id);
    await urunDokuz(k);
    assert.deepEqual(await liste(k.id), []);
  });
  for (const biten of ['parti', 'ana iş', 'ikisi'] as const) test(`madde 2, 4: ${biten} bitince satır kalır; düzeltme sırayla ilerler, ürün 9 olunca düşer`, async () => {
    const { k, kol } = await eksikDalli(5);
    if (biten !== 'ana iş') await t.hepsi(kol);
    if (biten !== 'parti') await t.hepsi(k.id);
    assert.deepEqual(await liste(k.id), [[27, 4]]);
    await devam(k.id, 27, 4);
    assert.deepEqual(await liste(k.id), biten === 'parti' ? [] : [[30, 4]]);
    if (biten !== 'parti') await devam(k.id, 30, 4);
    assert.deepEqual(await liste(k.id), []);
    await t.hepsi(k.id);
    await t.hepsi(kol);
    await urunDokuz(k);
    assert.deepEqual(await liste(k.id), []);
  });
  test('Test 4: öteki dal iki operasyonluysa satır eksik olan ilk operasyonu gösterir', async () => {
    const x = await t.partili(IKI_ADIMLI, 20, 30), { k, kol } = x;
    await eksikSay(k.id, 27, 5);
    await t.say(k.id, 5, 28);
    await eskiPlan(kol);
    await t.hepsi(kol);
    await t.hepsi(k.id);
    for (const op of [27, 28, 30]) {
      assert.deepEqual(await liste(k.id), [[op, 4]]);
      await devam(k.id, op, 4);
    }
    assert.deepEqual(await liste(k.id), []);
    await urunDokuz(k);
  });
  test('madde 6, yarım hurda: hurda eksik sayılmaz', async () => {
    const tam = await eksikDalli(7, 2), yarim = await eksikDalli(5, 2);
    assert.deepEqual(await liste(tam.k.id), []);
    assert.deepEqual(await liste(yarim.k.id), [[27, 2]]);
    assert.match((await satirlar(yarim.k.id))[0]!.ayrinti[0]!, /^Sayılan 5, gereken 7$/);
  });
  test('madde 5: kurulumdan önce bütünüyle bitmiş, ürünü tam iş girmez', async () => {
    const { k, kol } = await eksikDalli(5);
    await t.hepsi(kol);
    await t.hepsi(k.id);
    // Eski sürüm öteki dalı ana işin adedi kadar ister, son operasyonu da tam saydırırdı.
    await t.o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET saglam_adet = 5 WHERE uretim_emri_id = $1 AND op_no = 30", [k.id]);
    assert.deepEqual(await liste(k.id), []);
  });
  test('madde 7: iki partinin adedi de istenir, ikisinin numarası yazar', async () => {
    const k = await t.isAc(DALLI);
    await t.say(k.id, 9, 10);
    const a = await t.ayir(k.id, 20, 2, 30), b = await t.ayir(k.id, 20, 3, 30);
    await eksikSay(k.id, 27, 4);
    await eskiPlan(a);
    await eskiPlan(b);
    const [s, ...oteki] = await satirlar(k.id);
    assert.deepEqual([oteki.length, s!.opNo, Number(s!.miktar)], [0, 27, 5]);
    assert.match(s!.ayrinti[1]!, /: \S+, \S+$/);
  });
  test('madde 8, 9: ayrı ilerlemeyen, bölünmemiş, iptal edilmiş iş girmez; kendi dalında eksik biten operasyon öteki dal değildir', async () => {
    const katilan = await t.partili(DALLI, 20, 30);
    await eksikSay(katilan.k.id, 27, 5);
    assert.deepEqual(await liste(katilan.k.id), []);
    const duz = await t.isAc(DALLI);
    await eksikSay(duz.id, 27, 5);
    assert.deepEqual(await liste(duz.id), []);
    const kendi = await t.isAc(DALLI);
    await eksikSay(kendi.id, 10, 7);
    await t.say(kendi.id, 9, 27);
    await eskiPlan(await t.ayir(kendi.id, 20, 3, 30));
    assert.deepEqual(await liste(kendi.id), []);
    const { k, kol } = await eksikDalli(5);
    await t.o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kol]);
    assert.deepEqual(await liste(k.id), []);
  });
  test('Risk 1: 5532 sonrasında ayrılan partide satır çıkmaz', async () => {
    const { k, kol } = await t.partili(DALLI, 20, 30);
    await eksikSay(k.id, 27, 5);
    await t.plan(kol);
    assert.deepEqual(await liste(k.id), []);
  });
  test('Risk 2: iki dalda da hurda varsa eksilen parça büyüğü kadardır', async () => {
    const { k, kol } = await eksikDalli(5, 1);
    await temel.say(k.id, 4, 1, 20);
    await t.hepsi(k.id);
    await t.hepsi(kol);
    assert.deepEqual(await liste(k.id), [[27, 3]]);
  });
  // Satırın dediği, satır kalmayana kadar yapılır; her turda bir operasyon ilerler.
  const uygula = async (e: number): Promise<(number | null)[][]> => {
    const yapilan: (number | null)[][] = [];
    for (let l = await liste(e); l.length > 0; l = await liste(e)) {
      assert.ok(yapilan.length < 5, `satır düşmüyor: ${JSON.stringify(yapilan)}`);
      yapilan.push(l[0]!);
      await devam(e, l[0]![0]!, l[0]![1]!);
    }
    return yapilan;
  };
  const urun = async (k: Dizi) => (await t.stokta(k))['ürün'];
  test('Risk R1: kendi dalında hurda sayılan parça öteki daldan istenmez; satırın dediği yapılınca ürün artar, satır düşer', async () => {
    const { k, kol } = await eksikDalli(5);
    await temel.say(k.id, 3, 2, 20);
    await t.hepsi(k.id);
    await t.hepsi(kol);
    const once = (await urun(k))!;
    assert.deepEqual(await uygula(k.id), [[27, 2], [30, 2]]);
    assert.deepEqual([once, await urun(k)], [5, 7]);
  });
  for (const karar of ['hurda', 'red'] as const) test(`Risk R1: kendi dalında bir parça hatalı, karar ${karar}: öteki dalda 8 yeter`, async () => {
    const { k, kol } = await eksikDalli(8);
    await temel.basla(k.id, 20);
    await temel.karar(await temel.hatali(k.id, 1), karar);
    await t.sayimYaz(k.id, 3);
    await t.bitir(k.id);
    assert.deepEqual(await liste(k.id), []);
    await t.hepsi(k.id);
    await t.hepsi(kol);
    assert.deepEqual(await liste(k.id), []);
  });
  test('Risk R1: iş açık, kendi dalında 5 hurda: öteki dalda 5 yeter', async () => {
    const { k } = await eksikDalli(5);
    await t.basla(k.id, 20);
    await t.sayimYaz(k.id, -1);
    await t.sayimYaz(k.id, 5, 'hurda');
    assert.deepEqual(await liste(k.id), []);
    await t.bitir(k.id);
    assert.deepEqual(await liste(k.id), []);
  });
  test('Risk R1: ana iş bölünen operasyona gelmeden partide çıkan hurda da istenmez', async () => {
    const { k, kol } = await eksikDalli(5);
    await temel.say(kol, 2, 2, 20);
    assert.deepEqual(await liste(k.id), [[27, 2]]);
    await t.say(k.id, 5, 20);
    assert.deepEqual(await liste(k.id), [[27, 2]]);
  });
  test('Risk: telafi emri açılmış ya da planlamadan kapatılmış işte satır çıkmaz', async () => {
    const { k } = await eksikDalli(5), telafi = await t.isAc(DALLI);
    await t.o().sahip.sorgu('UPDATE uretim_emri SET telafi_kaynak_emir_id = $2 WHERE id = $1', [telafi.id, k.id]);
    assert.deepEqual(await liste(k.id), []);
    const { k: elle } = await eksikDalli(5);
    await t.o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 0 WHERE id = $1", [elle.id]);
    assert.deepEqual(await liste(elle.id), []);
  });
  test('Test 2, 3: partinin partisi de istenir; öteki dalı kendi yapan parti istenmez', async () => {
    const { k, kol } = await eksikDalli(5);
    const torun = await t.ayir(kol, 20, 1, 30);
    await eskiPlan(torun);
    const [s, ...oteki] = await satirlar(k.id);
    assert.deepEqual([oteki.length, s!.opNo, Number(s!.miktar)], [0, 27, 4]);
    assert.match(s!.ayrinti[1]!, /: \S+, \S+$/);
    assert.deepEqual([await liste(kol), await liste(torun)], [[], []]);
    // OP 27'den bölünen parti öteki dalı kendisi yapar: ana iş yalnız kendi 5'ini sayar.
    const kendi = await t.isAc(DALLI);
    await t.say(kendi.id, 9, 10);
    const dalli = await t.ayir(kendi.id, 27, 4, 30);
    await eksikSay(kendi.id, 27, 5);
    await eskiPlan(dalli);
    assert.deepEqual((await liste(kendi.id)).filter(([op]) => op === 27), []);
  });
  test('Test 4 ek: ana işin adedi sonradan değişirse gereken de değişir', async () => {
    const { k } = await eksikDalli(5);
    for (const [adet, beklenen] of [[6, [[27, 4]]], [4, [[27, 3]]], [1, []]] as const) {
      await t.o().sahip.sorgu('UPDATE uretim_emri SET adet = $2 WHERE id = $1', [k.id, adet]);
      assert.deepEqual(await liste(k.id), beklenen);
    }
  });
  test('Test 5: iki öteki dal birden eksikse iki satır, ikisi de kendi adediyle', async () => {
    const { k } = await (async () => {
      const x = await t.partili([...DALLI.slice(0, 4), { op: 28, dal: 'C', oncul: [] }, { op: 30, oncul: [25, 27, 28] }], 20, 30);
      await eksikSay(x.k.id, 27, 5);
      await eksikSay(x.k.id, 28, 6);
      await eskiPlan(x.kol);
      return x;
    })();
    assert.deepEqual(await liste(k.id), [[27, 4], [28, 3]]);
  });
  test('Test 6: öteki dal yeniden açıkken satır yok, yine eksik bitirilirse gelir', async () => {
    const { k } = await eksikDalli(5), a = (await t.adimlari(k.id)).find((x) => x.op === 27)!;
    assert.equal((await t.istek('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/is-emirleri/${String(a.id)}/bitisi-geri-al`, {})).durum, 200);
    assert.deepEqual(await liste(k.id), []);
    await t.sayimYaz(k.id, 1);
    await t.bitir(k.id);
    assert.deepEqual(await liste(k.id), [[27, 3]]);
  });
  test('kapanışı onaylı işte satır önce kapanışın açılmasını söyler; Devam et de aynı nedenle geri çevirir', async () => {
    const { k, kol } = await eksikDalli(5);
    await t.hepsi(kol);
    await t.hepsi(k.id);
    const kisi = (await t.o().sahip.tek<{ id: number }>('SELECT min(id)::int AS id FROM kisi'))!.id;
    await t.o().sahip.sorgu('UPDATE uretim_emirleri_kapanis SET kalite_kisi_id = $2, kalite_zamani = now() WHERE uretim_emri_id = $1', [k.id, kisi]);
    const neden = 'Emrin kapanışında onay var; önce kapanış geri açılır ya da onay geri çekilir.';
    assert.ok((await satirlar(k.id))[0]!.ayrinti.includes(neden));
    const a = (await t.adimlari(k.id)).find((x) => x.op === 27)!;
    const c = await t.istek<{ hata?: unknown }>('yonetici', 'POST', `/adimli-emirler/${String(k.id)}/is-emirleri/${String(a.id)}/bitisi-geri-al`, {});
    assert.equal(c.durum, 409);
    assert.ok(JSON.stringify(c.govde).includes(neden));
  });
});
