import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { PartilereDagitCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { acikIsEmirleri, emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, planlanacakIsEmirleri, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { adimlariKoy } from './is-emri-servis.ts';
import { UST_KAYIT_ISLEM } from './kurallar.ts';

// 4282 (kullanıcı kararı 08.12): partilere bölmede emrin üretilmemiş bütün adedi tek istekte 2-20 partiye dağıtılır; ana emir başlamamışsa
// partilerin üst kaydı olur (0 adet), başlamışsa bölünen adımda sayılmış adet ana emirde kalır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Satir { id: number; ust: number | null; no: string; adet: number; ustKayit: boolean; durum: string; surum: number }

describe('4282 partilere bütün adedi dağıtma (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function makine(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`PDM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`PDI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`PDMK${sayac}`, 'Tezgah', ist]))!.id;
  }

  const adim = (sira: number, m: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (adet: number, adimSayisi = 1): Promise<number> => {
    const makineler: number[] = [];
    for (let i = 0; i < adimSayisi; i += 1) makineler.push(await makine());
    const r = await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: makineler.map((m, i) => adim(i + 1, m)), projeId,
    }));
    return r.uretimEmriId;
  };
  const op = (): Kullanici => kim('operator');
  const satir = async (id: number): Promise<Satir> => (await o().sahip.tek<Satir>(
    `SELECT id, ust_emir_id AS ust, emir_no AS no, adet, ust_kayit AS "ustKayit", durum, surum FROM uretim_emri WHERE id = $1`, [id]))!;
  const altlar = async (id: number): Promise<Satir[]> => o().sahip.sorgu<Satir>(
    `SELECT id, ust_emir_id AS ust, emir_no AS no, adet, ust_kayit AS "ustKayit", durum, surum FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id`, [id]);
  const adimlar = async (id: number): Promise<{ sira: number; durum: string }[]> =>
    o().sahip.sorgu('SELECT sira, durum FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
  const dagit = async (id: number, adetler: readonly number[], ad = 'planlama', kimlik?: string): Promise<Cevap<PartilereDagitCevabi & { mesaj?: string }>> =>
    istek(ad, 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: (await satir(id)).surum, partiler: adetler.map((adet) => ({ adet })) }, kimlik);

  before(async () => {
    ortam = await testVeritabaniKur('uretim_partilere_dagit');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.DAGIT', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('PD-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PD-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('pd-dnm-1', 'mamul', 'PD-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'pd-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => {
    await ortam?.kaldir();
  });

  test('100 adet 50+50: X/1 ve X/2 açılır; ana emir 0 adetli üst kayıt olur, adımları bekliyor kalır; okuma uçları 0 adetle 200 döner', async () => {
    const id = await ac(100, 2);
    const c = await dagit(id, [50, 50]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.ayriEmirIdleri, c.govde.anaIptal, c.govde.emir.adet], [[], false, 0]);
    const a = await altlar(id);
    const ana = await satir(id);
    assert.deepEqual(a.map((x) => [x.no, x.adet, x.ustKayit, x.durum]), [[`${ana.no}/1`, 50, false, 'planli'], [`${ana.no}/2`, 50, false, 'planli']]);
    assert.deepEqual(a.map((x) => x.id), c.govde.altEmirIdleri);
    assert.deepEqual([ana.adet, ana.ustKayit, ana.durum], [0, true, 'planli']);
    const makineler = async (e: number) => o().sahip.sorgu<{ m: number | null }>('SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e]);
    for (const p of a) assert.deepEqual(await makineler(p.id), await makineler(id), '4282: parti ana emrin makinesini alır');
    assert.equal(c.govde.emir.emirNo, ana.no);
    assert.deepEqual((await adimlar(id)).map((x) => x.durum), ['bekliyor', 'bekliyor']);
    for (const alt of a) assert.equal((await adimlar(alt.id)).length, 2);
    for (const yol of [`/adimli-emirler/${id}`, '/adimli-emirler', `/adimli-emirler/${id}/adim-durumu`, `/akis/emirler/${id}`, '/akis/emirler']) {
      const g = await istek('planlama', 'GET', yol);
      assert.equal(g.durum, 200, `${yol}: ${JSON.stringify(g.govde)}`);
    }
  });

  test('üst kaydın açık adımları terminalin açık iş emirlerinde ve planın girdisinde yoktur; partilerinki vardır', async () => {
    const id = await ac(100, 2);
    const once = await tx((db) => acikIsEmirleri(db));
    assert.equal(once.filter((r) => r.uretimEmriId === id).length, 2, 'dağıtımdan önce ana emrin iki adımı açık');
    const c = await dagit(id, [50, 50]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const acik = await tx((db) => acikIsEmirleri(db));
    const plan = await tx((db) => planlanacakIsEmirleri(db, { taslakDahil: true }));
    for (const liste of [acik, plan]) {
      assert.equal(liste.filter((r) => r.uretimEmriId === id).length, 0, 'üst kayıt üretmez');
      for (const alt of c.govde.altEmirIdleri) assert.equal(liste.filter((r) => r.uretimEmriId === alt).length, 2);
    }
  });

  test('250 adet 100+100+50: üç parti açılır, toplam emrin adedine eşittir', async () => {
    const id = await ac(250);
    const c = await dagit(id, [100, 100, 50]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const no = (await satir(id)).no;
    assert.deepEqual((await altlar(id)).map((x) => [x.no, x.adet]), [[`${no}/1`, 100], [`${no}/2`, 100], [`${no}/3`, 50]]);
    assert.equal((await satir(id)).adet, 0);
  });

  test('toplam adede eşit değilse 400 ve hiçbir parti açılmaz; ana emir, sürümü dahil, değişmez', async () => {
    const id = await ac(100);
    const once = await satir(id);
    const eksik = await dagit(id, [50, 49]);
    assert.equal(eksik.durum, 400, JSON.stringify(eksik.govde));
    assert.match(eksik.govde.mesaj ?? '', /Partilerin toplamı 100 olmalı; dağıtılmayan 1 adet\./);
    const fazla = await dagit(id, [50, 51]);
    assert.equal(fazla.durum, 400, JSON.stringify(fazla.govde));
    assert.match(fazla.govde.mesaj ?? '', /partiler 1 adet fazla/);
    assert.deepEqual(await altlar(id), []);
    assert.deepEqual(await satir(id), once);
  });

  test('gövde kuralı: 1 parti, 21 parti, 0 adet, kesirli adet ve bilinmeyen alan reddedilir; hiçbir parti açılmaz', async () => {
    const id = await ac(100);
    for (const adetler of [[100], Array.from({ length: 21 }, () => 5), [100, 0], [50.5, 49.5]]) {
      const c = await dagit(id, adetler);
      assert.equal(c.durum, 400, `${JSON.stringify(adetler)}: ${JSON.stringify(c.govde)}`);
    }
    const bilinmeyen = await istek('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: (await satir(id)).surum, partiler: [{ adet: 50 }, { adet: 50 }], adimSira: 1 });
    assert.equal(bilinmeyen.durum, 400, JSON.stringify(bilinmeyen.govde));
    assert.deepEqual(await altlar(id), []);
  });

  test('başlamış emir: bölünen adımda sayılmış 30 adet ana emirde kalır, yalnız 70 dağıtılır; ana emir üst kayıt olmaz', async () => {
    const id = await ac(100);
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 29 }));
    const fazla = await dagit(id, [50, 50]);
    assert.equal(fazla.durum, 400, JSON.stringify(fazla.govde));
    assert.match(fazla.govde.mesaj ?? '', /Partilerin toplamı 70 olmalı; partiler 30 adet fazla\./);
    const c = await dagit(id, [35, 35]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual((await altlar(id)).map((x) => x.adet), [35, 35]);
    const ana = await satir(id);
    assert.deepEqual([ana.adet, ana.ustKayit], [30, false]);
  });

  test('ilk adımı bitmiş emir ikinci adımdan dağıtılır: partiler yalnız kalan adımı taşır, ana emir üst kayıt olur', async () => {
    const id = await ac(10, 2);
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 9 }));
    await tx((db) => emirBitir(db, op(), id));
    const c = await dagit(id, [4, 6]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const a = await altlar(id);
    assert.deepEqual(a.map((x) => x.adet), [4, 6]);
    for (const alt of a) assert.equal((await adimlar(alt.id)).length, 1);
    assert.deepEqual([(await satir(id)).adet, (await satir(id)).ustKayit], [0, true]);
    assert.deepEqual((await adimlar(id)).map((x) => x.durum), ['tamam', 'bekliyor']);
  });

  test('üst kayıt yeniden dağıtılmaz, bölünmez, kol açılmaz (409); partiden işlem yapılır', async () => {
    const id = await ac(20, 2);
    assert.equal((await dagit(id, [10, 10])).durum, 200);
    const yeniden = await dagit(id, [10, 10]);
    assert.equal(yeniden.durum, 409, JSON.stringify(yeniden.govde));
    assert.equal(yeniden.govde.mesaj, UST_KAYIT_ISLEM);
    const surum = (await satir(id)).surum;
    for (const ek of [{}, { birlesmeOpNo: 20 }]) {
      const b = await istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${id}/bol`, { adimSira: 1, adet: 5, surum, ...ek });
      assert.equal(b.durum, 409, JSON.stringify(b.govde));
      assert.equal(b.govde.mesaj, UST_KAYIT_ISLEM);
    }
    const parti = (await altlar(id))[0]!;
    assert.equal((await dagit(parti.id, [5, 5])).durum, 200);
  });

  // Risk p6: ayrılan, dağıtımla aynı işlemde partilere adet oranında geçer (adet biriminde tam sayı); bekleme isteği partilere kopyalanır.
  const hammadde = async (birim: string): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'PD-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`pd-hm-${sayac}`, 100 + sayac, JSON.stringify({ id: `pd-hm-${sayac}`, com: { ad: 'Deneme hammadde', birim } }), yoneticiId]))!.no;
  };
  const ayrilan = async (id: number): Promise<[number, string][]> => (await o().sahip.sorgu<{ m: number; miktar: string }>(
    'SELECT malzeme_id AS m, miktar::text AS miktar FROM stok_rezerve WHERE uretim_emri_id = $1 ORDER BY malzeme_id', [id])).map((r) => [r.m, r.miktar]);

  test('Risk p6: ayrılan partilere adet oranında geçer (adet biriminde tam sayı, artan son partiye); kayıt ve bekleme isteği partilere', async () => {
    const id = await ac(100);
    const [adet, kg, cubuk] = [await hammadde('adet'), await hammadde('kg'), await hammadde('Adet')];
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $4, 100), ($2, $4, 10.5), ($3, $4, 10)', [adet, kg, cubuk, id]);
    await o().sahip.sorgu('INSERT INTO stok_emir_rezerve_istegi (uretim_emri_id, kisi_id) VALUES ($1, $2)', [id, yoneticiId]);
    const c = await dagit(id, [33, 33, 34]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [a, b, d] = c.govde.altEmirIdleri as [number, number, number];
    assert.deepEqual(await ayrilan(id), []);
    assert.deepEqual(await ayrilan(a), [[adet, '33.000'], [kg, '3.465'], [cubuk, '3.000']]);
    assert.deepEqual(await ayrilan(b), [[adet, '33.000'], [kg, '3.465'], [cubuk, '3.000']]);
    assert.deepEqual(await ayrilan(d), [[adet, '34.000'], [kg, '3.570'], [cubuk, '4.000']], 'adet biriminde 10 adet 3/3/4 bölünür, 3.3 değil');
    const istekler = await o().sahip.sorgu<{ id: number }>('SELECT uretim_emri_id AS id FROM stok_emir_rezerve_istegi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY 1', [[id, a, b, d]]);
    assert.deepEqual(istekler.map((x) => x.id), [a, b, d].sort((x, y) => x - y), 'bekleme isteği partilere geçer, ana emirde kalmaz');
    const kayit = await o().sahip.sorgu<{ e: number; tur: string; miktar: string; neden: string }>(
      'SELECT uretim_emri_id AS e, tur, miktar::text AS miktar, neden FROM stok_rezerve_kaydi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY id', [[id, a, b, d]]);
    assert.deepEqual(kayit.filter((k) => k.e === id).map((k) => [k.tur, k.miktar]), [['kaldir', '100.000'], ['kaldir', '10.500'], ['kaldir', '10.000']]);
    assert.equal(kayit.filter((k) => k.tur === 'ayir').length, 9);
    const neden = `Partilere dağıtıldı: ${(await satir(id)).no}`;
    assert.ok(kayit.every((k) => k.neden === neden), JSON.stringify(kayit));
  });

  test('Risk N1: başlamış emirde de ayrılanın tamamı partilere geçer (sayılan adedin malzemesi tüketilmiştir); bekleme isteği ana emirde de kalır', async () => {
    const id = await ac(100);
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 29 }));
    const adet = await hammadde('adet');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 100)', [adet, id]);
    await o().sahip.sorgu('INSERT INTO stok_emir_rezerve_istegi (uretim_emri_id, kisi_id) VALUES ($1, $2)', [id, yoneticiId]);
    const c = await dagit(id, [35, 35]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await ayrilan(id), ...await Promise.all(c.govde.altEmirIdleri.map(ayrilan))], [[], [[adet, '50.000']], [[adet, '50.000']]]);
    const istekler = await o().sahip.sorgu<{ id: number }>('SELECT uretim_emri_id AS id FROM stok_emir_rezerve_istegi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY 1', [[id, ...c.govde.altEmirIdleri]]);
    assert.deepEqual(istekler.map((x) => x.id), [id, ...c.govde.altEmirIdleri].sort((x, y) => x - y), 'başlamış emir üretmeye devam eder: bekleme isteği ana emirde de kalır');
  });

  test('Risk d1: ayırma kilidi beklenirken araya giren kaldırma paylaştırılana girer; toplam ayrılan önce = sonra', async () => {
    const id = await ac(10);
    const m = await hammadde('adet');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 100)', [m, id]);
    let birak = (): void => undefined;
    const serbest = new Promise<void>((r) => { birak = r; });
    let tutuldu = (_pid: number): void => undefined;
    const kilitte = new Promise<number>((r) => { tutuldu = r; });
    const araya = tx(async (db) => {
      await islemKilidiAl(db, 'stok_rezerve', m);
      await db.sorgu('UPDATE stok_rezerve SET miktar = 60 WHERE malzeme_id = $1 AND uretim_emri_id = $2', [m, id]);
      tutuldu((await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid);
      await serbest;
    });
    const kilitPid = await kilitte;
    const istekte = dagit(id, [5, 5]);
    // Bekleyen yalnız bu kilidin tutucusuna takılan sayılır: paralel test dosyaları aynı veritabanında koşar, onların
    // bekleyen danışma kilitleri sayılmamalı. Kilit her durumda bırakılır; yoksa açık transaction dosyayı asılı bırakır.
    let bekleyen = 0;
    try {
      for (let i = 0; i < 500 && bekleyen === 0; i += 1) {
        bekleyen = (await o().sahip.tek<{ n: number }>(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
           AND $1 = ANY(pg_blocking_pids(pid))`, [kilitPid]))!.n;
        if (bekleyen === 0) await new Promise((r) => setTimeout(r, 10));
      }
    } finally {
      birak();
    }
    await araya;
    const c = await istekte;
    assert.equal(bekleyen, 1, 'dağıtım ayırma kilidini bekliyor');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await Promise.all([id, ...c.govde.altEmirIdleri].map(ayrilan)), [[], [[m, '30.000']], [[m, '30.000']]]);
  });

  test('5164 dağıtılmış işin başına adım girince partiler baştan başlayan parti kalır; bölünmüş kol adımıyla kayar, sürümü artmaz', async () => {
    const id = await ac(10, 2);
    const c = await dagit(id, [4, 3, 3]);
    const kol = c.govde.altEmirIdleri[2]!;
    await o().sahip.sorgu('UPDATE uretim_emri SET bolunme_sira = 2, birlesme_op_no = 90 WHERE id = $1', [kol]);
    const oku = () => o().sahip.sorgu<{ id: number; sira: number; surum: number }>('SELECT id, bolunme_sira AS sira, surum FROM uretim_emri WHERE ust_emir_id = $1 ORDER BY id', [id]);
    const once = await oku();
    assert.deepEqual(once.map((x) => x.sira), [1, 1, 2]);
    const ek = await o().sahip.tek<{ tip: number; istasyon: number }>('SELECT operasyon_tipi_id AS tip, istasyon_id AS istasyon FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 LIMIT 1', [id]);
    await tx((db) => adimlariKoy(db, yoneticiId, id, null, [{ opNo: 5, tur: 'ek', ad: 'Ek işlem', ekAciklama: null, operasyonTipiId: ek!.tip, istasyonId: ek!.istasyon, bagimlilik: 'bekleyen' }]));
    assert.deepEqual(await oku(), once.map((x) => (x.id === kol ? { ...x, sira: 3 } : x)));
  });

  test('yetkisiz 403, eski sürüm 409; aynı istek kimliği ikinci kez dağıtmaz', async () => {
    const id = await ac(10);
    assert.equal((await dagit(id, [5, 5], 'operator')).durum, 403);
    const eski = await istek('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: (await satir(id)).surum + 1, partiler: [{ adet: 5 }, { adet: 5 }] });
    assert.equal(eski.durum, 409, JSON.stringify(eski.govde));
    const kimlik = randomUUID();
    const govde = { surum: (await satir(id)).surum, partiler: [{ adet: 5 }, { adet: 5 }] };
    const ilk = await istek<PartilereDagitCevabi>('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, govde, kimlik);
    const ikinci = await istek<PartilereDagitCevabi>('planlama', 'POST', `/adimli-emirler/${id}/partilere-dagit`, govde, kimlik);
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual(ikinci.govde.altEmirIdleri, ilk.govde.altEmirIdleri);
    assert.equal((await altlar(id)).length, 2);
  });
});
