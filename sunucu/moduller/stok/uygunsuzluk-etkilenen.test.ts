// 5385: uygunsuzlukta hangi parçaların etkilendiğini kaliteci seçer; zaten kırmızı olan parça kaydın miktarına sayılır. G ve T numaraları planın kabul
// tablosudur. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import type { EtkilenenSecim } from './etkilenen-cevap-ortak.test.ts';
import { lotuBagla } from './karar-eksisi-ortak.test.ts';
import { etkilenenOrtami } from './uygunsuzluk-etkilenen-ortak.test.ts';

describe('Uygunsuzlukta etkilenen parçalar (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = etkilenenOrtami('stok_uygunsuzluk_etkilenen');
  const { alindi, baslayan, bekler, cikis, dene, emirAc, emirNo, gonder, govdesi, hal, ham, istek, lotNo, malKabul, o, op10, reddedilmis, satiri, sayilan, sec, statu, tamir, yaz, yer, yeniFreze } = t;
  const kod = async (malzemeId: number): Promise<string> => (await o().vt.tek<{ k: string }>('SELECT stok_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [malzemeId]))!.k;
  const yazilan = async (): Promise<(number | string)[]> => Object.values((await o().vt.tek<Record<string, number>>(
    `SELECT (SELECT count(*)::int FROM stok_hareketi) AS h, (SELECT count(*)::int FROM kalite_merkezi_karantina) AS d,
            (SELECT COALESCE(sum(surum), 0)::float FROM kalite_merkezi_belge) AS s, (SELECT count(*)::int FROM kalite_merkezi_belge) AS b`))!);
  const yarisiIslenmis = async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    await op10(e, 20);
    return { e, parti: e.parti, lot: await lotNo(e.parti) };
  };
  test('G1: ilk parçada reddedilen 2 parça için açılan kayıt sorar; kırmızı seçilince stok değişmez, parça kayda sayılır', async () => {
    const { parti, lot } = await reddedilmis();
    const once = await yazilan();
    const c = await dene('orn-g1', { lot, miktar: 2 });
    assert.deepEqual([c.durum, await yazilan()], [409, once], 'sorulunca hiçbir şey yazılmaz');
    assert.match(c.mesaj, /Sayfayı yenileyip yeniden kaydedin/);
    assert.deepEqual(c.soru?.satirlar.map((s) => [s.parca, s.hal, s.enCok]), [['OP 10 bitmiş', 'serbest', '5'], ['İşlenmemiş malzeme', 'serbest', '33'], ['OP 10 bitmiş', 'kirmizi', '2']]);
    assert.match(satiri(c.soru, 'kirmizi').aciklama, /, ilk parçada reddedildi$/);
    assert.deepEqual([c.soru?.lotlar, c.soru?.miktar, c.soru?.onceki, c.soru?.birim], [[lot], '2', null, 'adet']);
    assert.deepEqual(await yaz('orn-g1', { lot, miktar: 2 }, sec(['kirmizi', 2])), { bilgi: `${lot} lotundaki 2 adet zaten kırmızıydı, bu kayda sayıldı; stok değişmedi.` });
    assert.deepEqual([await hal(parti), await sayilan('orn-g1')], [[[33, 0, 0], [5, 0, 2]], [[parti, '2']]]);
    assert.deepEqual((await yazilan()).slice(0, 2), once.slice(0, 2));
  });

  test('G2, G3: bir kırmızı bir sağlam seçilince yalnız sağlam ayrılır; lotun hepsi etkilendiyse sorulmaz', async () => {
    const a = await reddedilmis();
    assert.deepEqual(await yaz('orn-g2', { lot: a.lot, miktar: 2 }, sec(['kirmizi', 1], ['serbest', 1, 'OP 10'])), {
      bilgi: `Stokta bu kayıtla ayrılan: ${a.lot} lotundan 1 adet (OP 10). 1 adet zaten kırmızıydı, bu kayda sayıldı.` });
    assert.deepEqual([await hal(a.parti), await sayilan('orn-g2')], [[[33, 0, 0], [4, 0, 3]], [[a.parti, '1']]]);
    const b = await reddedilmis();
    assert.equal((await dene('orn-g3', { lot: b.lot, miktar: 40 })).durum, 200);
    assert.deepEqual([await hal(b.parti), await sayilan('orn-g3')], [[[0, 0, 33], [0, 0, 7]], [[b.parti, '2']]]);
  });

  test('G4: lotta tek satır varsa sorulmaz: sağlamsa ayrılır, kırmızıysa sayılır', async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 }), lot = await lotNo(e.parti);
    assert.equal((await dene('orn-g4', { lot, miktar: 40 })).durum, 200);
    assert.equal((await dene('orn-g4-b', { lot, miktar: 5 })).durum, 200);
    assert.deepEqual([await ham(e.parti), await sayilan('orn-g4'), await sayilan('orn-g4-b')], [[0, 0, 40], [], [[e.parti, '5']]]);
  });

  test('G5: işlenmiş 20 parçanın 5\'i hatalıysa seçilen onlardır, işlenmemiş malzemeye dokunulmaz', async () => {
    const { parti, lot } = await yarisiIslenmis();
    assert.deepEqual(await yaz('orn-g5', { lot, miktar: 5 }, sec(['serbest', 5, 'OP 10'])), { bilgi: `Stokta bu kayıtla ayrılan: ${lot} lotundan 5 adet (OP 10).` });
    assert.deepEqual(await hal(parti), [[20, 0, 0], [15, 0, 5]]);
    // Miktardan az seçilirse fark söylenir.
    assert.match((await yaz('orn-g5-az', { lot, miktar: 5 }, sec(['serbest', 2, 'İşlenmemiş'])) as { uyari: string }).uyari, /Kayıtta 5 adet yazıyor\. 3 adet ayrılmadı/);
    assert.match((await yaz('orn-g5-hic', { lot, miktar: 5 }, sec(['serbest', 0, 'İşlenmemiş'])) as { uyari: string }).uyari, /lottan parça seçilmedi/);
    assert.deepEqual(await hal(parti), [[18, 0, 2], [15, 0, 5]]);
  });

  test('G6: kararını bekleyen parça seçilebilir; uygunsuzluk kapanınca yeniden bekler', async () => {
    await yeniFreze();
    const e = await baslayan(), lot = await lotNo(e.parti);
    await bekler(e, 3);
    await yaz('orn-g6', { lot, miktar: 3 }, sec(['karar_bekliyor', 3]));
    assert.deepEqual(await hal(e.parti), [[37, 0, 0], [0, 0, 3]]);
    await tamir('orn-g6');
    assert.deepEqual(await hal(e.parti), [[37, 0, 0], [0, 3, 0]]);
  });

  test('G7, T2, T7: yoldaki parça satırdır ama seçilemez; bütün parça yoldaysa sorulmaz, nedeni söylenir', async () => {
    const { e, parti, lot } = await yarisiIslenmis();
    const g = await gonder(e, 20);
    const c = await dene('orn-g7', { lot, miktar: 5 });
    assert.deepEqual(c.soru?.satirlar.map((s) => [s.parca, s.hal, s.enCok]), [['İşlenmemiş malzeme', 'serbest', '20'], ['OP 10 bitmiş', 'yolda', '20']]);
    const y = await dene('orn-g7', { lot, miktar: 5 }, sec(['yolda', 5])(c.soru));
    assert.deepEqual([y.durum, y.mesaj, y.soru], [409, 'Lottaki parçalar bu arada değişti, kayıt yazılmadı. Yeni adetlere bakıp yeniden kaydedin.', c.soru]);
    assert.deepEqual(await yaz('orn-g7', { lot, miktar: 5 }, sec(['serbest', 2])), {
      uyari: `Stokta bu kayıtla ayrılan: ${lot} lotundan 2 adet. Kayıtta 5 adet yazıyor. 3 adet ayrılmadı; lotta başka hatalı parça varsa ayrı uygunsuzluk açın. 20 adet yolda, ayrılmadı; teslim alınınca ayrı uygunsuzluk açın.` });
    await alindi(g, 20);
    assert.deepEqual(await hal(parti), [[18, 0, 2], [20, 0, 0]]);
    const f = await emirAc(35, { adimlar: 2 });
    await op10(f, 35);
    await cikis(f.parti, f.ist.konum, 5, 'serbest', null);
    await gonder(f, 35);
    assert.deepEqual((({ durum, govde }) => [durum, (govde as { uyari?: string }).uyari])(await dene('orn-t7', { lot: await lotNo(f.parti), miktar: 5 })),
      [200, 'Stoktan hiçbir parça ayrılmadı: 35 adet yolda. Teslim alınınca ayrı uygunsuzluk açın.']);
  });

  test('G8: geçersiz cevap reddedilir, hiçbir şey yazılmaz', async () => {
    const { lot } = await reddedilmis(), once = await yazilan();
    const { soru } = await dene('orn-g8', { lot, miktar: 5 });
    const [ham1, red] = [satiri(soru, 'serbest', 'İşlenmemiş').anahtar, satiri(soru, 'kirmizi').anahtar];
    const cevaplar: [EtkilenenSecim, number][] = [
      [[{ anahtar: ham1, miktar: '4' }, { anahtar: red, miktar: '2' }], 409], [[{ anahtar: red, miktar: '3' }], 409], [[{ anahtar: 'yok', miktar: '1' }], 409],
      [[{ anahtar: ham1, miktar: '-1' }], 400], [[{ anahtar: ham1, miktar: '1.2345' }], 400], [[{ anahtar: ham1, miktar: '' }], 400], [[], 400],
      [[{ anahtar: ham1, miktar: '1' }, { anahtar: ham1, miktar: '1' }], 400],
    ];
    for (const [cevap, durum] of cevaplar) assert.equal((await dene('orn-g8', { lot, miktar: 5 }, cevap)).durum, durum, JSON.stringify(cevap));
    assert.deepEqual(await yazilan(), once);
  });

  test('G9: pencere açıkken satırdaki adet azaldıysa yeni adetlerle yeniden sorulur', async () => {
    const { e, parti, lot } = await reddedilmis();
    const { soru } = await dene('orn-g9', { lot, miktar: 5 }), cevap = sec(['serbest', 5, 'OP 10'])(soru);
    await cikis(parti, e.ist.konum, 3, 'serbest', statu.get(10)!);
    const c = await dene('orn-g9', { lot, miktar: 5 }, cevap);
    assert.deepEqual([c.durum, satiri(c.soru, 'serbest', 'OP 10').enCok, satiri(c.soru, 'serbest', 'OP 10').anahtar], [409, '2', cevap[0]!.anahtar]);
    assert.match(c.mesaj, /bu arada değişti/);
  });

  test('kaydı arada başkası değiştirdiyse parça sorulmaz, kaydın değiştiği söylenir', async () => {
    const { lot } = await reddedilmis();
    await yaz('orn-surum', { lot, miktar: 2 }, sec(['kirmizi', 2]));
    const { govde, surum } = await govdesi('orn-surum'), once = await yazilan();
    const c = await istek<{ kod?: string; ayrinti?: unknown }>('yonetici', 'POST', '/kalite-merkezi/kayitlar/ncr/orn-surum/yaz', { govde: { ...govde, miktar: 5 }, surum: surum - 1 });
    assert.equal(c.durum, 409);
    assert.notEqual(c.govde.kod, 'ONAY_GEREKLI');
    assert.deepEqual(await yazilan(), once);
  });

  test('G10, Ş4: aynı anda yazılan çıkış beklenir; kalan yetmezse genel hata değil yeniden soru döner', async () => {
    const { e, parti, lot } = await reddedilmis();
    const { soru } = await dene('orn-g10', { lot, miktar: 5 }), cevap = sec(['serbest', 5, 'OP 10'])(soru);
    let bekleyen: ReturnType<typeof dene> | undefined;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      await db.sorgu('UPDATE stok_bakiye SET miktar = 2 WHERE parti_id = $1 AND konum_id = $2 AND statu_id = $3 AND kalite_durumu = $4', [parti, e.ist.konum, statu.get(10), 'serbest']);
      bekleyen = dene('orn-g10', { lot, miktar: 5 }, cevap);
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    const c = await bekleyen!;
    assert.deepEqual([c.durum, satiri(c.soru, 'serbest', 'OP 10').enCok], [409, '2']);
  });

  test('G10: iki kişi aynı 5 parçayı seçer; biri yazılır, ötekine yeni hâliyle yeniden sorulur', async () => {
    const { parti, lot } = await reddedilmis();
    const [a, b] = [await dene('orn-g10-a', { lot, miktar: 5 }), await dene('orn-g10-b', { lot, miktar: 5 })];
    const c = await Promise.all([dene('orn-g10-a', { lot, miktar: 5 }, sec(['serbest', 5, 'OP 10'])(a.soru)), dene('orn-g10-b', { lot, miktar: 5 }, sec(['serbest', 5, 'OP 10'])(b.soru))]);
    assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409]);
    const { soru } = c.find((x) => x.durum === 409)!;
    assert.deepEqual(soru?.satirlar.filter((s) => s.hal === 'kirmizi').map((s) => s.enCok).sort(), ['2', '5']);
    assert.deepEqual(await hal(parti), [[33, 0, 0], [0, 0, 7]]);
  });

  test('G11, T1, T4: miktar değişince yalnız fark sorulur; kaydın ayırdığı ve saydığı yeniden seçilemez', async () => {
    const { parti, lot } = await reddedilmis();
    await yaz('orn-g11', { lot, miktar: 4 }, sec(['serbest', 3, 'OP 10'], ['kirmizi', 1]));
    const once = await yazilan();
    await yaz('orn-g11', { miktar: 3 }, () => assert.fail('azalan miktar sorulmaz'));
    assert.equal((await yazilan())[0], once[0]);
    const { soru } = await dene('orn-g11', { miktar: 6 });
    assert.deepEqual([soru?.miktar, soru?.onceki, soru?.satirlar.map((s) => [s.parca, s.hal, s.enCok])], ['2', '4', [
      ['OP 10 bitmiş', 'serbest', '2'], ['İşlenmemiş malzeme', 'serbest', '33'], ['OP 10 bitmiş', 'kirmizi', '1'], ['OP 10 bitmiş', 'kendi', '3']]]);
    await yaz('orn-g11', { miktar: 6 }, sec(['kirmizi', 1], ['serbest', 1, 'OP 10']));
    assert.deepEqual([await hal(parti), await sayilan('orn-g11')], [[[33, 0, 0], [1, 0, 6]], [[parti, '2']]]);
  });

  test('miktar azalınca sayılan azalmaz; iletinin söylediği yol sayılanı bırakır ve yeniden sorar', async () => {
    const { parti, lot } = await reddedilmis();
    await yaz('orn-azalan', { lot, miktar: 2 }, sec(['kirmizi', 2]));
    assert.match(JSON.stringify(await yaz('orn-azalan', { miktar: 1 })), /ayrılan ve sayılan 2 adet\. Sayılanı değiştirmek için kapatmadan önce lot no alanını boşaltıp/);
    assert.deepEqual(await sayilan('orn-azalan'), [[parti, '2']]);
    await yaz('orn-azalan', { lot: '' });
    assert.deepEqual(await sayilan('orn-azalan'), []);
    await yaz('orn-azalan', { lot }, sec(['kirmizi', 1]));
    assert.deepEqual([await hal(parti), await sayilan('orn-azalan')], [[[33, 0, 0], [5, 0, 2]], [[parti, '1']]]);
  });

  test('T7: sayılan kırmızı sonradan hurdaya çıksa da sayılmış kalır', async () => {
    const { e, parti, lot } = await reddedilmis();
    await yaz('orn-t7-s', { lot, miktar: 2 }, sec(['kirmizi', 2]));
    await cikis(parti, e.ist.konum, 2, 'red', statu.get(10)!);
    assert.equal((await dene('orn-t7-s', { miktar: 3 })).soru?.miktar, '1');
  });

  test('T6: aynı yerde iki nedenle kırmızı duran parça iki satırdır', async () => {
    const { parti, lot } = await reddedilmis();
    await yaz('orn-t6-a', { lot, miktar: 3 }, sec(['serbest', 3, 'OP 10']));
    const { soru } = await dene('orn-t6-b', { lot, miktar: 4 }), kirmizi = soru!.satirlar.filter((s) => s.hal === 'kirmizi');
    assert.deepEqual(kirmizi.map((s) => [s.enCok, s.aciklama.split(', ').at(-1)]).sort(), [['2', 'ilk parçada reddedildi'], ['3', 'orn-t6-a ile ayrıldı']]);
    await yaz('orn-t6-b', { lot, miktar: 4 }, () => kirmizi.map((s) => ({ anahtar: s.anahtar, miktar: '2' })));
    assert.deepEqual([await hal(parti), await sayilan('orn-t6-b')], [[[33, 0, 0], [2, 0, 5]], [[parti, '2'], [parti, '2']]]);
  });

  test('G12: lot değişince eski lotta sayılan düşer, yeni lottan kaydın bütün miktarı sorulur', async () => {
    const { e, parti, lot } = await reddedilmis(), y = await malKabul(e, '10'), yLot = await lotNo(y);
    await yaz('orn-g12', { lot, miktar: 2 }, sec(['kirmizi', 2]));
    await yaz('orn-g12', { lot: yLot });
    assert.deepEqual([await ham(y), await sayilan('orn-g12')], [[8, 0, 2], []]);
    const { soru } = await dene('orn-g12', { lot });
    assert.deepEqual([soru?.miktar, satiri(soru, 'kirmizi').enCok], ['2', '2']);
    // Aynı lotta parça no ürünün numarasına çevrilince kaydın lotu değişmiş olmaz.
    await yaz('orn-g12-b', { lot, miktar: 2 }, sec(['kirmizi', 2]));
    await yaz('orn-g12-b', { parcaNo: await kod((await o().vt.tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [e.id]))!.m) });
    assert.deepEqual(await sayilan('orn-g12-b'), [[parti, '2']]);
  });

  test('G13, T3: istemcinin gönderdiği sayılan kırmızı yok sayılır, eksik gövde kayıttakini silmez', async () => {
    const { parti, lot } = await reddedilmis(), uydurma = [{ partiId: parti, konumId: 1, statuId: null, tur: 'sayim', sahip: null, neden: null, miktar: '9' }];
    await yaz('orn-g13', { lot, miktar: 2, kirmiziSayilan: uydurma }, sec(['kirmizi', 1], ['serbest', 1, 'OP 10']));
    assert.deepEqual(await sayilan('orn-g13'), [[parti, '1']]);
    await yaz('orn-g13', { tanim: 'ORN çizik' });
    assert.deepEqual(await sayilan('orn-g13'), [[parti, '1']]);
    await yaz('orn-g13', { tanim: 'ORN derin çizik', kirmiziSayilan: undefined });
    assert.deepEqual(await sayilan('orn-g13'), [[parti, '1']]);
    const { govde } = await govdesi('orn-g13'), { sayildi, ...yazilanSayim } = (govde.kirmiziSayilan as Record<string, unknown>[])[0]!;
    assert.ok(Number(sayildi) > 0);
    assert.deepEqual(yazilanSayim, { partiId: parti, konumId: (govde.kirmiziSayilan as { konumId: number }[])[0]!.konumId, statuId: statu.get(10), tur: 'baska', sahip: null, neden: 'ilk_parca', miktar: '1' });
  });

  test('G15: iş emriyle birkaç lot bulununca satır lotla başlar; seçilen lottan ayrılır', async () => {
    // Bir emrin iki lotu ancak malzemeleri ayrıysa olur.
    const { e, parti } = await yarisiIslenmis(), y = await malKabul((await yarisiIslenmis()).e, '10');
    for (const p of [parti, y]) await lotuBagla(o().sahip, p, e.id);
    const emir = await emirNo(e.id), lotlar = [await lotNo(parti), await lotNo(y)];
    const { soru } = await dene('orn-g15', { emir, miktar: 5 });
    assert.deepEqual([...soru!.lotlar].sort(), lotlar);
    assert.deepEqual(soru!.satirlar.map((s) => [s.parca, s.aciklama.split(', ')[0]]), [['OP 10 bitmiş', lotlar[0]], ['İşlenmemiş malzeme', lotlar[0]], [await kod(yer.hm), lotlar[1]]]);
    await yaz('orn-g15', { emir, miktar: 5 }, (s) => [{ anahtar: s.satirlar[2]!.anahtar, miktar: '5' }]);
    assert.deepEqual([await ham(y), await hal(parti)], [[5, 0, 5], [[20, 0, 0], [20, 0, 0]]]);
  });
});
