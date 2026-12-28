// 5385: bir uygunsuzluğun kırmızı saydığı parça, onu ayıran kayıt kapanınca ne olur. G numaraları planın kabul tablosudur; A ayıran, B sayan kayıttır.
// Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { etkilenenOrtami } from './uygunsuzluk-etkilenen-ortak.test.ts';

describe('Kırmızı sayılan parça kapanışta (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { baslayan, cikis, hal, kapat, lotNo, malKabul, o, reddedilmis, say, sayilan, sec, sil, sorulan, statu, tamir, yaz, yeniFreze } = etkilenenOrtami('stok_etkilenen_kapanis');
  const TUTULDU = /başka açık NCR tutuyor/;
  let sira = 0;
  // 40'lık lotun 10'u işlenmiş; A işlenmişten `ayrilan` parça ayırdı, B onların 5'ini saydı.
  const ikiKayit = async (ayrilan = 5) => {
    await yeniFreze();
    const e = await baslayan();
    await say(e.id, 10);
    const n = String(sira += 1), a = `orn-a${n}`, b = `orn-b${n}`, lot = await lotNo(e.parti);
    await yaz(a, { lot, miktar: ayrilan }, sec(['serbest', ayrilan, 'OP 10']));
    await yaz(b, { lot, miktar: 5 }, sec(['kirmizi', 5]));
    const hurda = (adet: number) => cikis(e.parti, e.ist.konum, adet, 'red', statu.get(10)!);
    // Lotun işlenmiş parçası: serbest, kırmızı.
    const duran = async (): Promise<number[]> => { const [serbest, , red] = (await hal(e.parti))[1]!; return [serbest!, red!]; };
    return { a, b, duran, e, hurda, lot };
  };
  const pencere = async (kimlik: string) => (await sorulan(kimlik)).map((p) => [p.redMiktar, p.onerilen ?? p.redMiktar, p.notlar ?? []]);

  for (const mrb of ['Hurda', 'Tedarikçiye iade']) {
    test(`G23: B "${mrb}" ile kapandıysa A tamir edilince saydığı 5 kırmızı kalır, nedeni söylenir`, async () => {
      const { a, b, duran, e } = await ikiKayit(8);
      await kapat(b, mrb);
      assert.deepEqual(await pencere(a), [['3', '3', [`5 adet ${b} (${mrb}) kaydında da sayılı, kırmızı kalır.`]]]);
      assert.match(await tamir(a), new RegExp(`Lot .+: 5 adet ${b} \\(${mrb}\\) kaydında da sayılı, kırmızı kaldı\\.`));
      assert.deepEqual([await duran(), (await hal(e.parti))[0]], [[5, 5], [30, 0, 0]]);
    });
  }

  test('G23: bütünü sayılmışsa hiçbir şey sorulmaz; sonra açılan kayıt da onu bırakmaz', async () => {
    const { a, b, duran, lot } = await ikiKayit();
    await kapat(b, 'Hurda');
    assert.deepEqual(await sorulan(a), []);
    assert.match(await tamir(a), /kaydında da sayılı, kırmızı kaldı/);
    await yaz('orn-g23-c', { lot, miktar: 1 }, sec(['serbest', 1, 'OP 10']));
    assert.deepEqual((await pencere('orn-g23-c')).map(([red]) => red), ['1']);
    await tamir('orn-g23-c');
    assert.deepEqual(await duran(), [5, 5]);
  });

  test('G23: sayılan 5 hurdaya çıktıysa A\'nın kalanı bırakılır; B kapanmadan çıktıysa hazır yazmaz, kişi yazar', async () => {
    const x = await ikiKayit(8);
    await kapat(x.b, 'Hurda');
    await x.hurda(5);
    assert.deepEqual(await pencere(x.a), [['3', '3', []]]);
    await tamir(x.a);
    assert.deepEqual(await x.duran(), [5, 0]);
    const y = await ikiKayit(8);
    await y.hurda(5);
    await kapat(y.b, 'Hurda');
    assert.deepEqual(await pencere(y.a), [['3', '0', ['Lottan çıkan 5 adet kırmızının hangi karardan olduğu bilinmiyor; hazır yazan adet onu düşer.']]]);
    await tamir(y.a, 3);
    assert.deepEqual(await y.duran(), [5, 0]);
  });

  test('G24: öteki kayıt açıkken lot tutulur; ikisi de tamirle kapanınca 5 parça bırakılır, sıra fark etmez', async () => {
    for (const ters of [false, true]) {
      const x = await ikiKayit(), [ilk, son] = ters ? [x.b, x.a] : [x.a, x.b];
      assert.deepEqual(await sorulan(ilk), []);
      assert.match(await tamir(ilk), TUTULDU);
      assert.deepEqual(await x.duran(), [5, 5]);
      await tamir(son);
      assert.deepEqual(await x.duran(), [10, 0]);
    }
  });

  test('G24: A tamirle, sonra B hurdayla kapanınca parça kırmızı kalır, bırakılabilir denmez', async () => {
    const { a, b, duran } = await ikiKayit();
    await tamir(a);
    assert.doesNotMatch(await kapat(b, 'Hurda'), /serbest bırakılabilir/);
    assert.deepEqual(await duran(), [5, 5]);
  });

  test('G25: sayan kayıt silinince 5 parça bırakılabilir', async () => {
    const { a, b, duran } = await ikiKayit();
    await sil(b);
    assert.deepEqual(await pencere(a), [['5', '5', []]]);
    await tamir(a);
    assert.deepEqual(await duran(), [10, 0]);
  });

  test('G26: lot numarası bugün lota uymayan açık kaydın ayırdığı ve saydığı parça da başka kapanışta bırakılmaz', async () => {
    // Ayıran kaydın lotu değişmiş: parçası eski lotta kırmızı duruyor.
    const x = await ikiKayit(), oteki = await lotNo(await malKabul(x.e, '10'));
    await yaz(x.a, { lot: oteki });
    assert.match(await tamir(x.b), TUTULDU);
    assert.deepEqual(await x.duran(), [5, 5]);
    await tamir(x.a);
    assert.deepEqual(await x.duran(), [10, 0]);
    // Sayan kaydın parça nosu ürünün numarasına çevrilmiş.
    const y = await ikiKayit();
    const urun = (await o().vt.tek<{ k: string }>('SELECT k.stok_kodu AS k FROM uretim_emri u JOIN malzeme_katalog_karti k ON k.no = u.malzeme_no WHERE u.id = $1', [y.e.id]))!.k;
    await yaz(y.b, { parcaNo: urun });
    assert.match(await tamir(y.a), TUTULDU);
    assert.deepEqual(await y.duran(), [5, 5]);
    await tamir(y.b);
    assert.deepEqual(await y.duran(), [10, 0], 'saydığı lot kendi kapanışında da onundur');
  });

  test('G26: numarası lota uymayan açık kayıt parçayı tutarken "Hurda" ile kapanış öteki parçaya "bırakılabilir" demez', async () => {
    for (const acik of [true, false]) {
      const { a, b, e, lot } = await ikiKayit(), c = `orn-g26-${String(acik)}`;
      await yaz(c, { lot, miktar: 1 }, sec(['serbest', 1, 'OP 10']));
      assert.match(await tamir(c), TUTULDU);
      if (acik) await yaz(a, { lot: await lotNo(await malKabul(e, '10')) }); else await sil(a);
      const uyari = await kapat(b, 'Hurda');
      if (acik) assert.equal(uyari, ''); else assert.match(uyari, new RegExp(`1 adet ${c} \\(Tamir .+\\) ile serbest bırakılabilir`));
    }
  });

  test('G16: ilk parçada reddedilip sayılan 2 parça, kayıt tamirle de hurdayla da kapansa kırmızı kalır', async () => {
    for (const mrb of ['Tamir (müşteri onaylı)', 'Hurda']) {
      const { parti, lot } = await reddedilmis(), k = `orn-g16-${mrb.length}`;
      await yaz(k, { lot, miktar: 2 }, sec(['kirmizi', 2]));
      const uyari = await kapat(k, mrb);
      if (mrb !== 'Hurda') assert.match(uyari, /2 adet ilk parçada reddedildi, kırmızı kaldı/);
      assert.deepEqual([await hal(parti), await sayilan(k)], [[[33, 0, 0], [5, 0, 2]], [[parti, '2']]]);
    }
  });

  test('G28: miktarı boş kayıt lotun kırmızısını da sayar; hurdayla kapandıysa A\'nın parçası kırmızı kalır', async () => {
    await yeniFreze();
    const e = await baslayan(), lot = await lotNo(e.parti);
    await say(e.id, 10);
    await yaz('orn-g28-a', { lot, miktar: 5 }, sec(['serbest', 5, 'OP 10']));
    await yaz('orn-g28-b', { lot });
    assert.deepEqual([await hal(e.parti), await sayilan('orn-g28-b')], [[[0, 0, 30], [0, 0, 10]], [[e.parti, '5']]]);
    await kapat('orn-g28-b', 'Hurda');
    assert.match(await tamir('orn-g28-a'), /5 adet orn-g28-b \(Hurda\) kaydında da sayılı, kırmızı kaldı/);
    assert.deepEqual(await hal(e.parti), [[0, 0, 30], [0, 0, 10]]);
  });

  test('B "Yeniden işle" ile kapandıysa parça tutulmaz; adet hazır yazmaz, kontrolü geçeni kişi yazar', async () => {
    const { a, b, duran } = await ikiKayit(8);
    await kapat(b, 'Yeniden işle');
    assert.deepEqual(await pencere(a), [['8', '', ['3 sağlam + kontrolü geçeni yazın; hepsi geçtiyse 8.', `5 adet ${b} (Yeniden işle) kaydında da sayılı; kontrolü geçtiyse yazın.`]]]);
    assert.match(await tamir(a, 7), /1 adet bırakılmadı, kırmızı kaldı\. Kontrolü geçince bu lota yeni uygunsuzluk açıp/);
    assert.deepEqual(await duran(), [9, 1]);
  });
});
