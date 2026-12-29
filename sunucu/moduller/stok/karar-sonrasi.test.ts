import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { HataliSonrakiYeri } from '#paylasilan/sozlesme/hatali-yeri.ts';
import { hataliGonderCevabi, type HataliGonderCevabi } from '#paylasilan/sozlesme/stok.ts';
import { hataliLotOrtami, kaliteOrtami, type Hata, type Ist, type Kurulum, type Lot } from './hatali-lot-ortak.test.ts';
import { istasyonLotKarari, yenidenSunulanLotuKabulEt } from './disari.ts';
import { sayimLotuSoyu } from './servis.ts';

// 5349 dilim 3: karar parçayı ilerletir. Parça karardan sonra da durduğu yerdedir; sıradaki istasyona teslim oradan açılır.
describe('stok: kalite kararından sonra parça ilerler (gerçek PostgreSQL)', () => {
  const ortam = hataliLotOrtami('stok_karar_sonrasi');
  const { basla, bitir, bugunku, defterTutar, dusen, ekle, gonderIste, hatali, istek, kapsamda, karar, kaynakYaz, lotStogu, o, say, stok, tamam, tasi, teslim, kur } = ortam;
  const { al, hataliKur, kaliteIstasyonu, kaliteye, karantinaAlani } = kaliteOrtami(ortam);

  interface T { id: number; no: string; surum: number; miktar: string; lotNo: string; kaynak: number; hedef: number; isEmriId: number | null; durum: string }
  const kararTeslimleri = (kayit: number): Promise<T[]> => o().vt.sorgu<T>(
    `SELECT t.id, t.no, t.surum, t.miktar::float8::text AS miktar, r.lot_no AS "lotNo", t.kaynak_konum_id AS kaynak, t.hedef_konum_id AS hedef, t.is_emri_id AS "isEmriId", t.durum
       FROM stok_teslim t JOIN stok_parti p ON p.id = t.parti_id LEFT JOIN stok_refakat_partisi r ON r.id = p.refakat_partisi_id
      WHERE t.kaynak_kimligi LIKE 'karar:' || $1::int || ':%' ORDER BY t.id`, [kayit]);
  const sonraki = async (kayit: number): Promise<HataliSonrakiYeri | null> => {
    const c = await tamam(istek<{ kayitlar: { id: number; sonraki: HataliSonrakiYeri | null }[] }>('yonetici', 'GET', '/hatali-parcalar?acik=0'));
    return c.kayitlar.find((r) => r.id === kayit)?.sonraki ?? null;
  };
  const adi = async (i: Ist): Promise<string> => (await o().vt.tek<{ ad: string }>('SELECT ad FROM istasyon WHERE id = $1', [i.id]))!.ad;
  const alanAdi = async (id: number): Promise<string> => (await o().vt.tek<{ ad: string }>('SELECT ad FROM stok_konum WHERE id = $1', [id]))!.ad;
  const lotBul = async (lotNo: string): Promise<Lot> => (await o().vt.tek<Lot>('SELECT id, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE lot_no = $1', [lotNo]))!;
  const karantinada = async (g: Parameters<typeof hataliKur>[0] = {}) => {
    const k = await hataliKur(g);
    await al((await kaliteye(k.h.kayit)).teslimler[0]!);
    return k;
  };
  const isEmri = async (x: Kurulum, op: number): Promise<number> => ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [x.e, op]);
  const hal = (statulu: boolean): string => (statulu ? '10' : '-');

  for (const statulu of [true, false]) {
    for (const k of ['kabul', 'sartli_kabul'] as const) {
      test(`H13, R6 ${statulu ? 'hâl veren' : 'hâl vermeyen'} rota, karantinadayken ${k}: parça karantinadan sıradaki istasyona yolda, kalanlar ayrıca gönderilir, iş biter`, async () => {
        const { x, h, alanlar } = await karantinada({ statulu });
        const c = await karar(h.kayit, k);
        const [t, ...oteki] = await kararTeslimleri(h.kayit);
        assert.equal(oteki.length, 0);
        assert.deepEqual([t!.durum, t!.miktar, t!.kaynak, t!.hedef, t!.isEmriId], ['yolda', '1', alanlar[0], x.ist[1]!.konum, await isEmri(x, 20)]);
        assert.equal(c.uyari, `lot ${t!.lotNo} kartı basılsın`);
        const kalite = k === 'kabul' || !statulu ? 'serbest' : 'sartli';
        assert.equal(await lotStogu(x, await lotBul(t!.lotNo)), `karantina/hm1/${hal(statulu)}/${kalite}=1`);
        assert.deepEqual(c.kayit.sonraki, { durum: 'yolda', yer: await alanAdi(alanlar[0]!), hedef: await adi(x.ist[1]!), teslimNo: t!.no, teslimId: t!.id });
        // Parçanın yolda olması lotun kalanını durdurmaz.
        const lot = await bugunku(h.lot.id);
        await say(x.e, 9, lot.id);
        await bitir(x.e);
        await tasi(x, lot, 9, x.ist[0]!, x.ist[1]!, x.statu(10));
        await teslim('operator', t!, '1');
        assert.deepEqual(await sonraki(h.kayit), { durum: 'ulasti', yer: null, hedef: await adi(x.ist[1]!), teslimNo: t!.no });
        assert.equal((await stok(x)).includes('karantina'), false);
        await basla(x.e, lot.id);
        await say(x.e, 9, lot.id);
        await say(x.e, 1, (await lotBul(t!.lotNo)).id);
        await bitir(x.e);
        assert.match(await stok(x), /^(B\/mm\/-\/sartli=1 B\/mm\/-\/serbest=9|B\/mm\/-\/serbest=10)$/);
        assert.deepEqual(await dusen(x), { hm1: 10, mm: -10 });
        await defterTutar(x);
      });
    }
  }

  for (const kalitede of [false, true]) {
    test(`5573: reddedilen lottan ayrılan parça ${kalitede ? 'kalitedeyken' : 'istasyondayken'} kabul edilir: reddi kalkar, sıradaki istasyona yola çıkar; kalan dokuz yeniden kabulle serbesttir`, async () => {
      await kaliteIstasyonu(1);
      const alanlar = await karantinaAlani(1), x = await kur({ statulu: true }), kisi = await ekle('SELECT min(id)::int AS id FROM kisi');
      const lotun = { uretimEmriId: x.e, isEmriId: await isEmri(x, 10), istasyonId: x.ist[0]!.id, kisiId: kisi };
      await o().vt.tx((db) => istasyonLotKarari(db, { ...lotun, adet: '10', karar: 'ret', lotNo: 'ORN-R' }));
      assert.equal(await stok(x), 'A/hm1/-/red=10');
      await basla(x.e, x.lot.id);
      const h = await hatali(x.e, 1, x.lot);
      if (kalitede) await al((await kaliteye(h.kayit)).teslimler[0]!);
      const c = await karar(h.kayit, 'kabul'), [t] = await kararTeslimleri(h.kayit);
      assert.deepEqual([t?.kaynak, t?.hedef, t?.miktar], [kalitede ? alanlar[0] : x.ist[0]!.konum, x.ist[1]!.konum, '1'], c.uyari ?? '');
      assert.equal(c.uyari, `lot ${t!.lotNo} kartı basılsın`);
      const k = await o().vt.tx((db) => yenidenSunulanLotuKabulEt(db, { ...lotun, adet: '9', lotNo: 'ORN-Y', redler: ['ORN-R'] }));
      assert.deepEqual(k, { serbest: '9', uyari: null });
      assert.equal(await stok(x), kalitede ? 'A/hm1/-/serbest=9 karantina/hm1/10/serbest=1' : 'A/hm1/-/serbest=9 A/hm1/10/serbest=1');
      await defterTutar(x);
    });
  }

  test('istasyondayken kabul: teslim istasyondan açılır, kalan dokuz parça lotunda sayılır', async () => {
    const { x, h } = await hataliKur();
    await karar(h.kayit, 'kabul');
    const [t] = await kararTeslimleri(h.kayit);
    assert.deepEqual([t!.kaynak, t!.hedef, t!.miktar], [x.ist[0]!.konum, x.ist[1]!.konum, '1']);
    assert.equal(await stok(x), 'A/hm1/-/serbest=9 A/hm1/10/serbest=1');
    await say(x.e, 9, (await bugunku(h.lot.id)).id);
    assert.equal(await stok(x), 'A/hm1/10/serbest=10');
    await defterTutar(x);
  });

  test('işin tek parçası kabul edildi: lot bölünmez, kendi numarasıyla gider', async () => {
    const { x, h } = await karantinada({ adet: 1 });
    const c = await karar(h.kayit, 'kabul');
    const [t] = await kararTeslimleri(h.kayit);
    assert.deepEqual([t!.lotNo, c.uyari], [(await bugunku(h.lot.id)).lotNo, null]);
    await teslim('operator', t!, '1');
    assert.equal(await stok(x), 'B/hm1/10/serbest=1');
    await defterTutar(x);
  });

  test('E16: sıradaki istasyon parçayı reddetti: parça lotunda, durduğu yerde serbest kalır ve yeniden gönderilir', async () => {
    const { x, h, alanlar } = await karantinada();
    await karar(h.kayit, 'kabul');
    const [t] = await kararTeslimleri(h.kayit);
    await tamam(istek('operator', 'POST', `/stok/teslimler/${t!.id}/reddet`, { surum: t!.surum, neden: 'ORN neden' }));
    const lot = await lotBul(t!.lotNo);
    assert.equal(await lotStogu(x, lot), 'karantina/hm1/10/serbest=1');
    assert.equal(await sonraki(h.kayit), null);
    const g = await tamam(gonderIste('depo', { malzemeId: x.hm, miktar: '1', statuId: x.statu(10), kaynak: { konumId: alanlar[0] }, hedef: { istasyonId: x.ist[1]!.id }, refakatPartisiId: lot.id }));
    await teslim('operator', g.teslim, '1');
    assert.equal(await lotStogu(x, lot), 'B/hm1/10/serbest=1');
    await defterTutar(x);
  });

  test('sıradaki adımın istasyonu yok, pasif ya da fason: teslim açılmaz, nedeni ve parçanın yeri söylenir', async () => {
    const hal = [
      ['istasyon_id = NULL, makine_id = NULL', /Sıradaki adımın \(OP 20 Adım 2\) istasyonu seçilmedi; parça ORN karantina \d+ yerinde bekliyor\./],
      ['istasyon_id = NULL, makine_id = NULL, fason_firmasiz = true, ayar_suresi_dk = NULL, birim_sure_dk = NULL', /Sıradaki adım OP 20 Adım 2 fason; parça ORN karantina \d+ yerinde bekliyor\./],
      [null, /Sıradaki adımın \(OP 20 Adım 2\) istasyonu pasif; parça ORN karantina \d+ yerinde bekliyor\./],
    ] as const;
    for (const [degisen, neden] of hal) {
      const { x, h } = await karantinada();
      if (degisen === null) await o().sahip.sorgu('UPDATE istasyon SET aktif = false WHERE id = $1', [x.ist[1]!.id]);
      else await o().sahip.sorgu(`UPDATE uretim_emirleri_is_emri SET ${degisen} WHERE id = $1`, [await isEmri(x, 20)]);
      const c = await karar(h.kayit, 'kabul');
      assert.match(c.uyari ?? '', neden);
      assert.equal((await kararTeslimleri(h.kayit)).length, 0);
      assert.equal(await stok(x), 'A/hm1/-/serbest=9 karantina/hm1/10/serbest=1');
      await defterTutar(x);
    }
  });

  test('son adımda kabul: teslim açılmaz, ürün durduğu yerde yazar', async () => {
    const { x, h } = await karantinada({ adim: 1 });
    const c = await karar(h.kayit, 'kabul');
    assert.match(c.uyari ?? '', /Sırada adım yok; parça ORN karantina \d+ yerinde, depoya oradan teslim edin\./);
    assert.equal((await kararTeslimleri(h.kayit)).length, 0);
    assert.equal(await stok(x), 'A/hm1/-/serbest=9 karantina/mm/-/serbest=1');
    await defterTutar(x);
  });

  test('sıradaki adım aynı istasyonda: istasyondaki parça taşınmaz, karantinadaki istasyona döner', async () => {
    for (const alindi of [false, true]) {
      const { x, h } = alindi ? await karantinada() : await hataliKur();
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2, makine_id = $3 WHERE id = $1', [await isEmri(x, 20), x.ist[0]!.id, x.ist[0]!.makine]);
      await karar(h.kayit, 'kabul');
      assert.deepEqual((await kararTeslimleri(h.kayit)).map((t) => t.hedef), alindi ? [x.ist[0]!.konum] : []);
      await defterTutar(x);
    }
  });

  test('iki parçadan biri alınmışken ikisine kabul: biri karantinadan, biri istasyondan yola çıkar', async () => {
    const { x, h, alanlar } = await hataliKur({ hataliAdet: 2 });
    await al((await kaliteye(h.kayit)).teslimler[0]!, { alinan: '1' });
    await karar(h.kayit, 'kabul');
    const t = await kararTeslimleri(h.kayit);
    assert.deepEqual(t.map((r) => [r.kaynak, r.miktar]).sort(), [[alanlar[0], '1'], [x.ist[0]!.konum, '1']].sort());
    assert.equal(new Set(t.map((r) => r.lotNo)).size, 2);
    for (const r of t) await teslim('operator', r, '1');
    assert.equal(await stok(x), 'A/hm1/-/serbest=8 B/hm1/10/serbest=2');
    await defterTutar(x);
  });

  test('hatalı ikinci adımda, kalanlar ondan önce ve sonra: kabul edilen parça üçüncü adıma gider', async () => {
    const x = await kur({ statulu: true, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    await karar(h.kayit, 'kabul');
    const [t] = await kararTeslimleri(h.kayit);
    assert.deepEqual([t!.kaynak, t!.hedef], [x.ist[1]!.konum, x.ist[2]!.konum]);
    assert.equal(await stok(x), 'B/hm1/10/serbest=9 B/hm1/20/serbest=1');
    await defterTutar(x);
  });

  test('kabul edilen parça hatalı adımda sayılmamıştır: ayrı numarayla gidince lotta sayılanlar düzeltilebilir; önceki adımda sayılı kalır', async () => {
    const x = await kur({ statulu: true, adim: 3 });
    await basla(x.e, x.lot.id);
    await say(x.e, 10, x.lot.id);
    await bitir(x.e);
    await tasi(x, x.lot, 10, x.ist[0]!, x.ist[1]!, x.statu(10));
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    await karar(h.kayit, 'kabul');
    await say(x.e, 1, h.lot.id);
    const giden = await lotBul((await kararTeslimleri(h.kayit))[0]!.lotNo);
    await assert.rejects(say(x.e, -1, giden.id), /Bu lotta bu adımda sayılmış parça yok/);
    await say(x.e, -1, h.lot.id);
    assert.equal(await stok(x), 'B/hm1/10/serbest=9 B/hm1/20/serbest=1');
    const gidenSayildi = async (op: number) => {
      const isEmriId = await isEmri(x, op);
      return (await o().vt.tx((db) => sayimLotuSoyu(db, { uretimEmriId: x.e, isEmriId, lotId: h.lot.id, kartlar: [h.lot.id] })))?.flatMap((y) => (y.tur === 'bolme' && y.alt === giden.id ? [y.sayildi] : []));
    };
    assert.deepEqual([await gidenSayildi(10), await gidenSayildi(20), await gidenSayildi(30)], [[true], [false], [false]]);
    await defterTutar(x);
  });

  const reworkeIste = (kayit: number, kim = 'operator') => istek<HataliGonderCevabi & Hata>(kim, 'POST', `/stok/hatali-parcalar/${kayit}/reworke-gonder`);
  const reworke = async (kayit: number): Promise<HataliGonderCevabi> => hataliGonderCevabi.parse(await tamam(reworkeIste(kayit)));
  for (const onculler of [false, true]) {
    test(`öteki parçanın kalite, rework ve tekrar adımları rotadayken kabul (${onculler ? 'öncül listeli' : 'düz'} rota): parça tekrara değil sıradaki adıma gider`, async () => {
      const x = await kur({ adet: 5, adim: 2, statulu: true, onculler });
      await basla(x.e, x.lot.id);
      const ilk = await hatali(x.e, 2, x.lot);
      const kalani = await hatali(x.e, 3, ilk.lot);
      assert.equal(kalani.kol, x.e, 'işin kalanı hatalı: adımlar işin kendi rotasına eklenir');
      const c = await karar(ilk.kayit, 'kabul');
      const [t] = await kararTeslimleri(ilk.kayit);
      assert.deepEqual([t?.durum, t?.miktar, t?.hedef, t?.isEmriId], ['yolda', '2', x.ist[1]!.konum, await isEmri(x, 20)], String(c.uyari));
      await defterTutar(x);
    });
  }

  test('H21 rework: parçası istasyonda duranı kapsamı başka istasyon olan operatör gönderemez, kararı verebilen gönderir', async () => {
    const x = await kur({ adet: 5, adim: 2 });
    await basla(x.e, x.lot.id);
    const h = await hatali(x.e, 1, x.lot);
    await karar(h.kayit, 'rework');
    await kaynakYaz(h.kol, x.ist[1]!.makine);
    await kapsamda('operator', [x.ist[1]!], async () => { assert.equal((await reworkeIste(h.kayit)).durum, 403); });
    await kapsamda('yonetici', [x.ist[1]!], async () => { assert.equal((await reworkeIste(h.kayit, 'yonetici')).durum, 200); });
  });

  test('H12 rework: parça karantinada istasyon bekler; seçilince gönderilir, iki basış tek teslim; geri çekilince yeniden; iş bitince hammadde bir kez düşer', async () => {
    const { x, h, alanlar } = await karantinada();
    await karar(h.kayit, 'rework');
    const w = await lotBul(`${x.lot.lotNo}-W1`);
    assert.equal(await lotStogu(x, w), 'karantina/hm1/-/serbest=1');
    const yer = await alanAdi(alanlar[0]!);
    assert.deepEqual(await sonraki(h.kayit), { durum: 'istasyon-bekliyor', yer, hedef: null, teslimNo: null });
    const erken = await reworkeIste(h.kayit);
    assert.deepEqual([erken.durum, /istasyonu seçilmedi/.test(erken.govde.mesaj)], [409, true]);

    await kaynakYaz(h.kol, x.ist[1]!.makine);
    const hedef = await adi(x.ist[1]!);
    assert.deepEqual(await sonraki(h.kayit), { durum: 'gonderilebilir', yer, hedef, teslimNo: null });
    const [a, b] = await Promise.all([reworke(h.kayit), reworke(h.kayit)]);
    assert.deepEqual(a.teslimler.map((t) => t.id), b.teslimler.map((t) => t.id));
    assert.deepEqual(a.sonraki, { durum: 'yolda', yer, hedef, teslimNo: a.teslimler[0]!.no, teslimId: a.teslimler[0]!.id });
    await tamam(istek('operator', 'POST', `/stok/teslimler/${a.teslimler[0]!.id}/iptal-et`, { surum: a.teslimler[0]!.surum }));
    assert.equal((await sonraki(h.kayit))?.durum, 'gonderilebilir');
    const c = await reworke(h.kayit);
    assert.notEqual(c.teslimler[0]!.id, a.teslimler[0]!.id);
    await teslim('operator', c.teslimler[0]!, '1');
    const ulasan = await sonraki(h.kayit);
    assert.deepEqual([ulasan?.durum, ulasan?.islenecekIstasyonId], ['ulasti', x.ist[1]!.id], '5429: rework adımı orada bitmedi');
    assert.equal(await lotStogu(x, w), 'B/hm1/-/serbest=1');
    assert.equal((await reworkeIste(h.kayit)).durum, 409);

    // Rework biter, parça hatalı bulunduğu istasyona döner ve adımı yeniden geçer.
    await say(x.e, 9, (await bugunku(h.lot.id)).id);
    await bitir(x.e);
    await basla(h.kol, null);
    await bitir(h.kol, 1);
    assert.equal((await sonraki(h.kayit))?.islenecekIstasyonId, undefined, '5429: orada işi bitti');
    await tasi(x, w, 1, x.ist[1]!, x.ist[0]!, null);
    assert.equal((await sonraki(h.kayit))?.islenecekIstasyonId, x.ist[0]!.id, '5429: döndü, adımı yeniden geçecek');
    await basla(h.kol, null);
    await bitir(h.kol, 1);
    assert.equal(await stok(x), 'A/hm1/10/serbest=10');
    assert.equal((await sonraki(h.kayit))?.islenecekIstasyonId, undefined, '5429: rework bitti');
    await defterTutar(x);
  });

  test('rework: istasyondaki parça aynı istasyonda işlenecekse gönderilmez; gönderilmeden sayılırsa stok bir kez düşer', async () => {
    const { x, h } = await hataliKur();
    await karar(h.kayit, 'rework');
    await kaynakYaz(h.kol, x.ist[0]!.makine);
    const burada = await sonraki(h.kayit);
    assert.deepEqual([burada?.durum, burada?.islenecekIstasyonId], ['ulasti', x.ist[0]!.id]);
    assert.match((await reworkeIste(h.kayit)).govde.mesaj, /zaten rework istasyonunda/);
    await say(x.e, 9, (await bugunku(h.lot.id)).id);
    await bitir(x.e);
    for (let n = 0; n < 2; n += 1) { await basla(h.kol, null); await bitir(h.kol, 1); }
    assert.equal(await stok(x), 'A/hm1/10/serbest=10');
    await defterTutar(x);
  });

  test('rework parçası karantinadan gönderilmeden adımı yeniden sayılamaz: stok eksiye düşmez; gönderilip alınınca sayılır', async () => {
    const { x, h } = await karantinada();
    await karar(h.kayit, 'rework');
    await kaynakYaz(h.kol, x.ist[0]!.makine);
    await say(x.e, 9, (await bugunku(h.lot.id)).id);
    await bitir(x.e);
    await basla(h.kol, null);
    await bitir(h.kol, 1);
    await basla(h.kol, null);
    await assert.rejects(bitir(h.kol, 1), /bu istasyonda yetmiyor; 1 eksik/);
    assert.equal(await stok(x), 'A/hm1/10/serbest=9 karantina/hm1/-/serbest=1');
    assert.deepEqual([(await sonraki(h.kayit))?.durum, (await sonraki(h.kayit))?.hedef], ['gonderilebilir', await adi(x.ist[0]!)]);
    await teslim('operator', (await reworke(h.kayit)).teslimler[0]!, '1');
    await bitir(h.kol, 1);
    assert.equal(await stok(x), 'A/hm1/10/serbest=10');
    await defterTutar(x);
  });

  test('rework dışı kararda "Gönder" reddedilir', async () => {
    const kabul = await hataliKur();
    await karar(kabul.h.kayit, 'kabul');
    assert.equal((await reworkeIste(kabul.h.kayit)).durum, 409);
    const { x, h } = await hataliKur();
    await karar(h.kayit, 'rework');
    await kaynakYaz(h.kol, x.ist[1]!.makine);
    assert.equal((await reworkeIste(h.kayit)).durum, 200);
  });

  test('hurda ve red: hurdada parçanın götürüleceği yer söylenir; redde parça karantinada "red" görünür', async () => {
    const bir = await karantinada();
    assert.match((await karar(bir.h.kayit, 'hurda')).uyari ?? '', /Hurda alanı tanımlı değil/);
    assert.equal(await stok(bir.x), 'A/hm1/-/serbest=9');
    await ekle("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT id, 'ORN-HRD', 'ORN hurda', 'hurda' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    const iki = await karantinada();
    assert.match((await karar(iki.h.kayit, 'hurda')).uyari ?? '', /Parçayı hurda alanına götürün \(ORN hurda\)\./);
    assert.equal(await sonraki(iki.h.kayit), null);
    const uc = await karantinada();
    assert.equal((await karar(uc.h.kayit, 'red')).uyari, null);
    assert.deepEqual(await sonraki(uc.h.kayit), { durum: 'red', yer: await alanAdi(uc.alanlar[0]!), hedef: null, teslimNo: null });
  });
});
