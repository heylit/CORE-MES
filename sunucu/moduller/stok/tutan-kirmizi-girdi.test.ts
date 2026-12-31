import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import { dilimOzeti, tutanlarTamam } from './tutan-olcum-ortak.test.ts';

// 5563: kırmızı girdiyle yapılan ve ilk parça kararını bekleyen ürün kırmızı durur; kararı parça hareketi doğurmayabilir. Kayıt yalnız verilmemiş kararı bekletir.
describe('5563 kırmızı girdiyle sayılıp kendi kararını bekleyen ürün (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = gecenKararOrtami('stok_tutan_kirmizi');
  const { ac, adimaSay, gecir, kapat, kararVer, o, statu, tamir, uygunsuzlukAc, urunLotu, yer } = t;
  type Is = Awaited<ReturnType<typeof ac>>;
  let sira = 0;
  const yeniKod = (): string => `ORN-TK-${String(sira += 1)}`;
  const urunu = (e: Is): Promise<number> => t.ekle('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [e.id]);
  // Ürünün (son adım değilse ara parçanın) dilimleri; kayıt her adımda stokla birebir uyar, hiçbir bırakma tutmayanı bırakmaz.
  const bak = async (e: Is, beklenen: readonly string[], ne: string, ara = false): Promise<void> => {
    const l = ara ? (await dilimOzeti(o(), yer.hm, { statu, ret: true })).filter((x) => x.startsWith('20:')).map((x) => x.slice(3)) : await dilimOzeti(o(), await urunu(e), { emir: e.id, ret: true });
    assert.deepEqual(l, [...beklenen], ne);
    await tutanlarTamam(o(), ne);
  };
  // OP 10'da 1 sağlam, 2 uygunsuz parça; üçü de OP 20'de sayılır.
  const uygunsuzGirdi = async (adimlar: 2 | 4, k: string): Promise<Is> => {
    const e = await ac({ adimlar });
    await adimaSay(e, 10, 3); await uygunsuzlukAc(k, e.parti, 2, e); await gecir(e, 1); await gecir(e, 2, 'red');
    await adimaSay(e, 20, 3, true);
    return e;
  };

  for (const adimlar of [2, 4] as const) for (const ne of ['onay', 'ret'] as const) {
    const son = ne === 'onay' ? 'birakan' : 'ret', ara = adimlar === 4;
    test(`girdisi uygunsuz, ${ara ? 'ara' : 'son'} operasyon: ${ne} kapanıştan önce`, async () => {
      const k = yeniKod(), e = await uygunsuzGirdi(adimlar, k);
      await bak(e, ['karar_bekliyor 1 [ilk_parca 20:acik]', `red 2 [ilk_parca 20:acik,uygunsuzluk ${k}:acik]`], 'sayım', ara);
      await kararVer(e, 20, ne);
      await bak(e, [...(ne === 'ret' ? ['red 1 [ilk_parca 20:ret]'] : []), `red 2 [ilk_parca 20:${son},uygunsuzluk ${k}:acik]`], 'karar', ara);
      await tamir(k);
      await bak(e, ne === 'onay' ? [] : ['red 1 [ilk_parca 20:ret]', `red 2 [ilk_parca 20:ret,uygunsuzluk ${k}:birakan]`], 'kapanış', ara);
    });
    test(`girdisi uygunsuz, ${ara ? 'ara' : 'son'} operasyon: ${ne} kapanıştan sonra`, async () => {
      const k = yeniKod(), e = await uygunsuzGirdi(adimlar, k);
      await tamir(k);
      await bak(e, ['karar_bekliyor 1 [ilk_parca 20:acik]', `karar_bekliyor 2 [ilk_parca 20:acik,uygunsuzluk ${k}:birakan]`], 'kapanış', ara);
      await kararVer(e, 20, ne);
      await bak(e, ne === 'onay' ? [] : ['red 1 [ilk_parca 20:ret]', `red 2 [ilk_parca 20:ret,uygunsuzluk ${k}:birakan]`], 'karar', ara);
    });
  }

  for (const ne of ['onay', 'ret'] as const) {
    test(`girdisi önceki adımda reddedilmiş: ${ne} hareket doğurmaz, kayda geçer`, async () => {
      const e = await ac({ adimlar: 2 });
      await adimaSay(e, 10, 1); await adimaSay(e, 10, 2, true); await kararVer(e, 10, 'ret'); await gecir(e, 1); await gecir(e, 2, 'red');
      await adimaSay(e, 20, 3, true);
      await bak(e, ['karar_bekliyor 1 [ilk_parca 20:acik]', 'red 2 [ilk_parca 10:ret,ilk_parca 20:acik]'], 'sayım');
      await kararVer(e, 20, ne);
      const reddedilen = ['red 1 [ilk_parca 20:ret]'], iki = `red 2 [ilk_parca 10:ret,ilk_parca 20:${ne === 'onay' ? 'birakan' : 'birakmayan'}]`;
      await bak(e, ne === 'onay' ? [iki] : [...reddedilen, iki], 'karar');
      // Sonra sayılanın kararı öncekine geçmez.
      await adimaSay(e, 10, 1); await gecir(e, 1); await adimaSay(e, 20, 1, true);
      await kararVer(e, 20, ne === 'onay' ? 'ret' : 'onay');
      await bak(e, [...reddedilen, iki], 'ikinci karar');
    });
    test(`girdisi hurda: ${ne}`, async () => {
      const e = await ac({ adimlar: 2 }), k = yeniKod();
      await adimaSay(e, 10, 3); await uygunsuzlukAc(k, e.parti, 2, e); await kapat(k, 'Hurda'); await gecir(e, 1); await gecir(e, 2, 'red');
      await adimaSay(e, 20, 3, true); await kararVer(e, 20, ne);
      await bak(e, ne === 'onay' ? [`red 2 [ilk_parca 20:birakan,uygunsuzluk ${k}:birakmayan]`] : ['red 1 [ilk_parca 20:ret]', `red 2 [ilk_parca 20:ret,uygunsuzluk ${k}:birakmayan]`], 'karar');
    });
  }

  // Gelmeden sayılan parça lotsuzdur; gelince lotuyla yeniden yazılır ve tutanını taşır.
  for (const ne of ['onay', 'ret'] as const) {
    test(`gelmeden sayılan parça lotuna karardan önce kavuşur: ${ne}`, async () => {
      const e = await ac({ adimlar: 4 });
      await adimaSay(e, 10, 4); await adimaSay(e, 20, 2, true);
      await bak(e, ['karar_bekliyor 2 [ilk_parca 20:acik]'], 'sayım', true);
      await gecir(e, 1);
      await bak(e, ['karar_bekliyor 2 [ilk_parca 20:acik]'], 'kısmi teslim', true);
      await gecir(e, 1);
      await bak(e, ['karar_bekliyor 2 [ilk_parca 20:acik]'], 'teslim', true);
      await kararVer(e, 20, ne);
      await bak(e, ne === 'onay' ? [] : ['red 2 [ilk_parca 20:ret]'], 'karar', true);
    });
  }
  test('gelmeden sayılan parça lotuna retten sonra kavuşur', async () => {
    const e = await ac({ adimlar: 4 });
    await adimaSay(e, 10, 3); await adimaSay(e, 20, 1, true); await kararVer(e, 20, 'ret');
    await bak(e, ['red 1 [ilk_parca 20:ret]'], 'ret', true);
    await gecir(e, 1);
    await bak(e, ['red 1 [ilk_parca 20:ret]'], 'teslim', true);
  });
  test('gelmeden sayılan bekleyen parça lotuna kavuştuktan sonra sayım azaltılınca tutması da azalır', async () => {
    const e = await ac({ adimlar: 4 });
    await adimaSay(e, 10, 3); await adimaSay(e, 20, 2, true); await gecir(e, 2);
    await adimaSay(e, 20, -1, true);
    await bak(e, ['karar_bekliyor 1 [ilk_parca 20:acik]'], 'azaltma', true);
    await adimaSay(e, 20, -1, true);
    await bak(e, [], 'ikinci azaltma', true);
  });

  test('iki adımın kararını bekleyen: sonraki adımın onayı verilmiş sayılır, önceki adımın reddi onu geri açmaz', async () => {
    const e = await ac({ adimlar: 2 });
    await adimaSay(e, 10, 2, true); await gecir(e, 2, 'karar_bekliyor'); await adimaSay(e, 20, 2, true);
    await bak(e, ['karar_bekliyor 2 [ilk_parca 10:acik,ilk_parca 20:acik]'], 'sayım');
    await kararVer(e, 20, 'onay');
    await bak(e, ['karar_bekliyor 2 [ilk_parca 10:acik,ilk_parca 20:birakan]'], 'onay');
    await kararVer(e, 10, 'ret');
    await bak(e, ['red 2 [ilk_parca 10:ret,ilk_parca 20:birakan]'], 'ret');
  });

  test('sayım karardan önce azaltılınca tutma da o kadar kalkar', async () => {
    const k = yeniKod(), e = await uygunsuzGirdi(2, k);
    await adimaSay(e, 20, -2, true);
    await bak(e, [`red 1 [ilk_parca 20:acik,uygunsuzluk ${k}:acik]`], 'azaltma');
    await kararVer(e, 20, 'onay');
    await bak(e, [`red 1 [ilk_parca 20:birakan,uygunsuzluk ${k}:acik]`], 'karar');
    await tamir(k);
    await bak(e, [], 'kapanış');
  });

  test('uygunsuz üründe yalnız kendi kararını bekleyen tutulur: karar beklemeyen sayım ilk parça kaydı yazmaz', async () => {
    const e = await ac({ adimlar: 2 }), k = yeniKod();
    await adimaSay(e, 10, 3); await uygunsuzlukAc(k, e.parti, 2, e); await gecir(e, 1); await gecir(e, 2, 'red');
    await adimaSay(e, 20, 3);
    await bak(e, [`red 2 [uygunsuzluk ${k}:acik]`], 'sayım');
    // Ürünün uygunsuzluğu da kendi lotundadır.
    const l = yeniKod();
    await uygunsuzlukAc(l, await urunLotu(e), 1); await tamir(l);
    await bak(e, [`red 2 [uygunsuzluk ${k}:acik]`], 'ikinci uygunsuzluk');
  });
});
