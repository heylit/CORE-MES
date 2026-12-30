import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { EtkilenenSecim, EtkilenenSoru } from './etkilenen-cevap-ortak.test.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { dilimOzeti, tutanlarTamam } from './tutan-olcum-ortak.test.ts';

// Uygunsuzluk işlenmiş parçayı etkiler.
const islenmis = (s: EtkilenenSoru): EtkilenenSecim => [{ anahtar: s.satirlar.find((x) => x.parca.endsWith(' bitmiş'))!.anahtar, miktar: s.miktar! }];

// 5563 3b-1b: ilk parça kararını bekleyen ve reddedilen parçanın tutanı, gerçek sayım ve karar akışında. Her adımda kayıt stokla iki yönde karşılaştırılır.
describe('5563 ilk parça kararının tuttuğu parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = gecenKararOrtami('stok_tutan_akis');
  const { ac, adimaSay, bekler, gecir, hurdaSay, kapat, karisik, kararVer, o, statu, tamir, uygunsuzlukAc, yer } = t;
  const ozet = async (hm = yer.hm): Promise<string[]> => dilimOzeti(o(), hm, { statu });
  const urunOzeti = async (e: Emir): Promise<string[]> => dilimOzeti(o(), await t.ekle('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [e.id]), { emir: e.id });
  const tamam = (ne?: string): Promise<void> => tutanlarTamam(o(), ne);
  const tek = (): Promise<Emir> => ac({ opler: [10] });

  test('bekleyen sayımı adım tutar; onay bırakır, ret tutmayı sürdürür, ikinci grubun onayı reddedilene dokunmaz (7, 8, 35)', async () => {
    for (const [ne, kalan] of [['onay', []], ['ret', ['10:red 4 [ilk_parca 10:acik]']]] as const) {
      const e = await tek();
      await bekler(e, 4);
      assert.deepEqual(await ozet(), ['10:karar_bekliyor 4 [ilk_parca 10:acik]']);
      await kararVer(e, 10, ne);
      assert.deepEqual(await ozet(), kalan, ne);
      await adimaSay(e, 10, 3, true);
      await tamam(`${ne}, ikinci grup bekliyor`);
      await kararVer(e, 10, 'onay');
      assert.deepEqual(await ozet(), kalan, `${ne}, ikinci grup onaylandı`);
      await tamam(ne);
    }
  });

  test('uygunsuzluktaki bekleyen parçanın kararı: uygunsuzluğun tutması sürer, kapanışı kendi hükmüyledir (7, Risk G1)', async () => {
    const HUKUM = { Tamir: 'birakan', Hurda: 'birakmayan' } as const;
    for (const mrb of ['Tamir', 'Hurda'] as const) for (const ne of ['onay', 'ret'] as const) {
      const e = await tek(), u = `ORN-IU-${mrb}-${ne}`, ilk = ne === 'onay' ? 'birakan' : 'acik', tekKalan = ne === 'onay' ? [] : ['10:red 1 [ilk_parca 10:acik]'];
      await bekler(e, 4);
      await uygunsuzlukAc(u, e.parti, 3, e, islenmis);
      assert.deepEqual(await ozet(), ['10:karar_bekliyor 1 [ilk_parca 10:acik]', `10:red 3 [ilk_parca 10:acik,uygunsuzluk ${u}:acik]`]);
      await kararVer(e, 10, ne);
      assert.deepEqual(await ozet(), [...tekKalan, `10:red 3 [ilk_parca 10:${ilk},uygunsuzluk ${u}:acik]`]);
      await tamam(`${mrb} ${ne}`);
      if (mrb === 'Tamir') await tamir(u); else await kapat(u, mrb);
      assert.deepEqual(await ozet(), [...tekKalan, ...(mrb === 'Tamir' && ne === 'onay' ? [] : [`10:red 3 [ilk_parca 10:${ilk},uygunsuzluk ${u}:${HUKUM[mrb]}]`])]);
      await tamam(`${mrb} ${ne} kapandı`);
    }
  });

  test('onaysız ilerleyen parçayı ilk adım tutar, sonraki adımın kendi bekleyeni ayrıca tutulur (9)', async () => {
    for (const adimlar of [2, 4] as const) for (const ne of ['onay', 'ret'] as const) {
      const e = await ac({ adimlar });
      // Son adımın sayımı üründür, ara adımınki OP 20 hâlidir.
      const op20 = async (): Promise<string[]> => (adimlar === 2 ? (await urunOzeti(e)) : (await ozet()).filter((x) => x.startsWith('20:')).map((x) => x.slice(3)));
      const op10 = async (): Promise<string[]> => (await ozet()).filter((x) => x.startsWith('10:'));
      await adimaSay(e, 10, 4, true);
      await gecir(e, 3, 'karar_bekliyor');
      await adimaSay(e, 20, 2);
      await adimaSay(e, 20, 1, true);
      assert.deepEqual([await op10(), await op20()], [['10:karar_bekliyor 1 [ilk_parca 10:acik]'], ['karar_bekliyor 1 [ilk_parca 10:acik,ilk_parca 20:acik]', 'karar_bekliyor 2 [ilk_parca 10:acik]']]);
      await tamam(`${String(adimlar)} adım, bekliyor`);
      await kararVer(e, 10, ne);
      if (ne === 'ret') assert.deepEqual([await op10(), await op20()], [['10:red 1 [ilk_parca 10:acik]'], ['red 1 [ilk_parca 10:acik,ilk_parca 20:acik]', 'red 2 [ilk_parca 10:acik]']]);
      else {
        // Parça OP 20'nin kararını bekler; OP 10'un onayı onda görünmez.
        assert.deepEqual([await op10(), await op20()], [[], ['karar_bekliyor 1 [ilk_parca 10:acik,ilk_parca 20:acik]']]);
        await kararVer(e, 20, 'onay');
        assert.deepEqual([await op10(), await op20()], [[], []]);
      }
      await tamam(`${String(adimlar)} adım, ${ne}`);
    }
  });

  test('ikiz iş: "5 say, 2 azalt" ile "3 say" aynı dilimleri verir, iki azaltma yolunda da (14)', async () => {
    for (const adimlar of [2, 4] as const) for (const kendi of [false, true]) for (const kirmizi of [false, true]) {
      const ikiz: string[][][] = [], ne = `${String(adimlar)} adım, ${kendi ? 'kendi kararı' : 'önceki karar'}, ${kirmizi ? 'kırmızı' : 'bekleyen'}`;
      for (const dizi of [[5, -2], [3]]) {
        const e = await ac({ adimlar });
        await adimaSay(e, 10, 7, true);
        await gecir(e, 7, 'karar_bekliyor');
        const son = (): Promise<number> => t.ekle("SELECT count(*)::int AS id FROM stok_hareketi WHERE tur = 'geri_alma' AND uretim_emri_id = $1", [e.id]);
        await adimaSay(e, 20, dizi[0]!, kendi);
        if (kirmizi) await kararVer(e, 10, 'ret');
        for (const n of dizi.slice(1)) await adimaSay(e, 20, n, kendi);
        if (dizi.length > 1) assert.equal((await son()) > 0, adimlar === 2, `${ne}: ürün girişi geri alınır, ara adım geri çevrilir`);
        const once = [await ozet(), await urunOzeti(e)];
        await tamam(ne);
        await adimaSay(e, 20, 2, kendi);
        ikiz.push([...once, await ozet(), await urunOzeti(e)]);
        await tamam(`${ne}, 2 daha`);
      }
      assert.deepEqual(ikiz[0], ikiz[1], ne);
      assert.ok(ikiz[0]!.flat().length > 0, 'karşılaştırılan dilim vardır');
    }
  });

  test('sağlam ve bekleyen birlikte sayılıp azaltılır, karar sonra gelir: her tutan yalnız kendi adedindedir (10)', async () => {
    for (const adimlar of [2, 4] as const) for (const ne of ['onay', 'ret'] as const) {
      const e = await karisik({ adimlar });
      await adimaSay(e, 20, 5);
      await tamam('sayıldı');
      await adimaSay(e, 20, -2);
      await tamam('azaltıldı');
      await kararVer(e, 10, ne);
      await tamam(ne);
      await adimaSay(e, 20, -3);
      await tamam(`${ne}, bütünü azaltıldı`);
      assert.deepEqual(await ozet(), ne === 'onay' ? [] : ['10:red 4 [ilk_parca 10:acik]']);
    }
  });

  test('kayıt işlenmeden biriken bütün adımlar, adım adım işlenenle aynı sonucu verir (27)', async () => {
    const son: string[][] = [];
    for (const arada of [true, false]) {
      const e = await karisik({ adimlar: 4 }), isle = async (): Promise<void> => { if (arada) await tamam(); };
      await adimaSay(e, 20, 5); await isle();
      await adimaSay(e, 20, -1); await isle();
      await uygunsuzlukAc(`ORN-SK-${String(arada)}`, e.parti, 2, e, islenmis); await isle();
      await kararVer(e, 10, 'ret'); await isle();
      await adimaSay(e, 20, -1); await isle();
      await kapat(`ORN-SK-${String(arada)}`, 'Hurda');
      son.push((await ozet()).map((x) => x.replace(/ORN-SK-\w+/, 'ORN-SK')));
      await tamam();
    }
    assert.deepEqual(son[0], son[1]);
  });

  test('tutulan parça yoldayken: karar yoldakini de tutar ya da bırakır, reddedilen teslim parçayı tutanıyla geri verir (28)', async () => {
    for (const ne of ['onay', 'ret'] as const) {
      const e = await tek();
      await bekler(e, 4);
      const yolda = await t.gonder(e, 3, { kaliteDurumu: 'karar_bekliyor' });
      await tamam('yolda');
      await kararVer(e, 10, ne);
      await tamam(`yoldayken ${ne}`);
      await t.olur(t.istek('alan', 'POST', `/stok/teslimler/${String(yolda.id)}/reddet`, { surum: await t.ekle('SELECT surum AS id FROM stok_teslim WHERE id = $1', [yolda.id]), neden: 'ORN' }));
      await tamam(`${ne}, teslim reddedildi`);
    }
  });

  test('reddedilen parça hurdaya çıkar, dilimi gider', async () => {
    const e = await tek();
    await bekler(e, 4);
    await kararVer(e, 10, 'ret');
    await t.elleDus(e, 3, 'red');
    assert.deepEqual(await ozet(), ['10:red 1 [ilk_parca 10:acik]']);
    await hurdaSay(e, 10, 1);
    await tamam();
  });
});
