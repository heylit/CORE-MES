// Plana al (4316 K2-K8): kalem tek komutla güne iş olur; firma taşıması, onaylı ve geçmiş gün, atomiklik, noktasız firma, tekrar ve yetki.
// Gün taşıma (K4, K5): havuzdaki iş hafta panosundan var olan güncelleme ucuyla başka güne geçer; eski sürüm 409.
// Kurallar sabit "bugün" ile işlev üzerinden, yetki ve tekrar koruması HTTP üzerinden denenir.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { GunPlaniCevabi, IsCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ADAY_DEGIL, FIRMA_TASIYOR, GECMIS_GUN, ONAYLI_GUN, planaAl } from './plana-al.ts';
import type { Yazan } from './tum-isler.ts';

const PAROLA = 'dogru-parola-1';
const BUGUN = '2026-12-09';
const YARIN = '2026-12-10';

describe('plana al (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yoneticiId = 0;
  let firmaId = 0;
  let noktasizFirmaId = 0;
  let yazan: Yazan;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  // Sevke gönderilmemiş elle kalem (aday durumunda): serbest bırakma da komutun parçasıdır.
  async function kalem(aciklama: string, f = firmaId): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, istenen_tarih, elle_turu, aciklama) VALUES ('elle', 'gidis', $1, 3, $2, 'diger', $3) RETURNING id`,
      [f, YARIN, aciklama]))!.id;
  }
  const satir = (id: number) => o().sahip.tek<{ isId: number | null; serbest: string | null; tasima: string | null }>(
    'SELECT is_id AS "isId", serbest_zamani::text AS serbest, tasima FROM sevkiyat_bekleyen WHERE id = $1', [id]);
  const isTarihi = async (isId: number) => (await o().sahip.tek<{ t: string }>('SELECT tarih::text AS t FROM sevkiyat_isi WHERE id = $1', [isId]))!.t;
  const al = (anahtarlar: string[], tarih = YARIN) => o().vt.tx((db) => planaAl(db, yazan, { anahtarlar, tarih, erkenGerekce: null }, BUGUN));
  async function reddedilir(p: Promise<unknown>, ileti: string): Promise<void> {
    await assert.rejects(p, (h: unknown) => h instanceof UygulamaHatasi && h.message === ileti);
  }
  async function iste<T>(c: string, yol: string, govde: unknown, kimlik = randomUUID()): Promise<{ durum: number; govde: T }> {
    const r = await app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: c, [ISTEK_KIMLIGI_BASLIGI]: kimlik } });
    return { durum: r.statusCode, govde: r.json() as T };
  }

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_plana_al');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yazan = { kisiId: yoneticiId, yetkili: () => true };
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(giris.statusCode, 200, giris.body);
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
    const firma = async (ad: string) => (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, yoneticiId]))!.id;
    firmaId = await firma('ORN Plana Al Firma');
    noktasizFirmaId = await firma('ORN Noktasız Firma');
    await ortam.sahip.sorgu(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('ORN Plana Al Noktası', 'musteri', 40.1, 29.1, $1)", [firmaId]);
  });

  after(async () => {
    await app?.close();
    await ortam?.kaldir();
  });

  test('aday kalem serbest bırakılır ve seçilen güne iş olur; sevke gönderilmiş kalem yalnız işe çevrilir', async () => {
    const aday = await kalem('ORN aday kalem');
    const c = await al([`kalem:${String(aday)}`]);
    assert.equal(c.isIdleri.length, 1);
    assert.deepEqual(c.noktasiz, []);
    const s = (await satir(aday))!;
    assert.equal(s.isId, c.isIdleri[0]);
    assert.equal(s.tasima, 'biz');
    assert.equal(await isTarihi(c.isIdleri[0]!), YARIN);

    const gonderilmis = await kalem('ORN gönderilmiş kalem');
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET serbest_zamani = now(), tasima = 'biz' WHERE id = $1", [gonderilmis]);
    const c2 = await al([`kalem:${String(gonderilmis)}`], '2026-12-11');
    assert.equal((await satir(gonderilmis))!.isId, c2.isIdleri[0]);
    assert.equal(await isTarihi(c2.isIdleri[0]!), '2026-12-11');
  });

  test('K8: firma taşımalı kalem reddedilir, taşıma değişmez', async () => {
    const k = await kalem('ORN firma taşır');
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET serbest_zamani = now(), tasima = 'firma' WHERE id = $1", [k]);
    await reddedilir(al([`kalem:${String(k)}`]), FIRMA_TASIYOR);
    assert.equal((await satir(k))!.tasima, 'firma');
  });

  test('K6: çoklu istekte bir kalem reddedilirse hiçbiri yazılmaz', async () => {
    const a = await kalem('ORN çoklu 1'), b = await kalem('ORN çoklu 2'), f = await kalem('ORN çoklu firma');
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET serbest_zamani = now(), tasima = 'firma' WHERE id = $1", [f]);
    await reddedilir(al([`kalem:${String(a)}`, `kalem:${String(b)}`, `kalem:${String(f)}`]), FIRMA_TASIYOR);
    for (const id of [a, b]) assert.deepEqual(await satir(id), { isId: null, serbest: null, tasima: null }, 'kalem serbest bırakılmamış ve işe çevrilmemiş');
    // Ret yazımdan sonra gelse de (ilk iki kalem bırakıldıktan sonra bulunamayan aday) işlem geri alınır.
    await assert.rejects(al([`kalem:${String(a)}`, `kalem:${String(b)}`, 'urun:999999']));
    for (const id of [a, b]) assert.deepEqual(await satir(id), { isId: null, serbest: null, tasima: null }, 'yazılan geri alındı');
  });

  test('onaylı güne ve geçmiş güne plana alınmaz; kalem serbest kalmaz', async () => {
    await o().sahip.sorgu("INSERT INTO sevkiyat_plani (tarih, amac, onaylandi) VALUES ('2026-12-12', 'sure', now())");
    const k = await kalem('ORN onaylı gün');
    await reddedilir(al([`kalem:${String(k)}`], '2026-12-12'), ONAYLI_GUN);
    await reddedilir(al([`kalem:${String(k)}`], '2026-12-08'), GECMIS_GUN);
    assert.deepEqual(await satir(k), { isId: null, serbest: null, tasima: null });
  });

  test('hurda: kaldırılmış kalem 409, kalem ve iş yazılmaz', async () => {
    const k = await kalem('ORN kaldırılmış');
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2 WHERE id = $1', [k, yoneticiId]);
    await reddedilir(al([`kalem:${String(k)}`], '2099-03-16'), ADAY_DEGIL);
    assert.deepEqual(await satir(k), { isId: null, serbest: null, tasima: null });
    assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM sevkiyat_isi WHERE tarih = '2099-03-16'"))!.n, 0);
  });

  test('K3: noktasız firmanın kalemi serbest kalır, iş açılmaz ve noktasız listesinde döner', async () => {
    const k = await kalem('ORN noktasız', noktasizFirmaId);
    const c = await al([`kalem:${String(k)}`]);
    assert.deepEqual(c, { isIdleri: [], noktasiz: [k] });
    const s = (await satir(k))!;
    assert.equal(s.isId, null);
    assert.equal(s.tasima, 'biz');
  });

  test('K5: işe çevrilmiş kalem ikinci kez plana alınamaz (tek iş)', async () => {
    const k = await kalem('ORN iki istek');
    await al([`kalem:${String(k)}`]);
    await reddedilir(al([`kalem:${String(k)}`], '2026-12-11'), ADAY_DEGIL);
    const sayi = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_isi i JOIN sevkiyat_bekleyen b ON b.is_id = i.id WHERE b.id = $1', [k]);
    assert.equal(sayi!.n, 1);
  });

  test('uç: aynı istek kimliği iki kez tek iş açar; sevkiyat.is-yaz olmayan 403 alır', async () => {
    const k = await kalem('ORN uç kalemi');
    const govde = { anahtarlar: [`kalem:${String(k)}`], tarih: '2099-01-05', erkenGerekce: null };
    const kimlik = randomUUID();
    const ilk = await iste<{ isIdleri: number[] }>(cerez, '/sevkiyat/tum-isler/plana-al', govde, kimlik);
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    const ikinci = await iste<{ isIdleri: number[] }>(cerez, '/sevkiyat/tum-isler/plana-al', govde, kimlik);
    assert.deepEqual(ikinci.govde.isIdleri, ilk.govde.isIdleri);
    const sayi = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM sevkiyat_isi WHERE tarih = '2099-01-05'");
    assert.equal(sayi!.n, 1);

    const rol = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme Operatör', kullaniciAdi: 'operator', parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
    });
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'operator', parola: PAROLA } });
    const yetkisiz = await iste(String(giris.headers['set-cookie']).split(';')[0] ?? '', '/sevkiyat/tum-isler/plana-al', { ...govde, anahtarlar: [`kalem:${String(await kalem('ORN yetkisiz'))}`] });
    assert.equal(yetkisiz.durum, 403);
  });
  test('K4, K5: havuzdaki iş panodaki gövdeyle başka güne taşınır; eski sürümle ikinci taşıma 409, iş yerinde kalır', async () => {
    const k = await kalem('ORN taşınacak');
    const isId = (await al([`kalem:${String(k)}`], '2099-02-02')).isIdleri[0]!;
    const plan = await app.inject({ method: 'GET', url: '/api/sevkiyat/planlar/2099-02-02', headers: { cookie: cerez } });
    assert.equal(plan.statusCode, 200, plan.body);
    const is = (plan.json() as GunPlaniCevabi).isler.find((i) => i.id === isId)!;
    assert.equal(is.durum, 'havuzda');
    // İstemcinin tasimaGovdesi ile aynı: bütün alanlar aynı, yalnız gün değişir.
    const govde = {
      tarih: '2099-02-04', tur: is.tur, alisNoktasiId: is.alisNoktasiId, birakisNoktasiId: is.birakisNoktasiId, agirlikKilogram: Number(is.agirlikKilogram),
      paletSayisi: is.paletSayisi, durakSuresiDakika: is.durakSuresiDakika, alisEnErken: is.alisEnErken, alisEnGec: is.alisEnGec,
      birakisEnErken: is.birakisEnErken, birakisEnGec: is.birakisEnGec, belgeNo: is.belgeNo, aciklama: is.aciklama, sabitAracId: is.sabitAracId, surum: is.surum,
    };
    const tasindi = await iste<IsCevabi>(cerez, `/sevkiyat/isler/${String(isId)}/guncelle`, govde);
    assert.equal(tasindi.durum, 200, JSON.stringify(tasindi.govde));
    assert.equal(tasindi.govde.is.tarih, '2099-02-04');
    assert.equal(await isTarihi(isId), '2099-02-04');
    assert.equal((await satir(k))!.isId, isId, 'kalem aynı işe bağlı kalır');

    const eski = await iste<unknown>(cerez, `/sevkiyat/isler/${String(isId)}/guncelle`, { ...govde, tarih: '2099-02-05' });
    assert.equal(eski.durum, 409);
    assert.equal(await isTarihi(isId), '2099-02-04');
  });
});
