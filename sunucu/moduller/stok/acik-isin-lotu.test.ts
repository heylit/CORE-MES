import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { BaskaIsOnayi, BaskaIsPayi, HareketCevabi, MalzemeIstegiCevabi, SepetCevabi, SepetTeslimEtCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Dizi } from './elle-payi-ortak.test.ts';
import { hataliElleOrtami } from './hatali-parca-elle-ortak.test.ts';
import { isinLotuYollari, onayi, YOLLAR, type Mesajli, type Verilis } from './isin-lotu-yollari-ortak.test.ts';
import type { Cevap } from './kendi-lotu-ortak.test.ts';
import { kaliteDegistir } from './servis/hareket.ts';

// 5594 dilim 2b (kullanıcı 30.12, "Sorsun, onaylanınca gitsin"): süren işin depodaki ham maddesi başka işe verilirken sorulur. B numaraları kabul
// maddeleridir. Veriler uydurmadır.
const SORAN = YOLLAR.filter((y) => y !== 'liste' && y !== 'karta-donustur');
type Yanit = { durum: number; govde: { mesaj?: string; ayrinti?: { baskaIs?: BaskaIsPayi[] }; hareketIdler?: number[]; fis?: { id: number } } };

describe('stok: süren işin depodaki lotu başka işe (gerçek PostgreSQL)', { timeout: 900_000 }, () => {
  const t = hataliElleOrtami('stok_acik_lot', { lotlu: true });
  const {
    s, goz, gonder, bekleyenIs, bekle, dagit, ayrilan, yanlisAyir, partisi, oldu, teslimAl, depoda, kabul, eksi, firma, musterisi, musteriLotuDepoda, kapat, istasyonu, lotlari, isinkiler, soy, iste, listeAc, ver,
  } = isinLotuYollari(t);
  before(() => t.kisiEkle('depocu', 'depo'));

  const kurulum = async (miktar = '45'): Promise<{ a: Dizi; b: Dizi }> => { const a = await depoda(miktar); return { a, b: await bekleyenIs(a.ham) }; };
  const noOku = async (e: number): Promise<string> => (await s().tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [e]))!.n;
  const sorulan = (c: Pick<Verilis, 'soru'>): [number, number][] => (c.soru ?? []).map((x) => [x.uretimEmriId, Number(x.miktar)]);
  // Stok ve emir tablolarının satır satır özeti.
  const ozet = async (): Promise<Record<string, string>> => {
    const adlar = await s().sorgu<{ ad: string }>("SELECT table_name AS ad FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND (table_name LIKE 'stok%' OR table_name LIKE 'uretim_emr%' OR table_name LIKE 'bildirim%') ORDER BY 1");
    const l: Record<string, string> = {};
    for (const { ad } of adlar) l[ad] = (await s().tek<{ h: string }>(`SELECT count(*)::text || ':' || coalesce(md5(string_agg(x::text, '|' ORDER BY x::text)), '') AS h FROM "${ad}" x`))!.h;
    return l;
  };
  const sarf = async (a: Dizi, b: Dizi | null, miktar: string, ek: object = {}): Promise<Verilis & { hareket: number | null }> => {
    const [konumId, partiId] = [await goz(), await partisi(a.ham, await goz(), a.id)];
    const yolla = async (onay?: BaskaIsOnayi): Promise<Verilis & { hareket: number | null }> => {
      const c: Yanit = await t.istek<Yanit['govde']>('yonetici', 'POST', '/stok/cikis', { malzemeId: a.ham, konumId, partiId, miktar, cikisNedeni: 'uretime_sarf', ...(b === null ? {} : { uretimEmriId: b.id }), ...(onay === undefined ? {} : { baskaIsOnayi: onay }), ...ek });
      return { durum: c.durum, mesaj: c.govde.mesaj ?? '', soru: c.govde.ayrinti?.baskaIs ?? null, onayla: yolla, hareket: c.govde.hareketIdler?.[0] ?? null };
    };
    return yolla();
  };
  const durumu = async (a: Dizi, b: Dizi) => [await isinkiler(a.ham, a.id), await isinkiler(a.ham, b.id)];

  for (const yol of SORAN) {
    test(`B1, B2: ${yol}: onaysız hiçbir şey yazılmaz; onayla verilen kısım B'nin lotu olur`, async () => {
      for (const [miktar, kalan] of [['45', 0], ['20', 25]] as const) {
        const { a, b } = await kurulum();
        const c = await ver(yol, a, b, miktar);
        assert.deepEqual([c.durum, sorulan(c)], [409, [[a.id, Number(miktar)]]], c.mesaj);
        assert.match(c.mesaj, new RegExp(`Bu malzemenin .*${miktar}.* ${await noOku(a.id)} için depoda duruyor\\. (Gönderirseniz|Alırsanız|Verirseniz) o iş eksik kalır\\.`, 'u'));
        assert.deepEqual([await durumu(a, b), await soy(a.ham)], [[[45], []], []]);
        const once = await ozet();
        const yine = await c.onayla();
        assert.equal(yine.durum, 409);
        assert.deepEqual(await ozet(), once, 'onaysız istek hiçbir tabloya yazmaz');
        // Onay aynı gönderimin kimliğiyle gelir; soru cevabı tekrar dönmez, yazar.
        const d = await yine.onayla(onayi(yine));
        assert.equal(d.durum, 200, d.mesaj);
        const [eski, yeni, ...baska] = await lotlari(a.ham);
        assert.deepEqual([eski!.is, eski!.m, yeni!.is, yeni!.m, baska], [a.id, kalan, b.id, Number(miktar), []]);
        assert.deepEqual(await soy(a.ham), [{ ust: eski!.id, alt: yeni!.id, tur: 'devir', m: Number(miktar) }]);
        assert.deepEqual([await t.toplam(a.ham), await eksi(a.ham)], [45, 0]);
        const no = await noOku(a.id);
        const notlar = await s().sorgu<{ n: string | null }>("SELECT aciklama AS n FROM stok_teslim WHERE malzeme_id = $1 AND uretim_emri_id = $2 UNION ALL SELECT aciklama FROM stok_hareketi WHERE malzeme_id = $1 AND uretim_emri_id = $2 AND tur = 'transfer'", [a.ham, b.id]);
        assert.ok(notlar.some((x) => x.n?.startsWith(`${no} için depoda duruyordu`)), JSON.stringify(notlar));
        // Aynı istek üçüncü kez ikinci lot doğurmaz.
        await d.onayla(onayi(yine));
        assert.equal((await lotlari(a.ham)).length, 2);
        // Verilen kadar yeni malzeme gelince A'nın tamamı yine karşılanır. Ayrılan, işin daha almadığı kendi lotunu da sayar.
        await bekle(a.id, 1);
        await kabul(a.ham, miktar);
        await dagit(a.ham);
        assert.deepEqual(await ayrilan(a.ham, a.id, b.id), [45, Number(miktar)]);
      }
    });
  }
  test('B3: ihtiyacından fazlası sorulmaz, aşan kısım sorulur; hepsini sayan iş eksik kalmaz', async () => {
    const { a, b } = await kurulum('60');
    const c = await ver('teslim', a, b, '15');
    assert.equal(c.durum, 200, c.mesaj);
    const d = await ver('teslim', a, b, '20');
    assert.deepEqual([d.durum, sorulan(d)], [409, [[a.id, 20]]]);
    const y = await kurulum('60');
    assert.deepEqual(sorulan(await ver('teslim', y.a, y.b, '25')), [[y.a.id, 10]], 'yalnız eksilen');
    const sayan = await depoda('15');
    await t.lotluVer(sayan.id, sayan.ham, '45');
    await t.basla(sayan.id);
    await t.sayimYaz(sayan.id, 8);
    const e = await ver('teslim', sayan, await bekleyenIs(sayan.ham), '15');
    assert.deepEqual([e.durum, (await s().tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [sayan.id]))!.d], [200, 'basladi'], e.mesaj);
  });
  test('B3: ihtiyacında bu malzeme olmayan işte (muadil) verilenin tamamı sorulur', async () => {
    const { a, b } = await kurulum('60');
    await s().sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE malzeme_no = $2 AND is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [a.id, a.ham]);
    assert.deepEqual(sorulan(await ver('teslim', a, b, '15')), [[a.id, 15]]);
  });
  test('B4: A için ayrıca ayrılmış malzeme varsa ve stok yetiyorsa sorulmaz', async () => {
    const { a, b } = await kurulum();
    await kabul(a.ham, '45');
    await yanlisAyir(a.ham, a.id, 45);
    const c = await ver('teslim', a, b, '45');
    assert.equal(c.durum, 200, c.mesaj);
    assert.deepEqual(await ayrilan(a.ham, a.id), [45]);
  });
  test('B4: B kendisine ayrılmış malzeme dururken A\'nın lotunu alırsa ikisini birden tutmaz, serbest kalan A\'ya ayrılır', async () => {
    const { a, b } = await kurulum();
    await kabul(a.ham, '45');
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
    const c = await ver('teslim', a, b, '45');
    assert.equal((await c.onayla(onayi(c))).durum, 200);
    // Ayrılan, sayılana kadar kendi lotunun karşılığı olarak durur (5568).
    assert.deepEqual(await ayrilan(a.ham, b.id), [45]);
    await bekle(a.id, 1);
    await dagit(a.ham);
    // İkisi birlikte stoğu aşmaz.
    assert.deepEqual([await ayrilan(a.ham, a.id, b.id), await t.toplam(a.ham)], [[45, 45], 90]);
    assert.deepEqual(await isinkiler(a.ham, b.id), [45]);
  });
  test('B5: onay görülen iş ve miktar kadardır; arada artmışsa ya da başka işinse yeniden sorulur', async () => {
    const { a, b } = await kurulum('60');
    const c = await ver('teslim', a, b, '25');
    assert.deepEqual(sorulan(c), [[a.id, 10]]);
    await s().sorgu('UPDATE stok_bakiye SET miktar = 50 WHERE parti_id = $1 AND miktar > 0', [await partisi(a.ham, await goz(), a.id)]);
    const d = await c.onayla(onayi(c));
    assert.deepEqual([d.durum, sorulan(d)], [409, [[a.id, 20]]]);
    assert.equal((await d.onayla([{ uretimEmriId: b.id, miktar: '20' }])).durum, 409);
    assert.deepEqual(await durumu(a, b), [[50], []]);
    assert.equal((await d.onayla(onayi(d))).durum, 200);
  });
  test('B5: pencere açıkken A kapanırsa sorusuz geçer; lot biterse ya da B kapanırsa ret', async () => {
    const biri = await kurulum();
    const c = await ver('teslim', biri.a, biri.b, '45');
    await kapat(biri.a.id);
    assert.equal((await c.onayla()).durum, 200);
    const iki = await kurulum();
    const d = await ver('teslim', iki.a, iki.b, '45');
    oldu(await gonder(iki.a, { kaynak: await goz(), hedef: iki.a.konum, miktar: '45', lotSahibi: iki.a.id }));
    assert.ok([400, 409].includes((await d.onayla(onayi(d))).durum));
    assert.deepEqual(await durumu(iki.a, iki.b), [[45], []]);
    const uc = await kurulum();
    const e = await ver('teslim', uc.a, uc.b, '45');
    await kapat(uc.b.id);
    const f = await e.onayla(onayi(e));
    assert.ok([400, 409].includes(f.durum) && f.soru === null, JSON.stringify(f));
    assert.deepEqual(await durumu(uc.a, uc.b), [[45], []]);
  });
  test('B6: kırmızı, karar bekleyen, şartlı, yoldaki lot ve başka işe ayrılmış malzeme sorulmadan reddedilir', async () => {
    for (const hedef of ['red', 'karar_bekliyor', 'sartli'] as const) {
      const { a, b } = await kurulum();
      const [konumId, partiId] = [await goz(), await partisi(a.ham, await goz(), a.id)];
      await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: a.ham, konumId, partiId, statuId: null, kaynak: 'serbest', hedef, miktar: 45_000n, uretimEmriId: a.id, aciklama: 'ORN karar' }));
      for (const kalite of [undefined, hedef]) {
        const c = await t.istek<Yanit['govde']>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: a.ham, miktar: '45', statuId: null, partiId, ...(kalite === undefined ? {} : { kaliteDurumu: kalite }),
          kaynak: { konumId }, hedef: { istasyonId: await istasyonu(b.konum) }, uretimEmriId: b.id, kartOnayi: true, birak: false, not: null, kaynakKimligi: randomUUID(), baskaIsOnayi: [{ uretimEmriId: a.id, miktar: '45' }] });
        assert.ok([400, 409].includes(c.durum) && c.govde.ayrinti?.baskaIs === undefined, `${hedef}: ${JSON.stringify(c.govde)}`);
      }
      assert.deepEqual(await durumu(a, b), [[45], []], hedef);
    }
    const yolda = await kurulum();
    oldu(await gonder(yolda.a, { kaynak: await goz(), hedef: yolda.a.konum, miktar: '45', lotSahibi: yolda.a.id }));
    const y = await ver('teslim', yolda.a, yolda.b, '45');
    assert.ok(y.durum !== 200 && y.soru === null, JSON.stringify(y));
    for (const yol of SORAN) {
      const { a, b } = await kurulum();
      await yanlisAyir(a.ham, (await bekleyenIs(a.ham)).id, 45);
      const c = await ver(yol, a, b, '45');
      assert.ok([400, 409].includes(c.durum) && c.soru === null, `${yol}: ${JSON.stringify(c)}`);
      assert.match(c.mesaj, /ayrılmamış 0 var|ayrılmış/u, yol);
      assert.deepEqual(await durumu(a, b), [[45], []], yol);
    }
  });
  test('B6, 5459: müşterinin malı başka müşterinin işine sorulmadan reddedilir, kendi öteki işine sorularak gider', async () => {
    const f = await firma();
    for (const yol of SORAN) {
      const a = await musteriLotuDepoda(f);
      for (const musteri of [await firma(), null]) {
        const b = await bekleyenIs(a.ham);
        if (musteri !== null) await musterisi(b.id, musteri);
        const c = await ver(yol, a, b, '45');
        assert.ok([400, 409].includes(c.durum) && c.soru === null, `${yol} ${String(musteri)}: ${JSON.stringify(c)}`);
        await s().sorgu('DELETE FROM stok_sepet_satiri WHERE malzeme_id = $1', [a.ham]);
        await s().sorgu('UPDATE stok_bakiye SET konum_id = $2 WHERE malzeme_id = $1 AND miktar > 0', [a.ham, await goz()]);
      }
      const d = await bekleyenIs(a.ham);
      await musterisi(d.id, f);
      const c = await ver(yol, a, d, '20');
      assert.deepEqual(sorulan(c), [[a.id, 20]], `${yol}: ${c.mesaj}`);
      const e = await c.onayla(onayi(c));
      assert.equal(e.durum, 200, e.mesaj);
      const sahipler = await s().sorgu<{ is: number; sahip: number | null; m: number }>(`SELECT p.uretim_emri_id AS is, o.sahip_firma_id AS sahip, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
        LEFT JOIN stok_parti_sahibi o ON o.parti_id = p.id WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2 ORDER BY 1`, [a.ham]);
      assert.deepEqual(sahipler, [{ is: a.id, sahip: f, m: 25 }, { is: d.id, sahip: f, m: 20 }], yol);
    }
  });
  test('B7: iş kendi koluna sorulmadan verir; bölünen işte her lot, durduğu işin adıyla sorulur', async () => {
    const a = await depoda();
    const kol: Dizi = { ...a, id: await t.kolAyir(a.id, 1, 4) };
    const c = await ver('teslim', a, kol, '20');
    assert.equal(c.soru, null, c.mesaj);
    const y = await depoda();
    const kolu: Dizi = { ...y, id: await t.kolAyir(y.id, 1, 4) }, b = await bekleyenIs(y.ham);
    for (const [is, m] of [[y, 25], [kolu, 20]] as const) {
      const d = await ver('teslim', is, b, String(m));
      assert.deepEqual(sorulan(d), [[is.id, m]], d.mesaj);
    }
  });
  test('B9: kendiliğinden seçim süren işin lotunu almaz; hazırlık listesi ve karta dönüştürme bugünkü gibi reddeder', async () => {
    for (const yol of ['liste', 'karta-donustur'] as const) {
      const { a, b } = await kurulum();
      const c = await ver(yol, a, b, '45');
      assert.ok([400, 409].includes(c.durum) && c.soru === null, `${yol}: ${JSON.stringify(c)}`);
      assert.deepEqual(await durumu(a, b), [[45], []], yol);
    }
  });
  test('B10: "Üretime sarf" sorar; onayla stoktan düşer, notunda A yazar; geri alınınca malzeme A\'nın lotuna döner', async () => {
    const { a, b } = await kurulum();
    const c = await sarf(a, b, '20');
    assert.deepEqual([c.durum, sorulan(c)], [409, [[a.id, 20]]]);
    assert.match(c.mesaj, /için depoda duruyor\. Verirseniz o iş eksik kalır\./u);
    const once = await ozet();
    await sarf(a, b, '20');
    assert.deepEqual(await ozet(), once);
    const d = await c.onayla(onayi(c)) as Awaited<ReturnType<typeof sarf>>;
    assert.equal(d.durum, 200, d.mesaj);
    assert.deepEqual([await durumu(a, b), await t.toplam(a.ham)], [[[25], []], 25]);
    assert.ok((await s().tek<{ n: string }>('SELECT aciklama AS n FROM stok_hareketi WHERE id = $1', [d.hareket]))!.n.startsWith(`${await noOku(a.id)} için depoda duruyordu`));
    const g = await t.istek<Mesajli<HareketCevabi>>('yonetici', 'POST', `/stok/hareketler/${String(d.hareket)}/geri-al`, {});
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual([await isinkiler(a.ham, a.id), await t.toplam(a.ham)], [[45], 45]);
    await dagit(a.ham);
    assert.deepEqual(await ayrilan(a.ham, b.id), [0], 'geri dönen malzeme yine A\'nındır');
  });
  test('B10: emirsiz çıkış, işin kendisine sarf, fire ve istasyondaki malzeme sorulmaz; ihtiyaçtan fazlası da', async () => {
    const { a, b } = await kurulum();
    for (const [ne, is, ek] of [['fire', b, { cikisNedeni: 'fire' }], ['emirsiz fire', null, { cikisNedeni: 'fire' }], ['kendisi', a, {}]] as const) {
      const c = await sarf(a, is, '5', ek);
      assert.equal(c.durum, 200, `${ne}: ${c.mesaj}`);
    }
    const y = await kurulum('60');
    assert.equal((await sarf(y.a, y.b, '15')).durum, 200);
    const ist = await t.kur({ stok: '45' });
    const c = await sarf(ist, await bekleyenIs(ist.ham), '5', { konumId: ist.konum, partiId: await partisi(ist.ham, ist.konum, ist.id) });
    assert.equal(c.durum, 200, c.mesaj);
  });
  test('B10: şartlı lot sarfta sorulur; müşteri malı ve başka işe ayrılmış malzeme onayla da çıkmaz; yetkisiz kişi onayla da çıkaramaz', async () => {
    const { a, b } = await kurulum();
    const partiId = await partisi(a.ham, await goz(), a.id);
    await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: a.ham, konumId: a.konum, partiId, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 45_000n, uretimEmriId: a.id, aciklama: 'ORN karar' })).catch(async () => {
      const konumId = await goz();
      await t.tx((db) => kaliteDegistir(db, t.yonetici(), { malzemeId: a.ham, konumId, partiId, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 45_000n, uretimEmriId: a.id, aciklama: 'ORN karar' }));
    });
    const c = await sarf(a, b, '20', { kaliteDurumu: 'sartli' });
    assert.deepEqual(sorulan(c), [[a.id, 20]], c.mesaj);
    const f = await firma();
    const m = await musteriLotuDepoda(f);
    const baska = await bekleyenIs(m.ham);
    const d = await sarf(m, baska, '20', { baskaIsOnayi: [{ uretimEmriId: m.id, miktar: '20' }] });
    assert.ok([400, 409].includes(d.durum) && d.soru === null, JSON.stringify(d));
    const y = await kurulum();
    await yanlisAyir(y.a.ham, (await bekleyenIs(y.a.ham)).id, 45);
    const e = await sarf(y.a, y.b, '20', { baskaIsOnayi: [{ uretimEmriId: y.a.id, miktar: '20' }] });
    assert.ok([400, 409].includes(e.durum) && e.soru === null, JSON.stringify(e));
    const z = await t.istek<Yanit['govde']>('operator', 'POST', '/stok/cikis', { malzemeId: y.a.ham, konumId: await goz(), partiId: null, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId: y.b.id, baskaIsOnayi: [{ uretimEmriId: y.a.id, miktar: '1' }] });
    assert.equal(z.durum, 403);
  });
  test('B11: sepetten sarfta iki malzeme tek soruda adıyla sorulur; biri onaysızsa hiçbiri yazılmaz', async () => {
    const [x, y] = [await depoda(), await depoda()];
    const b = await bekleyenIs(x.ham);
    await s().sorgu('DELETE FROM stok_sepet_satiri');
    for (const [a, miktar] of [[x, '20'], [y, '10']] as const) {
      const c = await t.istek<Mesajli<SepetCevabi>>('yonetici', 'POST', '/stok/sepet/satir-ekle', { malzemeId: a.ham, kaynakKonumId: await goz(), partiId: await partisi(a.ham, await goz(), a.id), miktar });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    const dus = (onay?: BaskaIsOnayi): Promise<Yanit> => t.istek<Yanit['govde']>('yonetici', 'POST', '/stok/sepet/stoktan-dus', { cikisNedeni: 'uretime_sarf', uretimEmriId: b.id, aciklama: '', ...(onay === undefined ? {} : { baskaIsOnayi: onay }) });
    const c = await dus();
    const soru = c.govde.ayrinti?.baskaIs ?? [];
    const sirali = [...soru].sort((p, q) => p.uretimEmriId - q.uretimEmriId);
    assert.deepEqual([c.durum, sirali.map((i) => [i.uretimEmriId, Number(i.miktar), i.malzemeId])], [409, [[x.id, 20, x.ham], [y.id, 10, y.ham]]]);
    for (const i of soru) assert.ok(typeof i.malzemeAd === 'string' && c.govde.mesaj!.includes(i.malzemeAd), c.govde.mesaj);
    assert.match(c.govde.mesaj!, /bu işler eksik kalır/u);
    const onay = onayi({ soru });
    assert.equal((await dus(onay.slice(0, 1))).durum, 409);
    assert.equal((await dus(onay.map(({ malzemeId: _, ...o }) => o))).durum, 409, 'malzemesi yazılmamış onay iki malzemede geçmez');
    assert.deepEqual([await isinkiler(x.ham, x.id), await isinkiler(y.ham, y.id)], [[45], [45]]);
    const d = await dus(onay);
    assert.equal(d.durum, 200, d.govde.mesaj);
    assert.deepEqual([await isinkiler(x.ham, x.id), await isinkiler(y.ham, y.id)], [[25], [35]]);
  });
  test('B12: aynı lotu iki iş, onayla, aynı anda; 20 tur: fazlası verilmez, eksi ve kilitlenme yok', async () => {
    const kilit = async () => (await s().tek<{ n: number }>('SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()'))!.n;
    const once = await kilit();
    for (let n = 0; n < 20; n += 1) {
      const { a, b } = await kurulum();
      const c = await bekleyenIs(a.ham);
      const [p, q] = [await ver('teslim', a, b, '30'), await ver('teslim', a, c, '30')];
      const l = await Promise.all([p.onayla(onayi(p)), q.onayla(onayi(q)), p.onayla(onayi(p))]);
      assert.equal(l.filter((x) => x.durum === 200).length === 0, false);
      const lotlar = (await lotlari(a.ham)).map((x) => x.m);
      assert.deepEqual([lotlar, await eksi(a.ham), await t.toplam(a.ham)], [[15, 30], 0, 45], JSON.stringify(l.map((x) => x.mesaj)));
    }
    assert.equal(await kilit(), once);
  });
  test('B12: iki araba aynı iki işin lotlarını ters sırayla bırakır; 20 tur: kilitlenme yok, toplam aynı', async () => {
    const kilit = async () => (await s().tek<{ n: number }>('SELECT deadlocks::int AS n FROM pg_stat_database WHERE datname = current_database()'))!.n;
    await s().sorgu('DELETE FROM stok_sepet_satiri');
    const once = await kilit();
    for (let n = 0; n < 20; n += 1) {
      const isler = [await depoda(), await depoda()];
      const arabalar: { kim: string; satirlar: { satirId: number; hedef: { istasyonId: number }; baskaIsOnayi: BaskaIsOnayi }[] }[] = [];
      for (const [kim, sira] of [['yonetici', [0, 1]], ['depocu', [1, 0]]] as const) {
        const satirlar: (typeof arabalar)[number]['satirlar'] = [];
        for (const i of sira) {
          const a = isler[i]!, b = await bekleyenIs(a.ham);
          const c = await t.istek<Mesajli<SepetCevabi>>(kim, 'POST', '/stok/sepet/satir-ekle', { malzemeId: a.ham, kaynakKonumId: await goz(), partiId: await partisi(a.ham, await goz(), a.id), miktar: '20', istekId: (await iste(b, '20')).id });
          assert.equal(c.durum, 200, JSON.stringify(c.govde));
          satirlar.push({ satirId: c.govde.satirlar.find((x) => x.malzemeId === a.ham)!.id, hedef: { istasyonId: await istasyonu(b.konum) }, baskaIsOnayi: [{ uretimEmriId: a.id, miktar: '20' }] });
        }
        arabalar.push({ kim, satirlar });
      }
      const l = await Promise.all(arabalar.map((x) => t.istek<Mesajli<SepetTeslimEtCevabi>>(x.kim as 'yonetici', 'POST', '/stok/sepet/gonder', { satirlar: x.satirlar, kaynakKimligi: randomUUID() })));
      for (const x of l) assert.deepEqual([x.durum, x.govde.kalanlar], [200, []], JSON.stringify(x.govde));
      for (const a of isler) assert.deepEqual([(await lotlari(a.ham)).map((x) => x.m), await eksi(a.ham)], [[5, 20, 20], 0]);
    }
    assert.equal(await kilit(), once);
  });
  test('B12: lot verilirken A\'nın kolu sayar; 10 tur: sonuç iki sıradan birinin sonucudur, eksi yok', async () => {
    for (let n = 0; n < 10; n += 1) {
      const a = await depoda();
      await t.lotluVer(a.id, a.ham, '20');
      await t.basla(a.id);
      const b = await bekleyenIs(a.ham);
      const c = await ver('teslim', a, b, '45');
      assert.deepEqual(sorulan(c), [[a.id, 25]], c.mesaj);
      const [d] = await Promise.all([c.onayla(onayi(c)), t.sayimYaz(a.id, 3)]);
      assert.equal(d.durum, 200, d.mesaj);
      assert.deepEqual([await isinkiler(a.ham, b.id), await eksi(a.ham), await t.toplam(a.ham)], [[45], 0, 65]);
    }
  });
  test('B13: geri alınan teslimde malzeme B\'nin lotunda durur; eksik alınan ve reddedilende toplam korunur', async () => {
    const { a, b } = await kurulum();
    const c = await ver('teslim', a, b, '20');
    await c.onayla(onayi(c));
    const teslim = async (is: number) => (await s().tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [is]))!;
    const x = await teslim(b.id);
    const g = await t.istek<{ mesaj?: string }>('yonetici', 'POST', `/stok/teslimler/${String(x.id)}/iptal-et`, { surum: x.surum });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    await dagit(a.ham);
    assert.deepEqual([await durumu(a, b), await t.toplam(a.ham), await partisi(a.ham, await goz(), b.id) === null], [[[25], [20]], 45, false]);
    const y = await kurulum();
    const d = await ver('teslim', y.a, y.b, '45');
    await d.onayla(onayi(d));
    const z = await teslim(y.b.id);
    const al = await t.istek<{ mesaj?: string }>('operator', 'POST', `/stok/teslimler/${String(z.id)}/teslim-al`, { surum: z.surum, alinan: '40', not: 'ORN eksik', neden: 'eksik' });
    assert.ok([200, 400].includes(al.durum), JSON.stringify(al.govde));
    assert.deepEqual([await t.toplam(y.a.ham), await eksi(y.a.ham), (await isinkiler(y.a.ham, y.a.id))[0]], [45, 0, 0]);
  });
  test('A\'dan B\'ye verilen B\'den A\'ya sorularak geri verilir; soyda döngü yok, toplam aynı', async () => {
    const { a, b } = await kurulum();
    const c = await ver('teslim', a, b, '45');
    await c.onayla(onayi(c));
    const x = (await s().tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [b.id]))!;
    assert.equal((await t.istek('yonetici', 'POST', `/stok/teslimler/${String(x.id)}/iptal-et`, { surum: x.surum })).durum, 200);
    const d = await ver('teslim', { ...b, ham: a.ham }, a, '45');
    assert.deepEqual(sorulan(d), [[b.id, 45]], d.mesaj);
    assert.equal((await d.onayla(onayi(d))).durum, 200);
    const l = await soy(a.ham);
    assert.equal(l.length, 2);
    assert.ok(l.every((y) => y.ust < y.alt));
    assert.deepEqual([await isinkiler(a.ham, a.id), await isinkiler(a.ham, b.id), await t.toplam(a.ham)], [[0, 45], [0], 45]);
  });
  test('Kesirli miktar soruda ve lotta aynıdır', async () => {
    const { a, b } = await kurulum();
    const c = await ver('teslim', a, b, '20.125');
    assert.deepEqual(sorulan(c), [[a.id, 20.125]]);
    assert.equal((await c.onayla(onayi(c))).durum, 200);
    assert.deepEqual(await durumu(a, b), [[24.875], [20.125]]);
  });
  test('Lot A\'nın isteğiyle arabadaysa B\'ye verilince arabadaki satır reddedilir, A\'nın isteği açık kalır', async () => {
    assert.deepEqual((await listeAc(await depoda(), '45')).adimlar, [], 'iş kendi hazır lotunu listeye almaz');
    const y = await kurulum();
    const i = await iste(y.a, '45');
    const e = await t.istek<Mesajli<SepetCevabi>>('depocu', 'POST', '/stok/sepet/satir-ekle', { malzemeId: y.a.ham, kaynakKonumId: await goz(), partiId: await partisi(y.a.ham, await goz(), y.a.id), miktar: '45', istekId: i.id });
    assert.equal(e.durum, 200, JSON.stringify(e.govde));
    const d = await ver('teslim', y.a, y.b, '45');
    assert.equal((await d.onayla(onayi(d))).durum, 200, d.mesaj);
    const g = await t.istek<Mesajli<SepetTeslimEtCevabi>>('depocu', 'POST', '/stok/sepet/gonder', { satirlar: [{ satirId: e.govde.satirlar.find((z) => z.malzemeId === y.a.ham)!.id, hedef: { istasyonId: await istasyonu(y.a.konum) } }], kaynakKimligi: randomUUID() });
    assert.equal(g.govde.kalanlar.length, 1, JSON.stringify(g.govde));
    assert.equal((await t.istek<MalzemeIstegiCevabi>('yonetici', 'GET', `/stok/malzeme-istekleri/${i.id}`)).govde.istek.durum, 'acik');
    assert.deepEqual([await durumu(y.a, y.b), await eksi(y.a.ham)], [[[0], [45]], 0]);
  });
  test('Verilen lotla B üretimini bitirir, A yeni malzemeyle sürer', async () => {
    const { a, b } = await kurulum();
    await s().sorgu('DELETE FROM uretim_emirleri_is_emri_bileseni WHERE malzeme_no <> $2 AND is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [b.id, a.ham]);
    const c = await ver('teslim', a, b, '45');
    assert.equal((await c.onayla(onayi(c))).durum, 200);
    const x = (await s().tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_teslim WHERE uretim_emri_id = $1 ORDER BY id DESC LIMIT 1', [b.id]))!;
    await teslimAl({ durum: 200, govde: { teslim: { id: x.id, surum: x.surum } } } as Cevap, '45');
    for (let n = 0; n < 3; n += 1) await t.say(b.id, 9);
    assert.deepEqual([await eksi(a.ham), await t.toplam(a.ham)], [0, 0]);
  });
});
