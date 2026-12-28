import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { isTakibiCevabi, type IsTakibiCevabi, type TakipIsi } from '#paylasilan/sozlesme/is-takibi.ts';
import type { IsMalzemeleriCevabi, IstasyonSepetleriCevabi, Teslim, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { uygulamaSecenekleri } from '../../uygulama-secenekleri.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { emirBaslat, emirBitir, emirDevam, emirDurdur, emirSayim, takipAdimlari, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import * as sorgular from './sorgular.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { isTakibi } from './is-takibi.ts';

const PAROLA = 'dogru-parola-1';
const OPERATOR_ISLEMLERI = ['arkon.operator', 'sayfa.kuyruk', 'sayfa.uretim-terminali', 'terminal.uret', 'stok.istek'];
interface Emir { id: number; hammadde: number; urun: number; adimlar: number[] }
interface Yer { istasyonId: number; kod: string; makineId: number }

// 4705: operatörün iş panosu okuması. Emir OP 10 (A), OP 20 (fason ya da B), OP 30 (C) adımlıdır; OP 10 adet başına bir hammadde ister.
describe('operatörün iş panosu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  let operator: Kullanici;
  let cerez = '';
  let depocu = '';
  let [projeId, firmaId, tipId, depoKonum, merkez, durusNedeni, hurdaNedeni] = [0, 0, 0, 0, 0, 0, 0];
  let sira = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);

  async function kisiKur(kullaniciAdi: string, islemler: readonly string[]): Promise<Kullanici> {
    const yoneticiRolu = await ekle("SELECT id FROM rol WHERE kod = 'yonetici'");
    const rol = await ekle('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${kullaniciAdi}`]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol, islemler]);
    return tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonetici.id, id, rol);
      await rolAl(db, yonetici.id, id, yoneticiRolu);
      return (await kullaniciYukle(db, id))!;
    });
  }
  async function giris(kullaniciAdi: string): Promise<string> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    return String(g.headers['set-cookie']).split(';')[0]!;
  }
  async function yerKur(isMerkeziId = merkez): Promise<Yer> {
    const kod = `ITK${String((sira += 1))}`;
    const istasyonId = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [kod, `ORN ${kod}`, isMerkeziId]);
    await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', 'ORN istasyon', $1::int FROM stok_depo WHERE kod = 'ANA'
      ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [istasyonId]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2)', [yonetici.id, istasyonId]);
    return { istasyonId, kod, makineId: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`${kod}-M`, 'ORN tezgah', istasyonId]) };
  }
  const makineyeVer = (k: Kullanici, y: Yer) => o().sahip.sorgu("INSERT INTO makine_kisi (makine_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2000-01-01', 50)", [y.makineId, k.id]);
  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ITK-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [`itk-${String(sira)}`, tur, sira, JSON.stringify({ id: `itk-${String(sira)}`, com: { ad: `ORN kart ${String(sira)}`, birim: 'adet' } }), yonetici.id]);
  }
  async function emirAc(yerler: readonly (Yer | 'fason')[], adet = 10, birAdet = '1'): Promise<Emir> {
    const [urun, hammadde] = [await kart('mamul'), await kart('hammadde')];
    const revizyon = await ekle("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [urun, yonetici.id]);
    for (const i of yerler.keys()) {
      const op = (i + 1) * 10;
      await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3)', [urun, op, revizyon]);
      const adim = await ekle('INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [revizyon, urun, op, i + 1, tipId, `Adım ${String(op)}`]);
      if (i === 0) await o().sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) VALUES ($1, $2, $3)', [adim, hammadde, birAdet]);
    }
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '100', now())", [hammadde, depoKonum]);
    const c = await tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: revizyon, projeId,
      isEmirleri: yerler.map((y, i): IsEmriGirdisi => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${String((i + 1) * 10)}`, operasyonTipiId: tipId,
        kaynak: y === 'fason' ? { tur: 'fason', id: firmaId } : { tur: 'makine', id: y.makineId },
        ayarSuresiDk: y === 'fason' ? null : '10', birimSureDk: y === 'fason' ? null : '1', terminGun: y === 'fason' ? 5 : null,
        bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler: i === 0 ? [{ malzemeNo: hammadde, miktar: birAdet }] : [],
      })),
    }));
    // Pano yalnız terminale gönderilmiş işe "Başlayabilir" der.
    for (const [i, y] of yerler.entries()) {
      const kimlik = `tmi-ie-${String(c.isEmriIdleri[i])}`;
      if (y !== 'fason') await tx((db) => sorgular.belgeYaz(db, 'pkgs', kimlik, { id: kimlik, status: 'published', version: 1, publishedAt: 1764500000000 }, 1, yonetici.id));
    }
    return { id: c.uretimEmriId, hammadde, urun, adimlar: [...c.isEmriIdleri] };
  }
  async function cagir<T>(cookie: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<T> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde }) });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }
  // Depodan istasyona; gönderen ile alan ayrı kişidir.
  const gonder = async (malzemeId: number, miktar: string, hedefIstasyonId: number, uretimEmriId: number, istekId: number | null = null): Promise<Teslim> =>
    (await cagir<TeslimCevabi>(depocu, 'POST', '/stok/teslimler/gonder', {
      malzemeId, miktar, statuId: null, kaynak: { konumId: depoKonum }, hedef: { istasyonId: hedefIstasyonId }, istekId, uretimEmriId, not: null, kaynakKimligi: randomUUID(), kartOnayi: true,
    })).teslim;
  const al = (t: Teslim, cookie: string) => cagir(cookie, 'POST', `/stok/teslimler/${t.id}/teslim-al`, { surum: t.surum, alinan: t.miktar });
  const sepetler = (cookie: string, istasyonId: number, uretimEmriId: number) =>
    cagir<IstasyonSepetleriCevabi>(cookie, 'GET', `/stok/teslim-kutusu/istasyon-sepetleri?istasyonId=${istasyonId}&uretimEmriId=${uretimEmriId}`);
  const oku = async (cookie = cerez, sorgu = ''): Promise<IsTakibiCevabi> => {
    const c = await app.inject({ method: 'GET', url: `/api/arkon/is-takibi${sorgu}`, headers: { cookie } });
    assert.equal(c.statusCode, 200, c.body);
    return isTakibiCevabi.parse(c.json());
  };
  const is = async (isEmriId: number, cookie = cerez, sorgu = ''): Promise<TakipIsi> => {
    const x = (await oku(cookie, sorgu)).isler.find((i) => i.isEmriId === isEmriId);
    assert.ok(x, 'iş panoda yok');
    return x;
  };
  const adimlari = async (emirId: number, cookie = cerez) => (await oku(cookie)).emirler.find((e) => e.emirId === emirId)!.adimlar;

  before(async () => {
    ortam = await testVeritabaniKur('arkon_is_takibi');
    const { vt, ayar, sahip } = ortam;
    yonetici = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }))))!;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ITK-', 0)");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.ITK', 'ORN proje', $1) RETURNING id", [yonetici.id]);
    firmaId = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [yonetici.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ITK', 'ORN tip', 'TAL') RETURNING id");
    merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ITKM', 'ORN merkez') RETURNING id");
    durusNedeni = await ekle("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('ITK-D', 'ORN takım bekliyor', 'plansiz', 901) RETURNING id");
    hurdaNedeni = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ITK-H', 'ORN ölçü', 902) RETURNING id");
    depoKonum = await ekle("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
    app = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
    operator = await kisiKur('operator', OPERATOR_ISLEMLERI);
    cerez = await giris('operator');
    depocu = await giris('yonetici');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('oturumsuz 401, sayfası olmayan 403; malzeme yetkisi olmayan işleri görür, malzemesi null', async () => {
    assert.equal((await app.inject({ method: 'GET', url: '/api/arkon/is-takibi' })).statusCode, 401);
    await kisiKur('sayfasiz', ['arkon.operator']);
    assert.equal((await app.inject({ method: 'GET', url: '/api/arkon/is-takibi', headers: { cookie: await giris('sayfasiz') } })).statusCode, 403);
    const a = await yerKur();
    const e = await emirAc([a]);
    const isteksiz = await kisiKur('isteksiz', OPERATOR_ISLEMLERI.filter((x) => x !== 'stok.istek'));
    await makineyeVer(isteksiz, a);
    const c = await oku(await giris('isteksiz'));
    const satir = c.isler.find((i) => i.isEmriId === e.adimlar[0])!;
    assert.equal(c.malzemeOkunur, false);
    assert.deepEqual([satir.benim, satir.malzeme, satir.verilecek, satir.sutun, satir.eylemler], [true, null, null, 'baslayabilir', ['ac']]);
    const [ilk] = c.emirler.find((x) => x.emirId === e.id)!.adimlar;
    assert.deepEqual([ilk!.giren, ilk!.cikan], [null, null], 'bilinmeyen sıfır yazılmaz');
  });

  test('izinli iş merkezi dışındaki iş, emri ve rotası gelmez; aynı emrin kapsamdaki adımı gelir', async () => {
    const [ic, dis] = [await yerKur(), await yerKur(await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('ITKD', 'ORN dış merkez') RETURNING id"))];
    const [yalnizDis, karma] = [await emirAc([dis]), await emirAc([ic, dis])];
    const kisitli = await kisiKur('kisitli', OPERATOR_ISLEMLERI);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisitli.id, merkez]);
    const k = await giris('kisitli');
    const c = await oku(k, `?istasyon=${dis.kod}`);
    const isler = new Set(c.isler.map((i) => i.isEmriId));
    assert.deepEqual([...yalnizDis.adimlar, ...karma.adimlar].map((x) => isler.has(x)), [false, true, false]);
    assert.equal(c.emirler.some((x) => x.emirId === yalnizDis.id), false);
    assert.equal(c.isler.some((i) => i.istasyonId === dis.istasyonId), false, 'cihazın istasyonu kapsamı genişletmez');
    assert.ok((await oku()).isler.some((i) => i.isEmriId === yalnizDis.adimlar[0]), 'kısıtsız kişi görür');
  });

  test('istek, teslim, teslim alma, başlatma, sayım, hatalı, durdurma ve teslim et: pano her adımda aynı sayıları gösterir', async () => {
    const [a, b] = [await yerKur(), await yerKur()];
    await makineyeVer(operator, a);
    const e = await emirAc([a, b]);
    const [op10, op20] = [e.adimlar[0]!, e.adimlar[1]!];
    const ozet = async () => { const x = await is(op10); return [x.sutun, x.malzeme?.elde, x.malzeme?.gelecek, x.malzeme?.eksik, x.eylemler]; };

    assert.deepEqual(await ozet(), ['malzeme', 0, 0, 10, ['iste']]);
    const { malzeme } = await is(op10);
    assert.deepEqual([malzeme!.istenecek?.malzemeId, malzeme!.istenecek?.adet, malzeme!.acikIstek], [e.hammadde, 10, null]);
    const iste = await cagir<IsMalzemeleriCevabi>(cerez, 'POST', '/stok/teslim-kutusu/is-malzemeleri/iste',
      { istasyonId: a.istasyonId, uretimEmriId: e.id, opNo: 10, malzemeId: e.hammadde, kaynakKonumId: depoKonum, kaynakKimligi: randomUUID() });
    const istek = iste.isler.find((x) => x.uretimEmriId === e.id)!.malzemeler[0]!.istek!;
    assert.equal((await is(op10)).malzeme!.acikIstek?.id, istek.id);
    assert.deepEqual(await ozet(), ['malzeme', 0, 0, 10, []], 'isteği açık malzeme yeniden istenmez');

    const t = await gonder(e.hammadde, '6', a.istasyonId, e.id, istek.id);
    assert.deepEqual(await ozet(), ['malzeme', 0, 6, 4, ['teslim-al']]);
    const sepet = await sepetler(cerez, a.istasyonId, e.id);
    assert.equal((await is(op10)).malzeme!.gelecek, sepet.gelen.yolda.reduce((n, x) => n + Number(x.miktar), 0), 'terminalin Teslim al sepetiyle aynı');
    await al(t, cerez);
    assert.deepEqual(await ozet(), ['baslayabilir', 6, 0, 4, ['ac']], 'kısmi karşılanan istek açık kalır, yeniden istenmez');
    assert.equal((await adimlari(e.id))[0]!.giren, 6);

    await tx((db) => emirBaslat(db, yonetici, e.id, [a.makineId], undefined, op10));
    assert.equal((await is(op10)).sutun, 'simdi');
    await tx((db) => emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 3 }, { isEmriId: op10, ilkParca: 'gerekmez' }));
    let x = await is(op10);
    assert.deepEqual([x.durum, x.biten, x.kalan, x.verilecek, x.malzeme!.elde, x.malzeme!.eksik], ['calisiyor', 3, 7, 3, 3, 4]);
    assert.deepEqual(x.eylemler, ['gec', 'teslim-et']);
    const rota = await adimlari(e.id);
    assert.deepEqual([rota[0]!.giren, rota[0]!.biten, rota[0]!.cikan], [6, 3, 0]);

    await tx((db) => emirSayim(db, yonetici, e.id, { tur: 'hurda', adet: 1, hurdaNedeniId: hurdaNedeni }, { isEmriId: op10, ilkParca: 'gerekmez' }));
    x = await is(op10);
    assert.deepEqual([x.hatali, x.kalan, x.malzeme!.elde, x.malzeme!.eksik], [1, 6, 2, 4], 'eksik, hatalı düştükten sonra kalan adetten');

    await tx((db) => emirDurdur(db, yonetici, e.id, durusNedeni, undefined, op10));
    x = await is(op10);
    assert.deepEqual([x.sutun, x.durum, x.bekleme], ['simdi', 'durdu', 'ORN takım bekliyor']);
    const sonraki = await is(op20, cerez, `?istasyon=${b.kod}`);
    assert.deepEqual([sonraki.sutun, sonraki.benim, sonraki.istasyonum, sonraki.hedef], ['onceki', false, true, 10]);
  });

  test('5433: aynı anda açık iki operasyondan her biri kendi duruş nedenini gösterir', async () => {
    const [a, b] = [await yerKur(), await yerKur()];
    const e = await emirAc([a, b]);
    const [op10, op20] = [e.adimlar[0]!, e.adimlar[1]!];
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'bagimsiz' WHERE id = $1", [op20]);
    const ikinci = await ekle("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('ITK-D2', 'ORN program bekliyor', 'planli', 903) RETURNING id");
    for (const y of [a, b]) await makineyeVer(operator, y);
    for (const id of [op10, op20]) await tx((db) => emirBaslat(db, yonetici, e.id, undefined, undefined, id));
    const durum = async () => (await tx((db) => takipAdimlari(db, [e.id]))).get(e.id)!.map((x) => [x.opNo, x.calisma, x.bekleme, x.durusPlanli]);

    await tx((db) => emirDurdur(db, yonetici, e.id, ikinci, undefined, op20));
    assert.deepEqual(await durum(), [[10, 'calisiyor', null, null], [20, 'durdu', 'ORN program bekliyor', true]], 'yalnız ikincisi durdu');
    assert.equal((await is(op20)).bekleme, 'ORN program bekliyor');
    assert.equal((await is(op10)).bekleme, null);
    await tx((db) => emirDurdur(db, yonetici, e.id, durusNedeni, undefined, op10));
    assert.deepEqual(await durum(), [[10, 'durdu', 'ORN takım bekliyor', false], [20, 'durdu', 'ORN program bekliyor', true]], 'ikisi farklı nedenle durdu');
  });

  test('5433: sonradan düzeltilen duruş nedeni düzeltilmiş hâliyle okunur; devam edince neden kalmaz', async () => {
    const a = await yerKur();
    const e = await emirAc([a]);
    const ikinci = await ekle("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('ITK-DZ', 'ORN eşlenen neden', 'planli', 904) RETURNING id");
    await makineyeVer(operator, a);
    await tx((db) => emirBaslat(db, yonetici, e.id));
    await tx((db) => emirDurdur(db, yonetici, e.id, durusNedeni));
    const durum = async () => (await tx((db) => takipAdimlari(db, [e.id]))).get(e.id)!.map((x) => [x.opNo, x.calisma, x.bekleme, x.durusPlanli]);
    assert.deepEqual(await durum(), [[10, 'durdu', 'ORN takım bekliyor', false]]);
    await o().sahip.sorgu("INSERT INTO uretim_olayi_duzeltmesi (olay_id, durus_nedeni_id, gerekce, yazan_kisi_id) SELECT max(id), $2, 'ORN eşleme', $3 FROM uretim_olayi WHERE emir_id = $1 AND olay = 'durdur'", [e.id, ikinci, yonetici.id]);
    assert.deepEqual(await durum(), [[10, 'durdu', 'ORN eşlenen neden', true]], 'düzeltilmiş neden');
    await tx((db) => emirDevam(db, yonetici, e.id));
    assert.deepEqual(await durum(), [[10, 'calisiyor', null, null]]);
  });

  test('önceki adımın parçası sonraki istasyonda gelecek sayılır; teslim edilince verilecek düşer, çıkan artar', async () => {
    const [a, b] = [await yerKur(), await yerKur()];
    const kisi = await kisiKur('ikiadim', OPERATOR_ISLEMLERI);
    await makineyeVer(kisi, a);
    await makineyeVer(kisi, b);
    const k = await giris('ikiadim');
    const e = await emirAc([a, b]);
    const [op10, op20] = [e.adimlar[0]!, e.adimlar[1]!];
    await al(await gonder(e.hammadde, '10', a.istasyonId, e.id), k);
    await tx((db) => emirBaslat(db, yonetici, e.id, [a.makineId], undefined, op10));
    await tx((db) => emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 10 }, { isEmriId: op10, ilkParca: 'gerekmez' }));
    await tx((db) => emirBitir(db, yonetici, e.id, undefined, undefined, op10));
    const sepet = await sepetler(k, b.istasyonId, e.id);
    const x = await is(op20, k);
    assert.deepEqual([x.sutun, x.malzeme!.elde, x.malzeme!.gelecek, x.malzeme!.eksik, x.malzeme!.istenecek], ['malzeme', 0, 10, 0, null], 'önceki adımın parçası depodan istenmez');
    assert.equal(x.malzeme!.gelecek, sepet.gelen.bekleyen.reduce((n, y) => n + Number(y.miktar), 0), 'terminalin Teslim al sepetiyle aynı');
    assert.deepEqual(x.eylemler, ['teslim-al']);
    const satir = sepet.gelen.bekleyen[0]!;
    await cagir(k, 'POST', '/stok/teslim-kutusu/sepet/cek',
      { istasyonId: b.istasyonId, kaynakIstasyonId: a.istasyonId, malzemeId: satir.malzemeId, partiId: satir.partiId, statuId: satir.statuId, miktar: '4', uretimEmriId: e.id, kaynakKimligi: randomUUID() });
    const sonra = await is(op20, k);
    assert.deepEqual([sonra.sutun, sonra.malzeme!.elde, sonra.malzeme!.gelecek, sonra.malzeme!.eksik, sonra.eylemler], ['baslayabilir', 4, 6, 0, ['ac', 'teslim-al']]);
    const [r10, r20] = await adimlari(e.id, k);
    assert.deepEqual([r10!.durum, r10!.giren, r10!.biten, r10!.cikan, r20!.giren], ['tamam', 10, 10, 4, 4]);
  });

  test('5430: 1,75 çubuktan kesilen 100 parça panoda 100 parçadır; bir kısmı verilince çıkan ve giren o kadardır', async () => {
    const [a, b] = [await yerKur(), await yerKur()];
    const kisi = await kisiKur('cubukpayi', OPERATOR_ISLEMLERI);
    await makineyeVer(kisi, a);
    await makineyeVer(kisi, b);
    const k = await giris('cubukpayi');
    const e = await emirAc([a, b], 100, '0.0175');
    const [op10, op20] = [e.adimlar[0]!, e.adimlar[1]!];
    await al(await gonder(e.hammadde, '0.875', a.istasyonId, e.id), k);
    assert.equal((await is(op10, k)).malzeme!.elde, 50, 'yarısı elli parçaya yeter');
    await al(await gonder(e.hammadde, '0.875', a.istasyonId, e.id), k);
    const ham = (await is(op10, k)).malzeme!;
    assert.deepEqual([ham.elde, ham.eksik, ham.istenecek], [100, 0, null], '1,75 çubuk yüz parçaya yeter');
    await tx((db) => emirBaslat(db, yonetici, e.id, [a.makineId], undefined, op10));
    await tx((db) => emirSayim(db, yonetici, e.id, { tur: 'saglam', adet: 100 }, { isEmriId: op10, ilkParca: 'gerekmez' }));
    await tx((db) => emirBitir(db, yonetici, e.id, undefined, undefined, op10));
    const satir = (await sepetler(k, b.istasyonId, e.id)).gelen.bekleyen[0]!;
    assert.deepEqual([satir.miktar, satir.birAdet], ['1.750', 0.0175]);
    const cek = (miktar: string) => cagir(k, 'POST', '/stok/teslim-kutusu/sepet/cek', {
      istasyonId: b.istasyonId, kaynakIstasyonId: a.istasyonId, malzemeId: satir.malzemeId, partiId: satir.partiId, statuId: satir.statuId, miktar, uretimEmriId: e.id, kaynakKimligi: randomUUID() });
    for (const [miktar, adet] of [['0.438', 25], ['1.312', 100]] as const) {
      await cek(miktar);
      const x = (await is(op20, k)).malzeme!, [r10, r20] = await adimlari(e.id, k);
      assert.deepEqual([x.elde, x.gelecek, x.eksik, r10!.cikan, r20!.giren], [adet, 100 - adet, 0, adet, adet], miktar);
    }
  });

  test('istasyonun stok yeri okunamayınca malzeme okunamadı olur, eksik ya da sıfır yazılmaz', async () => {
    const a = await yerKur();
    await makineyeVer(operator, a);
    const e = await emirAc([a]);
    await o().sahip.sorgu('DELETE FROM stok_konum WHERE istasyon_id = $1', [a.istasyonId]);
    const x = await is(e.adimlar[0]!);
    assert.deepEqual([x.malzeme!.durum, x.malzeme!.elde, x.malzeme!.eksik, x.sutun, x.eylemler], ['okunamadi', null, null, 'baslayabilir', ['ac']]);
  });

  test('fason adım rotada görünür, panoda satır açmaz; başka istasyonun işinde malzeme okunmaz', async () => {
    const [a, c] = [await yerKur(), await yerKur()];
    await makineyeVer(operator, a);
    const e = await emirAc([a, 'fason', c]);
    await o().sahip.sorgu("INSERT INTO plan_yerlesimi (is_emri_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '2 hours', $3)", [e.adimlar[2], yonetici.id, yonetici.id]);
    const cevap = await oku();
    const [ilk, son] = [0, 2].map((n) => cevap.isler.find((i) => i.isEmriId === e.adimlar[n])!);
    assert.deepEqual([ilk!.makineId, ilk!.kisiler, son!.makineId, son!.kisiler], [a.makineId, [], null, [{ id: yonetici.id, ad: 'ORN yönetici' }]], 'planda kişiye verilen işin makinesi yok');
    assert.deepEqual(cevap.isler.filter((i) => i.emirId === e.id).map((i) => [i.opNo, i.benim, i.malzeme === null, i.sutun]).sort(), [[10, true, false, 'malzeme'], [30, false, true, 'onceki']]);
    const rota = cevap.emirler.find((x) => x.emirId === e.id)!.adimlar;
    assert.deepEqual(rota.map((x) => [x.opNo, x.fason, x.istasyon]), [[10, false, a.kod], [20, true, null], [30, false, c.kod]]);
    assert.deepEqual([rota[1]!.giren, rota[1]!.biten], [0, 0]);
  });

  test('sorgu sayısı başka istasyonların emirleriyle büyümez', async () => {
    const kisi = await kisiKur('sayan', OPERATOR_ISLEMLERI);
    const a = await yerKur();
    await makineyeVer(kisi, a);
    await emirAc([a]);
    const say = (): Promise<[number, number]> => tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, {
        get: (h, ad, alici) => {
          const d = Reflect.get(h, ad, alici) as unknown;
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      });
      return [(await isTakibi(sayan, kisi, {})).isler.length, n];
    });
    const [isOnce, once] = await say();
    const diger = [await yerKur(), await yerKur(), await yerKur()];
    for (const y of diger) await emirAc([y, 'fason', y]);
    const [isSonra, sonra] = await say();
    assert.equal(isSonra, isOnce + 6);
    assert.equal(sonra, once, `${String(once)} -> ${String(sonra)} sorgu`);
  });
});
