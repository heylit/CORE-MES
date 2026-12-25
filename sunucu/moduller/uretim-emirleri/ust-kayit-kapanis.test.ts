import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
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
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { acikIsEmirleri, emirBaslat, emirBitir, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { arsiveAl } from './arsiv.ts';
import { hataliKaydet } from './hatali-parca.ts';
import { adimliAyrinti, adimliIptal, emirDilimi } from './is-emri-servis.ts';
import { DAGITIM_ACIK_KOL } from './kurallar.ts';
import { eskiPartiBol } from './test-eski-parti.ts';
import * as s from './sorgular.ts';
import { altlariylaIptal } from './zincir-iptal.ts';

// 4282 D3b: üst kaydın durumu partilerinden gelir; son parti kapanınca üst kayıt sağlamsız biter ya da iptal olur (madde 6, Risk p3/p4),
// partisi geri birleşen üst kayıt yeniden üretir (madde 10), sipariş satırının açık emir adedi partileri de sayar (madde 7). Anlar sabit
// geçmiş tarihlerdir (gerçek saat yok). Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Satir { id: number; ust: number | null; no: string; adet: number; ustKayit: boolean; durum: string; surum: number }

describe('4282 üst kayıt: kapanış, görünen durum, birleşme, sipariş adedi (gerçek PostgreSQL)', () => {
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
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`UKKM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`UKKI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`UKKMK${sayac}`, 'Tezgah', ist]))!.id;
  }

  const adim = (sira: number, m: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (adet: number, adimSayisi = 1): Promise<number> => {
    const makineler: number[] = [];
    for (let i = 0; i < adimSayisi; i += 1) makineler.push(await makine());
    const r = await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet, teslim: '2031-06-30', kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: makineler.map((m, i) => adim(i + 1, m)),
    }));
    return r.uretimEmriId;
  };
  const ustKayitAc = async (adet = 100, adimSayisi = 1): Promise<{ id: number; no: string; altlar: number[] }> => {
    const id = await ac(adet, adimSayisi);
    const c = await dagit(id, [adet / 2, adet / 2]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ana = await satir(id);
    assert.equal(ana.ustKayit, true);
    return { id, no: ana.no, altlar: c.govde.altEmirIdleri };
  };
  const op = (): Kullanici => kim('operator');
  const satir = async (id: number): Promise<Satir> => (await o().sahip.tek<Satir>(
    `SELECT id, ust_emir_id AS ust, emir_no AS no, adet, ust_kayit AS "ustKayit", durum, surum FROM uretim_emri WHERE id = $1`, [id]))!;
  const dagit = async (id: number, adetler: readonly number[], ad = 'planlama', kimlik?: string): Promise<Cevap<PartilereDagitCevabi & { mesaj?: string }>> =>
    istek(ad, 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: (await satir(id)).surum, partiler: adetler.map((adet) => ({ adet })) }, kimlik);

  before(async () => {
    ortam = await testVeritabaniKur('uretim_ust_kayit_kapanis');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.USTKK', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('UKK-HN', 'Deneme hatası', 900)");
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('UKK-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('UKK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ukk-dnm-1', 'mamul', 'UKK-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'ukk-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => {
    await ortam?.kaldir();
  });

  const uretir = async (id: number, adet: number, baslama: string, bitis: string): Promise<void> => {
    await tx((db) => emirBaslat(db, op(), id, undefined, baslama));
    await tx((db) => emirBitir(db, op(), id, adet, bitis));
  };
  const zamanlar = async (id: number): Promise<{ baslama: string | null; bitis: string | null; saglam: number | null; iptal: boolean }> => (await o().sahip.tek(
    `SELECT to_char(baslama AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS baslama, to_char(bitis AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS bitis,
            saglam_adet AS saglam, iptal IS NOT NULL AS iptal FROM uretim_emri WHERE id = $1`, [id]))!;
  const kapanisVar = async (id: number): Promise<boolean> =>
    (await o().sahip.tek('SELECT 1 AS var FROM uretim_emirleri_kapanis WHERE uretim_emri_id = $1', [id])) !== null;
  const gorunen = async (id: number): Promise<string> => (await tx((db) => adimliAyrinti(db, id))).durum;
  const dilimdeki = async (id: number) => (await tx((db) => emirDilimi(db))).find((e) => e.id === id);

  test('iki parti terminalde biter: üst kayıt sağlamsız biter, başlama en erken, bitiş en geç parti anı; kapanış listesine düşmez', async () => {
    const { id, altlar: [x1, x2] } = await ustKayitAc(10);
    assert.equal(await gorunen(id), 'planli', 'hiçbir parti başlamadı');
    assert.deepEqual([(await dilimdeki(id))?.ustKayit, (await dilimdeki(id))?.durum, (await dilimdeki(x1!))?.ustKayit], [true, 'planli', false]);
    await uretir(x1!, 5, '2026-01-05T08:00:00Z', '2026-01-05T10:00:00Z');
    assert.equal((await satir(id)).durum, 'planli', 'bir parti açıkken üst kayıt açık kalır (veride planlı)');
    assert.equal(await gorunen(id), 'basladi', 'ekranda partilerinden başladı');
    assert.equal((await dilimdeki(id))?.durum, 'basladi');
    await uretir(x2!, 5, '2026-01-05T07:00:00Z', '2026-01-05T09:00:00Z');
    assert.equal((await satir(id)).durum, 'bitti');
    assert.deepEqual(await zamanlar(id), { baslama: '2026-01-05T07:00', bitis: '2026-01-05T10:00', saglam: 0, iptal: false });
    assert.equal(await kapanisVar(id), false, 'üst kaydın bitişi bitiş olayı vermez, kapanışa düşmez');
    assert.equal(await kapanisVar(x1!), true, 'partinin kapanışı açılır');
  });

  test('bir parti biter, öteki iptal edilir: üst kayıt biter; bütün partiler iptal: üst kayıt iptal olur', async () => {
    const a = await ustKayitAc(10);
    await uretir(a.altlar[0]!, 5, '2026-01-06T08:00:00Z', '2026-01-06T09:00:00Z');
    await tx((db) => adimliIptal(db, kim('planlama'), a.altlar[1]!));
    assert.deepEqual([(await satir(a.id)).durum, (await zamanlar(a.id)).bitis], ['bitti', '2026-01-06T09:00']);
    const b = await ustKayitAc(10);
    await tx((db) => adimliIptal(db, kim('planlama'), b.altlar[0]!));
    assert.equal((await satir(b.id)).durum, 'planli');
    await tx((db) => adimliIptal(db, kim('planlama'), b.altlar[1]!));
    assert.deepEqual([(await satir(b.id)).durum, (await zamanlar(b.id)).iptal], ['iptal', true]);
  });

  test('arşive alınan son parti (başlamış) üst kaydı kapatır', async () => {
    const { id, altlar: [x1, x2] } = await ustKayitAc(10);
    await uretir(x1!, 5, '2026-01-07T08:00:00Z', '2026-01-07T09:00:00Z');
    await tx((db) => emirBaslat(db, op(), x2!, undefined, '2026-01-07T10:00:00Z'));
    await tx(async (db) => arsiveAl(db, kim('planlama'), x2!, (await satir(x2!)).surum));
    assert.deepEqual([(await satir(id)).durum, (await zamanlar(id)).bitis], ['bitti', '2026-01-07T09:00']);
  });

  test('üst kayıt altlarıyla iptal edilir: zincir bir kez iptal yazar, kapanış araya girmez', async () => {
    const { id, altlar } = await ustKayitAc(10);
    await tx(async (db) => altlariylaIptal(db, kim('planlama'), id, { surum: (await satir(id)).surum, altEmirIdleri: altlar }));
    assert.deepEqual([(await satir(id)).durum, ...(await Promise.all(altlar.map(async (x) => (await satir(x)).durum)))], ['iptal', 'iptal', 'iptal']);
  });

  test('4976: partisi altlarıyla iptal edilirken üst kayıt partiden önce kilitlenir: kardeşinin bitişiyle karşılıklı beklemez', async () => {
    const { id, altlar: [x1, x2] } = await ustKayitAc(10);
    let iptal: Promise<void> | undefined;
    await tx(async (db) => {
      await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [id]);
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      const { surum } = await satir(x1!);
      iptal = tx((d) => altlariylaIptal(d, kim('planlama'), x1!, { surum, altEmirIdleri: [] }));
      await kilitteBekleyenler(o().sahip, pid, 1);
      await tx((d) => d.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE NOWAIT', [x1]));
    });
    await Promise.all([iptal, uretir(x2!, 5, '2026-01-08T08:00:00Z', '2026-01-08T09:00:00Z')]);
    assert.deepEqual([(await satir(x1!)).durum, (await satir(id)).durum], ['iptal', 'bitti']);
  });

  test('madde 10: üst kayda geri birleşen parti onu yeniden üretken yapar; kardeşine birleşen parti üst kaydı değiştirmez, son parti bitince kapanır', async () => {
    const a = await ustKayitAc(10, 2);
    const birlestir = async (hedef: number, kaynak: number) => istek('planlama', 'POST', `/adimli-emirler/${hedef}/birlestir`,
      { kaynakEmirId: kaynak, surum: (await satir(hedef)).surum, kaynakSurum: (await satir(kaynak)).surum });
    const geri = await birlestir(a.id, a.altlar[1]!);
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual([(await satir(a.id)).adet, (await satir(a.id)).ustKayit], [5, false]);
    assert.ok((await tx((db) => acikIsEmirleri(db))).some((r) => r.uretimEmriId === a.id), 'ana emir yeniden terminalde');
    const b = await ustKayitAc(10);
    const kardes = await birlestir(b.altlar[0]!, b.altlar[1]!);
    assert.equal(kardes.durum, 200, JSON.stringify(kardes.govde));
    assert.deepEqual([(await satir(b.id)).ustKayit, (await satir(b.id)).durum, (await satir(b.altlar[0]!)).adet], [true, 'planli', 10]);
    await uretir(b.altlar[0]!, 10, '2026-01-08T08:00:00Z', '2026-01-08T09:00:00Z');
    assert.equal((await satir(b.id)).durum, 'bitti', 'birleşip kapanan parti sayılmaz; kalan parti bitince üst kayıt biter');
  });

  test('ana emre katılacak açık kolu olan emir dağıtılmaz (409); kol yokken dağıtılır', async () => {
    const id = await ac(10, 3);
    const kol = await istek('planlama', 'POST', `/adimli-emirler/${id}/bol`, { surum: (await satir(id)).surum, adimSira: 1, adet: 2, birlesmeOpNo: 30 });
    assert.equal(kol.durum, 200, JSON.stringify(kol.govde));
    const c = await dagit(id, [4, 4]);
    assert.equal(c.durum, 409, JSON.stringify(c.govde));
    assert.equal(c.govde.mesaj, DAGITIM_ACIK_KOL);
  });

  test('madde 7: sipariş satırının açık emir adedi bölünmüş ve dağıtılmış emirde de emrin adedidir; iptal ve birleşen sayılmaz', async () => {
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const sp = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ('UKK-SP-1', 'taslak', $1, DATE '2026-01-02', DATE '2026-02-02', 20, $2) RETURNING id`, [firma, yoneticiId]))!.id;
    const satirId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 30, 5) RETURNING id', [sp, urunNo]))!.id;
    const adet = async (): Promise<string | undefined> => (await tx((db) => s.satirlarinAcikAdetleri(db, [satirId])))[0]?.adet;
    const eski = await ac(10, 2);
    const dagitilan = await ac(20, 2);
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = ANY($2::int[])', [satirId, [eski, dagitilan]]);
    assert.equal(await adet(), '30');
    await tx((db) => eskiPartiBol(db, kim('planlama').id, eski, { adimSira: 1, adet: 4 }));
    const c = await dagit(dagitilan, [10, 10]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await adet(), '30', 'eski bölme (6 + 4) ve dağıtım (0 + 10 + 10)');
    await tx((db) => adimliIptal(db, kim('planlama'), c.govde.altEmirIdleri[0]!));
    assert.equal(await adet(), '20', 'iptal edilen parti sayılmaz');
    // 4370 (Risk k2): kaleme bağlı adet aynı ölçüdür, telafi ve rework sayılmaz.
    const gelirAdedi = async (): Promise<string | undefined> => (await tx((db) => s.satirlarinGelirAdetleri(db, [satirId])))[0]?.adet;
    assert.equal(await gelirAdedi(), '20');
    await o().sahip.sorgu("UPDATE uretim_emri SET emir_turu = 'rework' WHERE id = $1", [c.govde.altEmirIdleri[1]!]);
    assert.equal(await gelirAdedi(), '10', 'rework sayılmaz');
    assert.equal(await adet(), '20', 'açılış önerisinin ölçüsü değişmez');
    // 5069: adedi parça olan kolun mamulü üst işin adedindedir.
    await o().sahip.sorgu('UPDATE uretim_emri SET parca_emir_id = ust_emir_id, parca_carpani = 3 WHERE ust_emir_id = $1', [eski]);
    assert.deepEqual([await adet(), await gelirAdedi()], ['16', '6'], 'parça kolu (4) sayılmaz');
  });

  test('Risk p5: dağıtılmış emrin partisinden kol ayrılıp katılınca ve hatalı parça kolu açılınca sipariş satırının açık adedi değişmez', async () => {
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 2', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const sp = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ('UKK-SP-2', 'taslak', $1, DATE '2026-01-02', DATE '2026-02-02', 20, $2) RETURNING id`, [firma, yoneticiId]))!.id;
    const satirId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 20, 5) RETURNING id', [sp, urunNo]))!.id;
    const adet = async (): Promise<string | undefined> => (await tx((db) => s.satirlarinAcikAdetleri(db, [satirId])))[0]?.adet;
    const id = await ac(20, 3);
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $1 WHERE id = $2', [satirId, id]);
    const c = await dagit(id, [10, 10]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [x1, x2] = c.govde.altEmirIdleri as [number, number];
    assert.equal(await adet(), '20', 'dağıtım');
    const ilkAdimId = async (e: number, sira: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND sira = $2', [e, sira]))!.id;
    // Planlı birleşmeli kol (UE-PB6c): birinci adımdan sonra 4 adet ayrılır, 3. adımda partiye katılır.
    await tx((db) => emirBaslat(db, op(), x1, undefined, '2026-01-09T07:00:00Z'));
    await tx((db) => emirBitir(db, op(), x1, 10, '2026-01-09T08:00:00Z'));
    const kol = await istek<{ altEmirId: number }>('planlama', 'POST', `/adimli-emirler/${x1}/bol`, { surum: (await satir(x1)).surum, adimSira: 2, adet: 4, birlesmeOpNo: 30 });
    assert.equal(kol.durum, 200, JSON.stringify(kol.govde));
    assert.equal(await adet(), '20', 'kol ayrıldı');
    // Kolun adımı bölünen adımın tezgahında yürür (plan atamasının yerine).
    await o().sahip.sorgu(
      `UPDATE uretim_emirleri_is_emri k SET istasyon_id = p.istasyon_id, makine_id = p.makine_id FROM uretim_emirleri_is_emri p
        WHERE k.uretim_emri_id = $1 AND p.uretim_emri_id = $2 AND p.sira = 2`, [kol.govde.altEmirId, x1]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND sira = 2) WHERE id = $2', [x1, kol.govde.altEmirId]);
    await uretir(kol.govde.altEmirId, 4, '2026-01-09T09:00:00Z', '2026-01-09T10:00:00Z');
    assert.equal((await satir(kol.govde.altEmirId)).durum === 'basladi' || (await satir(kol.govde.altEmirId)).durum === 'planli', false, 'kol kapandı');
    assert.equal(await adet(), '20', 'kol katıldı');
    // Hatalı parça kolu: çalışan adımda 2 adet hatalı; kalite kararı için kola ayrılır.
    await tx((db) => emirBaslat(db, op(), x2, undefined, '2026-01-09T11:00:00Z'));
    const h = await tx(async (db) => hataliKaydet(db, op().id, x2, { isEmriId: await ilkAdimId(x2, 1), hurdaNedeniKodu: 'UKK-HN', adet: 2, aciklama: null }));
    assert.notEqual(h.hedefEmir.id, x2, 'hatalı parça kolu açıldı');
    assert.equal(await adet(), '20', 'hatalı parça kolu');
  });
});
