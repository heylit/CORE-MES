import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { emirBaslat, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { bolumunTesti } from './bolum-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5619: önceki operasyon sayılmadan fasona giden parça, sonradan sayılınca üretim lotuna girer. İstasyondaki lotsuz eksi, parça firmadan
// dönünce lotla kapanır. Ölçü: lotlar toplanınca her adımda lot akışı kapalıyken çıkan stok. Veriler uydurmadır.
interface Satir { yer: string; op: number | null; lotlu: boolean; emir: number | null; m: number }
for (const bolum of [0, 1, 2]) describe(`sayılmadan fasona gönderilip sonra sayılan iş, ${bolum + 1}. bölüm`, { timeout: 280_000 }, () => {
  const test = bolumunTesti(bolum, 3);
  const acik = fasonOrtami(`stok_gidis_eksisi_acik_${bolum}`, { lotlu: true }), kapali = fasonOrtami(`stok_gidis_eksisi_kapali_${bolum}`, { lotlu: false });
  type Ortam = typeof acik;
  // op: parçayı bu hâle getiren operasyon, null: hammadde. emir: lotun işi.
  const satirlar = async (t: Ortam, x: FasonIsi): Promise<Satir[]> => (await t.o().sahip.sorgu<Satir>(
    `SELECT CASE WHEN b.kalite_durumu = 'serbest' THEN k.tur ELSE k.tur || ' ' || b.kalite_durumu END AS yer, (SELECT split_part(s.kaynak_adim, '-o', 2)::int FROM recete_rota_statu s WHERE s.id = b.statu_id) AS op, b.parti_id IS NOT NULL AS lotlu, r.uretim_emri_id AS emir, sum(b.miktar)::float8 AS m
       FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1, 2, 3, 4 HAVING sum(b.miktar) <> 0 ORDER BY 1, 2, 3, 4`, [x.k.ham]));
  const topla = (l: readonly Satir[]): string[] => {
    const m = new Map<string, number>();
    for (const s of l) m.set(`${s.yer} ${String(s.op)}`, (m.get(`${s.yer} ${String(s.op)}`) ?? 0) + s.m);
    return [...m].filter(([, v]) => Math.abs(v) > 0.0005).map(([k, v]) => `${k} ${v.toFixed(3)}`).sort();
  };
  type Adim = (t: Ortam, x: FasonIsi) => Promise<unknown>;
  const gonder = (adet: number): Adim => (t, x) => t.gidis(x, adet, { engelOnayi: true });
  const don = (adet: number): Adim => (t, x) => t.donusYazildi(x, adet);
  const DIZILER: Record<string, readonly Adim[]> = {
    'hepsi gider, sayılır, döner': [gonder(9), (t, x) => t.say(x.k.id, 9), don(9)],
    'beşi önce, dördü sonra sayılır': [async (t, x) => { await t.basla(x.k.id); await t.sayimYaz(x.k.id, 4); }, gonder(9), (t, x) => t.sayimYaz(x.k.id, 4), don(9)],
    'iki kısmi dönüş': [gonder(9), (t, x) => t.say(x.k.id, 9), don(4), don(5)],
    'dördü sayılmışken hepsi döner, kalanı dönüşten sonra sayılır': [gonder(9), async (t, x) => { await t.basla(x.k.id); await t.sayimYaz(x.k.id, 3); }, don(9), (t, x) => t.sayimYaz(x.k.id, 5)],
    'gidiş beşe düzeltilir, kalan dört yeniden gider': [gonder(9), (t, x) => t.say(x.k.id, 9), async (t, x) => assert.equal((await t.gidisDuzelt(x, 5)).durum, 200), don(5), gonder(4), don(4)],
    'sekizi gider, dokuzu sayılır, kalan bir gider, hepsi döner': [gonder(8), (t, x) => t.say(x.k.id, 9), gonder(1), don(9)],
    'beşi gider, dokuzu sayılır, beşi döner, dördü gider ve döner': [gonder(5), (t, x) => t.say(x.k.id, 9), gonder(2), don(3), gonder(2), don(6)],
    'sekizi gider, sekizi sağlam biri hurda sayılır, sekizi döner': [gonder(8), async (t, x) => { await t.basla(x.k.id); await t.sayimYaz(x.k.id, 7); }, (t, x) => t.sayimYaz(x.k.id, 1, 'hurda'), don(8)],
    'dokuzu gider, beşi sayılır, yedisi döner, dördü sayılır, ikisi döner': [gonder(9), async (t, x) => { await t.basla(x.k.id); await t.sayimYaz(x.k.id, 4); }, don(7), (t, x) => t.sayimYaz(x.k.id, 4), don(2)],
    'beş gider, yedi sayılır, sayım altıya iner': [gonder(5), async (t, x) => { await t.basla(x.k.id); await t.sayimYaz(x.k.id, 6); }, don(5), (t, x) => t.sayimYaz(x.k.id, -1)],
  };
  const kos = async (t: Ortam, elle: string, dizi: readonly Adim[], is: (t: Ortam) => Promise<Parameters<Ortam['isKur']>[0]> = () => Promise.resolve({})): Promise<{ x: FasonIsi; ara: { toplam: string[]; elle: number }[]; son: Satir[] }> => {
    const x = await t.isKur(await is(t));
    if (elle !== '0') await t.verildi(x.k, elle);
    const ara: { toplam: string[]; elle: number }[] = [];
    let son: Satir[] = [];
    for (const a of dizi) { await a(t, x); son = await satirlar(t, x); ara.push({ toplam: topla(son), elle: await t.elleKalan(x) }); }
    return { x, ara, son };
  };
  for (const [ad, dizi] of Object.entries(DIZILER)) for (const elle of ['0', '10', '45']) test(`${ad}; elle verilen ${elle} kg`, async () => {
    const r = await kos(acik, elle, dizi);
    assert.deepEqual(r.ara, (await kos(kapali, elle, dizi)).ara);
    assert.deepEqual(r.son.filter((s) => !s.lotlu || s.m < 0), [], 'dönen parça lotunu alır, eksi kalmaz');
  });
  test('kardeş partinin lotu eksiyi kapatmaz ve değişmez: biri sayılıp beşi giden parti, kardeşi sayarken bekler; kendi sayımı ve dönüşüyle kapanır', async () => {
    const x = await acik.isKur(), [a, b] = await acik.dagit(x.k.id, [5, 4]) as [number, number];
    const xa: FasonIsi = { ...x, k: { ...x.k, id: a }, isEmriId: await acik.adimi(a, 20) };
    await acik.basla(a);
    await gonder(5)(acik, xa);
    await acik.say(b, 4);
    const kardes = async () => (await satirlar(acik, x)).filter((s) => s.emir === b), once = await kardes();
    assert.deepEqual([once.map((s) => [s.yer, s.op, s.m]), (await satirlar(acik, x)).filter((s) => s.m < 0).map((s) => s.m)], [[['istasyon', 10, 20]], [-20]]);
    await acik.sayimYaz(a, 4);
    assert.deepEqual(await kardes(), once);
    await don(5)(acik, xa);
    assert.deepEqual((await satirlar(acik, x)).map((s) => [s.yer, s.op, s.emir, s.m]), [['istasyon', 10, b, 20], ['kabul', 20, a, 25]]);
  });
  // Bölünmüş iş: her adım [parti, ne, adet]. Risk'in rastgele koşusunda eksi ya da elle verilen bırakan diziler.
  type PartiAdimi = readonly [0 | 1, 'say' | 'git' | 'don', number];
  const BOLUNMUS: Record<string, { elle: string; adimlar: readonly PartiAdimi[] }> = {
    'önce sayım geri alınır, sonra gider': { elle: '10', adimlar: [[0, 'say', 2], [1, 'say', 1], [0, 'say', -2], [0, 'git', 4], [0, 'don', 2], [0, 'say', 4], [1, 'say', 1], [0, 'git', 1], [0, 'don', 3], [1, 'git', 4], [1, 'say', 1], [1, 'don', 4]] },
    'biri eksik gider, ikisi de sayılır, kalanlar gider': { elle: '25', adimlar: [[1, 'git', 3], [1, 'say', 1], [0, 'say', 4], [1, 'say', 2], [1, 'git', 1], [0, 'git', 5], [0, 'don', 5], [1, 'don', 4]] },
    'ikisi de eksik gider, biri kısmi döner ve yeniden gider': { elle: '10', adimlar: [[0, 'git', 3], [1, 'git', 3], [1, 'say', 3], [0, 'don', 3], [1, 'git', 1], [0, 'git', 2], [0, 'say', 2], [0, 'say', 2], [0, 'don', 2], [1, 'don', 4]] },
  };
  const bolunmusKos = async (t: Ortam, elle: string, adimlar: readonly PartiAdimi[]) => {
    const x = await t.isKur();
    await t.verildi(x.k, elle);
    const emirler = await t.dagit(x.k.id, [5, 4]), isler: FasonIsi[] = [];
    for (const id of emirler) { isler.push({ ...x, k: { ...x.k, id }, isEmriId: await t.adimi(id, 20) }); await t.basla(id); }
    for (const [i, ne, n] of adimlar) await (ne === 'say' ? t.sayimYaz(emirler[i]!, n) : ne === 'git' ? gonder(n)(t, isler[i]!) : don(n)(t, isler[i]!));
    return { x, emirler, son: await satirlar(t, x), elle: await t.elleKalan(x) };
  };
  for (const [ad, { elle, adimlar }] of Object.entries(BOLUNMUS)) test(`5+4 bölünmüş iş, ${ad}; elle verilen ${elle} kg`, async () => {
    const r = await bolunmusKos(acik, elle, adimlar);
    assert.deepEqual([r.elle, r.son.map((s) => [s.yer, s.op, s.emir, s.m])], [0, [['kabul', 20, r.emirler[0], 25], ['kabul', 20, r.emirler[1], 20]]]);
  });
  test('sayılan lottan 5 kg başka işe ayrılmış: dönüş yalnız kalanını kapatır, ayrılan değişmez, toplam lot akışı kapalıyken çıkanla aynı', async () => {
    const olc = async (t: Ortam) => {
      const x = await t.isKur(), baska = await t.isKur();
      await gonder(9)(t, x); await t.say(x.k.id, 9);
      const statu = (await t.o().sahip.tek<{ s: number }>("SELECT statu_id AS s FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NOT NULL LIMIT 1", [x.k.ham]))!.s;
      await t.o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 5)', [x.k.ham, statu, baska.k.id]);
      await don(9)(t, x);
      return { l: await satirlar(t, x), rez: (await t.o().sahip.tek<{ m: number }>('SELECT miktar::float8 AS m FROM stok_rezerve WHERE malzeme_id = $1 AND uretim_emri_id = $2', [x.k.ham, baska.k.id]))!.m };
    };
    const a = await olc(acik), k = await olc(kapali);
    assert.deepEqual([topla(a.l), a.rez], [topla(k.l), k.rez]);
    assert.deepEqual([a.rez, a.l.map((s) => [s.yer, s.lotlu, s.m])], [5, [['istasyon', false, -5], ['istasyon', true, 5], ['kabul', false, 5], ['kabul', true, 40]]]);
  });
  // Lot akışı kapalıyken çıkanla her adımda aynı; sonda lotsuz ya da eksi satır yok.
  const esit = async (dizi: readonly Adim[], is?: Parameters<typeof kos>[3], elle = '10'): Promise<Satir[]> => {
    const a = await kos(acik, elle, dizi, is);
    assert.deepEqual(a.ara, (await kos(kapali, elle, dizi, is)).ara);
    assert.deepEqual(a.son.filter((s) => !s.lotlu || s.m < 0), []);
    return a.son;
  };
  const muayeneli = { kontrol: 'eski' as const, fasonEk: { kontrolTuru: 'kaynakta' as const, muayeneSuresiSaat: 1 } };
  test('dönüşte biri hasarlı: firmada hurdaya düşen parça da lotunu alır', async () => {
    await esit([gonder(9), (t, x) => t.say(x.k.id, 9), (t, x) => t.muayeneOnayla(x, 8, 1), (t, x) => t.donusYazildi(x, 8, { fasonIsi: { isEmriId: x.isEmriId, hasarAdet: 1 } })], () => Promise.resolve(muayeneli));
  });
  test('dönüşten sonra ikisi reddedilir', async () => {
    await esit([gonder(9), (t, x) => t.say(x.k.id, 9), don(9), (t, x) => t.fasonKarari(x, { serbest: 7, red: 2 })], async (t) => { await t.karantinaAc(); return { kontrol: 'karantina' }; });
  });
  test('parça firmadan firmaya aktarılır: stok lot akışı kapalıyken çıkanla aynı, istasyondaki artı ile eksi dönüşü bekler', async () => {
    const dizi: Adim[] = [gonder(9), (t, x) => t.say(x.k.id, 9), async (t, x) => {
      const c = await t.istek('yonetici', 'POST', '/stok/fason-aktarimi', { isEmriId: x.isEmriId, saglamAdet: 9, hurdaAdet: 0 });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }];
    const is = async (t: Ortam) => ({ ...muayeneli, sonFason: await t.fasonFirmasi() });
    const a = await kos(acik, '0', dizi, is);
    assert.deepEqual(a.ara, (await kos(kapali, '0', dizi, is)).ara);
    assert.deepEqual(a.son.map((s) => [s.yer, s.lotlu, s.m]), [['istasyon', false, -45], ['istasyon', true, 45], ['yolda', false, 45]]);
  });
  test('ağırlık tam bölünmez (9 parça 10 kg): lotta artık kalmaz', async () => {
    await esit([gonder(4), (t, x) => t.say(x.k.id, 9), gonder(5), don(2), don(7)], () => Promise.resolve({ birAdet: '1.111', stok: '9.999' }), '3');
  });
  test('ana işten ayrılan kol sayılmamış parçayla gider, ana işin sayımı tamamlanır, ikisi döner', async () => {
    const olc = async (t: Ortam) => {
      const x = await t.isKur(), ara: string[][] = [];
      await t.verildi(x.k, '10');
      await t.say(x.k.id, 9);
      const kol = await t.kolAyir(x.k.id, 2, 4), kx = { ...x, isEmriId: await t.adimi(kol, 20) };
      for (const a of [() => gonder(4)(t, kx), () => gonder(5)(t, x), () => don(4)(t, kx), () => don(5)(t, x)]) { await a(); ara.push([...topla(await satirlar(t, x)), `elle ${String(await t.elleKalan(x))}`]); }
      return { ara, son: await satirlar(t, x) };
    };
    const a = await olc(acik);
    assert.deepEqual(a.ara, (await olc(kapali)).ara);
    assert.deepEqual(a.son.filter((s) => !s.lotlu || s.m < 0), []);
  });
  // İlk parça kararı beklerken sayılan parça bekleyendir; serbest eksiyi ancak onaylanınca kapatır.
  for (const [ad, donusOnce] of [['karardan önce', true], ['karardan sonra', false]] as const) for (const karar of ['onay', 'ret'] as const) test(`dönüş ilk parça kararından ${ad === 'karardan önce' ? 'önce' : 'sonra'}, karar ${karar}`, async () => {
    const olc = async (t: Ortam) => {
      const x = await t.isKur(), ara: string[][] = [];
      const yaz = async () => { ara.push(topla(await satirlar(t, x))); };
      await gonder(9)(t, x);
      await t.makineVer(x.k.id);
      await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.k.id));
      await t.sayimYaz(x.k.id, 1); await yaz();
      if (donusOnce) { await don(9)(t, x); await yaz(); }
      await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.k.id, karar)); await yaz();
      if (!donusOnce) { await don(9)(t, x); await yaz(); }
      await t.sayimYaz(x.k.id, 8); await yaz();
      if (karar === 'ret') { await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.k.id, 'onay')); await yaz(); }
      return { ara, son: await satirlar(t, x) };
    };
    const a = await olc(acik), k = await olc(kapali);
    assert.deepEqual(a.ara, k.ara);
    // Reddedilen parça firmaya gitmiş sayılır: 5 kg'lık eksi iki akışta da kalır, gerisi lotla kapanır.
    assert.deepEqual(a.son.filter((s) => !s.lotlu || s.m < 0).map((s) => [s.yer, s.m]), karar === 'onay' ? [] : [['istasyon', -5], ['kabul', 5]]);
  });
  test('sayım dönüşten sonra gidenin altına inmez; gidiş dönenden aza düzeltilmez', async () => {
    const olc = async (t: Ortam) => {
      const x = await t.isKur();
      await gonder(9)(t, x); await t.say(x.k.id, 9); await don(9)(t, x);
      const once = await satirlar(t, x);
      const hata = await t.sayimYaz(x.k.id, -1).then(() => null, (e: unknown) => (e as Error).message);
      const duzeltme = (await t.gidisDuzelt(x, 5)).durum;
      assert.deepEqual(await satirlar(t, x), once);
      return [hata, duzeltme];
    };
    const a = await olc(acik), k = await olc(kapali);
    assert.deepEqual(a, k);
    assert.deepEqual([a[0] === null, a[1]], [false, 409]);
  });
  // Parça firmadayken istasyonda lotlu artı ile lotsuz eksi yan yana durur; lot satırı var gibi görünür.
  for (const yol of ['depoya taşınmaz', 'sayımda yok denince fark onaya gider'] as const) test(`parça firmadayken istasyondaki lot ${yol}; dönüş eksiyi kapatır`, async () => {
    const x = await acik.isKur(), { sahip } = acik.o();
    await gonder(9)(acik, x); await acik.say(x.k.id, 9);
    const once = await satirlar(acik, x);
    const lot = (await sahip.tek<{ p: number; s: number }>('SELECT parti_id::int AS p, statu_id AS s FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0 AND parti_id IS NOT NULL AND konum_id = $2', [x.k.ham, x.k.konum]))!;
    const yer = { malzemeId: x.k.ham, partiId: lot.p, statuId: lot.s };
    if (yol === 'depoya taşınmaz') {
      const depo = (await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'EP-RAF', 'ORN depo', 'depo_zemini' FROM stok_depo RETURNING id"))!.id;
      const c = await acik.istek<{ mesaj: string }>('yonetici', 'POST', '/stok/tasima', { ...yer, kaynakKonumId: x.k.konum, hedefKonumId: depo, miktar: '45' });
      assert.equal(c.durum, 400);
      assert.match(c.govde.mesaj, /işlem gördü/u);
    } else {
      const satir = (partiId: number | null, beklenenMiktar: string) => ({ ...yer, partiId, beklenenMiktar, sayilanMiktar: '0' });
      const say = (...l: object[]) => acik.istek<{ onayaGiden?: number }>('yonetici', 'POST', '/stok/sayim', { konumId: x.k.konum, satirlar: l });
      assert.equal((await say(satir(lot.p, '45'))).durum, 409);
      const c = await say(satir(lot.p, '45'), satir(null, '-45'));
      assert.deepEqual([c.durum, c.govde.onayaGiden], [200, 2]);
    }
    assert.deepEqual(await satirlar(acik, x), once);
    await don(9)(acik, x);
    assert.deepEqual((await satirlar(acik, x)).map((s) => [s.yer, s.emir, s.m]), [['kabul', x.k.id, 45]]);
  });
  test('iki gidiş iki firmaya, yalnız biri dönmüş: eksi dönen kadar kapanır', async () => {
    const olc = async (t: Ortam) => {
      const x = await t.isKur(), ikinci = await t.fasonFirmasi(), ara: string[][] = [];
      const firma = (f: number) => t.o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2 WHERE id = $1', [x.isEmriId, f]);
      await gonder(5)(t, x); await firma(ikinci); await gonder(4)(t, x); await t.say(x.k.id, 9);
      await don(4)(t, { ...x, firma: ikinci }); ara.push(topla(await satirlar(t, x)));
      const l = await satirlar(t, x);
      await firma(x.firma); await don(5)(t, x); ara.push(topla(await satirlar(t, x)));
      return { ara, l, son: await satirlar(t, x) };
    };
    const a = await olc(acik), k = await olc(kapali);
    assert.deepEqual(a.ara, k.ara);
    assert.deepEqual(a.son.filter((s) => !s.lotlu || s.m < 0), []);
  });
  // Kapanış en çok 200 ms kilit bekler: o anda kapanmayan eksi açık kalabilir, sonraki dönüş kapatır.
  test('sayım ile dönüş aynı anda, yirmi tur: ikisi de yazılır, sonraki dönüşten sonra lotsuz ya da eksi satır kalmaz', async () => {
    for (let i = 0; i < 20; i += 1) {
      const x = await acik.isKur();
      await acik.basla(x.k.id);
      await gonder(9)(acik, x);
      await Promise.all([acik.sayimYaz(x.k.id, 8), don(8)(acik, x)]);
      assert.deepEqual(topla(await satirlar(acik, x)), ['kabul 20 40.000', 'yolda 10 5.000']);
      await don(1)(acik, x);
      assert.deepEqual((await satirlar(acik, x)).map((s) => [s.yer, s.op, s.emir, s.m]), [['kabul', 20, x.k.id, 45]]);
    }
  });
});
