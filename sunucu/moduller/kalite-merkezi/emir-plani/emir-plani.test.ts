import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kmEmirKalitesi, kmEmirPlani, type KmEmirPlaniGovdesi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import type { KmNumuneKurali } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kablola } from '../../../kablolama.ts';
import { kilitteBekleyenler } from '../../../test-ortak.ts';
import { uygulamaSecenekleri } from '../../../uygulama-secenekleri.ts';
import { kullaniciYukle, yoneticiOlustur } from '../../kisiler/disari.ts';
import { emirBaslat, emriUstuyleKilitle, uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../../uretim-emirleri/disari.ts';
import { emirBolunduPlani, isEmriIlkParcaPlanlari, lotKarariYaz, numuneAdetleri } from '../disari.ts';
import { STUDYO_ILETILER } from '../kurallar.ts';

// 5682: yalnız bir üretim emrinde geçen numune planı. OP 10 talaşlı (parçanın planı: ilk parça ve her 5), OP 20 kalite istasyonu, OP 30 fason.
// Veri uydurmadır.
describe('emre özel numune planı (5682, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kisi: Kullanici;
  let cerez = '';
  let [projeId, tipId, urunNo, rev, firma, makineId, kaliteMakinesi, belge] = [0, 0, 0, 0, 0, 0, 0, 0];
  let balonlar: number[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  async function istek(yontem: 'GET' | 'POST', yol: string, govde?: object, kim = cerez) {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: kim, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, metin: c.body, govde: () => c.json<unknown>() };
  }
  async function oku(yol: string): Promise<unknown> {
    const c = await istek('GET', yol);
    assert.equal(c.durum, 200, c.metin);
    return c.govde();
  }
  const YOL = '/kalite-merkezi/uretim-emirleri';
  const sayfa = async (id: number) => kmEmirKalitesi.parse(await oku(`${YOL}/${String(id)}`));
  const adim = (opNo: number, kaynak: IsEmriGirdisi['kaynak'], ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi => ({
    sira: opNo / 10, opNo, ad: `Adım ${String(opNo)}`, operasyonTipiId: tipId, kaynak, ayarSuresiDk: '10', birimSureDk: '1',
    terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
  });
  async function emirAc({ adet = 10 } = {}): Promise<{ id: number; isler: number[] }> {
    const c = await tx((db) => uretimEmriAc(db, kisi, {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: [adim(10, { tur: 'makine', id: makineId }), adim(20, { tur: 'makine', id: kaliteMakinesi }), adim(30, { tur: 'fason', id: firma }, { ayarSuresiDk: null, birimSureDk: null, terminGun: 2 })],
    }));
    return { id: c.uretimEmriId, isler: c.isEmriIdleri };
  }
  async function baslat(e: { id: number; isler: number[] }): Promise<void> {
    const m = await ekle("INSERT INTO makine (kod, ad, istasyon_id) SELECT 'EKM' || $1::int, 'ORN tezgah', istasyon_id FROM makine WHERE id = $2 RETURNING id", [e.id, makineId]);
    await tx((db) => emirBaslat(db, kisi, e.id, [m], undefined, e.isler[0]));
  }
  async function bol(is: number, adetler: readonly number[]): Promise<void> {
    await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '1 hour', $3) ON CONFLICT (is_emri_id) DO NOTHING`, [is, makineId, kisi.id]);
    for (const [i, adet] of adetler.entries()) await o().sahip.sorgu(`INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, $3, $4, now(), now() + interval '1 hour')`, [is, i + 1, adet, makineId]);
  }
  const paket = (is: number, pay?: number) => `tmi-ie-${String(is)}${pay === undefined ? '' : `-p${String(pay)}`}`;
  const karar = (e: { id: number }, kimlik: string, kusur: number, N: number) => tx((db) => lotKarariYaz(db, kisi, {
    kaynak: 'arkon', kaynakAnahtari: `${kimlik}:${randomUUID()}`, uretimEmriId: e.id, parcaNo: `ORN-${kimlik}`, parcaAdi: null, N, ayar: null, bulunan: { Kritik: kusur, Majör: 0, Minör: 0 }, not: null,
  }));
  async function kart(sira: number): Promise<[number, number]> {
    const no = await ekle(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
      VALUES ($1, 'mamul', 'EKL-', $2, 'aktif', $3, $4, $4) RETURNING no AS id`, [`ekl-${String(sira)}`, sira, JSON.stringify({ id: `ekl-${String(sira)}`, com: { ad: `ORN mamul ${String(sira)}`, birim: 'adet' } }), kisi.id]);
    return [no, await ekle(`INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
      VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [no, kisi.id])];
  }
  async function resimEkle(urun: number, ad: string): Promise<number> {
    const ozet = createHash('sha256').update(ad).digest('hex');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, kisi.id]);
    if (belge === 0) belge = await ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [kisi.id]);
    return ekle("INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, $4, $5, $5) RETURNING id", [urun, belge, ozet, ad, kisi.id]);
  }
  const balonEkle = (resim: number, no: number, kritik: boolean) =>
    ekle("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, kritik, guncelleyen_id) VALUES ($1, $2, 'Ø10', '9.95', '10.05', $3, $4) RETURNING id", [resim, no, kritik, kisi.id]);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('km_emir_plani');
    const { vt, ayar, sahip } = ortam;
    kisi = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }))))!;
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.EKL', 'ORN proje', $1) RETURNING id", [kisi.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('EKL', 'ORN tip', 'TAL') RETURNING id");
    firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [kisi.id]);
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('EKLM', 'ORN merkez') RETURNING id");
    const talasli = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('EKLI', 'ORN talaşlı', $1, 'talasli') RETURNING id", [merkez]);
    const kalite = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('EKLK', 'ORN kalite', $1, 'kalite') RETURNING id", [merkez]);
    makineId = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('EKLMK', 'ORN tezgah', $1) RETURNING id", [talasli]);
    kaliteMakinesi = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('EKLKK', 'ORN ölçüm masası', $1) RETURNING id", [kalite]);
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2), ($1, $3)', [kisi.id, talasli, kalite]);
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EKL-', 0)");
    [urunNo, rev] = await kart(1);
    const resim = await resimEkle(urunNo, 'ORN resim');
    balonlar = [await balonEkle(resim, 1, true), await balonEkle(resim, 2, false)];
    await sahip.sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 10, $2::jsonb, $3)', [urunNo, JSON.stringify([
      { kimlik: 'i', ne: 'ilk', kapi: true, kim: ['kalite'], balonlar: 'hepsi' }, { kimlik: 'h', ne: 'her', n: 5, kim: ['operator'], balonlar: 'kritik' },
    ]), kisi.id]);
    app = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' } });
    cerez = String(g.headers['set-cookie']).split(';')[0]!;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  type Emir = { id: number; isler: number[] };
  const plan = async (e: Emir, sira = 0) => kmEmirPlani.parse(await oku(`${YOL}/${String(e.id)}/adimlar/${String(e.isler[sira])}/numune-plani`));
  const planYaz = (e: Emir, g: Partial<KmEmirPlaniGovdesi>, sira = 0) =>
    istek('POST', `${YOL}/${String(e.id)}/adimlar/${String(e.isler[sira])}/numune-plani`, { hedef: 'emir', kurallar: null, emirSurumu: null, parcaSurumu: null, ...g });
  async function yazilir(...g: Parameters<typeof planYaz>): Promise<void> { const c = await planYaz(...g); assert.equal(c.durum, 200, c.metin); }
  async function reddedilir(kod: keyof typeof STUDYO_ILETILER, durum: number, ...g: Parameters<typeof planYaz>): Promise<void> {
    const c = await planYaz(...g);
    assert.deepEqual([c.durum, (c.govde() as { mesaj: string }).mesaj], [durum, STUDYO_ILETILER[kod]]);
  }
  const ILK: KmNumuneKurali = { kimlik: 'i', ne: 'ilk', kapi: true, kim: ['kalite'], balonlar: 'hepsi' };
  const HER2: KmNumuneKurali = { kimlik: 'h', ne: 'her', n: 2, kim: ['operator'], balonlar: [2] };
  const aql = (mj: string, balonlar: KmNumuneKurali['balonlar'] = 'hepsi'): KmNumuneKurali => ({ kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar, aql: { seviye: 'II', kr: '%100', mj: mj as '1.0', mn: '2.5' } });
  const numuneler = async (e: Emir, sira = 0) => { const a = (await sayfa(e.id)).adimlar[sira]!; return a.partiler.flatMap((p) => p.numuneler.map((n) => [n.sira, p.kumeler[n.kume]!.map((b) => balonlar.indexOf(b) + 1)])); };
  const ilkParcaPlani = async (e: Emir) => (await tx((db) => isEmriIlkParcaPlanlari(db, [{ isEmriId: e.isler[0]!, malzemeNo: urunNo, opNo: 10 }]))).get(e.isler[0]!);

  test('emre özel plan yalnız o emirde ve bütünüyle geçer; sürümü eskiyen yazma reddedilir; bırakılınca parçanın planı döner', async () => {
    const e = await emirAc(), oteki = await emirAc();
    const once = await plan(e);
    assert.deepEqual([once.emir, once.parca?.surum, once.parca?.kurallar.length, once.parcaYeri], [null, 1, 2, null]);
    await yazilir(e, { kurallar: [HER2] });
    assert.deepEqual(await numuneler(e), [[2, [2]], [4, [2]], [6, [2]], [8, [2]], [10, [2]]], 'parçanın ilk parça kuralı karışmaz');
    assert.deepEqual(await numuneler(oteki), [[1, [1, 2]], [5, [1]], [10, [1]]]);
    assert.deepEqual([(await sayfa(e.id)).adimlar[0]!.plan?.kaynak, (await sayfa(oteki.id)).adimlar[0]!.plan?.kaynak], ['emir', 'parca']);
    const p = await plan(e);
    assert.deepEqual([p.emir?.surum, p.emir?.kisi, p.emir?.kurallar], [1, 'ORN yönetici', [HER2]]);
    await reddedilir('surumDegisti', 409, e, { kurallar: [ILK] });
    await yazilir(e, { kurallar: [ILK], emirSurumu: 1 });
    assert.deepEqual(await numuneler(e), [[1, [1, 2]]]);
    await yazilir(e, { emirSurumu: 2 });
    assert.deepEqual([(await plan(e)).emir?.surum, (await plan(e)).emir?.kurallar, await numuneler(e)], [3, null, await numuneler(oteki)]);
    await reddedilir('surumDegisti', 409, e, { kurallar: [HER2] });
  });

  test('ilk parça onayı emre özel plandan: kuralı kalkan emirde istenmez, rotadaki eski seçime düşülmez; ilk parça ölçüsü de aynı planı okur', async () => {
    const e = await emirAc(), balonSayisi = async () => (await oku(`/kalite-merkezi/ilk-parca/${String(e.id)}/olculer?isEmriId=${String(e.isler[0])}`) as { olculer: unknown[] }).olculer.length;
    await baslat(e);
    assert.deepEqual([(await ilkParcaPlani(e))?.ilkParca, await balonSayisi()], [true, 2]);
    await yazilir(e, { kurallar: [HER2] });
    assert.deepEqual([(await ilkParcaPlani(e))?.ilkParca, (await ilkParcaPlani(e))?.emreOzel], [false, true]);
    await yazilir(e, { kurallar: [{ ...ILK, balonlar: [2] }], emirSurumu: 1 });
    assert.deepEqual([(await ilkParcaPlani(e))?.ilkParca, await balonSayisi()], [true, 1]);
  });

  test('kalite adımı: lot kuralı ve ölçü seçimi emirden; AQL kuralsız özel planda lot kuralı değişmez; plan süresi aynı numuneyi okur', async () => {
    const e = await emirAc({ adet: 500 });
    const n = async () => { const a = (await sayfa(e.id)).adimlar[1]!; return [a.plan?.kaynak, a.partiler[0]!.siniflar!.map((s) => s.n)]; };
    assert.deepEqual(await n(), ['genel', [500, 50, 50]]);
    await yazilir(e, { kurallar: [HER2] }, 1);
    assert.deepEqual(await n(), ['genel', [500, 50, 50]]);
    await yazilir(e, { kurallar: [aql('0.65', [2])], emirSurumu: 1 }, 1);
    assert.deepEqual(await n(), ['emir', [null, 80, 50]], 'kritik ölçü seçilmedi');
    const olculen = await numuneler(e, 1);
    assert.deepEqual([olculen.length, olculen[0]], [50, [1, [2]]], 'yalnız seçilen ölçü istenir');
    const adet = await tx((db) => numuneAdetleri(db, [{ anahtar: 'a', isEmriId: e.isler[1]!, malzemeNo: urunNo, opNo: 20, parcaNo: 'ORN', N: 500, uretimEmriId: e.id }]));
    assert.deepEqual([adet.get('a')?.n, adet.get('a')?.kaynak, adet.get('a')?.ayar], [80, 'emir', { seviye: 'II', kr: '%100', mj: '0.65', mn: '2.5' }]);
  });

  test('sıkılaştırılmış parçada emre özel lot kuralı, emir olmasa geçecek kuraldan gevşek yazılamaz; önceden yazılmış gevşek kural o lotta geçmez', async () => {
    const [urun, r] = await kart(4);
    await balonEkle(await resimEkle(urun, 'ORN sıkı'), 1, false);
    const ac = async (): Promise<Emir> => {
      const c = await tx((db) => uretimEmriAc(db, kisi, { malzemeNo: urun, adet: 500, teslim: null, kaynakRotaRevizyonId: r, projeId, isEmirleri: [adim(20, { tur: 'makine', id: kaliteMakinesi }, { sira: 1 })] }));
      return { id: c.uretimEmriId, isler: c.isEmriIdleri };
    };
    const e = await ac(), yeni = await ac(), parcaNo = (await sayfa(e.id)).parcaNo!;
    await yazilir(e, { kurallar: [aql('6.5')] });
    const oku1 = async () => { const a = (await sayfa(e.id)).adimlar[0]!; return [a.plan?.siddet, a.plan?.tabanGecti, a.plan?.aql?.mj, a.partiler[0]!.siniflar![1]!.ac]; };
    assert.deepEqual(await oku1(), ['Normal', false, '6.5', 7]);
    for (let i = 0; i < 2; i += 1) await tx((db) => lotKarariYaz(db, kisi, { kaynak: 'arkon', kaynakAnahtari: `emp-sik:${String(i)}`, uretimEmriId: yeni.id, parcaNo, parcaAdi: null, N: 500, ayar: null, bulunan: { Kritik: null, Majör: 50, Minör: null }, not: null }));
    assert.deepEqual(await oku1(), ['Sıkılaştırılmış', true, '1.0', 1], 'genel ayar geçer');
    await reddedilir('planSikiGevsek', 409, yeni, { kurallar: [aql('6.5')] });
    await reddedilir('planSikiGevsek', 409, yeni, { kurallar: [aql('0.65')] });
    await yazilir(yeni, { kurallar: [aql('0.40')] });
    const a = (await sayfa(yeni.id)).adimlar[0]!;
    assert.deepEqual([a.plan?.tabanGecti, a.plan?.aql?.mj, a.partiler[0]!.siniflar![1]!.n], [false, '0.40', 80]);
  });

  test('lot kuralının ölçü seçimi parçada da emirde de aynı geçer; sıkılaştırılmış parçada ölçü çıkaramaz, istenmeyen sınıf ölçülmüş görünmez', async () => {
    const [urun, r] = await kart(5), resim = await resimEkle(urun, 'ORN sıkı seçim'), kritik = await balonEkle(resim, 1, true);
    await balonEkle(resim, 2, false);
    const ac = async (): Promise<Emir> => {
      const c = await tx((db) => uretimEmriAc(db, kisi, { malzemeNo: urun, adet: 500, teslim: null, kaynakRotaRevizyonId: r, projeId, isEmirleri: [adim(20, { tur: 'makine', id: kaliteMakinesi }, { sira: 1 })] }));
      return { id: c.uretimEmriId, isler: c.isEmriIdleri };
    };
    const oku1 = async (x: Emir) => { const a = (await sayfa(x.id)).adimlar[0]!, p = a.partiler[0]!; return [p.numuneler.filter((n) => p.kumeler[n.kume]!.includes(kritik)).length, p.siniflar![0]!.n, p.siniflar![0]!.bulunan, a.plan?.tabanGecti]; };
    const e = await ac(), oteki = await ac(), dar = aql('1.0', [2]), parcaNo = (await sayfa(e.id)).parcaNo!;
    assert.deepEqual(await oku1(e), [500, 500, 0, false]);
    await yazilir(e, { kurallar: [dar] });
    assert.deepEqual([await oku1(e), await oku1(oteki)], [[0, null, null, false], [500, 500, 0, false]]);
    await o().sahip.sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 20, $2::jsonb, $3)', [urun, JSON.stringify([dar]), kisi.id]);
    assert.deepEqual(await oku1(oteki), [0, null, null, false], 'parçanın planında da seçim geçer');
    for (let i = 0; i < 2; i += 1) await tx((db) => lotKarariYaz(db, kisi, { kaynak: 'arkon', kaynakAnahtari: `emp-secim:${String(i)}`, uretimEmriId: oteki.id, parcaNo, parcaAdi: null, N: 500, ayar: null, bulunan: { Kritik: null, Majör: 50, Minör: null }, not: null }));
    assert.deepEqual([await oku1(e), await oku1(oteki)], [[500, 500, 0, true], [500, 500, 0, false]], 'önceden yazılmış seçim o lotta geçmez');
    await reddedilir('planSikiGevsek', 409, oteki, { kurallar: [dar] });
    await yazilir(oteki, { kurallar: [aql('1.0')] });
  });

  test('lot kararı yazılırken plan değiştirilmez: karar bitene kadar bekler, sonra reddedilir', async () => {
    const e = await emirAc(), is = e.isler[1]!;
    let yazim: ReturnType<typeof planYaz> | undefined;
    await tx(async (db) => {
      await emriUstuyleKilitle(db, e.id);
      yazim = planYaz(e, { kurallar: [aql('0.65')] }, 1);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      await lotKarariYaz(db, kisi, { kaynak: 'arkon', kaynakAnahtari: `${paket(is)}:1`, uretimEmriId: e.id, parcaNo: 'ORN-KILIT', parcaAdi: null, N: 10, ayar: null, bulunan: { Kritik: 0, Majör: 0, Minör: 0 }, not: null });
    });
    const c = (await yazim)!;
    assert.deepEqual([c.durum, (c.govde() as { mesaj: string }).mesaj], [409, STUDYO_ILETILER.planLotKararli]);
  });

  test('kilit: karara bağlanan lotun, reddedilip yeniden sunulacak lotun, biten operasyonun, iptal emrin planı değişmez; bölünmüş adımda son lota kadar açıktır', async () => {
    const e = await emirAc(), kalite = e.isler[1]!;
    await bol(kalite, [5, 5]);
    await karar(e, paket(kalite, 1), 0, 5);
    await yazilir(e, { kurallar: [aql('0.65')] }, 1);
    await karar(e, paket(kalite, 2), 0, 5);
    assert.equal((await sayfa(e.id)).adimlar[1]!.planKilidi, 'kararli');
    await reddedilir('planLotKararli', 409, e, { emirSurumu: 1 }, 1);
    const ret = await emirAc();
    await bol(ret.isler[1]!, [5, 5]);
    await karar(ret, paket(ret.isler[1]!, 1), 1, 5);
    await reddedilir('planLotRet', 409, ret, { kurallar: [aql('0.65')] }, 1);
    await baslat(ret);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = 10 WHERE id = $1", [ret.isler[0]]);
    await reddedilir('planAdimBitti', 409, ret, { kurallar: [HER2] });
    await reddedilir('planOlculmez', 400, ret, { kurallar: [HER2] }, 2);
    await reddedilir('kuralBalonYok', 400, await emirAc(), { kurallar: [{ ...HER2, balonlar: [9] }] });
    const iptal = await emirAc();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.id]);
    await reddedilir('planEmirIptal', 409, iptal, { kurallar: [HER2] });
  });

  test('bölünen işte plan kola geçer, sonra iki işin planı ayrı yaşar', async () => {
    const e = await emirAc();
    await yazilir(e, { kurallar: [HER2] });
    const surum = async (id: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    const c = await istek('POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 1, adet: 4, birlesmeOpNo: 20, surum: await surum(e.id) });
    assert.equal(c.durum, 200, c.metin);
    const kolId = (c.govde() as { altEmirId: number }).altEmirId;
    const kol: Emir = { id: kolId, isler: (await sayfa(kolId)).adimlar.map((a) => a.isEmriId) };
    assert.deepEqual([(await plan(kol)).emir?.kurallar, (await numuneler(kol)).map((n) => n[0])], [[HER2], [2, 4]]);
    await yazilir(kol, { kurallar: [ILK], emirSurumu: 1 });
    assert.deepEqual([(await plan(e)).emir?.kurallar, (await plan(kol)).emir?.kurallar], [[HER2], [ILK]]);
    const ana = await emirAc();
    await yazilir(ana, { kurallar: [HER2] });
    const d = await istek('POST', `/adimli-emirler/${String(ana.id)}/partilere-dagit`, { surum: await surum(ana.id), partiler: [{ adet: 6 }, { adet: 4 }] });
    assert.equal(d.durum, 200, d.metin);
    const partiler = (d.govde() as { altEmirIdleri: number[] }).altEmirIdleri;
    assert.equal(partiler.length, 2);
    for (const id of partiler) assert.deepEqual((await plan({ id, isler: [(await sayfa(id)).adimlar[0]!.isEmriId] })).emir?.kurallar, [HER2], 'dağıtılan parti');
    await reddedilir('planPartilerde', 409, ana, { kurallar: [ILK], emirSurumu: 1 });
  });

  test('kola sonradan gelen adım planıyla gelir; geri gidince plan açıkta söylenir, yeniden gelince yerine oturur', async () => {
    const e = await emirAc(), lot = aql('0.65');
    await yazilir(e, { kurallar: [lot] }, 1);
    const surum = async (id: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [id]))!.surum;
    const c = await istek('POST', `/adimli-emirler/${String(e.id)}/bol`, { adimSira: 1, adet: 4, birlesmeOpNo: 20, surum: await surum(e.id) });
    assert.equal(c.durum, 200, c.metin);
    const kolId = (c.govde() as { altEmirId: number }).altEmirId;
    const birles = async (op: number | null): Promise<void> => { const d = await istek('POST', `/adimli-emirler/${String(kolId)}/birlesme-plani`, { birlesmeOpNo: op, surum: await surum(kolId) }); assert.ok(d.durum < 300, d.metin); };
    const kolunPlani = async () => { const s = await sayfa(kolId); return (await plan({ id: kolId, isler: s.adimlar.filter((a) => a.opNo === 20).map((a) => a.isEmriId) })).emir?.kurallar; };
    assert.deepEqual((await sayfa(kolId)).adimlar.map((a) => a.opNo), [10]);
    await birles(null);
    assert.deepEqual(await kolunPlani(), [lot]);
    await birles(20);
    assert.deepEqual((await sayfa(kolId)).bostaPlanlar, [{ opNo: 20 }]);
    await birles(null);
    assert.deepEqual([await kolunPlani(), (await sayfa(kolId)).bostaPlanlar, (await plan(e, 1)).emir?.kurallar], [[lot], [], [lot]]);
  });

  test('hatalı parça bir koldan ayrıldıysa yeni kol planı ana işten değil o koldan alır', async () => {
    const ana = await emirAc(), kol = await emirAc(), ayrilan = await emirAc(), bolunen = await emirAc();
    await yazilir(ana, { kurallar: [HER2] });
    await yazilir(kol, { kurallar: [ILK] });
    await tx((db) => emirBolunduPlani(db, { uretimEmriId: ana.id, kolEmirId: ayrilan.id, kisiId: kisi.id, ayrildigiIsEmriId: kol.isler[0]! }));
    await tx((db) => emirBolunduPlani(db, { uretimEmriId: ana.id, kolEmirId: bolunen.id, kisiId: kisi.id }));
    assert.deepEqual([(await plan(ayrilan)).emir?.kurallar, (await plan(bolunen)).emir?.kurallar], [[ILK], [HER2]]);
  });

  test('silinip yeniden açılan adım planını geri alır; başka operasyona geçmez ve açıkta kalan plan emirde söylenir', async () => {
    const e = await emirAc();
    await yazilir(e, { kurallar: [HER2] });
    const yenidenAc = async (opNo: number): Promise<void> => {
      await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE id = $1', [e.isler[0]]);
      e.isler[0] = await ekle(`INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, ad, operasyon_tipi_id, makine_id, ayar_suresi_dk, birim_sure_dk, bagimlilik, durum)
        VALUES ($1, 1, $2, 'ORN yeniden', $3, $4, 10, 1, 'bekleyen', 'bekliyor') RETURNING id`, [e.id, opNo, tipId, makineId]);
    };
    await yenidenAc(10);
    assert.deepEqual([(await plan(e)).emir?.kurallar, (await sayfa(e.id)).bostaPlanlar], [[HER2], []]);
    await yazilir(e, { kurallar: [ILK, HER2], emirSurumu: 1 });
    await yenidenAc(15);
    assert.deepEqual([(await plan(e)).emir, (await sayfa(e.id)).bostaPlanlar], [null, [{ opNo: 10 }]]);
  });

  test('planı yazmak kalite onayı yetkisi ister; olmayan adım 404', async () => {
    const e = await emirAc();
    assert.equal((await istek('POST', `${YOL}/${String(e.id)}/adimlar/999999/numune-plani`, { hedef: 'emir', kurallar: [HER2], emirSurumu: null, parcaSurumu: null })).durum, 404);
    assert.equal((await planYaz(e, { kurallar: [HER2] }, 0)).durum, 200);
    assert.equal((await planYaz(e, { hedef: 'parca', kurallar: null })).durum, 400);
  });
});
