// 5504: uygunsuzluk, yazılan lottan doğmuş lotları da kapsar; kayıt "Üretim lotu akışı" açık ve kapalıyken aynı parçayı ayırır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { soyOrtami, type SoyIsi } from './uygunsuzluk-soy-ortak.test.ts';

describe('5504 uygunsuzluk ve lotun soyu (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = soyOrtami('stok_uyg_soy');
  const { ac, adimaSay, isli, kur, lotlari, lotuBol, stok, teslimAl, toplam, yolla } = t;
  // Kayıttan sonra A'da 5 parça daha sayılır: OP 10 parçası [serbest, bekleyen, red].
  const bes = async (x: SoyIsi): Promise<number[]> => { await adimaSay(x.a, 10, 5); return (await stok(x)).islenen; };

  for (const lotlu of [true, false]) {
    const akis = lotlu ? 'lot akışı açık' : 'lot akışı kapalı', on = lotlu ? 'a' : 'k';
    for (const [no, alanlar] of [['K1', (x: SoyIsi) => ({ lot: x.lt.no, parcaNo: x.ham })], ['K4', (x: SoyIsi) => ({ lot: x.lt.no })]] as const) {
      test(`${no}: alış lotuna miktarsız kayıt o lottan işlere verilmiş parçayı da ayırır; sonraki sayım da kırmızı girer (${akis})`, async () => {
        const x = await kur(lotlu), c = await ac(`${on}-${no}`, alanlar(x));
        assert.equal(c.soru, null);
        assert.deepEqual(await stok(x), { ham: [0, 0, 32], islenen: [0, 0, 8] });
        for (const l of lotlu ? [x.lt, x.ul, x.ulB] : [x.lt]) assert.ok(c.metin.includes(l.no), c.metin);
        assert.match(c.metin, /Miktar boş, lot(un|ların) hepsi ayrıldı\./);
        assert.deepEqual(await bes(x), [0, 0, 13]);
      });
    }
    test(`K2: miktar yazılınca doğmuş lotların parçası da ayrı satırda sorulur (${akis})`, async () => {
      const x = await kur(lotlu), c = await ac(`${on}-k2`, { lot: x.lt.no, parcaNo: x.ham, miktar: 5 }, { sec: isli(5) });
      assert.deepEqual(c.soru?.satirlar.map((s) => Number(s.enCok)).sort((a, b) => a - b), lotlu ? [8, 10, 10, 12] : [8, 10, 22]);
      if (lotlu) for (const l of [x.lt, x.ul, x.ulB]) assert.ok(c.soru.satirlar.some((s) => s.aciklama.includes(l.no)), l.no);
      assert.deepEqual(await stok(x), { ham: [32, 0, 0], islenen: [3, 0, 5] });
      assert.deepEqual(await bes(x), [8, 0, 5]);
    });
    test(`K3: lotun hepsi işlere verilmişse de ayrılır, "kalmamış" denmez (${akis})`, async () => {
      const x = await kur(lotlu, { b: 20 }), c = await ac(`${on}-k3`, { lot: x.lt.no });
      assert.deepEqual(await toplam(x), [0, 0, 40]);
      assert.doesNotMatch(c.metin, /kalmamış/);
      if (lotlu) assert.ok(!c.metin.includes(`${x.lt.no} lotu`), c.metin);
    });
    test(`K6, K7, K9: ürünün parça no'su yazılınca işin OP 10 parçası ayrılır, işlenmemiş gelmez (${akis})`, async () => {
      for (const [i, alanlar] of [(x: SoyIsi) => ({ lot: x.lt.no, emir: x.aNo }), (x: SoyIsi) => ({ emir: x.aNo }), (x: SoyIsi) => ({ lot: x.lt.no })].entries()) {
        const x = await kur(lotlu);
        await ac(`${on}-k6-${String(i)}`, { ...alanlar(x), parcaNo: x.urun, miktar: 5 });
        assert.deepEqual(await stok(x), { ham: [32, 0, 0], islenen: [3, 0, 5] }, String(i));
      }
    });
    test(`K8: ürünün parça no'su miktarsız yazılınca ayrılmaz, miktar istenir (${akis})`, async () => {
      for (const [i, alanlar] of [(x: SoyIsi) => ({ emir: x.aNo }), (x: SoyIsi) => ({ lot: x.lt.no })].entries()) {
        const x = await kur(lotlu), c = await ac(`${on}-k8-${String(i)}`, { ...alanlar(x), parcaNo: x.urun });
        assert.match(c.metin, /üretimde 8 adet var ama miktar boş/);
        assert.deepEqual(await toplam(x), [40, 0, 0]);
      }
    });
    test(`K12: iş emriyle yazılan kayıt işin kendi lotunu ayırır; lot paylaşılıyorsa miktar istenir (${akis})`, async () => {
      const x = await kur(lotlu), c = await ac(`${on}-k12`, { emir: x.aNo, parcaNo: x.ham });
      assert.deepEqual(await toplam(x), lotlu ? [20, 0, 20] : [40, 0, 0]);
      if (!lotlu) assert.match(c.metin, /miktar boş/);
    });
    test(`K16: yoldaki parça alınmaz, söylenir; teslimden sonra ikinci kayıt onu alır (${akis})`, async () => {
      const x = await kur(lotlu, { sayilan: 0, a: 0 }), y = await yolla(x.a, x.lt.parti, 7), c = await ac(`${on}-k16`, { lot: x.lt.no });
      assert.match(c.metin, /7 adet yolda/);
      assert.deepEqual((await toplam(x))[2], 33);
      await teslimAl(y, 7);
      await ac(`${on}-k16b`, { lot: x.lt.no });
      assert.deepEqual(await toplam(x), [0, 0, 40]);
    });
    test(`K26: önceki kayıt değişmeden yeniden kaydedilince stoğa dokunmaz (${akis})`, async () => {
      const x = await kur(lotlu), g = { lot: x.lt.no, miktar: 5 }, c = await ac(`${on}-k26`, g);
      await ac(`${on}-k26`, g, { surum: c.surum });
      assert.deepEqual(await toplam(x), [35, 0, 5]);
      await ac(`${on}-k26b`, { lot: x.lt.no });
      assert.deepEqual(await toplam(x), [0, 0, 40]);
    });
    test(`K35: kayıt düzenlenince yalnız eksik kalan sorulur; ayrılan kırmızı kalır (${akis})`, async () => {
      const x = await kur(lotlu), k = `${on}-k35`;
      let c = await ac(k, { lot: x.lt.no, miktar: 5 });
      c = await ac(k, { lot: x.lt.no, miktar: 8 }, { surum: c.surum });
      assert.equal(Number(c.soru?.miktar), 3);
      assert.deepEqual(await toplam(x), [32, 0, 8]);
      c = await ac(k, { lot: x.lt.no, miktar: '' }, { surum: c.surum });
      assert.match(c.metin, /32 adet/);
      assert.deepEqual(await toplam(x), [32, 0, 8]);
      if (!lotlu) return;
      await ac(k, { lot: x.ul.no, miktar: '' }, { surum: c.surum });
      assert.equal((await toplam(x, x.lt))[2], 8);
    });
  }
  test('K5: alış lotuyla iş emri birlikte yazılınca yalnız o işin lotu kapsanır', async () => {
    const x = await kur(true);
    await ac('k5', { lot: x.lt.no, emir: x.aNo, parcaNo: x.ham });
    assert.deepEqual([await toplam(x, x.lt), await toplam(x, x.ul), await toplam(x, x.ulB)], [[10, 0, 0], [0, 0, 20], [10, 0, 0]]);
  });
  test('K10, K11: üretim lotuna yazılan kayıt alış lotuna ve öteki işin lotuna taşmaz', async () => {
    const x = await kur(true);
    await ac('k11', { lot: x.ul.no, parcaNo: x.ham });
    assert.deepEqual([await toplam(x, x.lt), await toplam(x, x.ul), await toplam(x, x.ulB)], [[10, 0, 0], [0, 0, 20], [10, 0, 0]]);
    for (const emirle of [false, true]) {
      const y = await kur(true);
      await ac(`k10-${String(emirle)}`, { lot: y.ul.no, parcaNo: y.urun, miktar: 5, ...(emirle ? { emir: y.aNo } : {}) });
      assert.deepEqual(await stok(y, y.ul), { ham: [12, 0, 0], islenen: [3, 0, 5] });
    }
  });
  test('K13, K18: bölünmüş lot hem alış lotunun hem üretim lotunun kaydında; miktar yazılınca ayrı sorulur, kardeşe taşmaz', async () => {
    for (const ust of ['lt', 'ul'] as const) {
      const x = await kur(true, { sayilan: 0 }), yeni = await lotuBol(x.ul, 5);
      await ac(`k13-${ust}`, { lot: x[ust].no });
      for (const l of (await lotlari(x)).values()) assert.deepEqual((await toplam(x, l))[0], 0, l.no);
      assert.deepEqual(await toplam(x, yeni), [0, 0, 5]);
    }
    const x = await kur(true, { sayilan: 0 }), yeni = await lotuBol(x.ul, 5), c = await ac('k18', { lot: x.ul.no, miktar: 5 });
    assert.deepEqual(c.soru?.satirlar.map((s) => Number(s.enCok)).sort((a, b) => a - b), [5, 15]);
    const y = await kur(true, { sayilan: 0 }), ayrilan = await lotuBol(y.ul, 5);
    await ac('k13-yeni', { lot: ayrilan.no });
    assert.deepEqual([await toplam(y), await toplam(y, ayrilan)], [[35, 0, 5], [0, 0, 5]]);
    void yeni;
  });
  test('K36: aynı alış lotundan eski akışta başlamış iş ile yeni akıştaki iş birlikte', async () => {
    const hazir = async (): Promise<SoyIsi> => {
      const x = await kur(false, { b: 0 });
      await t.ayarla('stok.uretim-lotu-akisi', true);
      return { ...x, ulB: await t.ver(x.b, x.lt.parti, 10) };
    };
    const x = await hazir();
    assert.notEqual(x.ulB.parti, x.lt.parti);
    await ac('k36', { lot: x.lt.no });
    assert.deepEqual(await toplam(x), [0, 0, 40]);
    const y = await hazir();
    await ac('k36b', { lot: y.lt.no, emir: y.aNo, miktar: 5 }, { sec: isli(5) });
    assert.deepEqual([await stok(y, y.lt), await toplam(y, y.ulB)], [{ ham: [22, 0, 0], islenen: [3, 0, 5] }, [10, 0, 0]]);
  });
  test('mühendislik değişikliğinin kaydı işlere verilmiş lota uzanmaz: onun kararı kendi yolundadır', async () => {
    const x = await kur(true);
    await ac('degisiklik', { lot: x.lt.no, kaynak: 'Mühendislik değişikliği' });
    assert.deepEqual([await toplam(x, x.lt), await toplam(x, x.ul)], [[0, 0, 10], [20, 0, 0]]);
  });
  test('kayıt açıkken parça no ürününkine çevrilince ayrılan doğmuş lot iletide kaydın lotu olarak kalır', async () => {
    const x = await kur(true), c = await ac('cevrilen', { lot: x.lt.no });
    const { metin } = await ac('cevrilen', { lot: x.lt.no, parcaNo: x.urun }, { surum: c.surum });
    for (const [l, adet] of [[x.lt, 10], [x.ul, 20], [x.ulB, 10]] as const) assert.ok(metin.includes(`${l.no} lotundan ${String(adet)} adet`), metin);
    assert.deepEqual(await toplam(x), [0, 0, 40]);
  });
  test('defter ve parça geçişi tutar', () => t.tutarli(false));
});
