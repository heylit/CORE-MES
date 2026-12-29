// 5487: reddedilen parçanın sayımı azaltılınca ham maddesi istasyonda kırmızı kalır. Sonraki sayımda sağlamı yetmezse o da alınır; yalnız kendi adedi kadar
// ürünü kırmızı yapar, karar onun değil arkasından gelenindir. İşler ve olaylar bas-operasyon.test.ts'teki gibidir.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { type BasIsi, basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// Ham maddesi ortadaki ya da son operasyonda olan iş.
const ISLER: readonly BasIsi[] = [{}, { adimlar: 2 }];
const ON_ALTI_DORT = '10+16 10?4', BIRAKAN = `${ON_ALTI_DORT} 20+20 10ret 20-20`;
const GECMIS = ['4 adet sonraki adıma geçmişti; orada kırmızıya alındı.'];

describe('5487 reddedilen parçanın bıraktığı kırmızı ham madde (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = basOperasyonOrtami('stok_basop_kir');
  const { ac, defter, ham, hamHali, hamKalsin, kirmiziLot, op20, urunu, yurut } = t;
  const parca = (is: BasIsi, e: Emir): Promise<number[]> => (is.adimlar === 2 ? urunu(e) : op20());

  test('K13h: bırakılan kırmızı alınırken ham maddesi yetmezse eksiden sayılan da kararıyla girer; reddedilen ve bekleyen serbest kalmaz', async () => {
    for (const is of ISLER) for (const [kalan, dizi, beklenen, sonHam] of [
      [10, '10?3 10ret 20+3 20-3 10?10 10ret 20+13', [0, 0, 13], [-3, 0, 0]],
      [5, '10?4 10ret 20+4 20-4 10?3 20+7', [0, 3, 4], [-2, 0, 0]],
      [0, '10?4 10ret 20+4 20-4 10?4 20+8', [0, 4, 4], [-8, 0, 0]],
    ] as const) {
      const e = await ac(is);
      await hamKalsin(e, kalan);
      await yurut(e, dizi);
      assert.deepEqual([await parca(is, e), await ham()], [beklenen, sonHam], `${JSON.stringify(is)}, ham ${String(kalan)}: ${dizi}`);
    }
    await defter();
  });

  test('K13i: sağlam ham madde yetmeyince kırmızısından sayılan kadarı kırmızı, ötekiler kendi hâliyle girer; azaltılınca alındığı gibi döner', async () => {
    for (const is of ISLER) for (const [kalan, dizi, beklenen, sonHam] of [
      [39, `${BIRAKAN} 20+16`, [16, 0, 0], [19, 0, 4]],
      [19, `${BIRAKAN} 20+16`, [15, 0, 1], [0, 0, 3]],
      [18, `${BIRAKAN} 20+16`, [14, 0, 2], [0, 0, 2]],
      [19, `${BIRAKAN} 20+16 20-16`, [0, 0, 0], [15, 0, 4]],
      [20, `${BIRAKAN} 10+4 20+20`, [16, 0, 4], [0, 0, 0]],
      [6, '10?4 10ret 20+4 20-4 10+3 20+3', [2, 0, 1], [0, 0, 3]],
      [6, '10?4 10ret 20+4 20-4 10?3 20+3', [0, 2, 1], [0, 0, 3]],
      [6, '10?4 10ret 20+4 20-4 10?3 20+3 10onay', [2, 0, 1], [0, 0, 3]],
    ] as const) {
      const e = await ac(is);
      await hamKalsin(e, kalan);
      await yurut(e, dizi);
      assert.deepEqual([await parca(is, e), await ham()], [beklenen, sonHam], `${JSON.stringify(is)}, ham ${String(kalan)}: ${dizi}`);
    }
    await defter();
  });

  test('K13i: operatör uyarısı açıkken sayana, kaç adedin reddedilmiş parçanın ham maddesinden sayıldığı söylenir', async () => {
    for (const is of ISLER) {
      const e = await ac(is);
      await hamKalsin(e, 19);
      await yurut(e, BIRAKAN);
      assert.match(await t.uyariyla(() => t.adimaSay(e, 20, 16)) ?? '', /1 adet reddedilmiş parçanın ham maddesinden sayıldı, kırmızı girdi/, JSON.stringify(is));
    }
  });

  test('K13j: ham maddeyi aynı istasyondaki başka iş sayarsa da yalnız kırmızıdan sayılan kadarı kırmızıdır; onun kendi kararı ayrıca işler', async () => {
    for (const is of ISLER) for (const [kalan, dizi, beklenen, sonHam, karar, sonra] of [
      [20, '10+16 20+17', [13, 0, 4], [3, 0, 0], null, null],
      [26, `${ON_ALTI_DORT} 10ret 20+20`, [12, 0, 8], [6, 0, 0], null, null],
      [26, `${ON_ALTI_DORT} 20+20`, [12, 4, 4], [6, 0, 0], '10ret', [12, 0, 8]],
      [26, `${ON_ALTI_DORT} 20+20`, [12, 4, 4], [6, 0, 0], '10onay', [16, 0, 4]],
    ] as const) {
      const birakan = await ac(is), e = await ac({ ...is, ortak: birakan }), ad = `${JSON.stringify(is)}, ham ${String(kalan)}: ${dizi} ${String(karar)}`;
      await hamKalsin(birakan, kalan);
      await yurut(birakan, BIRAKAN);
      await yurut(e, dizi);
      assert.deepEqual([await parca(is, e), await ham()], [beklenen, sonHam], ad);
      if (karar !== null) { await yurut(e, karar); assert.deepEqual(await parca(is, e), sonra, ad); }
    }
    await defter();
  });

  test('K13l: istasyonda uygunsuz başka bir lot da dururken geri alınan ret yeniden sayılınca ham madde bir kez harcanır; işin bıraktığı alınır, öteki lot durur', async () => {
    for (const is of ISLER) for (const [kalan, once, sonra, beklenen, sonHam] of [
      [4, '', '10?4 10ret 20+4 20-4 20+4', [0, 0, 4], [0, 0, 10]],
      [0, '10?4 10ret 20+4 20-4', '20+4', [0, 0, 4], [-4, 0, 10]],
      [2, '10?4 10ret 20+4 20-4', '20+4', [0, 0, 4], [-2, 0, 10]],
    ] as const) {
      const e = await ac(is);
      await hamKalsin(e, kalan);
      if (once !== '') await yurut(e, once);
      await kirmiziLot(10);
      await yurut(e, sonra);
      assert.deepEqual([await parca(is, e), await ham()], [beklenen, sonHam], `${JSON.stringify(is)}, ham ${String(kalan)}: ${once} | ${sonra}`);
    }
    await defter();
  });

  test('K14: lotun kendi kalite kararıyla kırmızı olan ham madde, kararda iş yazılı olsa da sağlamıyla birlikte girdiği ürünün hepsini kırmızı yapar', async () => {
    for (const emirli of [false, true]) {
      const e = await ac({ adimlar: 2 });
      await hamKalsin(e, 20);
      await hamHali(e, 'red', 4, emirli ? e.id : undefined);
      await yurut(e, '10+20 20+20');
      assert.deepEqual([await urunu(e), await ham()], [[0, 0, 20], [0, 0, 0]], `kararda iş ${emirli ? 'yazılı' : 'yok'}`);
    }
    await defter();
  });
  test('K14: işin bıraktığı kırmızı ile lotun kendi kırmızısı yan yanaysa reddedilenin yerine önce o alınır, artan lotun kararını taşır', async () => {
    const e = await ac({ adimlar: 2 });
    await hamKalsin(e, 24);
    await yurut(e, BIRAKAN);
    await hamHali(e, 'red', 4, e.id);
    assert.deepEqual(await ham(), [16, 0, 8]);
    await yurut(e, '20+20');
    assert.deepEqual([await urunu(e), await ham()], [[16, 0, 4], [0, 0, 4]]);
    await yurut(e, '10+2 20+2');
    assert.deepEqual([await urunu(e), await ham()], [[16, 0, 6], [0, 0, 2]]);
    await defter();
  });

  test('K14: işin bıraktığı kırmızıyı başka iş harcadıysa, aynı lotun sonradan uygunsuz bulunan ham maddesi onun yerine geçmez, lotun kararını taşır', async () => {
    const a = await ac({ adimlar: 2 }), b = await ac({ adimlar: 2, ortak: a });
    await hamKalsin(a, 24);
    await yurut(a, BIRAKAN);
    await yurut(b, '10+24 20+24 20-8');
    assert.deepEqual([await urunu(b), await ham()], [[12, 0, 4], [8, 0, 0]]);
    await hamHali(a, 'red', 4);
    await yurut(b, '20+8');
    assert.deepEqual([await urunu(b), await ham()], [[12, 0, 12], [0, 0, 0]]);
    await defter();
  });

  // Üretim lotunda ham madde de işin lotundadır: ürün, ham maddenin kartı dışında kalandır.
  const cikan = async (e: Emir): Promise<number[]> => {
    const l = await t.o().vt.sorgu<{ q: string; m: number }>(
      'SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.malzeme_id <> $2 GROUP BY 1', [e.id, t.yer.hm]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((x) => x.q === q)?.m ?? 0);
  };
  test('K13k: "Üretim lotu akışı" açıkken de, ham madde işin kendi lotundan çekilirken', async () => {
    for (const is of ISLER) {
      for (const [kalan, dizi, beklenen, sonHam] of [
        [40, `${ON_ALTI_DORT} 10ret 20+20`, [16, 0, 4], [20, 0, 0]],
        [40, BIRAKAN, [0, 0, 0], [36, 0, 4]],
        [40, `${BIRAKAN} 20+20`, [16, 0, 4], [20, 0, 0]],
        [19, `${BIRAKAN} 20+16`, [15, 0, 1], [0, 0, 3]],
        [5, '10?4 10ret 20+4 20-4 10?3 20+7', [0, 3, 4], [-2, 0, 0]],
      ] as const) {
        const e = await ac({ ...is, lotlu: true }), ad = `${JSON.stringify(is)}, ham ${String(kalan)}: ${dizi}`;
        if (kalan < 40) await hamKalsin(e, kalan);
        await yurut(e, dizi);
        assert.deepEqual([await (is.adimlar === 2 ? cikan(e) : op20()), await ham()], [beklenen, sonHam], ad);
      }
      for (const [karar, son] of [['ret', [16, 0, 4]], ['onay', [20, 0, 0]]] as const) {
        const e = await ac({ ...is, lotlu: true }), ad = `${JSON.stringify(is)} ${karar}`;
        await yurut(e, `${ON_ALTI_DORT} 20+20`);
        assert.deepEqual(await (is.adimlar === 2 ? cikan(e) : op20()), [16, 4, 0], ad);
        assert.deepEqual(await yurut(e, `10${karar}`), karar === 'ret' ? GECMIS : [], ad);
        if (is.adimlar !== 2) await yurut(e, '30+20');
        assert.deepEqual([await cikan(e), await ham()], [son, [20, 0, 0]], ad);
      }
    }
    await defter();
  });
});
