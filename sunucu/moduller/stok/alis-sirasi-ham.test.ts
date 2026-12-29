// 5511, ham madde: istasyonda sağlam lot dururken uygunsuz lot harcanmaz. Kişinin okuttuğu lot önce gider; sistemin kendisinin bulduğu lot gitmez.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alisSirasiOrtami } from './alis-sirasi-ortak.test.ts';

const UYGUNSUZ = /^İstasyonda bu işin (reddedilmiş|kararı beklenen|reddedilmiş ya da kararı beklenen) malzemesi var \((.+)\)\. Parçayı ondan işlediyseniz (.+)\.$/;
const OKUT = 'sayımı geri alın, malzeme kartını okutup yeniden sayın';

describe('5511 ham maddenin girdisi önce sağlam lottur (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi_ham');
  const { baslat, hamdanSay, hamsizAc, lotAdi, lotGetir, lotHali, lottaKalan } = t;
  // OP 10'daki parça: [serbest, bekleyen, red, şartlı].
  const parca = (): Promise<number[]> => t.halde(10);
  const kalanlar = async (lotlar: Parameters<typeof lottaKalan>[0][]): Promise<number[]> => { const l: number[] = []; for (const x of lotlar) l.push(await lottaKalan(x)); return l; };

  for (const lotlu of [false, true]) {
    const akis = lotlu ? 'lot akışı açık' : 'lot akışı kapalı';
    for (const verilmis of [false, true]) test(`S14: önce şartlı ve serbest (eskisi önce), sonra bekleyen, en son kırmızı lot (${akis}, işe ${verilmis ? 'verilmiş' : 'verilmemiş'})`, async () => {
      const e = await hamsizAc(lotlu), verilen = verilmis ? { verilen: e } : {};
      const lotlar = [await lotGetir(5, { ...verilen, hal: 'red' })];
      if (verilmis) await lotHali(lotlar[0]!, 'red');
      await baslat(e, verilmis ? lotlar[0]! : null, false);
      lotlar.push(await lotGetir(5, { ...verilen, hal: 'karar_bekliyor' }), await lotGetir(5, { ...verilen, hal: 'sartli' }), await lotGetir(5, verilen));
      const kart = verilmis ? { kart: lotlar[0]! } : {};
      for (const [adet, kalan, op10] of [
        [8, [5, 5, 0, 2], [3, 0, 0, 5]],
        [2, [5, 5, 0, 0], [5, 0, 0, 5]],
        [1, [5, 4, 0, 0], [5, 1, 0, 5]],
        [9, [0, 0, 0, 0], [5, 5, 5, 5]],
      ] as const) {
        await hamdanSay(e, adet, kart);
        assert.deepEqual([await kalanlar(lotlar), await parca()], [kalan, op10], `+${String(adet)}`);
      }
    });
    test(`S14: aynı hâldeki lotlardan işe verilmiş olan önce (${akis})`, async () => {
      const e = await hamsizAc(lotlu), bos = await lotGetir(5), isin = await lotGetir(5, { verilen: e });
      await baslat(e, null, false);
      await hamdanSay(e, 4);
      assert.deepEqual(await kalanlar([bos, isin]), [5, 1]);
      await hamdanSay(e, 3);
      assert.deepEqual([await kalanlar([bos, isin]), await parca()], [[3, 0], [7, 0, 0, 0]]);
    });
    test(`S15: başka işe verilmiş sağlam lot alınmaz; ayrılmamış sağlam bitince kırmızı girer (${akis})`, async () => {
      const oteki = await hamsizAc(lotlu), e = await hamsizAc(lotlu, oteki);
      const kirmizi = await lotGetir(5, { hal: 'red' }), otekinin = await lotGetir(10, { verilen: oteki }), bos = await lotGetir(5);
      await baslat(e, null, false);
      await hamdanSay(e, 5);
      assert.deepEqual([await kalanlar([kirmizi, otekinin, bos]), await parca()], [[5, 10, 0], [5, 0, 0, 0]]);
      await hamdanSay(e, 2);
      assert.deepEqual([await kalanlar([kirmizi, otekinin, bos]), await parca()], [[3, 10, 0], [5, 0, 2, 0]]);
    });
    test(`S16: kartı okutulan uygunsuz lot önce harcanır, parça kırmızı girer (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(10, { verilen: e });
      await baslat(e, null, false);
      await lotHali(a, 'red');
      const b = await lotGetir(10, { verilen: e });
      assert.equal(await hamdanSay(e, 6, { kart: a, okutuldu: true }), null);
      assert.deepEqual([await kalanlar([a, b]), await parca()], [[4, 10], [0, 0, 6, 0]]);
      assert.equal(await hamdanSay(e, 6, { kart: b, okutuldu: true }), null, 'kişi lotu söyledi');
      assert.deepEqual([await kalanlar([a, b]), await parca()], [[4, 4], [6, 0, 6, 0]]);
    });
    test(`S17: ilk operasyonun hurdası da sağlam ham maddeden çıkar (${akis})`, async () => {
      const e = await hamsizAc(lotlu), kirmizi = await lotGetir(10, { hal: 'red' }), saglam = await lotGetir(10);
      await baslat(e, null, false);
      await hamdanSay(e, 2, { hurda: true });
      assert.deepEqual(await kalanlar([kirmizi, saglam]), [10, 8]);
    });
    for (const verilmis of [false, true]) test(`S32, S38: sistemin bulduğu lot reddedilince sayım sağlam lottan düşer, ekran söyler (${akis}, yeni lot işe ${verilmis ? 'verilmiş' : 'verilmemiş'})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, null, false);
      await lotHali(a, 'red');
      const b = await lotGetir(20, verilmis ? { verilen: e } : {}), ileti = await hamdanSay(e, 15, { kart: a });
      assert.deepEqual([await kalanlar([a, b]), await parca()], [[20, 5], [15, 0, 0, 0]]);
      assert.deepEqual(UYGUNSUZ.exec(ileti ?? '')?.slice(1), ['reddedilmiş', await lotAdi(a), OKUT]);
      // Tek lotu olan işte kartsız sayım da aynıdır: lotu stok bulur.
      if (!verilmis) {
        assert.match(await hamdanSay(e, 2) ?? '', UYGUNSUZ);
        assert.deepEqual([await kalanlar([a, b]), await parca()], [[20, 3], [17, 0, 0, 0]]);
      }
    });
    test(`S32b: başlatırken kişinin okuttuğu lot reddedilince de önce harcanır (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, a, true);
      await lotHali(a, 'red');
      const b = await lotGetir(20, { verilen: e });
      assert.equal(await hamdanSay(e, 15, { kart: a, okutuldu: true }), null);
      assert.deepEqual([await kalanlar([a, b]), await parca()], [[5, 20], [0, 0, 15, 0]]);
    });
  }
  for (const lotlu of [false, true]) test(`S38: yan malzemenin sağlam lotu da önce gider; kartı okutulmadığı için ekran kaliteye yollar (lot akışı ${lotlu ? 'açık' : 'kapalı'})`, async () => {
    const yan = await t.kart('hammadde'), e = await hamsizAc(lotlu), ham = await lotGetir(35, { verilen: e });
    await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, yan]);
    const a = await lotGetir(35, { verilen: e, malzemeId: yan, hal: 'red' }), b = await lotGetir(35, { malzemeId: yan });
    await baslat(e, null, false);
    await t.adimaBasla(e, 20);
    assert.equal(await hamdanSay(e, 12), null);
    const ileti = await hamdanSay(e, 10, { op: 20 });
    assert.deepEqual([await kalanlar([ham, a, b]), await parca(), await t.halde(20)], [[23, 35, 25], [2, 0, 0, 0], [10, 0, 0, 0]]);
    assert.deepEqual(UYGUNSUZ.exec(ileti ?? '')?.slice(1), ['reddedilmiş', await lotAdi(a), 'kaliteye bildirin']);
  });
  test('S38: uyarı kapalıyken ve lotta kullanılabilir malzeme varken söylenmez', async () => {
    const e = await hamsizAc(true), a = await lotGetir(20, { verilen: e });
    await baslat(e, null, false);
    await lotHali(a, 'karar_bekliyor');
    await lotGetir(20);
    assert.deepEqual(UYGUNSUZ.exec(await hamdanSay(e, 1, { kart: a }) ?? '')?.slice(1), ['kararı beklenen', await lotAdi(a), OKUT]);
    await t.ayarla('uretim-emirleri.uyari-uygunsuz-malzeme', false);
    try { assert.equal(await hamdanSay(e, 1, { kart: a }), null); } finally { await t.ayarla('uretim-emirleri.uyari-uygunsuz-malzeme', null); }
  });
});
