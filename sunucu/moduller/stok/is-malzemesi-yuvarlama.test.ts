import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { ayrilanPayi, bindenMetin, girdiMiktari, istenecekGirdi, kalanGirdi } from './kurallar.ts';
import { isMalzemesiIste, komuttaIsMalzemeleri } from './servis/is-malzemesi.ts';

// 5437: işin malzemesi toplamdan bir kez yuvarlanır; parça başına yuvarlanıp kalan adetle çarpılmaz. Veriler uydurmadır.
describe('5437 iş malzemesi isteği sayımın düşeceği kadardır', { timeout: 600_000 }, () => {
  const { o, kim, tx, istasyon, kur, basla, sayimYaz, verildi, dagit, stok, uyarilar } = ellePayiOrtami('stok_is_malzemesi_yuvarlama');
  type Dizi = Awaited<ReturnType<typeof kur>>;
  const oku = async (k: Dizi, emir = k.id) => {
    const l = await tx((db) => komuttaIsMalzemeleri(db, kim('yonetici'), istasyon()));
    const is = l.isler.find((x) => x.uretimEmriId === emir && x.opNo === 10);
    const m = is?.malzemeler.find((x) => x.malzemeId === k.ham);
    if (is === undefined || m === undefined) throw new Error('iş malzemesi okunamadı');
    return { kalan: is.kalanAdet, gereken: m.gereken, istasyonda: m.istasyonda, eksik: m.eksik, emreVerilen: m.emreVerilen };
  };
  const iste = async (k: Dizi, emir = k.id): Promise<string> => {
    await tx((db) => isMalzemesiIste(db, kim('yonetici'), { istasyonId: istasyon(), uretimEmriId: emir, opNo: 10, malzemeId: k.ham, kaynakKonumId: null, kaynakKimligi: randomUUID() }));
    return (await o().sahip.tek<{ m: string }>('SELECT miktar::text AS m FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id DESC LIMIT 1', [emir, k.ham]))!.m;
  };
  const yetiyor = (x: { gereken: string; istasyonda: string; emreVerilen?: string | undefined }): boolean => Number(x.gereken) <= Number(x.istasyonda) + Number(x.emreVerilen ?? '0') + 1e-9;

  test('T1, T2, T3: istek toplamdan yuvarlanır; üç ondalığa sığan birimde değişmez', async () => {
    for (const [birAdet, adet, gereken, istenen] of [['0.0175', 100, '1.75', '1.750'], ['0.0033', 1000, '3.3', '3.300'], ['0.785', 9, '7.065', '7.065'], ['5', 9, '45', '45.000']] as const) {
      const k = await kur({ adet, birAdet, stok: '0' });
      assert.equal((await oku(k)).gereken, gereken, birAdet);
      assert.equal(await iste(k), istenen, birAdet);
    }
  });

  test('T4, T5: malzemesi tam gelmiş iş sayımın hiçbir yerinde eksik görünmez ve sonunda malzeme sıfıra iner', async () => {
    for (const [birAdet, adet, gelen] of [['0.0175', 100, '1.75'], ['0.3333', 30, '9.999'], ['0.0033', 1000, '3.3']] as const) for (const parca of [1, 7]) {
      const k = await kur({ adet, birAdet, stok: gelen });
      await basla(k.id);
      let sayilan = 1;
      for (let i = 0; i < 12 && sayilan + parca < adet; i += 1) {
        await sayimYaz(k.id, parca, i === 3 ? 'hurda' : 'saglam');
        sayilan += parca;
        const x = await oku(k);
        assert.equal(x.kalan, adet - sayilan);
        assert.ok(yetiyor(x), `${birAdet}, ${String(sayilan)} sayıldı: gereken ${x.gereken}, istasyonda ${x.istasyonda}`);
        assert.equal(x.eksik, false);
        await assert.rejects(iste(k));
      }
      await sayimYaz(k.id, adet - sayilan);
      assert.deepEqual(uyarilar.splice(0), []);
      // İşlenen parça aynı kartta adımın hâliyle durur; ham satır biter.
      assert.equal((await stok(k.ham))['null'] ?? 0, 0);
    }
  });

  test('T5, T12: 15 sayılınca 1,487; 9 sayılınca (1 hurda) 1,592 gerekir; son parçaya kalan 0,017 eksik değildir', async () => {
    const k = await kur({ adet: 100, birAdet: '0.0175', stok: '1.75' });
    await basla(k.id);
    await sayimYaz(k.id, 14);
    assert.deepEqual(await oku(k), { kalan: 85, gereken: '1.487', istasyonda: '1.487', eksik: false, emreVerilen: undefined });
    await sayimYaz(k.id, 84);
    assert.deepEqual(await oku(k), { kalan: 1, gereken: '0.017', istasyonda: '0.017', eksik: false, emreVerilen: undefined });
    const h = await kur({ adet: 100, birAdet: '0.0175', stok: '1.75' });
    await basla(h.id);
    await sayimYaz(h.id, 7);
    await sayimYaz(h.id, 1, 'hurda');
    assert.deepEqual(await oku(h), { kalan: 91, gereken: '1.592', istasyonda: '1.592', eksik: false, emreVerilen: undefined });
  });

  test('T5: malzemenin bir kısmı gelmişse yalnız fark istenir', async () => {
    const k = await kur({ adet: 100, birAdet: '0.0175', stok: '1' });
    await basla(k.id);
    await sayimYaz(k.id, 14);
    assert.equal(await iste(k), '0.750');
  });

  test('T11: elle verilen pay yeni gerekenden bulunur; sayım ilerleyince de eksik çıkmaz', async () => {
    const k = await kur({ adet: 100, birAdet: '0.0175', stok: '1.75' });
    await verildi(k, '1');
    assert.ok(yetiyor(await oku(k)));
    await basla(k.id);
    for (const n of [6, 8, 30]) { await sayimYaz(k.id, n); const x = await oku(k); assert.ok(yetiyor(x), JSON.stringify(x)); assert.equal(x.eksik, false); }
  });

  test('T10: ekranın gösterdiği miktarla onaylanan istek "Miktar siz onaylarken değişti" demez', async () => {
    const k = await kur({ adet: 100, birAdet: '0.0175', stok: '1' });
    await basla(k.id);
    await sayimYaz(k.id, 14);
    const beklenenMiktar = bindenMetin(istenecekGirdi(await oku(k)).miktar);
    assert.equal(beklenenMiktar, '0.75');
    await tx((db) => isMalzemesiIste(db, kim('yonetici'), { istasyonId: istasyon(), uretimEmriId: k.id, opNo: 10, malzemeId: k.ham, kaynakKonumId: null, beklenenMiktar, kaynakKimligi: randomUUID() }));
  });

  test('T8: bölünmüş işte partilerin istekleri toplamı parti başına en çok 0,001 fazladır', async () => {
    const k = await kur({ adet: 100, birAdet: '0.0175', stok: '0' });
    let t = 0;
    for (const e of await dagit(k.id, [25, 25, 25, 25])) t += Number(await iste(k, e));
    assert.ok(t >= 1.75 && t <= 1.754 + 1e-9, String(t));
  });

  test('P1: ayrılan işte eksik, ayrı yuvarlamanın payı kadarsa sayılmaz; fazlası gerçek eksiktir', () => {
    const paylar = [{ miktar: '0.0175' }], pay = (adetler: number[], gereken: bigint, elde: bigint) => ayrilanPayi(paylar, adetler, { gereken, elde });
    assert.deepEqual([pay([7, 1, 1, 1], 123n, 121n), pay([7, 1, 1, 1], 123n, 122n), pay([7, 1, 1, 1], 123n, 120n)], [2n, 1n, 0n]);
    assert.deepEqual([pay([10], 175n, 174n), pay([7, 1, 1, 1], 121n, 121n), pay([7, 1, 1, 1], 2n, 0n)], [0n, 0n, 0n], 'bölünmemiş iş, yeten malzeme, elde hiç yok');
    assert.equal(ayrilanPayi([{ miktar: '0.5' }], [7, 1, 1, 1], { gereken: 3500n, elde: 3499n }), 0n, 'yuvarlanmayan birim');
  });

  test('P1: bölünmüş işte bir parçadan az da olsa gerçek eksik görünür ve istenir; kardeşte hurda varken de pay kadarı istenmez', async () => {
    const eksik = await kur({ adet: 20, birAdet: '0.0175', stok: '0.34' });
    const p = await dagit(eksik.id, [10, 10]);
    await basla(p[0]!); await sayimYaz(p[0]!, 9);
    assert.deepEqual([(await oku(eksik, p[1])).gereken, (await oku(eksik, p[1])).istasyonda], ['0.175', '0.165']);
    assert.equal(await iste(eksik, p[1]), '0.010');
    const tam = await kur({ adet: 19, birAdet: '0.0175', stok: '0.333' });
    const [a, b, c] = await dagit(tam.id, [7, 6, 6]);
    await basla(a!); await sayimYaz(a!, 4); await sayimYaz(a!, 2, 'hurda');
    await basla(b!); await sayimYaz(b!, 3, 'hurda'); await sayimYaz(b!, 2);
    assert.deepEqual([(await oku(tam, c)).gereken, (await oku(tam, c)).istasyonda, (await oku(tam, c)).eksik], ['0.104', '0.104', false]);
    await assert.rejects(iste(tam, c));
    await basla(c!); await sayimYaz(c!, 4);
    assert.deepEqual([(await oku(tam, c)).kalan, (await oku(tam, c)).eksik], [1, false]);
    await sayimYaz(c!, 1);
    assert.deepEqual(uyarilar.splice(0), []);
  });

  test('T3, T9: aynı malzemenin iki satırı ayrı yuvarlanır; bölenli parça üçte bir üçte bir toplanıp taşmaz', () => {
    assert.equal(girdiMiktari([{ miktar: '0.0175' }, { miktar: '0.0033' }], 100n, 0n), 1750n + 330n);
    assert.equal(girdiMiktari([{ miktar: '0.0175' }, { miktar: '0.0005' }], 1n, 0n), 18n + 1n, 'satırlar toplanıp yuvarlansa 18 olurdu');
    assert.equal(girdiMiktari([{ miktar: '1', bolen: 3 }], 3n, 0n), 1000n);
    assert.equal(girdiMiktari([{ miktar: '1', bolen: 3 }], 2n, 1n), 666n);
    assert.equal(girdiMiktari([{ miktar: '5' }], 0n, 9n), 0n);
    assert.equal(kalanGirdi([{ miktar: '0.0175' }], 94n, { saglam: 5, hurda: 1 }), 1644n, 'sağlam 0,088 ve hurda 0,018 ayrı düşmüştür');
    assert.equal(kalanGirdi([{ miktar: '0.0175' }], 0n, { saglam: 5, hurda: 1 }), 0n);
    for (const miktar of ['0.0175', '0.3333', '0.0033', '0.0001', '2.5']) for (const n of [1n, 7n, 40n, 99n]) {
      assert.equal(girdiMiktari([{ miktar }], n, 0n) + girdiMiktari([{ miktar }], 100n - n, n), girdiMiktari([{ miktar }], 100n, 0n), `${miktar} ${String(n)}`);
    }
  });
});
