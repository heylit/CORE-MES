import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { BolmeLotOnerisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';

// 5627: 45 kg'lık işin (9 parça, 5 kg) bir kısmı elle verilir, kalanı lotundan bölünür. Partinin lotu, sayımda beklediğinden 0,001 eksik kalmaz.
describe('5627: elle verilen malzemeli işte lotun küsuratı', { timeout: 230_000 }, () => {
  const t = ellePayiOrtami('stok_bolunen_kusurat', { lotlu: true });
  const lotunda = async (emir: number): Promise<number> => (await t.o().sahip.tek<{ m: number }>(
    `SELECT COALESCE(round(sum(b.miktar) * 1000), 0)::int AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE r.uretim_emri_id = $1`, [emir]))!.m;
  // Eksik sayımı durduran kanalda sayılır; lottaki malzemenin hepsi ilk operasyonun çıktısına geçer, eksi ve uyarı kalmaz.
  const hepsiSayilir = async (k: Awaited<ReturnType<typeof t.kur>>, partiler: readonly (readonly [number, number])[], kalan = 35): Promise<void> => {
    for (const [emir, adet] of partiler) await t.say(emir, adet);
    const { null: ham = 0 } = await t.stok(k.ham);
    assert.equal(ham, 0, 'işlenmemiş kalmaz');
    // Partinin iki lotu varsa sayımın hangisinden düştüğü yazılır; eksik uyarısı değildir.
    t.uyarilar.splice(0, Infinity, ...t.uyarilar.filter((u) => !/^Sayımın lotu bilinmiyordu; en eski lot \S+ seçildi, iz yazıldı\.$/.test(u)));
    await t.denkMi(k, kalan);
  };

  for (const [elle, adetler] of [['10', [4, 3, 2]], ['13.337', [4, 3, 2]], ['13.337', [2, 7]], ['44.999', [5, 4]], ['40', [1, 1, 1, 1, 1, 1, 1, 1, 1]], ['0', [4, 3, 2]]] as const) {
    test(`tek teslim, ${elle} kg elle, ${adetler.join('+')}`, async () => {
      const k = await t.kur();
      if (elle !== '0') await t.verildi(k, elle);
      const partiler = await t.dagit(k.id, [...adetler]);
      const lotlar: number[] = [];
      for (const [i, e] of partiler.entries()) { lotlar.push(await lotunda(e)); assert.ok(lotlar[i]! <= adetler[i]! * 5000, `ihtiyacını aşmaz: ${lotlar.join(' ')}`); }
      assert.equal(lotlar.reduce((x, y) => x + y, 0), 45000 - Math.round(Number(elle) * 1000));
      await hepsiSayilir(k, partiler.map((e, i) => [e, adetler[i]!] as const), Number((45 - Number(elle)).toFixed(3)));
    });
  }

  for (const [once, ...sonra] of [['20', '15'], ['10', '25'], ['10', '10', '15']] as const) {
    test(`malzeme bölmeden önce ${once}, sonra ${sonra.join(' ve ')} kg gelir`, async () => {
      const k = await t.kur({ stok: String(Number(once) + 10) });
      await t.verildi(k, '10');
      const partiler = await t.dagit(k.id, [4, 3, 2]);
      for (const miktar of sonra) await t.lotluVer(k.id, k.ham, miktar);
      const lotlar: number[] = [];
      for (const e of partiler) lotlar.push(await lotunda(e));
      assert.deepEqual(lotlar, [15555, 11667, 7778]);
      await hepsiSayilir(k, partiler.map((e, i) => [e, [4, 3, 2][i]!] as const));
    });
  }

  // Parça başına miktarı binde bire oturmayan malzemede partinin ihtiyacı yukarı yuvarlanır.
    for (const [birAdet, stok, elle, adetler] of [
    ['1.3333', '9.335', '2.925', [1, 5, 1]], ['1.3333', '6.668', '0.404', [1, 3, 1]], ['12.3456', '86.42', '9.526', [1, 5, 1]], ['12.3456', '86.421', '37.187', [2, 3, 2]], ['0.0175', '0.176', '0.033', [3, 4, 3]],
  ] as const) {
    test(`parça başına ${birAdet} kg, ${elle} kg elle, ${adetler.join('+')}`, async () => {
      const k = await t.kur({ birAdet, stok, adet: adetler.reduce<number>((x, y) => x + y, 0) });
      await t.verildi(k, elle);
      const partiler = await t.dagit(k.id, [...adetler]);
      for (const [i, e] of partiler.entries()) await t.say(e, adetler[i]!);
      assert.equal((await t.o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [k.ham]))!.n, 0);
      assert.deepEqual(t.uyarilar.splice(0), []);
    });
  }

  test('iş kısmen sayılmış, elle verilenin bir kısmı kullanılmışken bölünür', async () => {
    const k = await t.kur();
    await t.verildi(k, '10');
    await t.basla(k.id);
    await t.sayimYaz(k.id, 1);
    const kol = await t.kolAyir(k.id, 1, 3);
    await t.sayimYaz(k.id, 4);
    await t.bitir(k.id);
    await hepsiSayilir(k, [[kol, 3]]);
  });

  // 45 kg'ın 30'u elle verilmiş, lotta 25 var: 10'u fazla. Kolun 30 kg ihtiyacının 15'i elle payından gelir.
  test('kısmi bölmede lottaki fazla ana işte kalır', async () => {
    const k = await t.kur();
    await t.verildi(k, '30');
    await t.lotluVer(k.id, k.ham, '10');
    const kol = await t.kolAyir(k.id, 1, 6);
    assert.deepEqual([await t.pay(kol, k.ham), await lotunda(kol), await lotunda(k.id)], [15, 15000, 10000]);
    await t.say(kol, 6);
    assert.deepEqual(t.uyarilar.splice(0), []);
  });

  test('iki malzemeli iş: biri elle ve lottan, öteki yalnız lottan', async () => {
    const k = await t.kur({ ikinciOp: 10 });
    await t.verildi(k, '10');
    const partiler = await t.dagit(k.id, [4, 3, 2]);
    await hepsiSayilir(k, partiler.map((e, i) => [e, [4, 3, 2][i]!] as const));
    assert.equal(await t.toplam(k.ikinci), 0);
  });

  test('adetle tutulan malzeme partilere bütün parça olarak geçer', async () => {
    const k = await t.kur({ birim: 'adet', birAdet: '1', stok: '9' });
    await t.verildi(k, '4');
    const partiler = await t.dagit(k.id, [4, 3, 2]);
    const lotlar: number[] = [];
    for (const e of partiler) lotlar.push(await lotunda(e));
    assert.deepEqual([lotlar.reduce((x, y) => x + y, 0), lotlar.map((x) => x % 1000)], [5000, [0, 0, 0]]);
    await hepsiSayilir(k, partiler.map((e, i) => [e, [4, 3, 2][i]!] as const), 5);
  });

  test('bölünmüş parti yeniden bölünür', async () => {
    const k = await t.kur();
    await t.verildi(k, '10');
    const [p1, p2] = await t.dagit(k.id, [7, 2]) as [number, number];
    const altlar = await t.dagit(p1, [4, 2, 1]);
    await hepsiSayilir(k, [...altlar.map((e, i) => [e, [4, 2, 1][i]!] as const), [p2, 2]]);
  });

  test('yeniden bölünmüş partiye malzemenin gerisi sonra gelir', async () => {
    const k = await t.kur({ stok: '30' });
    await t.verildi(k, '10');
    const [p1, p2] = await t.dagit(k.id, [7, 2]) as [number, number];
    const altlar = await t.dagit(p1, [4, 2, 1]);
    await t.lotluVer(k.id, k.ham, '15');
    await hepsiSayilir(k, [...altlar.map((e, i) => [e, [4, 2, 1][i]!] as const), [p2, 2]]);
  });

  test('malzeme iki lotta durur: penceredeki öneri, ayrılan payın kendisidir', async () => {
    const k = await t.kur({ stok: '30' });
    await t.verildi(k, '10');
    await t.lotluVer(k.id, k.ham, '15');
    const c = await t.istek<BolmeLotOnerisiCevabi>('planlama', 'POST', `/adimli-emirler/${String(k.id)}/bolme-lotlari`, { dagit: { surum: await t.surum(k.id), partiler: [4, 3, 2].map((adet) => ({ adet })) } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const grup = c.govde.gruplar[0]!;
    assert.equal(grup.lotlar.length, 2);
    const partiler = await t.dagit(k.id, [4, 3, 2]);
    const lotlar: number[] = [];
    for (const e of partiler) lotlar.push(await lotunda(e));
    assert.deepEqual(grup.partiler.map((p) => Math.round(Number(p.pay) * 1000)), [15555, 11667, 7778]);
    assert.deepEqual(lotlar, [15555, 11667, 7778]);
    await hepsiSayilir(k, partiler.map((e, i) => [e, [4, 3, 2][i]!] as const));
  });
});
