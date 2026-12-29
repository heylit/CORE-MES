// 5487'nin öteki yolları: çıktı kartı, elle verilen ham madde, küsurlu reçete, lot kartları, ekrandan eklenen operasyon, tablo, elle giriş ve SmartES
// sayımı, sevkiyat işi, stok sayımı, lot reddi. İş ve hâller bas-operasyon.test.ts'teki gibidir; "eş" iş, ham maddesi OP 10'da olandır.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirSayim, operatorTerminaliyle, smartesSayimi } from '../uretim-emirleri/disari.ts';
import { basOperasyonOrtami } from './bas-operasyon-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { ekKoyucu } from './malzemesiz-ilk-adim-ortak.test.ts';
import { istasyonLotKarari, partiKaliteDurumuYap } from './disari.ts';
import { hareketYaz } from './sorgular.ts';
import { adimCiktisiCozucusuKaydet } from './servis.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';

const ON_ALTI_DORT = '10+16 10?4', IKI_IS = [{}, { es: true }] as const;
const GECMIS = ['4 adet sonraki adıma geçmişti; orada kırmızıya alındı.'];

describe('5487 malzemesiz operasyondan sonra başlayan parçanın kararı, öteki yollar (gerçek PostgreSQL)', { timeout: 600_000 }, () => {
  const t = basOperasyonOrtami('stok_basop_yol');
  const { ac, defter, halde, ham, isEmriNo, istek, o, olur, op20, tx, urunu, yer, yurut } = t;
  const malKabul = async (miktar: string): Promise<void> => {
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar, konumId: yer.freze.konum }] }));
  };

  test('K10: OP 20\'nin çıktısı ayrı kartsa karar o kartta ve üründe işler', async () => {
    const ara = await t.kart('hammadde');
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.opNo === 20 ? ara : null));
    try {
      const cikti = async (e: Emir): Promise<number[][]> => {
        const l = await o().vt.sorgu<{ ara: boolean; q: string; m: number }>('SELECT b.malzeme_id = $2 AS ara, b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 GROUP BY 1, 2', [e.id, ara]);
        return [true, false].map((x) => ['serbest', 'karar_bekliyor', 'red'].map((q) => l.find((y) => y.ara === x && y.q === q)?.m ?? 0));
      };
      for (const is of IKI_IS) for (const [karar, son] of [['ret', [16, 0, 4]], ['onay', [20, 0, 0]]] as const) {
        const e = await ac(is), ad = `${JSON.stringify(is)} ${karar}`;
        await yurut(e, `${ON_ALTI_DORT} 20+20`);
        assert.deepEqual(await cikti(e), [[16, 4, 0], [0, 0, 0]], ad);
        await yurut(e, '30+18');
        assert.deepEqual(await cikti(e), [[0, 2, 0], [16, 2, 0]], ad);
        await yurut(e, `10${karar}`);
        assert.deepEqual(await cikti(e), karar === 'ret' ? [[0, 0, 2], [16, 0, 2]] : [[2, 0, 0], [18, 0, 0]], ad);
        await yurut(e, '30+2');
        assert.deepEqual(await cikti(e), [[0, 0, 0], son], ad);
      }
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
    await defter();
  });

  // 40'ın 10'u elle çıkar; iş 35'liktir, son 10 parçası elle verilendendir. Ham maddesinin hepsi elle verilen iş 5493'tedir.
  test('K15: ham maddenin bir kısmı işe elle verilmişse parça yine kararıyla girer, ham madde bir kez düşer', async () => {
    for (const once of [false, true]) for (const [karar, son] of [['ret', [31, 0, 4]], ['onay', [35, 0, 0]]] as const) {
      const e = await ac(), ad = `${karar}, ${once ? 'karar önce' : 'karar sonra'}`;
      await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: e.parti, miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: e.id }));
      await yurut(e, `10+31 10?4${once ? ` 10${karar}` : ''} 20+35 30+35`);
      assert.deepEqual([await urunu(e), await ham()], [once ? son : [31, 4, 0], [5, 0, 0]], ad);
      if (!once) assert.deepEqual(await yurut(e, `10${karar}`), karar === 'ret' ? GECMIS : [], ad);
      assert.deepEqual([await urunu(e), await ham()], [son, [5, 0, 0]], ad);
    }
    await defter();
  });

  test('K16: parça başına 0,333 kg, ham madde üç lottan; bekleyen 4 parçadan az olmaz, ürün adedi bütündür', async () => {
    for (const is of IKI_IS) for (const karar of ['ret', 'onay'] as const) {
      const e = await ac(is), ad = `${JSON.stringify(is)} ${karar}`;
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET miktar = 0.333 WHERE is_emri_id IN (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [e.id]);
      await t.hamKalsin(e, 2);
      await malKabul('2.5');
      await malKabul('10');
      await yurut(e, `${ON_ALTI_DORT} 20+7 20+13`);
      const [serbest, bekleyen, red] = await op20() as [number, number, number];
      assert.deepEqual([Math.round((serbest + bekleyen) * 1000), red, bekleyen >= 1.332 && bekleyen < 1.34], [6660, 0, true], `${ad} ${JSON.stringify([serbest, bekleyen])}`);
      await yurut(e, '30+20');
      assert.deepEqual(await urunu(e), [16, 4, 0], ad);
      await yurut(e, `10${karar}`);
      assert.deepEqual([await urunu(e), (await op20())[1]], [karar === 'ret' ? [16, 0, 4] : [20, 0, 0], 0], ad);
    }
    await defter();
  });

  test('K18: iki malzeme kartıyla sayılan işte karar kendi kartının lotunda işler', async () => {
    const operator = await t.kisi('operator');
    const e = await ac({ adimlar: 2 });
    await malKabul('40');
    const ikinci = await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
    const kartAc = (sira: number, parti: number) => t.ekle('INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, parti_id, acan_kisi_id, adet) VALUES ($1, $2, $3, $4, $5, 10) RETURNING id',
      [e.id, sira, yer.hm, parti, t.kisiler.get('yonetici')]);
    const a = await kartAc(91, e.parti), b = await kartAc(92, ikinci);
    const kartla = async (opNo: number, adet: number, refakatPartisiId: number, kararBekliyor = false): Promise<void> => {
      const isEmriId = await isEmriNo(e.id, opNo);
      await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, operator, e.id, sayimGovdesi.parse({ tur: 'saglam', adet, refakatPartisiId }), kararBekliyor ? { kararBekliyor, isEmriId } : { ilkParca: 'gerekmez', isEmriId })));
    };
    const kartin = async (id: number): Promise<unknown[]> => (await o().vt.sorgu<{ q: string; m: number }>(
      'SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.refakat_partisi_id = $1 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1', [id])).map((x) => [x.q, x.m]);
    await kartla(10, 4, a, true);
    await kartla(10, 5, b);
    await kartla(20, 3, a);
    await kartla(20, 5, b);
    assert.deepEqual([await kartin(a), await kartin(b)], [[['karar_bekliyor', 3]], [['serbest', 5]]]);
    await t.kararVer(e, 10, 'ret');
    await kartla(20, 1, a);
    assert.deepEqual([await kartin(a), await kartin(b)], [[['red', 4]], [['serbest', 5]]]);
    await defter();
  });

  test('K20, K21: işin başına ekrandan eklenen operasyonda bekleyen parça kararıyla girer; başlamış operasyonun önüne eklenemez', async () => {
    for (const once of [false, true]) for (const [karar, son] of [['ret', [16, 0, 4]], ['onay', [20, 0, 0]]] as const) {
      const e = await ac({ ek: true }), ad = `${karar}, ${once ? 'karar önce' : 'karar sonra'}`;
      await yurut(e, `5+16 5?4${once ? ` 5${karar}` : ''} 10+20 20+20 30+20`);
      assert.deepEqual([await urunu(e), await ham()], [once ? son : [16, 4, 0], [20, 0, 0]], ad);
      if (!once) assert.deepEqual(await yurut(e, `5${karar}`), karar === 'ret' ? GECMIS : [], ad);
      assert.deepEqual(await urunu(e), son, ad);
    }
    const f = await ac({ es: true });
    await yurut(f, '10+6');
    await assert.rejects(ekKoyucu({ o, istek, surum: t.surumu } as unknown as Parameters<typeof ekKoyucu>[0])(f.id), /Ek adım yalnız başlamamış adımların önüne/);
    await defter();
  });

  test('K22: SmartES sayımında da aynı; elle giriş ve üretim girişi tablosu bekleyen ya da reddedilmiş parçayı saydırmaz', async () => {
    const yonetici = await t.kisi('yonetici');
    const makine = async (isEmriId: number) => t.ekle('SELECT makine_id::int AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]);
    const smartesten = (e: Emir, isEmriId: number) => tx((db) => smartesSayimi(db, yonetici.id, e.id, { tur: 'saglam', adet: 20 }, { onayKimligi: 548_700 + isEmriId, isEmriId }));
    for (const once of [false, true]) {
      const e = await ac(), ad = `smartes, ${once ? 'karar önce' : 'karar sonra'}`;
      await yurut(e, `${ON_ALTI_DORT}${once ? ' 10ret' : ''}`);
      await smartesten(e, await isEmriNo(e.id, 20));
      assert.deepEqual([await op20(), await ham()], [once ? [16, 0, 4] : [16, 4, 0], [20, 0, 0]], ad);
      await smartesten(e, await isEmriNo(e.id, 30));
      assert.deepEqual(await urunu(e), once ? [16, 0, 4] : [16, 4, 0], ad);
      if (!once) await yurut(e, '10ret');
      assert.deepEqual(await urunu(e), [16, 0, 4], ad);
    }
    const yollar: Record<string, (e: Emir, isEmriId: number, adet: number) => ReturnType<typeof istek<{ mesaj?: string }>>> = {
      tablo: (_e, isEmriId, yeni) => istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kaydet', {
        operasyonlar: [{ isEmriId, saglam: { eski: null, yeni }, bitir: false }], operatorId: yonetici.id, tarih: null, neden: null, hurdaNedeniId: null, onaylanan: [] }),
      'elle giriş': async (e, isEmriId, saglam) => istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/elle-hareket`, {
        isEmriId, baslangic: null, bitis: null, saglam, hurda: 0, hurdaNedeniId: null, operatorId: yonetici.id, makineId: await makine(isEmriId), not: null, engelOnayi: true }),
    };
    for (const [yol, say] of Object.entries(yollar)) for (const once of [false, true]) {
      const e = await ac(), op = await isEmriNo(e.id, 20), son = await isEmriNo(e.id, 30), ad = `${yol}, ${once ? 'karar önce' : 'karar sonra'}`;
      await yurut(e, `${ON_ALTI_DORT}${once ? ' 10ret' : ''}`);
      const c = await say(e, op, 20);
      assert.deepEqual([c.durum, /en çok 16 adet girilebilir/.test(c.govde.mesaj ?? '')], [409, true], `${ad} ${JSON.stringify(c.govde)}`);
      await olur(say(e, op, 16));
      await olur(say(e, son, 16));
      if (!once) assert.deepEqual(await yurut(e, '10ret'), [], ad);
      assert.deepEqual([await urunu(e), await ham()], [[16, 0, 0], [24, 0, 0]], ad);
    }
    await defter();
  });

  test('K24: sevkiyat işiyle yalnız serbest parça çıkar; bekleyen onaydan sonra çıkar', async () => {
    for (const is of IKI_IS) {
      const e = await ac(is), ad = JSON.stringify(is);
      const cikan = async (): Promise<number> => (await o().vt.tek<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_hareketi WHERE uretim_emri_id = $1 AND tur = 'cikis' AND cikis_nedeni = 'sevk'", [e.id]))!.m;
      await yurut(e, `${ON_ALTI_DORT} 20+20 30+20`);
      const { kalemIdleri } = await olur(istek<{ kalemIdleri: number[] }>('yonetici', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(e.id)}`], tasima: 'firma', erkenGerekce: 'ORN eldeki istendi' }));
      const cikis = (ne: 'cikis' | 'geri-al') => olur(istek('yonetici', 'POST', `/stok/depo-sevk/${String(kalemIdleri[0])}/${ne}`));
      await cikis('cikis');
      assert.deepEqual([await cikan(), await urunu(e)], [16, [0, 4, 0]], ad);
      await yurut(e, '10onay');
      assert.deepEqual(await urunu(e), [4, 0, 0], ad);
      await cikis('geri-al');
      await cikis('cikis');
      assert.deepEqual(await urunu(e), [0, 0, 0], ad);
    }
    await defter();
  });

  test('K27c: 5470\'ten önce malzemesiz operasyonun hâline yazılmış eksi, o operasyon açıkken de stok sayımıyla sıfırlanır', async () => {
    const e = await ac(), yonetici = await t.kisi('yonetici');
    await yurut(e, '10+20');
    await tx(async (db) => {
      const y = { malzemeId: yer.hm, konumId: yer.freze.konum, statuId: t.statu.get(10)!, kaliteDurumu: 'serbest' as const, partiId: null };
      await hareketYaz(db, hareket({ tur: 'cikis', cikisNedeni: 'uretime_sarf', malzemeId: y.malzemeId, miktar: '20', kisiId: yonetici.id, kaynakKonumId: y.konumId, kaynakStatuId: y.statuId, kaynakKaliteDurumu: 'serbest', uretimEmriId: e.id }));
      await bakiyeDegistir(db, { ...y, fark: -20_000n });
    });
    assert.deepEqual((await halde(10)).slice(0, 3), [-20, 0, 0]);
    const c = await istek('yonetici', 'POST', '/stok/sayim', { konumId: yer.freze.konum, satirlar: [
      { malzemeId: yer.hm, partiId: null, statuId: t.statu.get(10), beklenenMiktar: '-20', sayilanMiktar: '0' }, { malzemeId: yer.hm, partiId: e.parti, statuId: null, beklenenMiktar: '40', sayilanMiktar: '40' }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const { farklar } = await olur(istek<{ farklar: { id: number; surum: number; malzemeId: number; durum: string }[] }>('yonetici', 'GET', '/stok/sayim-farklari'));
    for (const x of farklar.filter((y) => y.malzemeId === yer.hm && y.durum === 'bekliyor')) await olur(istek('yonetici', 'POST', '/stok/sayim-farklari/toplu-onayla', { farklar: [{ id: x.id, surum: x.surum }] }));
    assert.deepEqual((await halde(10)).slice(0, 3), [0, 0, 0]);
    await defter();
  });

  // Azaltılan sayımın kırmızı bıraktığı ham madde yeniden sayılınca önce alınır (K13). Aynı lotu aynı istasyonda kullanan ikinci iş 3, depo 5 kırmızı bırakır.
  test('K13f: geri bırakılan kırmızının yalnız işin kendisininki, yalnız sayılan istasyondan alınır', async () => {
    const e = await ac(), komsu = await ac({ ortak: e }), { id } = await t.kisi('yonetici');
    await olur(istek('yonetici', 'POST', '/stok/tasima', { malzemeId: yer.hm, kaynakKonumId: yer.freze.konum, hedefKonumId: yer.depo.konum, partiId: e.parti, miktar: '5' }));
    await tx((db) => partiKaliteDurumuYap(db, id, { partiId: e.parti, hedef: 'red', aciklama: 'ORN', satirlar: [{ konumId: yer.depo.konum, statuId: null, kaliteDurumu: 'serbest', miktar: '5' }] }));
    const kirmizi = async (konumId: number): Promise<number> => (await o().vt.tek<{ m: number }>("SELECT COALESCE(sum(miktar), 0)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id IS NULL AND kalite_durumu = 'red'", [yer.hm, konumId]))!.m;
    await yurut(komsu, '10+2 10?3 20+5 10ret 20-5');
    await yurut(e, `${ON_ALTI_DORT} 20+18 10ret 20-18`);
    assert.deepEqual([await kirmizi(yer.freze.konum), await kirmizi(yer.depo.konum)], [5, 5], 'istasyonda 2 işin, 3 komşunun kırmızısı');
    await yurut(e, '20+20');
    assert.deepEqual([await op20(), await kirmizi(yer.freze.konum), await kirmizi(yer.depo.konum)], [[16, 0, 4], 3, 5]);
    await defter();
  });
  test('K13f: bırakılan kırmızının bir kısmı stoktan çıkmışsa yalnız duranı, aynı sayımda bekleyen de varsa yine önce o alınır', async () => {
    const a = await ac();
    await yurut(a, `${ON_ALTI_DORT} 20+20 10ret 20-20`);
    await olur(istek('yonetici', 'POST', '/stok/cikis', { cikisNedeni: 'numune', aciklama: 'ORN', malzemeId: yer.hm, konumId: yer.freze.konum, partiId: a.parti, kaliteDurumu: 'red', miktar: '3' }));
    await yurut(a, '20+20 30+20');
    assert.deepEqual([await urunu(a), await ham()], [[16, 0, 4], [17, 0, 0]]);
    const b = await ac();
    await yurut(b, '10?4 20+4 10ret 20-4 10?3 20+7');
    assert.deepEqual([await op20(), await ham()], [[0, 3, 4], [33, 0, 0]]);
    await yurut(b, '30+7 10ret');
    assert.deepEqual([await urunu(b), await ham()], [[0, 0, 7], [33, 0, 0]]);
    await defter();
  });

  // Ham maddesi son operasyonda olan iş.
  test('K13g: sayım azaltılınca yalnız parçanın ham maddesi kırmızı döner; yan malzeme, elle verilen ham madde, çıktı kartı', async () => {
    const yan = await t.kart('hammadde'), yanDurum = async (): Promise<unknown> =>
      o().vt.sorgu('SELECT kalite_durumu AS q, sum(miktar)::float AS m FROM stok_bakiye WHERE malzeme_id = $1 GROUP BY 1 ORDER BY 1', [yan]);
    const a = await ac({ adimlar: 2 });
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) SELECT id, $2, 2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [a.id, yan]);
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yan, miktar: '70', konumId: yer.freze.konum }] }));
    for (const tur of [1, 2]) {
      await yurut(a, tur === 1 ? `${ON_ALTI_DORT} 20+20 10ret` : '20+20');
      assert.deepEqual([await urunu(a), await ham(), await yanDurum()], [[16, 0, 4], [20, 0, 0], [{ q: 'serbest', m: 30 }]], String(tur));
      await yurut(a, '20-20');
      assert.deepEqual([await urunu(a), await ham(), await yanDurum()], [[0, 0, 0], [36, 0, 4], [{ q: 'serbest', m: 70 }]], String(tur));
    }
    // Yan malzeme kırmızıysa bütün ürün kırmızı girer; ham maddesi kırmızı dönen yine yalnız reddedilmiş parçalarınkidir.
    const { id } = await t.kisi('yonetici'), partiId = await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yan]);
    await tx((db) => partiKaliteDurumuYap(db, id, { partiId, hedef: 'red', aciklama: 'ORN' }));
    await yurut(a, '20+20');
    assert.deepEqual([await urunu(a), await ham()], [[0, 0, 20], [20, 0, 0]]);
    await yurut(a, '20-20');
    assert.deepEqual([await urunu(a), await ham()], [[0, 0, 0], [36, 0, 4]]);
    const b = await ac({ adimlar: 2 });
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: yer.hm, konumId: yer.freze.konum, partiId: b.parti, miktar: '10', cikisNedeni: 'uretime_sarf', uretimEmriId: b.id }));
    await yurut(b, '10+31 10?4 20+35 10ret 20-35');
    assert.deepEqual([await urunu(b), await ham()], [[0, 0, 0], [26, 0, 4]], 'reddedilen bütün parça olarak döner');
    await yurut(b, '20+35');
    assert.deepEqual([await urunu(b), await ham()], [[31, 0, 4], [5, 0, 0]]);
    const ara = await t.kart('hammadde');
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.opNo === 20 ? ara : null));
    try {
      const c = await ac();
      await yurut(c, `${ON_ALTI_DORT} 20+20 10ret 20-20`);
      assert.deepEqual(await ham(), [36, 0, 4]);
      await yurut(c, '20+20 30+20');
      assert.deepEqual([await urunu(c), await ham()], [[16, 0, 4], [20, 0, 0]]);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
    await defter();
  });

  test('K35: katılan kolun kırmızı bıraktığı ham madde, ana işin reddinin yerine alınmaz', async () => {
    const e = await ac({ baslat: 0 }), kol = { ...e, id: await t.kolAyir(e.id, 4, 30, 1) };
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2 WHERE uretim_emri_id = $1 AND op_no = 20', [kol.id, await t.makineEkle(yer.freze.id)]);
    for (const op of [10, 20]) await t.adimaBasla(kol, op);
    await yurut(kol, '10+2 10?2 20+4 10ret 20-4 20+2');
    for (const op of [10, 20]) await t.bitir(kol.id, await isEmriNo(kol.id, op));
    assert.equal((await o().vt.tek<{ ana: number | null }>('SELECT birlestigi_emir_id AS ana FROM uretim_emri WHERE id = $1', [kol.id]))!.ana, e.id, 'kol katıldı');
    assert.deepEqual([await op20(), await ham()], [[2, 0, 0], [36, 0, 2]], 'kolun 2 kırmızısı ham maddede');
    for (const op of [10, 20]) await t.adimaBasla(e, op);
    await yurut(e, '10+10 10?2 10ret 20+12');
    assert.deepEqual([await op20(), await ham()], [[12, 0, 2], [24, 0, 2]], 'iki işin reddi 4 parça');
    await defter();
  });

  // Ham madde işe bağlı teslimle depodan istasyona gelir; lot reddi işin istasyondaki malzemesini böyle bulur.
  test('K25b: malzemesiz operasyonun lot reddi, işin sayılmamış ham maddesini bugünkü gibi kırmızıya alır; ilerlemiş parçaya erişmez', async () => {
    const yonetici = await t.kisi('yonetici');
    const reddet = async (e: Emir): Promise<string> => {
      const isEmriId = await isEmriNo(e.id, 10);
      return tx((db) => istasyonLotKarari(db, { uretimEmriId: e.id, isEmriId, istasyonId: yer.freze.id, kisiId: yonetici.id, karar: 'ret', adet: '20', lotNo: 'ORN-LOT' }));
    };
    const e = await ac();
    await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: '30', konumId: yer.depo.konum }] }));
    const partiId = await t.ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [yer.hm]);
    const { teslim } = await olur(istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: yer.hm, miktar: '30', statuId: null, partiId, kaynak: { istasyonId: yer.depo.id }, hedef: { istasyonId: yer.freze.id }, uretimEmriId: e.id, kartOnayi: true, not: null, kaynakKimligi: crypto.randomUUID() }));
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(teslim.id)}/teslim-al`, { surum: teslim.surum, alinan: '30' }));
    await yurut(e, '10+8');
    assert.deepEqual([await reddet(e), await ham(), (await halde(10)).slice(0, 3)], ['12', [58, 0, 12], [0, 0, 0]]);
    const f = await ac();
    await yurut(f, '10+20 20+20');
    assert.deepEqual([await reddet(f), await ham(), await op20()], ['0', [20, 0, 0], [20, 0, 0]]);
    await defter();
  });
});
