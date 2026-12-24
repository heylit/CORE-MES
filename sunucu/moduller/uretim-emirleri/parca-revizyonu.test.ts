import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AdimliEmirAyrintisi, EmirAyrintiCevabi, IzlemeListeCevabi, ParcaRevizyonlariCevabi, RefakatKartiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { adimliEmirCevabi, emirAyrintiCevabi, izlemeListeCevabi, parcaRevizyonlariCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { yayinEtkisiCevabi } from '#paylasilan/sozlesme/belge-merkezi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirlerinBaskiRevizyonlari, emirlerinParcaRevizyonlari, rotaYururlukCozucusuKaydet } from './disari.ts';
import { PARCA_REVIZYONU_KAPALI, PARCA_REVIZYONU_SABIT } from './kurallar.ts';
import { acilisParcaRevizyonu } from './parca-revizyonu.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 3755: emre sabitlenen parça (çizim) revizyonu. Emir rotasız yoldan açılır: parça revizyonu bütün açılış yollarında aynı başlık yazımından geçer.
describe('3755: üretim emrinde parça revizyonu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kisiId = 0;
  let cerez = '';
  let urunNo = 0;
  let belgeId = 0;
  let rev00 = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const ac = async (malzemeNo = urunNo): Promise<number> => {
    const c = await istek<{ uretimEmriId: number }>('POST', '/adimli-emirler/rotasiz', { malzemeNo, adet: 3, teslim: null, projeId: null, emirTuru: 'stok' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.uretimEmriId;
  };
  const ayrinti = async (id: number): Promise<AdimliEmirAyrintisi> => {
    const c = await istek<{ emir: AdimliEmirAyrintisi }>('GET', `/adimli-emirler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return adimliEmirCevabi.parse(c.govde).emir;
  };
  // Yeni revizyon yayınlanınca öncekisi eskiye geçer (Belge Merkezi kuralı); yayın zamanı sırayı verir.
  async function revizyonYayinla(sira: number, antet: string | null, zaman: string, { belge = belgeId, kare = true }: { belge?: number; kare?: boolean } = {}): Promise<number> {
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu('INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, $2, $3)', [ozet, 'pdf', kisiId]);
    const rev = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, "not", antet_rev, yukleyen_id) VALUES ($1, $2, $3, 'pdf', NULL, $4, $5) RETURNING id`,
      [belge, sira, ozet, antet, kisiId]))!.id;
    if (kare) await o().sahip.sorgu('INSERT INTO belge_merkezi_onizleme (revizyon_id, kare, ozet, kisi_id) VALUES ($1, 0, $2, $3)', [rev, ozet, kisiId]);
    await o().sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'eski' WHERE belge_id = $1 AND durum = 'yayinda'", [belge]);
    await o().sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = $3::timestamptz WHERE id = $1", [rev, kisiId, zaman]);
    return rev;
  }

  // 4945: her durum kendi kartında; öteki testlerin çizimine karışmaz.
  let siradaki = 1;
  const kartAc = async (revizyon: string | null = null): Promise<number> => {
    siradaki += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-PREV-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`parca-rev-${siradaki}`, siradaki, JSON.stringify({ id: `parca-rev-${siradaki}`, com: { ad: 'ORN Parça' }, g: revizyon === null ? {} : { rev: revizyon } }), kisiId]))!.no;
  };
  const belgeBagla = async (malzemeNo: number, tur: string, ad: string): Promise<number> => {
    const id = (await o().sahip.tek<{ id: number }>('INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ($1, $2, $3) RETURNING id', [ad, tur, kisiId]))!.id;
    await o().sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [id, malzemeNo, kisiId]);
    return id;
  };
  const taslakEkle = async (belge: number, sira: number): Promise<void> => {
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu('INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, $2, $3)', [ozet, 'pdf', kisiId]);
    await o().sahip.sorgu(`INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, "not", antet_rev, yukleyen_id) VALUES ($1, $2, $3, 'pdf', NULL, 'T9', $4)`, [belge, sira, ozet, kisiId]);
  };
  const secenekleri = async (malzemeNo: number, emirId?: number): Promise<ParcaRevizyonlariCevabi> => {
    const c = await istek('GET', `/adimli-emirler/parca-revizyonlari?malzemeNo=${malzemeNo}${emirId === undefined ? '' : `&emirId=${emirId}`}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return parcaRevizyonlariCevabi.parse(c.govde);
  };
  const refakatRev = async (id: number): Promise<string | null> => {
    const c = await istek<RefakatKartiCevabi>('GET', `/adimli-emirler/${id}/refakat-karti`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.revizyon;
  };
  const baskiRev = async (id: number) => (await o().vt.okumaTx((db) => emirlerinBaskiRevizyonlari(db, [id]))).get(id);
  const seciminiSil = (id: number) => o().sahip.sorgu('UPDATE uretim_emri SET parca_revizyon_kodu = NULL, parca_cizim_belge_id = NULL, parca_cizim_revizyon_id = NULL WHERE id = $1', [id]);

  before(async () => {
    ortam = await testVeritabaniKur('uretim_parca_revizyonu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme parça rev', kullaniciAdi: 'parca-rev', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'parca-rev', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-PREV-', 0) ON CONFLICT (onek) DO NOTHING");
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.rotasiz-emir', 'true', $1)", [kisiId]);
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('parca-rev-1', 'mamul', 'ORN-PREV-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'parca-rev-1', com: { ad: 'ORN Flanş gövde' }, g: {} }), kisiId],
    ))!.no;
    belgeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-1001', 'teknik-resim', $1) RETURNING id", [kisiId]))!.id;
    await ortam.sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [belgeId, urunNo, kisiId]);
    rev00 = await revizyonYayinla(1, '00', '2026-10-02T08:00:00Z');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('emir kartın yayındaki çizimiyle açılır; R01 yayınlanınca emir 00 da kalır, uyarı çıkar, refakat 00 basar', async () => {
    const id = await ac();
    const e = await ayrinti(id);
    assert.deepEqual(e.parcaRevizyonu, { kod: '00', belgeId, revizyonId: rev00 });
    assert.deepEqual(e.parcaRevizyonuDurumu, { yeniRevizyon: null, secimGerekli: false });

    const rev01 = await revizyonYayinla(2, 'R01', '2026-11-20T08:00:00Z');
    const sonra = await ayrinti(id);
    assert.deepEqual(sonra.parcaRevizyonu, { kod: '00', belgeId, revizyonId: rev00 }, 'emir değişmez');
    assert.deepEqual(sonra.parcaRevizyonuDurumu, { yeniRevizyon: 'Rev 01', secimGerekli: false });
    const kart = await istek<RefakatKartiCevabi>('GET', `/adimli-emirler/${id}/refakat-karti`);
    assert.equal(kart.durum, 200, JSON.stringify(kart.govde));
    assert.equal(kart.govde.revizyon, '00', 'refakat emre sabitlenen revizyonu basar');
    assert.deepEqual((await o().vt.okumaTx((db) => emirlerinParcaRevizyonlari(db, [id]))).get(id), { kod: '00', belgeId, revizyonId: rev00 });

    const yeni = await ayrinti(await ac());
    assert.deepEqual(yeni.parcaRevizyonu, { kod: 'R01', belgeId, revizyonId: rev01 }, 'yeni emir yayındaki çizimle açılır');

    const liste = await istek<ParcaRevizyonlariCevabi>('GET', `/adimli-emirler/parca-revizyonlari?malzemeNo=${urunNo}`);
    assert.equal(liste.durum, 200, JSON.stringify(liste.govde));
    const l = parcaRevizyonlariCevabi.parse(liste.govde);
    assert.deepEqual([l.cizim?.belgeId, l.revizyonlar.map((r) => [r.revizyonId, r.kod, r.durum]), l.varsayilanRevizyonId],
      [belgeId, [[rev01, '01', 'yayinda'], [rev00, '00', 'eski']], rev01]);
  });

  test('rotanın çizimi seçilenden farklıysa açılışta uyarı döner; listede olmayan revizyon 400', async () => {
    const rev01 = (await o().sahip.tek<{ id: number }>("SELECT id FROM belge_merkezi_revizyon WHERE belge_id = $1 AND durum = 'yayinda'", [belgeId]))!.id;
    const onceki = rotaYururlukCozucusuKaydet(async (_db, idler) => new Map(idler.map((i) => [i, { harf: 'B', yururlugeAlma: '2026-11-25T00:00:00Z' }])));
    try {
      const eskiyle = await o().vt.tx((db) => acilisParcaRevizyonu(db, urunNo, rev00, 999));
      assert.equal(eskiyle.yazi?.revizyonId, rev00);
      assert.match(eskiyle.uyari ?? '', /^Rota B, Rev 01 çizimi yayındayken yürürlüğe alındı; seçilen Rev 00\./);
      assert.equal((await o().vt.tx((db) => acilisParcaRevizyonu(db, urunNo, rev01, 999))).uyari, null);
      await assert.rejects(o().vt.tx((db) => acilisParcaRevizyonu(db, urunNo, 2_000_000, 999)), (h: Error & { durum?: number }) => h.durum === 400);
    } finally {
      rotaYururlukCozucusuKaydet(onceki);
    }
  });

  test('revizyonu boş açık emirde uyarı ve seçim; seçim geçmişe yazılır, sabittir; kapalı emirde istenmez', async () => {
    const id = await ac();
    // Göçten önce açılmış emir: alanlar boş.
    await o().sahip.sorgu('UPDATE uretim_emri SET parca_revizyon_kodu = NULL, parca_cizim_belge_id = NULL, parca_cizim_revizyon_id = NULL WHERE id = $1', [id]);
    const e = await ayrinti(id);
    assert.equal(e.parcaRevizyonu, null);
    assert.deepEqual(e.parcaRevizyonuDurumu, { yeniRevizyon: null, secimGerekli: true });

    const satir = async () => (await istek<IzlemeListeCevabi>('GET', '/uretim-emirleri?istasyonsuz=1')).govde.emirler.find((x) => x.id === id);
    const once = await satir();
    assert.deepEqual([once?.parcaRevizyonu, once?.parcaRevizyonuSecimGerekli], [null, true], 'liste süzgeci seçilmemiş açık emri bulur');
    assert.equal((await o().vt.okumaTx((db) => emirlerinBaskiRevizyonlari(db, [id]))).get(id), '01', 'seçilmemiş emirde baskı kartın yayındaki çizimidir');
    const sec = await istek<{ emir: AdimliEmirAyrintisi }>('POST', `/adimli-emirler/${id}/parca-revizyonu`, { revizyonId: rev00, surum: e.surum });
    assert.equal(sec.durum, 200, JSON.stringify(sec.govde));
    assert.deepEqual(sec.govde.emir.parcaRevizyonu, { kod: '00', belgeId, revizyonId: rev00 });
    const defter = await o().sahip.tek<{ alanlar: Record<string, { eski: unknown; yeni: unknown }> }>(
      `SELECT alanlar FROM denetim_degisiklik WHERE anahtar->>'id' = $1 AND alanlar ? 'parca_cizim_revizyon_id' ORDER BY id DESC LIMIT 1`, [String(id)]);
    assert.deepEqual(defter?.alanlar['parca_cizim_revizyon_id'], { eski: null, yeni: rev00 }, 'seçim emrin geçmişinde');

    const sonra = await satir();
    assert.deepEqual([sonra?.parcaRevizyonu, sonra?.parcaRevizyonuSecimGerekli], ['00', false]);
    assert.equal((await o().vt.okumaTx((db) => emirlerinBaskiRevizyonlari(db, [id]))).get(id), '00');

    const ikinci = await istek<{ mesaj: string }>('POST', `/adimli-emirler/${id}/parca-revizyonu`, { revizyonId: rev00, surum: sec.govde.emir.surum });
    assert.deepEqual([ikinci.durum, ikinci.govde.mesaj], [409, PARCA_REVIZYONU_SABIT]);

    const kapali = await ac();
    await o().sahip.sorgu("UPDATE uretim_emri SET parca_revizyon_kodu = NULL, parca_cizim_belge_id = NULL, parca_cizim_revizyon_id = NULL, durum = 'iptal', iptal = now() WHERE id = $1", [kapali]);
    const k = await ayrinti(kapali);
    assert.equal(k.parcaRevizyonuDurumu?.secimGerekli, false, 'kapalı emirde seçim istenmez');
    const red = await istek<{ mesaj: string }>('POST', `/adimli-emirler/${kapali}/parca-revizyonu`, { revizyonId: rev00, surum: k.surum });
    assert.deepEqual([red.durum, red.govde.mesaj], [409, PARCA_REVIZYONU_KAPALI]);
  });

  test('4484: liste ve ayrıntı emrin rotasını (ad, harf, yürürlük) ve aynı rotanın yürürlükteki harfini yazar; rotasız emirde null', async () => {
    const id = await ac();
    const rotasi = async () => {
      const l = await istek<IzlemeListeCevabi>('GET', '/uretim-emirleri?istasyonsuz=1');
      assert.equal(l.durum, 200, JSON.stringify(l.govde));
      const a = await istek<EmirAyrintiCevabi>('GET', `/uretim-emirleri/${id}`);
      assert.equal(a.durum, 200, JSON.stringify(a.govde));
      const listede = izlemeListeCevabi.parse(l.govde).emirler.find((e) => e.id === id)?.rota;
      assert.deepEqual(emirAyrintiCevabi.parse(a.govde).emir.rota, listede, 'liste ve ayrıntı aynı');
      return listede;
    };
    assert.equal(await rotasi(), null, 'rotasız emir');
    const rotaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_tanimi (malzeme_id, ad, standart, acan_kisi_id) VALUES ($1, 'Deneme FAI', false, $2) RETURNING id", [urunNo, kisiId]))!.id;
    const revizyon = async (harf: string, durum: 'onayli' | 'yururlukte', zaman: string, rota = rotaId) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, rota_id, onaylayan_kisi_id, onaylama, dort_gozsuz_onay, yururluge_alan_kisi_id, yururluge_alma)
       VALUES ($1, 'mamul', $2, $3, $4, $5, $4, $6::timestamptz, true, $4, $6::timestamptz) RETURNING id`, [urunNo, harf, durum, kisiId, rota, zaman]))!.id;
    const a = await revizyon('A', 'onayli', '2026-11-20T09:30:00Z');
    await o().sahip.sorgu('UPDATE uretim_emri SET kaynak_rota_revizyonu_id = $2 WHERE id = $1', [id, a]);
    const once = await rotasi();
    assert.deepEqual({ ...once, yururlugeAlma: once?.yururlugeAlma == null ? null : Date.parse(once.yururlugeAlma) },
      { ad: 'Deneme FAI', standart: false, harf: 'A', yururlugeAlma: Date.parse('2026-11-20T09:30:00Z'), yururlukteHarf: null }, 'rotanın yürürlükte revizyonu yok');
    // Aynı malzemenin başka rotası (Standart) yürürlükte olsa da emrin "yürürlükteki"si kendi rotasınındır.
    const standart = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_tanimi (malzeme_id, ad, standart, acan_kisi_id) VALUES ($1, 'Deneme Standart', true, $2) RETURNING id", [urunNo, kisiId]))!.id;
    await revizyon('C', 'yururlukte', '2026-11-25T07:00:00Z', standart);
    assert.equal((await rotasi())?.yururlukteHarf, null, 'başka rotanın yürürlükteki revizyonu sayılmaz');
    await revizyon('B', 'yururlukte', '2026-12-01T07:00:00Z');
    assert.equal((await rotasi())?.yururlukteHarf, 'B', 'aynı rotada daha yeni revizyon yürürlükte; emir A da kalır');
    assert.equal((await rotasi())?.harf, 'A');
  });

  test('4945: önizlemesi üretilemeyen yeni revizyon da yayındaki çizimdir; emir eskide kalır, uyarı çıkar, yeni emir yenisiyle açılır', async () => {
    const no = await kartAc('A');
    const belge = await belgeBagla(no, 'teknik-resim', 'ORN-RES-4945');
    const revA = await revizyonYayinla(1, 'A', '2026-12-01T08:00:00Z', { belge });
    const id = await ac(no);
    await taslakEkle(belge, 2);
    assert.equal((await secenekleri(no, id)).yeniCizim, null, 'taslak uyarı vermez');
    const revB = await revizyonYayinla(3, 'B', '2026-12-20T08:00:00Z', { belge, kare: false });

    const l = await secenekleri(no, id);
    assert.deepEqual([l.cizim?.belgeId, l.revizyonlar.map((r) => r.revizyonId), l.varsayilanRevizyonId], [belge, [revB, revA], revB]);
    assert.deepEqual({ ...l.yeniCizim, yayinlandi: Date.parse(l.yeniCizim?.yayinlandi ?? '') }, { kod: 'B', yayinlandi: Date.parse('2026-12-20T08:00:00Z'), ayniKod: false, geri: false });
    assert.deepEqual((await ayrinti(id)).parcaRevizyonuDurumu, { yeniRevizyon: 'Rev B', secimGerekli: false });
    assert.deepEqual([await refakatRev(id), await baskiRev(id)], ['A', 'A'], 'emir A da kalır');
    assert.equal((await ayrinti(await ac(no))).parcaRevizyonu?.revizyonId, revB);

    // Kartın revizyonu hâlâ A; seçilmemiş emirde üç baskı da yayındaki B yi yazar.
    const bos = await ac(no);
    await seciminiSil(bos);
    assert.deepEqual([await refakatRev(bos), await baskiRev(bos), (await ayrinti(bos)).parcaRevizyonuDurumu?.secimGerekli], ['B', 'B', true]);
    await o().sahip.sorgu('DELETE FROM belge_merkezi_onizleme WHERE revizyon_id = $1', [revA]);
    assert.deepEqual((await secenekleri(no)).revizyonlar.map((r) => r.revizyonId), [revB, revA], 'hiçbir revizyonun önizlemesi yokken de aynı');
  });

  test('4945: teknik resim fotoğraf ve modelden önce; yalnız taslağı olan belge atlanır, emrin belgesi kodla karşılaştırılır', async () => {
    const no = await kartAc();
    const foto = await belgeBagla(no, 'fotograf', 'ORN fotoğraf');
    await revizyonYayinla(1, 'A', '2026-12-01T08:00:00Z', { belge: foto });
    assert.equal((await secenekleri(no)).cizim?.belgeId, foto, 'çizimi olmayan kartta eski seçim sürer');
    const fotoylaAcilan = await ac(no);

    const resim = await belgeBagla(no, 'teknik-resim', 'ORN resim');
    await taslakEkle(resim, 1);
    const model = await belgeBagla(no, '3b-model', 'ORN model');
    await revizyonYayinla(1, 'A', '2026-12-02T08:00:00Z', { belge: model, kare: false });
    assert.deepEqual([(await secenekleri(no, fotoylaAcilan)).cizim?.belgeId, (await secenekleri(no, fotoylaAcilan)).yeniCizim], [model, null], 'taslak resim atlanır; kod aynıysa uyarı yok');
    // Emrin kendi belgesinde yeni yayın varsa seçilen çizim başka belge olsa da uyarır; belge karttan kaldırılınca o yayına bakılmaz.
    await revizyonYayinla(2, 'A2', '2026-12-02T09:00:00Z', { belge: foto });
    assert.equal((await secenekleri(no, fotoylaAcilan)).yeniCizim?.kod, 'A2');
    assert.equal((await secenekleri(await kartAc(), fotoylaAcilan)).yeniCizim, null, 'başka malzemenin emri sorulursa karşılaştırma yapılmaz');
    await o().sahip.sorgu('DELETE FROM belge_merkezi_bag WHERE belge_id = $1', [foto]);
    assert.equal((await secenekleri(no, fotoylaAcilan)).yeniCizim, null);
    await revizyonYayinla(2, 'B', '2026-12-03T08:00:00Z', { belge: resim, kare: false });
    const l = await secenekleri(no, fotoylaAcilan);
    assert.deepEqual([l.cizim?.ad, l.yeniCizim?.kod], ['ORN resim', 'B']);
    await o().sahip.sorgu('UPDATE belge_merkezi_belge SET aktif = false WHERE id = $1', [foto]);
    assert.equal(await refakatRev(fotoylaAcilan), 'A', 'belgesi arşivlenen emir kodunu korur');
  });

  test('4945: antette kod yokken de yeni yayın uyarı verir; çizimi yalnız taslaksa bütün baskılar kartın revizyonunu, hiç yoksa boş yazar', async () => {
    const no = await kartAc('C');
    const cizimsiz = await ac(no);
    assert.deepEqual([await refakatRev(cizimsiz), await baskiRev(cizimsiz)], [null, null]);
    const belge = await belgeBagla(no, 'teknik-resim', 'ORN antetsiz');
    await taslakEkle(belge, 1);
    const id = await ac(no);
    assert.deepEqual([(await ayrinti(id)).parcaRevizyonu, await refakatRev(id), await baskiRev(id)], [null, 'C', 'C']);
    await revizyonYayinla(2, null, '2026-12-05T08:00:00Z', { belge, kare: false });
    const sabit = await ac(no);
    await revizyonYayinla(3, null, '2026-12-10T08:00:00Z', { belge, kare: false });
    const yeni = (await secenekleri(no, sabit)).yeniCizim;
    assert.deepEqual([yeni?.kod, yeni?.ayniKod], ['C', true]);
    const izleme = async (id: number) => emirAyrintiCevabi.parse((await istek('GET', `/uretim-emirleri/${id}`)).govde).emir.parcaCizimRevizyonId;
    assert.deepEqual([typeof await izleme(sabit), await izleme(cizimsiz)], ['number', null], 'ekran seçilmemişi kodsuzdan bununla ayırır');
  });

  test('4951: yayından önce açık emirler sorulur; sabit emir eski revizyonuyla, seçilmemiş emir ayrı döner; iptal emir gelmez, hiçbir şey yazılmaz', async () => {
    const no = await kartAc('A');
    const belge = await belgeBagla(no, 'teknik-resim', 'ORN yayın etkisi');
    const revA = await revizyonYayinla(1, 'A', '2026-12-01T08:00:00Z', { belge });
    const [sabit, secilmemis, iptal] = [await ac(no), await ac(no), await ac(no)];
    await seciminiSil(secilmemis);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal]);
    await taslakEkle(belge, 2);
    const revB = (await o().sahip.tek<{ id: number }>('SELECT id FROM belge_merkezi_revizyon WHERE belge_id = $1 AND sira = 2', [belge]))!.id;
    const etki = async (b: number, r: number) => {
      const c = await istek('GET', `/cizimler/${b}/revizyonlar/${r}/yayin-etkisi`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const y = yayinEtkisiCevabi.parse(c.govde);
      return [y.eskideKalan.map((e) => [e.emirId, e.revizyon]), y.secilmemis.map((e) => e.emirId)];
    };
    assert.deepEqual(await etki(belge, revB), [[[sabit, 'A']], [secilmemis]]);
    assert.deepEqual(await etki(belge, revA), [[], [secilmemis]], 'emrin kendi revizyonu eskide kalan sayılmaz');
    assert.deepEqual((await o().sahip.sorgu('SELECT id, durum FROM belge_merkezi_revizyon WHERE belge_id = $1 ORDER BY sira', [belge])), [{ id: revA, durum: 'yayinda' }, { id: revB, durum: 'taslak' }]);

    // Karta sonradan bağlanan 3B model teknik resmin yerine geçmez: yayını bu emirleri etkilemez.
    const model = await belgeBagla(no, '3b-model', 'ORN model');
    await taslakEkle(model, 1);
    const modelRev = (await o().sahip.tek<{ id: number }>('SELECT id FROM belge_merkezi_revizyon WHERE belge_id = $1', [model]))!.id;
    assert.deepEqual(await etki(model, modelRev), [[], []]);
    assert.equal((await istek('GET', `/cizimler/${model}/revizyonlar/${revB}/yayin-etkisi`)).durum, 404, 'revizyon başka belgenin');
  });

  test('4951: ilk yayında seçilmemiş emir, kartın başka belgesine ya da bağı kalkmış belgeye sabit emir ve başlamış emir de gelir; biten gelmez', async () => {
    const etki = async (b: number, sira: number) => {
      const r = (await o().sahip.tek<{ id: number }>('SELECT id FROM belge_merkezi_revizyon WHERE belge_id = $1 AND sira = $2', [b, sira]))!.id;
      const y = yayinEtkisiCevabi.parse((await istek('GET', `/cizimler/${b}/revizyonlar/${r}/yayin-etkisi`)).govde);
      return [y.eskideKalan.map((e) => [e.emirId, e.revizyon]), y.secilmemis.map((e) => e.emirId)];
    };
    const no = await kartAc('A');
    const model = await belgeBagla(no, '3b-model', 'ORN sabit model');
    await revizyonYayinla(1, 'R01', '2026-12-01T08:00:00Z', { belge: model });
    const [modelde, basladi, bitti, bos] = [await ac(no), await ac(no), await ac(no), await ac(no)];
    await seciminiSil(bos);
    const merkez = (await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORN-YE', 'ORN merkez') RETURNING id"))!.id;
    const istasyon = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORN-YE-1', 'ORN istasyon', $1) RETURNING id", [merkez]))!.id;
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = now(), istasyon_id = $2 WHERE id = $1", [basladi, istasyon]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 3 WHERE id = $1", [bitti]);
    const resim = await belgeBagla(no, 'teknik-resim', 'ORN ilk resim');
    await taslakEkle(resim, 1);
    assert.deepEqual(await etki(resim, 1), [[[modelde, '01'], [basladi, '01']], [bos]], 'ilk yayın kartın çizimini 3B modelden devralır');

    await o().sahip.sorgu("DELETE FROM belge_merkezi_bag WHERE belge_id = $1", [model]);
    await taslakEkle(model, 2);
    assert.deepEqual(await etki(model, 2), [[[modelde, '01'], [basladi, '01']], []], 'bağı kalkmış belge kartın çizimi olamaz ama sabit emirleri vardır');
  });

  test('4951: emrin sayfasındaki resim emrin sabit revizyonundan gelir; seçilmemiş emirde o alan boştur', async () => {
    const no = await kartAc('A');
    const belge = await belgeBagla(no, 'teknik-resim', 'ORN emir resmi');
    const revA = await revizyonYayinla(1, 'A', '2026-12-01T08:00:00Z', { belge });
    const [sabit, secilmemis] = [await ac(no), await ac(no)];
    await seciminiSil(secilmemis);
    await revizyonYayinla(2, 'B', '2026-12-10T08:00:00Z', { belge });
    const resimRevizyonu = async (id: number) => {
      const c = await istek('GET', `/uretim-emirleri/${id}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return emirAyrintiCevabi.parse(c.govde).emir.parcaCizimRevizyonId;
    };
    assert.deepEqual([await resimRevizyonu(sabit), await resimRevizyonu(secilmemis)], [revA, null]);
  });

  test('göç: kod ve kaynak birlikte; kaynaksız kod yazılamaz', async () => {
    const id = await ac();
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emri SET parca_cizim_revizyon_id = NULL WHERE id = $1', [id]), /uretim_emri_parca_cizim_butun|uretim_emri_parca_revizyon_kaynakli/);
  });
});
