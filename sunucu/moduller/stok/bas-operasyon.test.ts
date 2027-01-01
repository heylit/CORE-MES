// 5487: malzemesi ilk operasyonunda olmayan işte, öndeki malzemesiz operasyonun ilk parça kararı parçaya stokta başladığı operasyonda işler.
// İş: OP 10 malzemesiz, ham madde OP 20'de, OP 30 son. Ham madde 40, OP 10'da 16 sağlam, 4 karar bekler. Hâller [serbest, bekleyen, red].
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import { ONCEKI_KARARI_BEKLER } from './gecen-karar-kurallar.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { partiKaliteDurumuYap } from './disari.ts';

const GECMIS = ['4 adet sonraki adıma geçmişti; orada kırmızıya alındı.'];
const BULUNAMADI = '4 adet stokta bulunamadı: sevk edilmiş, başka işte kullanılmış ya da stoktan düşülmüş olabilir. Lotu kontrol edin.';
const ON_ALTI_DORT = '10+16 10?4';

describe('5487 malzemesiz operasyondan sonra başlayan parçanın kararı (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = basOperasyonOrtami('stok_basop');
  const { ac, defter, halde, ham, hamHali, hamKalsin, op20, urunu, yurut } = t;
  // Hareketinde neden beklediği yazan miktar.
  const nedenli = async (e: Emir): Promise<number> => (await t.o().vt.tek<{ m: number }>(
    "SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'transfer' AND right(aciklama, length($2)) = $2", [e.id, ONCEKI_KARARI_BEKLER]))!.m;

  test('K1, K2, K3, K4: karar beklerken sayılan parça sonraki operasyonda ve üründe bekler; ret kırmızıya, onay serbeste alır', async () => {
    for (const [karar, op20Sonra, urunSonra, uyari] of [['ret', [16, 0, 4], [16, 0, 4], GECMIS], ['onay', [20, 0, 0], [20, 0, 0], []]] as const) {
      const e = await ac();
      await yurut(e, `${ON_ALTI_DORT} 20+20`);
      assert.deepEqual([await op20(), await ham(), await nedenli(e)], [[16, 4, 0], [20, 0, 0], 4], 'OP 20 sayıldı');
      await yurut(e, '30+20');
      assert.deepEqual(await urunu(e), [16, 4, 0], 'ürün karardan önce');
      assert.deepEqual(await yurut(e, `10${karar}`), uyari, karar);
      assert.deepEqual([await urunu(e), await ham()], [urunSonra, [20, 0, 0]], `ürün, ${karar}`);
      const ara = await ac();
      assert.deepEqual(await yurut(ara, `${ON_ALTI_DORT} 20+20 10${karar}`), uyari, `yalnız OP 20 sayılmış, ${karar}`);
      assert.deepEqual(await op20(), op20Sonra, `OP 20, ${karar}`);
      await yurut(ara, '30+20');
      assert.deepEqual(await urunu(ara), urunSonra, `sonradan sayılan ürün, ${karar}`);
    }
    await defter();
  });

  test('K1, K2, K5: "Stoğa girişi sınırlar" ayarında da aynı', async () => {
    await t.ayarla('uretim-emirleri.fazla-sayim-stogu', 'sinirla');
    try {
      const a = await ac();
      await yurut(a, `${ON_ALTI_DORT} 20+20 30+20`);
      assert.deepEqual(await urunu(a), [16, 4, 0]);
      assert.deepEqual(await yurut(a, '10ret'), GECMIS);
      assert.deepEqual(await urunu(a), [16, 0, 4]);
      const b = await ac();
      await yurut(b, `${ON_ALTI_DORT} 10ret 20+20`);
      assert.deepEqual(await op20(), [16, 0, 4]);
      await yurut(b, '30+20');
      assert.deepEqual(await urunu(b), [16, 0, 4]);
    } finally { await t.ayarla('uretim-emirleri.fazla-sayim-stogu', null); }
    await defter();
  });

  test('K1: yan malzemesi kırmızı olduğu için kırmızı girse de bekleyenin nedeni yazılır; ham maddesi yetmeyip eksiden sayılanınki de', async () => {
    const yan = await t.kart('hammadde'), e = await ac(), { id } = await t.kisi('yonetici');
    await t.o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 1 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id, yan]);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yan, miktar: '10', konumId: t.yer.freze.konum }] }));
    const partiId = await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yan]);
    await t.tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef: 'red', aciklama: 'ORN' }));
    await hamKalsin(e, 3);
    await yurut(e, '10?4 20+4');
    assert.deepEqual([await op20(), await ham(), await nedenli(e)], [[0, 0, 4], [-1, 0, 0], 4]);
    await defter();
  });

  test('K5, K6, K7: reddedilen sonradan sayılırsa kırmızı girer; sayılmamış parça için "stokta bulunamadı" denmez', async () => {
    const a = await ac();
    assert.deepEqual(await yurut(a, `${ON_ALTI_DORT} 10ret`), [], 'hiç sayılmadan ret');
    await yurut(a, '20+16 30+16');
    assert.deepEqual([await urunu(a), await ham()], [[16, 0, 0], [24, 0, 0]], 'yalnız sağlamlar sayıldı');
    await yurut(a, '20+4 30+4');
    assert.deepEqual([await urunu(a), await ham()], [[16, 0, 4], [20, 0, 0]], 'reddedilenler de sayıldı');
    for (const karar of ['ret', 'onay'] as const) {
      const b = await ac();
      assert.deepEqual(await yurut(b, `${ON_ALTI_DORT} 20+16 30+16 10${karar}`), [], karar);
      assert.deepEqual([await urunu(b), await ham()], [[16, 0, 0], [24, 0, 0]], karar);
    }
    await defter();
  });

  test('K1, K5: operatör uyarısı açıkken sayan kişiye hangi parçayı saydığı söylenir', async () => {
    const a = await ac();
    await yurut(a, ON_ALTI_DORT);
    assert.match(await t.uyariyla(() => t.adimaSay(a, 20, 20)) ?? '', /4 adet önceki adımın kararını bekliyor/);
    const b = await ac();
    await yurut(b, `${ON_ALTI_DORT} 10ret`);
    assert.match(await t.uyariyla(() => t.adimaSay(b, 20, 20)) ?? '', /4 adet önceki adımda reddedildi, kırmızı girdi/);
  });

  test('K8, K9: yalnız bekleyen sayılmışsa hepsi bekler; ham maddesi son operasyonda olan işte ürün aynı', async () => {
    const a = await ac();
    await yurut(a, '10?4 20+4 30+4');
    assert.deepEqual(await urunu(a), [0, 4, 0]);
    assert.deepEqual(await yurut(a, '10ret'), GECMIS);
    assert.deepEqual(await urunu(a), [0, 0, 4]);
    for (const [olaylar, once, karar, sonra] of [
      [`${ON_ALTI_DORT} 20+20`, [16, 4, 0], '10ret', [16, 0, 4]],
      [`${ON_ALTI_DORT} 20+20`, [16, 4, 0], '10onay', [20, 0, 0]],
      [`${ON_ALTI_DORT} 10ret 20+20`, [16, 0, 4], null, null],
      [`${ON_ALTI_DORT} 20+20 10ret 20-20 20+20`, [16, 0, 4], null, null],
      ['10+16 20+20 10?4', [20, 0, 0], '10ret', [16, 0, 4]],
    ] as const) {
      const e = await ac({ adimlar: 2 });
      await yurut(e, olaylar);
      assert.deepEqual(await urunu(e), once, olaylar);
      if (karar !== null) { await yurut(e, karar); assert.deepEqual(await urunu(e), sonra, `${olaylar} ${karar}`); }
      assert.deepEqual(await ham(), [20, 0, 0], olaylar);
    }
    await defter();
  });

  test('K11: önde iki malzemesiz operasyon varken parça ikisinin de kararını bekler', async () => {
    const say = '10+16 10?4 20+16 20?4 30+20 40+20';
    const a = await ac({ adimdan: 30 });
    await yurut(a, say);
    assert.deepEqual([await halde(20), await urunu(a)], [[0, 0, 0, 0], [16, 4, 0]]);
    assert.deepEqual(await yurut(a, '10onay'), ['4 adet başka adımın kararını da bekliyor (OP 20); o karar verilince serbest olur.']);
    assert.deepEqual(await urunu(a), [16, 4, 0], 'OP 20 onaylanmadı');
    assert.deepEqual(await yurut(a, '20onay'), []);
    assert.deepEqual(await urunu(a), [20, 0, 0]);
    for (const olaylar of ['10ret 20onay', '20onay 10ret', '20ret 10onay', '20ret 10ret']) {
      const e = await ac({ adimdan: 30 });
      await yurut(e, `${say} ${olaylar}`);
      assert.deepEqual([await urunu(e), await ham()], [[16, 0, 4], [20, 0, 0]], olaylar);
    }
    await defter();
  });

  test('K12: OP 10 ile OP 20\'nin kendi kararı birlikte beklenirken parça ikisini de almadan serbest kalmaz', async () => {
    for (const [olaylar, ara, sonraki, sonra] of [
      ['20onay', [16, 4, 0], '10onay', [20, 0, 0]], ['20onay', [16, 4, 0], '10ret', [16, 0, 4]],
      ['10onay', [0, 20, 0], '20onay', [20, 0, 0]], ['10ret', [0, 16, 4], '20onay', [16, 0, 4]], ['10ret', [0, 16, 4], '20ret', [0, 0, 20]],
    ] as const) {
      const e = await ac();
      await yurut(e, `${ON_ALTI_DORT} 20?20 30+20`);
      assert.deepEqual(await urunu(e), [0, 20, 0]);
      await yurut(e, olaylar);
      assert.deepEqual(await urunu(e), ara, olaylar);
      await yurut(e, sonraki);
      assert.deepEqual(await urunu(e), sonra, `${olaylar} ${sonraki}`);
    }
    await defter();
  });

  test('K13: azaltılıp yeniden girilen sayımda parça hâlini korur; aynı ret iki kez kırmızı yazmaz', async () => {
    const a = await ac();
    await yurut(a, `${ON_ALTI_DORT} 20+20 20-4`);
    assert.deepEqual([await op20(), await ham()], [[12, 4, 0], [24, 0, 0]], 'a: 16');
    await yurut(a, '20+4');
    assert.deepEqual([await op20(), await ham()], [[16, 4, 0], [20, 0, 0]], 'a: yeniden 20');
    await yurut(a, '10ret 20-4');
    assert.deepEqual([await op20(), await ham()], [[12, 0, 4], [24, 0, 0]], 'b: retten sonra 16');
    const c = await ac();
    await yurut(c, `${ON_ALTI_DORT} 20+20 20-20`);
    assert.deepEqual([await op20(), await ham()], [[0, 0, 0], [40, 0, 0]], 'c: 0');
    assert.deepEqual(await yurut(c, '10ret'), []);
    await yurut(c, '20+20');
    assert.deepEqual([await op20(), await ham()], [[16, 0, 4], [20, 0, 0]], 'c: ret, yeniden 20');
    await defter();
  });

  test('K13d, K13g: sayım azaltılınca reddedilen parça ham maddeye kırmızı döner, yeniden sayılınca önce o alınır; ham maddesi son operasyonda olan işte de', async () => {
    for (const adimlar of [undefined, 2] as const) for (const sira of ['20+20 10ret', '10ret 20+20']) for (const [kalan, yeniden] of [[40, '20+20'], [20, '20+16 20+4'], [18, '20+20'], [40, '20+4 20+16']] as const) {
      const e = await ac(adimlar === undefined ? {} : { adimlar }), ad = `${String(adimlar)} adım, ham ${String(kalan)}, ${sira}, ${yeniden}`;
      const parca = async (): Promise<number[]> => (adimlar === undefined ? op20() : urunu(e));
      if (kalan < 40) await t.hamKalsin(e, kalan);
      await yurut(e, `${ON_ALTI_DORT} ${sira} 20-16`);
      assert.deepEqual([await parca(), await ham()], [[0, 0, 4], [kalan - 4, 0, 0]], `${ad}: önce sağlam azalır`);
      await yurut(e, '20-4');
      assert.deepEqual([await parca(), await ham()], [[0, 0, 0], [kalan - 4, 0, 4]], `${ad}: reddedilen kırmızı döner`);
      await yurut(e, yeniden);
      assert.deepEqual([await parca(), await ham()], [[16, 0, 4], [kalan - 20, 0, 0]], `${ad}: yeniden sayım`);
      await yurut(e, '20-7');
      assert.deepEqual([await parca(), await ham()], [[9, 0, 4], [kalan - 13, 0, 0]], `${ad}: sağlamın azalması yeniden sayılmış kırmızıyı döndürmez`);
      if (adimlar === 2) continue;
      await yurut(e, '20+7 30+20');
      assert.deepEqual([await op20(), await urunu(e), await ham()], [[0, 0, 0], [16, 0, 4], [kalan - 20, 0, 0]], `${ad}: ürün`);
    }
    // Kararı beklenen parçanın ham maddesi alındığı gibi döner.
    const b = await ac({ adimlar: 2 });
    await yurut(b, `${ON_ALTI_DORT} 20+20 20-20`);
    assert.deepEqual([await urunu(b), await ham()], [[0, 0, 0], [40, 0, 0]], 'bekleyen');
    await defter();
  });

  test('K13e: bekleyen sayım geri alınınca üründe bekleyen kalır; sayım azaltılıp yeniden girilince serbest olur', async () => {
    const e = await ac();
    await yurut(e, `${ON_ALTI_DORT} 20+20 30+20 10x4`);
    assert.deepEqual(await urunu(e), [16, 4, 0]);
    await yurut(e, '30-20 20-20 20+20 30+20');
    assert.deepEqual([await urunu(e), await ham()], [[20, 0, 0], [20, 0, 0]]);
    await defter();
  });

  test('K14: ham maddenin kendi hâli kötüyse o geçerlidir; OP 10\'un kararı onu değiştirmez', async () => {
    const kur = async (hedef: 'sartli' | 'karar_bekliyor' | 'red', miktar?: number) => {
      const e = await ac();
      await t.hamKalsin(e, 20);
      await hamHali(e, hedef, miktar);
      await yurut(e, `${ON_ALTI_DORT} 20+20`);
      return e;
    };
    const a = await kur('sartli', 4);
    assert.deepEqual([await halde(20), await ham()], [[12, 4, 0, 4], [0, 0, 0]], 'a: 4 şartlı');
    await yurut(a, '10onay');
    assert.deepEqual(await halde(20), [16, 0, 0, 4], 'a: şartlı olan şartlı kalır');
    const b = await kur('sartli');
    assert.deepEqual(await halde(20), [0, 4, 0, 16], 'b: hepsi şartlı');
    await yurut(b, '10onay');
    assert.deepEqual(await halde(20), [0, 0, 0, 20], 'b: onay şartı kaldırmaz');
    const c = await kur('sartli');
    await yurut(c, '10ret');
    assert.deepEqual(await halde(20), [0, 0, 4, 16], 'c');
    const d = await kur('karar_bekliyor');
    assert.deepEqual(await halde(20), [0, 20, 0, 0], 'd');
    assert.deepEqual(await yurut(d, '10onay'), ['4 adet parça serbest kalmadı: malzemesi karar beklerken sayılmış. Malzeme kabul edilince sayımını azaltıp yeniden girin; kabul yazılamıyorsa ürünün lotuna uygunsuzluk açın.']);
    assert.deepEqual(await halde(20), [0, 20, 0, 0], 'd: malzemesi bekliyor');
    const f = await kur('red', 4);
    assert.deepEqual(await halde(20), [12, 4, 4, 0], 'kırmızı ham madde');
    await yurut(f, '10onay');
    assert.deepEqual(await halde(20), [16, 0, 4, 0], 'kırmızı ham madde kırmızı kalır');
    const g = await ac();
    await hamHali(g, 'karar_bekliyor');
    await yurut(g, `${ON_ALTI_DORT} 20+20 20-4`);
    assert.deepEqual([await op20(), await ham()], [[0, 16, 0], [0, 24, 0]], 'e: ham madde kendi hâline döner');
    await defter();
  });

  test('K17: ham maddesi stokta yokken eksiden sayılan parça da bekler; ham madde gelince değişmez', async () => {
    const e = await ac();
    await t.hamKalsin(e, 0);
    await yurut(e, `${ON_ALTI_DORT} 20+20`);
    assert.deepEqual([await op20(), await ham(), await nedenli(e)], [[16, 4, 0], [-20, 0, 0], 4]);
    await t.olur(t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: t.yer.hm, miktar: '30', konumId: t.yer.freze.konum }] }));
    assert.deepEqual([await op20(), await ham()], [[16, 4, 0], [10, 0, 0]], 'ham madde geldi');
    await yurut(e, '30+20 10ret');
    assert.deepEqual([await urunu(e), await ham()], [[16, 0, 4], [10, 0, 0]]);
    await defter();
  });

  test('K19: OP 20\'nin hurdası ham maddeden bir kez düşer', async () => {
    const e = await ac();
    await yurut(e, `${ON_ALTI_DORT} 20+18 20h2 30+18`);
    assert.deepEqual([await urunu(e), await ham()], [[16, 2, 0], [20, 0, 0]]);
    await yurut(e, '10ret');
    assert.deepEqual([await urunu(e), await ham()], [[16, 0, 2], [20, 0, 0]]);
    await defter();
  });

  test('K27: serbest sayılmış parçaya sonradan gelen karar; stoktan çıkmışsa söylenir', async () => {
    const serbestSayilmis = '10+16 20+20 30+20';
    for (const [cikan, karar, urun, uyari] of [
      [0, 'ret', [16, 0, 4], ['4 adet serbest üründen kırmızıya alındı.']], [0, 'onay', [20, 0, 0], []],
      [20, 'ret', [0, 0, 0], [BULUNAMADI]], [16, 'ret', [4, 0, 0], [BULUNAMADI]],
    ] as const) {
      const e = await ac();
      await yurut(e, serbestSayilmis);
      if (cikan > 0) {
        const lot = await t.urunLotu(e), yer = (await t.o().vt.tek<{ m: number; k: number }>('SELECT malzeme_id AS m, konum_id AS k FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [lot]))!;
        await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { cikisNedeni: 'diger', aciklama: 'ORN', malzemeId: yer.m, konumId: yer.k, partiId: lot, miktar: String(cikan) }));
      }
      assert.deepEqual(await yurut(e, `10?4 10${karar}`), uyari, `${String(cikan)} çıkmış, ${karar}`);
      assert.deepEqual(await urunu(e), urun, `${String(cikan)} çıkmış, ${karar}`);
    }
    await defter();
  });

  // Ham maddesi OP 20'de, OP 10'da ve hiç yazılmamış üç iş: ürün üçünde de aynı olmalı.
  const UC_IS = [{}, { es: true }, { izlenmeyen: true }] as const;

  test('K32: ilk operasyonun hurdası ham maddeden çıkar; orada bekleyen ilk parça hurdaya gitmiş sayılmaz', async () => {
    for (const [olaylar, once, karar, sonra] of [
      ['10?1 10h1 10+18 20+19 30+19', [18, 1, 0], '10ret', [18, 0, 1]],
      ['10?1 10h1 10+18 20+19 30+19', [18, 1, 0], '10onay', [19, 0, 0]],
      ['10+16 10h1 10?4 20+16 30+16', [16, 0, 0], '10ret', [16, 0, 0]],
      ['10?3 10h1 20?2 20onay 30+2', [0, 2, 0], '10ret', [0, 0, 2]],
      ['10?4 10h2 10y1 10+16 20+20 30+20', [16, 4, 0], '10ret', [16, 0, 4]],
    ] as const) for (const is of UC_IS) {
      const e = await ac(is), ad = `${JSON.stringify(is)} ${olaylar}`;
      await yurut(e, olaylar);
      assert.deepEqual(await urunu(e), once, ad);
      await yurut(e, karar);
      assert.deepEqual(await urunu(e), sonra, `${ad} ${karar}`);
    }
    await defter();
  });

  test('K33: sonraki operasyon önce sayılmışsa OP 20\'nin sonradan girilen sayımı parçanın bugünkü hâliyle girer; karardan sonra bekleyen kalmaz', async () => {
    for (const [olaylar, op20Sonra, urunSonra] of [
      ['10?18 30+1 10h1 10onay 10?1 10ret 20h1 30+1 20+4', [2, 0, 0], [2, 0, 0]],
      ['10?4 30+2 20+3 10onay', [1, 0, 0], [2, 0, 0]], ['10?4 30+2 20+3 10ret', [0, 0, 1], [0, 0, 2]],
      ['10?4 30+2 10ret 20+3', [0, 0, 1], [0, 0, 2]],
    ] as const) for (const is of [{}, { es: true }] as const) {
      const e = await ac(is), ad = `${JSON.stringify(is)} ${olaylar}`;
      await yurut(e, olaylar);
      assert.deepEqual([await op20(), await urunu(e)], [op20Sonra, urunSonra], ad);
    }
    await defter();
  });

  test('K34: "Stoğa girişi sınırlar"da stoğa sonradan giren parça da kararıyla girer; girmemiş olana "stokta bulunamadı" denmez', async () => {
    await t.ayarla('uretim-emirleri.fazla-sayim-stogu', 'sinirla');
    try {
      for (const [olaylar, op20Sonra, urunSonra, sonUyari] of [
        ['10?4 30+2 10ret', [0, 0, 0], [0, 0, 0], []], ['10?4 30+2 10ret 20+3', [0, 0, 1], [0, 0, 2], []],
        ['10?4 30+2 20+3', [0, 1, 0], [0, 2, 0], []], ['10?4 30+2 20+3 10ret', [0, 0, 1], [0, 0, 2], ['3 adet sonraki adıma geçmişti; orada kırmızıya alındı.']],
        ['10?2 20+4 30+4 10?2', [0, 0, 0], [0, 4, 0], []], ['10?2 20+4 30+4 10?2 10ret', [0, 0, 0], [0, 0, 4], GECMIS],
      ] as const) for (const is of [{}, { es: true }] as const) {
        const e = await ac(is), ad = `${JSON.stringify(is)} ${olaylar}`, uyari = await yurut(e, olaylar);
        assert.deepEqual([await op20(), await urunu(e), uyari], [op20Sonra, urunSonra, sonUyari], ad);
      }
      // OP 30'da sayılan 4'ün 2'si stoğa girmedi, giren 2'nin 1'i stoktan çıktı: aranıp bulunamayan 1'dir.
      const eksik = await ac();
      await yurut(eksik, '10?4 20+2 30+4');
      assert.deepEqual(await urunu(eksik), [0, 2, 0]);
      const lot = await t.urunLotu(eksik), yer = (await t.o().vt.tek<{ m: number; k: number }>('SELECT malzeme_id AS m, konum_id AS k FROM stok_bakiye WHERE parti_id = $1 AND miktar > 0', [lot]))!;
      await t.olur(t.istek('yonetici', 'POST', '/stok/cikis', { cikisNedeni: 'numune', aciklama: 'ORN', malzemeId: yer.m, konumId: yer.k, partiId: lot, kaliteDurumu: 'karar_bekliyor', miktar: '1' }));
      assert.deepEqual(await yurut(eksik, '10ret'), [`1 adet sonraki adıma geçmişti; orada kırmızıya alındı. ${BULUNAMADI.replace('4', '1')}`]);
      const e = await ac({ izlenmeyen: true });
      assert.deepEqual(await yurut(e, '10?4 30+2 10ret 20+3'), [], 'izlenmeyen iş');
      assert.deepEqual(await urunu(e), [0, 0, 2], 'izlenmeyen iş');
    } finally { await t.ayarla('uretim-emirleri.fazla-sayim-stogu', null); }
    await defter();
  });
});
