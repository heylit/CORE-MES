// 5385, ikinci dilim: üretimdeki parça hammaddesinin lotunda durur; iş emriyle ya da lot ve ürünün parça nosuyla da bulunur, yalnız emrin payı kadar.
// G numaraları planın kabul tablosudur. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { acikNcrPartileri } from '../kalite-merkezi/disari.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { emirYerleri } from './servis/parca-yeri.ts';
import { hareketYaz } from './sorgular.ts';
import { etkilenenOrtami } from './uygunsuzluk-etkilenen-ortak.test.ts';

describe('Üretimdeki etkilenen parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const t = etkilenenOrtami('stok_uygunsuzluk_etkilenen_uretim');
  const { alindi, basla, baslayan, bekler, bitir, cikis, dene, emirAc, emirNo, gonder, hal, kart, kisi, kolAyir, lotNo, o, op10, say, sayilan, sec, statu, tamir, tx, yaz, yeniFreze, yer } = t;
  const kod = async (malzemeId: number): Promise<string> => (await o().vt.tek<{ k: string }>('SELECT stok_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [malzemeId]))!.k;
  const urunKodu = async (emirId: number): Promise<string> => kod((await o().vt.tek<{ m: number }>('SELECT malzeme_no::int AS m FROM uretim_emri WHERE id = $1', [emirId]))!.m);
  // 40'lık lotta OP 10'u bitmiş 20 parça; ortak ise aynı lottan 5 parça işlemiş ikinci emir.
  const islenmis = async () => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 2 });
    await op10(e, 20);
    return { e, parti: e.parti, lot: await lotNo(e.parti), emir: await emirNo(e.id), urun: await urunKodu(e.id) };
  };
  const ortakLot = async (baskaUrun = false) => {
    const a = await islenmis(), f = await emirAc(5, { ist: a.e.ist, parti: a.parti, adimlar: 2 });
    await op10(f, 5);
    if (baskaUrun) await o().sahip.sorgu('UPDATE uretim_emri SET malzeme_no = $2 WHERE id = $1', [f.id, await kart('mamul')]);
    return { ...a, f, fEmir: await emirNo(f.id), fUrun: await urunKodu(f.id) };
  };
  const payi = async (emirId: number): Promise<Record<string, number>> => {
    const l = (await tx((db) => emirYerleri(db, [emirId]))).get(emirId) ?? [];
    return Object.fromEntries(['serbest', 'karar_bekliyor', 'red'].map((k) => [k, l.filter((y) => y.kalite === k).reduce((n, y) => n + Number(y.miktar), 0)]).filter(([, n]) => n !== 0));
  };

  test('G19: iş emri, ürün no ile ya da ürün no olmadan, üretimdeki parçayı bulur; işlenmemiş malzemeye dokunulmaz', async () => {
    const a = await islenmis();
    assert.deepEqual(await yaz('orn-g19', { emir: a.emir, parcaNo: a.urun, miktar: 4 }), { bilgi: `Stokta bu kayıtla ayrılan: ${a.lot} lotundan 4 adet (OP 10).` });
    assert.deepEqual(await hal(a.parti), [[20, 0, 0], [16, 0, 4]]);
    assert.match(JSON.stringify(await yaz('orn-g19-b', { emir: a.emir, miktar: 1 }, sec(['serbest', 1]))), /bilgi.* 1 adet/);
    assert.deepEqual([await hal(a.parti), await payi(a.e.id)], [[[20, 0, 0], [15, 0, 5]], { serbest: 15, red: 5 }]);
    // Yanlış yazılmış iş emri lotun bütün emirleri sayılmaz.
    assert.equal((await dene('orn-g19-yanlis', { lot: a.lot, emir: 'ORN-YOK', parcaNo: a.urun, miktar: 2 })).soru, null);
    assert.deepEqual(await hal(a.parti), [[20, 0, 0], [15, 0, 5]]);
    // Emrin parçasının tamamından çok yazılırsa yine işlenmemişe geçilmez.
    const b = await islenmis();
    assert.match(JSON.stringify(await yaz('orn-g19-cok', { emir: b.emir, parcaNo: b.urun, miktar: 30 })), /uyari.*20 adet \(OP 10\)\. Kayıtta 30 adet yazıyor\. Üretimde başka parçası yok\./);
    assert.deepEqual(await hal(b.parti), [[20, 0, 0], [0, 0, 20]]);
  });

  test('G19: kararını bekleyen ve sağlam parça birlikteyse sorulur; satırlar yalnız o emrindir', async () => {
    await yeniFreze();
    const e = await baslayan();
    await bekler(e, 3);
    await t.ilkParca(e, 'ret');
    await t.say(e.id, 6);
    const alanlar = { emir: await emirNo(e.id), miktar: 2 };
    const s = (await dene('orn-g19-sor', alanlar)).soru;
    assert.deepEqual(s?.satirlar.map((x) => [x.parca, x.hal, x.enCok]), [['OP 10 bitmiş', 'serbest', '6'], ['OP 10 bitmiş', 'kirmizi', '3']]);
    await yaz('orn-g19-sor', alanlar, sec(['kirmizi', 2]));
    assert.deepEqual(await hal(e.parti), [[31, 0, 0], [6, 0, 3]]);
  });

  test('G20: hammadde lotu ve ürünün parça nosu yazılınca o üründen yapılmış parça bulunur; lot ve iş emri birlikte de', async () => {
    const a = await islenmis();
    await yaz('orn-g20', { lot: a.lot, parcaNo: a.urun, miktar: 4 });
    assert.deepEqual([await hal(a.parti), await payi(a.e.id)], [[[20, 0, 0], [16, 0, 4]], { serbest: 16, red: 4 }]);
    const b = await islenmis();
    await yaz('orn-g20-emir', { lot: b.lot, emir: b.emir, miktar: 4 });
    assert.deepEqual(await hal(b.parti), [[20, 0, 0], [16, 0, 4]]);
    assert.match(JSON.stringify(await yaz('orn-g20-baska', { lot: b.lot, emir: a.emir, miktar: 4 })), /iş emrinin değil/);
    assert.deepEqual(await hal(b.parti), [[20, 0, 0], [16, 0, 4]]);
  });

  test('G21: lotu iki emir paylaşıyorsa yalnız yazılan emrin ya da ürünün parçası ayrılır, ötekinin payı değişmez', async () => {
    const a = await ortakLot(true);
    assert.deepEqual([await payi(a.e.id), await payi(a.f.id)], [{ serbest: 20 }, { serbest: 5 }]);
    await yaz('orn-g21', { emir: a.fEmir, miktar: 9 });
    assert.deepEqual([await payi(a.e.id), await payi(a.f.id), await hal(a.parti)], [{ serbest: 20 }, { red: 5 }, [[15, 0, 0], [20, 0, 5]]]);
    // Öteki emrin kırmızısı bu emrin satırı değildir: tek satır kalır, sorulmaz.
    assert.notEqual(a.urun, a.fUrun);
    assert.equal((await dene('orn-g21-b', { lot: a.lot, parcaNo: a.urun, miktar: 4 })).durum, 200);
    assert.deepEqual([await payi(a.e.id), await payi(a.f.id), await hal(a.parti)], [{ serbest: 16, red: 4 }, { red: 5 }, [[15, 0, 0], [16, 0, 9]]]);
  });

  test('lottan aynı ürünü iki emir işlemişse her emrin parçası ayrı satırdır, seçilen emrinki ayrılır', async () => {
    const a = await ortakLot(), alanlar = { lot: a.lot, parcaNo: a.urun, miktar: 3 };
    const { soru } = await dene('orn-iki-emir', alanlar);
    assert.deepEqual(soru?.satirlar.map((s) => [s.aciklama.split(', ').at(-1), s.enCok]), [[`iş emri ${a.emir}`, '20'], [`iş emri ${a.fEmir}`, '5']]);
    await yaz('orn-iki-emir', alanlar, () => [{ anahtar: soru!.satirlar[1]!.anahtar, miktar: '3' }]);
    assert.deepEqual([await payi(a.e.id), await payi(a.f.id)], [{ serbest: 20 }, { serbest: 2, red: 3 }]);
  });

  test('iki emrin parçası birlikte seçilirse her emirden yazılan kadarı ayrılır', async () => {
    const a = await ortakLot(), alanlar = { lot: a.lot, parcaNo: a.urun, miktar: 7 };
    const { soru } = await dene('orn-iki-emir-birlikte', alanlar);
    await yaz('orn-iki-emir-birlikte', alanlar, () => [{ anahtar: soru!.satirlar[0]!.anahtar, miktar: '4' }, { anahtar: soru!.satirlar[1]!.anahtar, miktar: '3' }]);
    assert.deepEqual([await payi(a.e.id), await payi(a.f.id)], [{ serbest: 16, red: 4 }, { serbest: 2, red: 3 }]);
  });

  test('aynı anda yazılan çıkış beklenir; üretimde kalan kadarı ayrılır', async () => {
    const a = await islenmis();
    let bekleyen: ReturnType<typeof dene> | undefined;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      await db.sorgu('UPDATE stok_bakiye SET miktar = 2 WHERE parti_id = $1 AND konum_id = $2 AND statu_id = $3', [a.parti, a.e.ist.konum, statu.get(10)]);
      bekleyen = dene('orn-kilit', { emir: a.emir, miktar: 4 });
      await kilitteBekleyenler(o().sahip, pid, 1);
    });
    assert.equal((await bekleyen!).durum, 200);
    assert.deepEqual(await hal(a.parti), [[20, 0, 0], [0, 0, 2]]);
  });

  test('G22: üretimden ayrılan parça kapanışta sorulur ve emrine geri döner; sevk engeli genişlemez', async () => {
    const a = await ortakLot();
    await yaz('orn-g22', { emir: a.emir, miktar: 4 });
    assert.deepEqual([...await tx((db) => acikNcrPartileri(db, [a.parti]))], []);
    // Başka kaydın kapanışı, parçası burada duran açık kaydı bekler.
    await yaz('orn-g22-b', { lot: a.lot, miktar: 2 }, sec(['serbest', 2, 'İşlenmemiş']));
    assert.match(String(await tamir('orn-g22-b')), /açık|kalır|kaldı/);
    assert.deepEqual(await payi(a.e.id), { serbest: 16, red: 4 });
    await tamir('orn-g22');
    assert.deepEqual([await payi(a.e.id), await payi(a.f.id)], [{ serbest: 20 }, { serbest: 5 }]);
  });

  test('miktar artınca yalnız fark ayrılır; ayrılan parça hurdaya çıksa da ayrılmış sayılır, iş emri değişince sayılmaz', async () => {
    const a = await islenmis(), konum = a.e.ist.konum, op = statu.get(10)!;
    await yaz('orn-art', { emir: a.emir, miktar: 4 });
    await yaz('orn-art', { miktar: 6 });
    assert.deepEqual(await hal(a.parti), [[20, 0, 0], [14, 0, 6]]);
    await cikis(a.parti, konum, 6, 'red', op);
    await yaz('orn-art', { miktar: 7 });
    assert.deepEqual(await hal(a.parti), [[20, 0, 0], [13, 0, 1]]);
    const b = await islenmis();
    await yaz('orn-art', { emir: b.emir });
    assert.deepEqual([await hal(a.parti), await hal(b.parti)], [[[20, 0, 0], [13, 0, 1]], [[20, 0, 0], [13, 0, 7]]]);
  });

  test('iş emri ya da ürün no aynı lottaki öteki emre çevrilince onun parçası da ayrılır; öncekinden ayrılan kırmızı kalır ve söylenir', async () => {
    const a = await ortakLot(), kirmizilar = async () => [await payi(a.e.id), await payi(a.f.id)];
    await yaz('orn-cevir', { emir: a.emir, miktar: 4 });
    assert.match(JSON.stringify(await yaz('orn-cevir', { emir: a.fEmir })), new RegExp(`ayrılan: ${a.lot} lotundan 4 adet \\(OP 10\\)\\. ${a.lot} lotundan önce ayrılan 4 adet kırmızı kaldı`));
    assert.deepEqual(await kirmizilar(), [{ serbest: 16, red: 4 }, { serbest: 1, red: 4 }]);
    // Yeniden kaydetmek ayırmaz; miktar artınca yalnız fark ayrılır.
    await yaz('orn-cevir', { aciklama: 'ORN' });
    await yaz('orn-cevir', { miktar: 5 });
    assert.deepEqual(await kirmizilar(), [{ serbest: 16, red: 4 }, { red: 5 }]);
    await tamir('orn-cevir');
    assert.deepEqual(await kirmizilar(), [{ serbest: 20 }, { serbest: 5 }]);
    const b = await ortakLot(true);
    await yaz('orn-cevir-urun', { lot: b.lot, parcaNo: b.urun, miktar: 3 });
    await yaz('orn-cevir-urun', { parcaNo: b.fUrun });
    assert.deepEqual([await payi(b.e.id), await payi(b.f.id)], [{ serbest: 17, red: 3 }, { serbest: 2, red: 3 }]);
    // Öteki emrin sayılan kırmızısı da bu emrin miktarına girmez.
    const c = await ortakLot();
    await yaz('orn-cevir-ilk', { emir: c.emir, miktar: 20 });
    await yaz('orn-cevir-say', { emir: c.emir, miktar: 3 });
    assert.deepEqual(await sayilan('orn-cevir-say'), [[c.parti, '3']]);
    await yaz('orn-cevir-say', { emir: c.fEmir });
    assert.deepEqual([await payi(c.f.id), await sayilan('orn-cevir-say')], [{ serbest: 2, red: 3 }, []]);
  });

  test('ana emre birleşmiş kolun parçası ana emrindir: ayrılıp hurdaya çıksa da ana emrin kaydında sayılır', async () => {
    await yeniFreze();
    const e = await emirAc(10);
    await op10(e, 10);
    await alindi(await gonder(e, 10), 10);
    const kol = await kolAyir(e.id, 3);
    await basla(kol);
    await say(kol, 3);
    await bitir(kol);
    const alanlar = { emir: await emirNo(e.id), miktar: 3 };
    await yaz('orn-kol', alanlar, sec(['serbest', 3, 'OP 20']));
    await cikis(e.parti, yer.freze.konum, 3, 'red', statu.get(20)!);
    const { soru, durum } = await dene('orn-kol', { miktar: 4 });
    assert.deepEqual([durum, soru?.onceki, soru?.miktar], [200, undefined, undefined]);
    assert.deepEqual(await hal(e.parti), [[30, 0, 0], [6, 0, 1]]);
  });

  test('emrin parçasının hepsi hurdaya çıkmışsa lot yine kaydındır: ayrılan söylenir', async () => {
    const a = await islenmis(), ayrilan = `Stokta bu kayıtla ayrılan: ${a.lot} lotundan 20 adet`;
    assert.deepEqual(await yaz('orn-hep', { emir: a.emir, miktar: 20 }), { bilgi: `${ayrilan} (OP 10).` });
    await cikis(a.parti, a.e.ist.konum, 20, 'red', statu.get(10)!);
    assert.deepEqual(await yaz('orn-hep', { miktar: 22 }), { uyari: `${ayrilan}. Kayıtta 22 adet yazıyor. Üretimde başka parçası yok.` });
  });

  test('emrin adına taşınmış işlenmemiş malzeme satır değildir', async () => {
    const a = await islenmis(), { id: kisiId } = await kisi('yonetici'), yeri = { malzemeId: yer.hm, partiId: a.parti, statuId: null, kaliteDurumu: 'serbest' as const };
    const kaynak = a.e.ist.konum, hedef = yer.freze.konum;
    await tx(async (db) => {
      await hareketYaz(db, hareket({ tur: 'transfer', malzemeId: yer.hm, partiId: a.parti, partiSecimi: 'kisi', miktar: '5', kisiId, uretimEmriId: a.e.id, kaynakKonumId: kaynak, kaynakKaliteDurumu: 'serbest', hedefKonumId: hedef, hedefKaliteDurumu: 'serbest' }));
      await bakiyeDegistir(db, { ...yeri, konumId: kaynak, fark: -5000n });
      await bakiyeDegistir(db, { ...yeri, konumId: hedef, fark: 5000n });
    });
    assert.ok(((await tx((db) => emirYerleri(db, [a.e.id]))).get(a.e.id) ?? []).some((y) => y.statuId === null), 'emrin adına duran malzeme var');
    assert.equal((await dene('orn-tasinan', { emir: a.emir, miktar: 4 })).durum, 200);
    assert.deepEqual(await hal(a.parti), [[20, 0, 0], [16, 0, 4]]);
  });

  test('miktar boşsa üretimdeki parça ayrılmaz, etkilenen miktar istenir', async () => {
    const a = await islenmis();
    assert.deepEqual(await yaz('orn-bos', { emir: a.emir }), { uyari: 'Stoktan hiçbir parça ayrılmadı: üretimde 20 adet var ama miktar boş. Etkilenen miktarı yazın, hangileri olduğu sorulur.' });
    assert.deepEqual(await hal(a.parti), [[20, 0, 0], [20, 0, 0]]);
    await yaz('orn-bos', { miktar: 3 });
    assert.deepEqual(await hal(a.parti), [[20, 0, 0], [17, 0, 3]]);
  });
});
