import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { UretimHazirligiCevabi } from '#paylasilan/sozlesme/stok.ts';
import { emirSayim } from '../uretim-emirleri/disari.ts';
import { kararEksisiOrtami, type Emir } from './karar-eksisi-ortak.test.ts';
import { stokDurumlari } from './kapanis.ts';
import { hamPaylariniOku } from './servis/ham-payi.ts';
import { kaliteDegistir } from './servis/hareket.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';
import { hareketYaz } from './sorgular.ts';

// 5283: istasyondan giden hammaddenin payı da gider; sonradan başka iş için gelen, giden malzemenin işine sayılmaz.
describe('stok: istasyondan giden hammaddenin payı (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { yer, alindi, ayir, basla, denge, emirAc, gonder, istasyon, istek, kisi, kisiler, makineEkle, o, olur, say, tx, yeniFreze } = kararEksisiOrtami('stok_ham_giden');
  type Lot = { partiId?: null };
  const lotsuz: Lot = { partiId: null };
  // Emirler aynı torna istasyonunda, kendi makinelerinde, aynı hammaddeyle; hammadde depodadır.
  const emirler = async (...adetler: number[]): Promise<Emir[]> => {
    await yeniFreze();
    const ist = await istasyon('talasli');
    const l: Emir[] = [];
    for (const adet of adetler) {
      const e = await emirAc(adet, { ist, hamYeri: yer.depo, ...(l[0] ? { parti: l[0].parti } : {}) });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 10', [e.id, await makineEkle(ist.id)]);
      l.push(e);
    }
    return l;
  };
  const lotsuzGiris = async (): Promise<void> => {
    await o().sahip.sorgu(`WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
        h AS (INSERT INTO stok_hareketi (tur, malzeme_id, hedef_konum_id, miktar, giris_kaynagi, kisi_id) VALUES ('giris', $1, $2, 20, 'mal_kabul', $3) RETURNING id),
        x AS (INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f)
      INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, 20, now())`, [yer.hm, yer.depo.konum, kisiler.get('yonetici')]);
  };
  // İstasyonda sayılan lotlu hammadde; fark onaylanır.
  const istasyonSayimi = async (e: Emir, sayilan: number): Promise<void> => {
    await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: e.ist.konum, satirlar: [{ malzemeId: yer.hm, partiId: e.parti, sayilanMiktar: String(sayilan) }] }));
    const { farklar } = await olur(istek<{ farklar: { id: number; surum: number; malzemeId: number; durum: string }[] }>('yonetici', 'GET', '/stok/sayim-farklari'));
    for (const f of farklar.filter((x) => x.malzemeId === yer.hm && x.durum === 'bekliyor')) await olur(istek('yonetici', 'POST', '/stok/sayim-farklari/toplu-onayla', { farklar: [{ id: f.id, surum: f.surum }] }));
  };
  const ham = async (e: Emir): Promise<number[]> => (await o().sahip.sorgu<{ m: number }>(
    'SELECT miktar::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND miktar <> 0 ORDER BY 1', [yer.hm, e.ist.konum])).map((x) => x.m);
  const yola = (e: Emir, miktar: number, g: { kimin?: Emir | null; lot?: Lot } = {}) => gonder(e, miktar, {
    ...g.lot, statuId: null, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: e.ist.id }, ...(g.kimin === undefined ? {} : { uretimEmriId: g.kimin?.id ?? null }) });
  const getir = async (e: Emir, miktar: number, g: { kimin?: Emir | null; lot?: Lot } = {}): Promise<void> => alindi(await yola(e, miktar, g), miktar);
  // İstasyondan çıkan: kimin adıyla (null: işsiz) ve nereye. İstasyonun işine getirileni başkasına gönderen, sorulanı onaylamıştır (5279).
  const cikar = (e: Emir, miktar: number, kimin: Emir | null, hedef: number, lot: Lot = {}) => gonder(e, miktar, {
    ...lot, statuId: null, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: hedef }, uretimEmriId: kimin?.id ?? null,
    ...(kimin?.id === e.id ? {} : { baskaIsOnayi: [{ uretimEmriId: e.id, miktar: String(miktar) }] }) });
  // İşlerin istasyondaki payı ve ortak: [paylar, ortak]. null: satırda başka işin payı yok.
  const paylar = (l: Emir[], lot: Lot = {}): Promise<[number, number | null][]> => tx(async (db) => {
    const p = await hamPaylariniOku(db, l.map((e) => ({ malzemeId: yer.hm, emirler: [e.id] })));
    return l.map((e): [number, number | null] => {
      const x = p({ malzemeId: yer.hm, konumId: e.ist.konum, partiId: lot.partiId === null ? null : e.parti, kaliteDurumu: 'serbest' }, [e.id]);
      return x === null ? [-1, null] : [Number(x.kendi) / 1000, Number(x.ortak) / 1000];
    });
  });

  const iptal = (id: number) => o().sahip.tx(async (db) => {
    await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
    await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
  });
  // Kapanış yazısının istasyonda kalan dediği hammadde.
  const yazilan = async (e: Emir): Promise<number> => Number(
    /istasyonda kalan: \S+ \S+ (\d+)/u.exec(JSON.stringify((await tx((db) => stokDurumlari(db, [e.id]))).get(e.id)))?.[1] ?? 0);

  for (const [ad, lot] of [['lotlu', {}], ['lotsuz', lotsuz]] as [string, Lot][]) {
    for (const yol of ['depoya iade', 'B adına başka istasyona', 'işi yazılmadan başka istasyona'] as const) {
      test(`${ad}, ${yol}: A nın malzemesi gidince payı da gider; C kendi için geleni harcar, eksi kalmaz`, async () => {
        const [a, b, c] = await emirler(4, 4, 3) as [Emir, Emir, Emir];
        if (lot.partiId === null) await lotsuzGiris();
        await getir(a, 4, { lot });
        await alindi(await cikar(a, 4, yol === 'B adına başka istasyona' ? b : null, yol === 'depoya iade' ? yer.depo.id : (await istasyon('talasli')).id, lot), 4);
        await getir(c, 3, { lot });
        assert.deepEqual(await paylar([c, a], lot), [[3, 0], [0, 0]]);
        await basla(c.id);
        await say(c.id, 3);
        assert.deepEqual(await ham(a), []);
        const h = await olur(istek<UretimHazirligiCevabi>('operator', 'POST', '/stok/uretim-hazirligi', { istasyonId: a.ist.id, uretimEmriId: a.id }));
        assert.ok(h.eksikler.some((x) => x.malzemeId === yer.hm), JSON.stringify(h.eksikler));
        await denge();
      });
    }
  }
  test('giden, alınmadan önce de gitmiştir; reddedilince A nın payı geri gelir', async () => {
    const [a, b, c] = await emirler(4, 4, 3) as [Emir, Emir, Emir];
    await getir(a, 4);
    const t = await cikar(a, 4, b, (await istasyon('talasli')).id);
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [0, 0]]);
    assert.equal((await istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/reddet`, { surum: t.surum, neden: 'ORN red' })).durum, 200);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [4, 0]]);
  });
  test('yoldayken ortak malzeme gelirse o ortaktır; giden sonra alınınca da öyle kalır', async () => {
    const [a, b, c] = await emirler(4, 4, 5) as [Emir, Emir, Emir];
    await getir(a, 4);
    const t = await cikar(a, 4, b, (await istasyon('talasli')).id);
    await getir(a, 5, { kimin: null });
    // Satırda payı olan iş kalmamıştır: ortağı isteyen harcar.
    const yolda = await paylar([a, c]);
    await alindi(t, 4);
    assert.deepEqual(await paylar([a, c]), yolda);
    await basla(c.id);
    await say(c.id, 5);
    assert.deepEqual(await ham(a), []);
  });
  test('geri alınan iadede pay A nındır', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    const t = await cikar(a, 4, null, yer.depo.id);
    await alindi(t, 4);
    const { id } = (await o().sahip.tek<{ id: number }>('SELECT hareket_id AS id FROM stok_teslim WHERE id = $1', [t.id]))!;
    assert.equal((await istek('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, { neden: 'ORN' })).durum, 200);
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [4, 0]]);
  });
  test('B adına giden A malzemesi aynı yerden geri gelirse A nındır; B ye sonra gelen B nindir', async () => {
    const [a, b] = await emirler(4, 4) as [Emir, Emir];
    const oteki = await istasyon('talasli');
    await getir(a, 4);
    await alindi(await cikar(a, 4, b, oteki.id), 4);
    await alindi(await gonder(a, 4, { statuId: null, kaynak: { istasyonId: oteki.id }, hedef: { istasyonId: a.ist.id }, uretimEmriId: b.id }), 4);
    assert.deepEqual(await paylar([b, a]), [[0, 0], [4, 0]]);
    await getir(b, 3);
    assert.deepEqual(await paylar([b, a]), [[3, 0], [4, 0]]);
  });
  test('işin ortaktan alıp fazlasını geri götürdüğü yer işin payını almaz: istasyondaki payı durur', async () => {
    const [a, c] = await emirler(4, 4) as [Emir, Emir];
    await getir(a, 8);
    await alindi(await cikar(a, 4, a, yer.depo.id), 4);
    assert.deepEqual(await paylar([a, c]), [[4, 0], [0, 0]]);
  });
  test('fazla başka istasyondan depoya dönse de öyledir', async () => {
    const [a, c] = await emirler(4, 4) as [Emir, Emir];
    const oteki = await istasyon('talasli');
    await getir(a, 8);
    await alindi(await cikar(a, 4, a, oteki.id), 4);
    await alindi(await gonder(a, 4, { statuId: null, kaynak: { istasyonId: oteki.id }, hedef: { istasyonId: yer.depo.id } }), 4);
    assert.deepEqual(await paylar([a, c]), [[4, 0], [0, 0]]);
  });
  test('kapanan işin artanı ortaktır ve önce o gider; duran işin payı eksilmez', async () => {
    const [b, a, c] = await emirler(3, 4, 4) as [Emir, Emir, Emir];
    await getir(b, 3);
    await getir(a, 4);
    await iptal(a.id);
    await alindi(await cikar(a, 2, null, yer.depo.id), 2);
    assert.deepEqual(await paylar([b, c]), [[3, 2], [0, 2]]);
    assert.deepEqual([await yazilan(a), await yazilan(b)], [2, 3]);
  });
  test('ortak önce gider: 5 ortağın 5 i gidince A nın 4 ü durur; sonra gelen ortak ortaktır', async () => {
    const [a, b] = await emirler(4, 9) as [Emir, Emir];
    await getir(a, 4);
    await getir(a, 5, { kimin: null });
    await alindi(await cikar(a, 5, b, yer.depo.id), 5);
    assert.deepEqual(await paylar([a, b]), [[4, 0], [0, 0]]);
    await alindi(await cikar(a, 4, null, yer.depo.id), 4);
    await getir(a, 5, { kimin: null });
    // A nın malzemesi gitmiştir: gelen 5 in hiçbiri onun değildir.
    assert.deepEqual((await paylar([a, b])).map(([k]) => Math.max(k, 0)), [0, 0]);
    await basla(b.id);
    await say(b.id, 5);
    assert.deepEqual(await ham(a), []);
  });
  test('B ortaktan götürür, sonra kendi malzemesi gelir: o B nindir, C harcayamaz', async () => {
    const [b, c] = await emirler(4, 4) as [Emir, Emir];
    await getir(b, 4, { kimin: null });
    await alindi(await cikar(b, 4, b, yer.depo.id), 4);
    await getir(b, 4);
    assert.deepEqual(await paylar([b, c]), [[4, 0], [0, 0]]);
    assert.equal(await yazilan(b), 4);
  });
  for (const [ad, lot] of [['lotlu', {}], ['lotsuz', lotsuz]] as [string, Lot][]) {
    test(`${ad}: B ortaktan sayar, sonra kendi malzemesi gelir: o B nindir, C onu harcayamaz`, async () => {
      const [a, b, c] = await emirler(4, 8, 4) as [Emir, Emir, Emir];
      if (lot.partiId === null) await lotsuzGiris();
      await getir(a, 4, { lot });
      await getir(b, 4, { kimin: null, lot });
      await basla(b.id);
      await say(b.id, 4);
      await getir(b, 4, { lot });
      assert.deepEqual(await paylar([a, b, c], lot), [[4, 0], [4, 0], [0, 0]]);
      await basla(c.id);
      await say(c.id, 4);
      assert.deepEqual(await ham(a), lot.partiId === null ? [4] : [-4, 8]);
      await denge();
    });
  }
  test('istasyonda başka işin malzemesi yokken de ortaktan sayan ya da gönderen işin sonra geleni onundur', async () => {
    const [b, c] = await emirler(8, 8) as [Emir, Emir];
    await getir(b, 4, { kimin: null });
    await basla(b.id);
    await say(b.id, 4);
    await getir(b, 4);
    assert.deepEqual(await paylar([b, c]), [[4, 0], [0, 0]]);
    const [d, e] = await emirler(4, 4) as [Emir, Emir];
    await getir(d, 4, { kimin: null });
    const giden = await cikar(d, 4, d, (await istasyon('talasli')).id);
    await getir(d, 4);
    await alindi(giden, 4);
    assert.deepEqual(await paylar([d, e]), [[4, 0], [0, 0]]);
  });
  test('lotsuz: B gelmeden sayarsa eksisi borçtur; sonra geleni onu kapatır, A nın payı durur', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await lotsuzGiris();
    await getir(a, 4, { lot: lotsuz });
    await basla(b.id);
    await say(b.id, 3);
    await getir(b, 3, { lot: lotsuz });
    assert.deepEqual(await paylar([a, b], lotsuz), [[4, 0], [0, 0]]);
  });
  test('üretim sayımı azaltılınca dönen malzeme kimdense onundur: ortaktan sayılan ortağa döner', async () => {
    const [b, c] = await emirler(8, 8) as [Emir, Emir];
    await getir(b, 4, { kimin: null });
    await getir(c, 2);
    await basla(b.id);
    await say(b.id, 4);
    await say(b.id, -3);
    assert.deepEqual(await paylar([c, b]), [[2, 3], [0, 3]]);
  });
  test('istasyon sayımı yanlış yazılıp düzeltilince A nın payı döner', async () => {
    const [a, b] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await istasyonSayimi(a, 1);
    assert.deepEqual(await paylar([a, b]), [[1, 0], [0, 0]]);
    await istasyonSayimi(a, 4);
    assert.deepEqual(await paylar([a, b]), [[4, 0], [0, 0]]);
  });
  test('ihtiyacını aşan önce gider: A nın 10 undan 6 sı giderse C nin 3 ü ve A nın 4 ü durur', async () => {
    const [c, a] = await emirler(3, 4) as [Emir, Emir];
    await getir(c, 3);
    await getir(a, 10);
    await alindi(await cikar(a, 6, null, yer.depo.id), 6);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [4, 0]]);
  });
  test('iki işin malzemesi yan yanayken işi yazılmadan giden, önce gelenden sayılır; kendi adıyla giden kendi payındandır', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(c, 3);
    await getir(a, 4);
    await alindi(await cikar(a, 4, a, yer.depo.id), 4);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [0, 0]]);
    await getir(a, 4);
    await alindi(await cikar(a, 3, null, yer.depo.id), 3);
    assert.deepEqual(await paylar([c, a]), [[0, 0], [4, 0]]);
  });
  test('4 yola çıkar, 3 ü alınır: A nın payı kalan 1 dir', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await alindi(await cikar(a, 4, null, yer.depo.id), 3);
    assert.deepEqual(await ham(a), [1]);
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [1, 0]]);
  });
  test('istasyon sayımı A nın malzemesini yok bulursa payı da biter; sayım geri alınınca döner', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await istasyonSayimi(a, 0);
    assert.deepEqual(await ham(a), []);
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [0, 0]]);
    const { id } = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_hareketi WHERE malzeme_id = $1 AND tur = 'sayim_eksik'", [yer.hm]))!;
    await olur(istek('yonetici', 'POST', `/stok/hareketler/${String(id)}/geri-al`, { neden: 'ORN' }));
    assert.deepEqual(await paylar([c, a]), [[3, 0], [4, 0]]);
  });
  test('yerinde şartlıya çevrilen malzeme A nındır; işi yazılmadan gidince payı da gider', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
      malzemeId: yer.hm, konumId: a.ist.konum, partiId: a.parti, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 4000n, uretimEmriId: null, aciklama: 'ORN karar' }));
    await alindi(await gonder(a, 4, { statuId: null, kaynak: { istasyonId: a.ist.id }, hedef: { istasyonId: yer.depo.id }, uretimEmriId: null, kaliteDurumu: 'sartli' }), 4);
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [0, 0]]);
  });
  test('kapanış yazısı iki kalitede duran malzemeden gideni bir kez düşer', async () => {
    const [a] = await emirler(12) as [Emir];
    await getir(a, 10);
    await tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, {
      malzemeId: yer.hm, konumId: a.ist.konum, partiId: a.parti, statuId: null, kaynak: 'serbest', hedef: 'sartli', miktar: 4000n, uretimEmriId: a.id, aciklama: 'ORN karar' }));
    assert.equal(await yazilan(a), 10);
    await alindi(await cikar(a, 3, null, yer.depo.id), 3);
    assert.equal(await yazilan(a), 7);
  });
  test('kapanış yazısı gidenin yerine gelen malzemeyi A nın kalanı saymaz; kendi kalanını yazar', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    assert.equal(await yazilan(a), 4);
    await alindi(await cikar(a, 4, null, yer.depo.id), 4);
    await getir(c, 3);
    assert.deepEqual([await yazilan(a), await yazilan(c)], [0, 3]);
  });
  test('kapanış yazısı payla aynıdır: A nın artanı işi yazılmadan dönünce kalan C nindir', async () => {
    const [c, a] = await emirler(3, 4) as [Emir, Emir];
    await getir(c, 3);
    await getir(a, 10);
    await alindi(await cikar(a, 6, null, yer.depo.id), 6);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [4, 0]]);
    assert.deepEqual([await yazilan(c), await yazilan(a)], [3, 4]);
  });
  test('kapanış yazısı payla aynıdır: A nın kolu götürünce C ninki eksilmez', async () => {
    const [c, a] = await emirler(3, 4) as [Emir, Emir];
    await getir(c, 3);
    await getir(a, 4);
    await basla(a.id);
    const kol = { ...a, id: (await ayir(a.id, 1)).kol };
    await alindi(await cikar(a, 1, kol, yer.depo.id), 1);
    assert.deepEqual([await yazilan(c), await yazilan(a)], [3, 3]);
  });
  test('teslim almadan önce başlayıp ondan sonra yazılan sayım, gelen malzemeyi harcamıştır; D ninkine dokunmaz', async () => {
    const [b, c, d] = await emirler(8, 3, 2) as [Emir, Emir, Emir];
    await basla(b.id);
    await getir(d, 2);
    const t = await yola(b, 3);
    const op = await kisi('operator');
    await tx(async (db) => {
      await db.sorgu('SELECT 1');
      await alindi(t, 3);
      await emirSayim(db, op, b.id, { tur: 'saglam', adet: 3 }, { ilkParca: 'gerekmez' });
    });
    assert.deepEqual(await paylar([b, d]), [[0, 0], [2, 0]]);
    await getir(c, 3);
    await basla(c.id);
    await say(c.id, 3);
    assert.deepEqual([await ham(b), await paylar([b, d])], [[2], [[0, 0], [2, 0]]]);
  });
  // İşin adıyla lotlu satırdan yazılmış sarf: 4866'dan önce başka işin malzemesi böyle harcanabiliyordu.
  const eskiSarf = (e: Emir, miktar: number): Promise<void> => tx(async (db) => {
    await hareketYaz(db, hareket({
      tur: 'cikis', cikisNedeni: 'uretime_sarf', aciklama: 'ORN', malzemeId: yer.hm, partiId: e.parti, partiSecimi: 'kisi', miktar: String(miktar), kisiId: kisiler.get('yonetici')!, uretimEmriId: e.id,
      kaynakKonumId: e.ist.konum, kaynakStatuId: null, kaynakKaliteDurumu: 'serbest',
    }));
    await bakiyeDegistir(db, { malzemeId: yer.hm, konumId: e.ist.konum, partiId: e.parti, statuId: null, kaliteDurumu: 'serbest', fark: BigInt(miktar) * -1000n });
  });
  test('eskiden B nin harcadığı A malzemesinin payı da kalmaz', async () => {
    const [a, b, c] = await emirler(4, 4, 3) as [Emir, Emir, Emir];
    await getir(a, 4);
    await eskiSarf(b, 4);
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [0, 0]]);
  });
  test('A dan ayrılan kolun götürdüğü A nın payındandır, C ninkinden değil', async () => {
    const [c, a] = await emirler(3, 4) as [Emir, Emir];
    await getir(c, 3);
    await getir(a, 4);
    await basla(a.id);
    const kol = { ...a, id: (await ayir(a.id, 1)).kol };
    await alindi(await cikar(a, 1, kol, yer.depo.id), 1);
    assert.deepEqual((await paylar([c, a])).map(([k]) => k), [3, 3]);
  });
  test('bir kısmı giden malzemenin payı o kadar düşer', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await olur(istek('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, miktar: '1', partiId: a.parti, statuId: null, kaynak: { istasyonId: a.ist.id }, hedef: { istasyonId: yer.depo.id }, not: null, kaynakKimligi: randomUUID() }));
    await getir(c, 3);
    assert.deepEqual(await paylar([c, a]), [[3, 0], [3, 0]]);
  });
  test('düzeltmeden önce yanlış yazılmış eksi, C nin sayımı geri alınıp yeniden sayılınca kapanır', async () => {
    const [a, c] = await emirler(4, 3) as [Emir, Emir];
    await getir(a, 4);
    await alindi(await cikar(a, 4, null, yer.depo.id), 4);
    await basla(c.id);
    await say(c.id, 3);
    // Eski kayıtta C nin malzemesi sayımdan önce gelmişti ve eksi yine de yazılmıştı: gelişi, eksiyi kapatan teslim yoluna girmeden yazılır.
    await tx(async (db) => {
      await hareketYaz(db, hareket({
        tur: 'transfer', aciklama: 'ORN', malzemeId: yer.hm, partiId: c.parti, partiSecimi: 'kisi', miktar: '3', kisiId: kisiler.get('yonetici')!, uretimEmriId: c.id,
        kaynakKonumId: yer.depo.konum, kaynakStatuId: null, kaynakKaliteDurumu: 'serbest', hedefKonumId: c.ist.konum, hedefStatuId: null, hedefKaliteDurumu: 'serbest',
      }));
      for (const [konumId, fark] of [[yer.depo.konum, -3000n], [c.ist.konum, 3000n]] as const) {
        await bakiyeDegistir(db, { malzemeId: yer.hm, konumId, partiId: c.parti, statuId: null, kaliteDurumu: 'serbest', fark });
      }
    });
    assert.deepEqual(await ham(c), [-3, 3]);
    const y = await kisi('yonetici');
    await tx((db) => emirSayim(db, y, c.id, { tur: 'saglam', adet: -3 }));
    assert.deepEqual([await ham(c), await paylar([c, a])], [[3], [[3, 0], [0, 0]]]);
    await say(c.id, 3);
    assert.deepEqual(await ham(c), []);
    await denge();
  });
});
