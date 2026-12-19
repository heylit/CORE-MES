import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoTeklifDurumlariCevabi } from '#paylasilan/sozlesme/logo.ts';
import { modulAyariDegistir } from '../ayarlar/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { logoyaGidecekTeklifDurumlari } from '../siparisler/disari.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { sahteSatisDegisiklikKur } from './sahte-satis-degisiklik.ts';
import type { SahteDegisiklikVerisi } from './sahte-satis-degisiklik.ts';
import { TEKLIF_DURUMU_AYARI, TEKLIF_DURUMU_KAPALI, teklifDurumuCakismasi, teklifDurumuTuru } from './teklif-durumu.ts';

// 4636 A: CORE teklif kabulü, reddi, yeni sürümü ve kabulün geri alınması Logo'daki teklif durumuna yazılır. Ağ yalnız 127.0.0.1'deki sahte
// köprü; saat sabittir (turlar SIMDI'den ileri verilir, eşik ve güncelleme zamanları elle yazılır). Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
// Liste ucu gerçek saatle eşiksiz çalışır (anahtar kapalı: şimdi açılsa); zamanlar bundan önce kalsın diye geçmişte.
const SIMDI = new Date('2026-01-20T09:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

describe('4636 A: teklif durumu Logo\'ya (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let sahte: SahteKopru;
  let veri: SahteDegisiklikVerisi;
  let yoneticiId = 0;
  let mamulNo = 0;
  let firmaId = 0;
  const cerez = new Map<string, string>();
  const kopru = () => kopruIstemcisiKur({ adres: sahte.adres, anahtar: sahte.anahtar }, { yardimciSurumDurumu: () => 'ayni' });
  const ayar = async (a: string, deger: boolean): Promise<void> => {
    await ortam.vt.tx((db) => modulAyariDegistir(db, yoneticiId, a as Parameters<typeof modulAyariDegistir>[2], deger, !deger, { modul: 'logo', yetki: 'ayarlar.yaz', yol: '/test' }));
  };
  const durumIstekleri = (ref?: number) => veri.govdeler.filter((g) => /\/api\/SalesOffer\/\d+\/status$/.test(g.yol) && (ref === undefined || g.yol.includes(`/${String(ref)}/`)));
  const tur = (dk: number) => teklifDurumuTuru(ortam.vt, kopru(), sonra(dk));
  const sira = (teklifId: number, surum = 1) => ortam.sahip.tek<{ id: number; gonderilen: number | null; gonderiliyor: number | null; hata: string | null }>(
    `SELECT id, logo_durumu_gonderilen AS gonderilen, logo_durumu_gonderiliyor AS gonderiliyor, logo_durumu_hata AS hata
       FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1 AND surum_no = $2`, [teklifId, surum]);
  const yaz = async <T>(yol: string, govde: unknown): Promise<T> => {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez.get('td-yonetici') ?? '', 'istek-kimligi': randomUUID() }, payload: govde as object });
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json() as T;
  };
  // Teklif, ilk sürümü ve Logo'ya gitmiş sırası (kayıt no logoRef). Sürüm ve güncelleme zamanı elle (eşik karşılaştırması için).
  const teklif = async (logoRef: number, guncelleme: Date): Promise<number> => {
    const t = await yaz<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId, baslik: 'ORN durum', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'ORN parça', miktar: '3' }],
    });
    await yaz(`/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
    await gitti(t.id, 1, logoRef);
    await ortam.sahip.sorgu('UPDATE siparisler_teklif SET guncelleme = $2 WHERE id = $1', [t.id, guncelleme]);
    return t.id;
  };
  const gitti = async (teklifId: number, surum: number, logoRef: number): Promise<void> => {
    await ortam.sahip.sorgu(
      `INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, durum, logo_kayit_no, gonderildi) VALUES ('teklif', $1, $2, 'gonderildi', $3, now())
       ON CONFLICT (tur, teklif_id, surum_no) DO UPDATE SET durum = 'gonderildi', logo_kayit_no = EXCLUDED.logo_kayit_no, gonderildi = EXCLUDED.gonderildi, hata = NULL`,
      [teklifId, surum, String(logoRef)]);
    veri.teklifler.set(logoRef, { durum: 1, iptal: false, satirlar: [] });
  };
  const durumYap = (id: number, durum: string, kabulSurumu: number | null, guncelleme: Date) =>
    ortam.sahip.sorgu('UPDATE siparisler_teklif SET durum = $2, kabul_surumu = $3, guncelleme = $4, not_metni = COALESCE(not_metni, \'ORN not\') WHERE id = $1',
      [id, durum, kabulSurumu, guncelleme]);
  const liste = async (kim: string) => {
    const c = await app.inject({ method: 'GET', url: '/api/logo/yonetim/teklif-durumlari', headers: { cookie: cerez.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json<LogoTeklifDurumlariCevabi>() };
  };

  let kabulEski = 0;
  let redEski = 0;
  let redYeni = 0;

  before(async () => {
    ortam = await testVeritabaniKur('logoteklifdurumu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'td-yonetici', parola: PAROLA }));
    const giris = async (k: string) => {
      const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
      assert.equal(c.statusCode, 200, c.body);
      cerez.set(k, String(c.headers['set-cookie']).split(';')[0] ?? '');
    };
    await giris('td-yonetici');
    // Yalnız satış okuyan kişi Logo yönetimini görmez.
    const rol = await ortam.vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('gecici_td_satis', 'gecici_td_satis') RETURNING id");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    await ortam.vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'siparisler.oku')", [rol!.id]);
    await ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: 'ORN satis', kullaniciAdi: 'td-satis', parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol!.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu!.id);
    });
    await giris('td-satis');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TD-', 0) ON CONFLICT DO NOTHING");
    mamulNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('td-1', 'mamul', 'TD-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'td-1', com: { ad: 'ORN mamul', birim: 'adet' } }), yoneticiId]))!.no;
    firmaId = (await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: 'ORN durum firma', tur: 'musteri', logoCariKodu: 'ORN-C-TD' })).firma.id;
    sahte = await sahteKopruAc();
    veri = sahteSatisDegisiklikKur(sahte);
    for (const a of ['logo.baglanti', 'logo.satis-gonderimi', 'logo.satis-degisiklik-gonderimi', 'logo.teklif-kapatma-gonderimi']) await ayar(a, true);
    // Anahtar açılmadan önce: biri kabul edilmiş, biri reddedilmiş (geçmiş), biri de açılıştan sonra reddedilecek.
    kabulEski = await teklif(901, sonra(-120));
    await durumYap(kabulEski, 'kabul', 1, sonra(-120));
    redEski = await teklif(902, sonra(-120));
    await durumYap(redEski, 'red', null, sonra(-120));
    redYeni = await teklif(903, sonra(-120));
  });
  after(async () => { await sahte?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('TD-1 anahtar kapalıyken istek çıkmaz, eşik yazılmaz; liste ilk turda gidecekleri gösterir; listeyi Logo yönetimini gören görür', async () => {
    assert.deepEqual(await tur(0), { durum: 'bekliyor', neden: TEKLIF_DURUMU_KAPALI });
    assert.equal(durumIstekleri().length, 0);
    assert.equal(await ortam.sahip.tek('SELECT 1 FROM logo_teklif_durumu_esigi'), null);
    const l = await liste('td-yonetici');
    assert.equal(l.durum, 200, JSON.stringify(l.govde));
    assert.equal(l.govde.acik, false);
    // Eşik henüz yok: şimdiki an sayılır, açılmadan önceki red gitmez.
    assert.deepEqual(l.govde.satirlar.map((x) => [x.logoKayitNo, x.istenen]), [[901, 4]]);
    assert.equal((await liste('td-satis')).durum, 403);
    const c = await app.inject({ method: 'GET', url: '/api/logo/yonetim/teklif-durumlari' });
    assert.equal(c.statusCode, 401);
  });

  test('TD-2 açılınca eşik açılış anıyla yazılır; geçmiş kabul 4 olarak bir kez gider, geçmiş red yazılmaz; liste gidenle aynı', async () => {
    const onceki = (await liste('td-yonetici')).govde.satirlar.map((x) => x.logoKayitNo);
    await ayar(TEKLIF_DURUMU_AYARI, true);
    await ortam.sahip.sorgu('UPDATE ayar SET guncelleme = $1 WHERE anahtar = $2', [sonra(-60), TEKLIF_DURUMU_AYARI]);
    assert.equal(await tur(1), undefined);
    const esik = await ortam.sahip.tek<{ esik: Date }>('SELECT esik FROM logo_teklif_durumu_esigi');
    assert.equal(esik?.esik.toISOString(), sonra(-60).toISOString());
    assert.deepEqual(durumIstekleri().map((g) => [g.yol, g.govde]), [['/api/SalesOffer/901/status', { status: 4 }]]);
    assert.deepEqual(onceki, [901], 'liste ilk turda gidenlerle aynı (Risk 3)');
    assert.deepEqual([veri.teklifler.get(901)?.durum, veri.teklifler.get(902)?.durum], [4, 1]);
    const s = await sira(kabulEski);
    assert.deepEqual([s?.gonderilen, s?.gonderiliyor, s?.hata], [4, null, null]);
    await tur(2);
    assert.equal(durumIstekleri().length, 1, 'ikinci turda istek yok');
  });

  test('TD-3 açılıştan sonra red 2 olur; kapatma anahtarı kapalıysa istek çıkmaz, neden kalır, açılınca gider', async () => {
    await durumYap(redYeni, 'red', null, sonra(3));
    await ayar('logo.teklif-kapatma-gonderimi', false);
    await tur(3);
    assert.equal(durumIstekleri(903).length, 0);
    assert.match((await sira(redYeni))?.hata ?? '', /kapatma gönderimi .*kapalı/);
    await ayar('logo.teklif-kapatma-gonderimi', true);
    await tur(4);
    assert.deepEqual(durumIstekleri(903).map((g) => g.govde), [{ status: 2 }]);
    assert.deepEqual([(await sira(redYeni))?.gonderilen, (await sira(redYeni))?.hata], [2, null]);
  });

  test('TD-4 yeni sürüm: eski sürüm 2; kabul geri alınınca (siparişsiz) kabul edilen sürüm 1; kabul sonra red: 2', async () => {
    const id = await teklif(904, sonra(5));
    await ortam.sahip.sorgu(`INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, olusturan_id, olusturma) SELECT teklif_id, 2, olusturan_id, $2 FROM siparisler_teklif_surumu
      WHERE teklif_id = $1 AND surum_no = 1`, [id, sonra(5)]);
    await gitti(id, 2, 905);
    await durumYap(id, 'kabul', 2, sonra(5));
    await tur(5);
    assert.deepEqual([durumIstekleri(904).map((g) => g.govde), durumIstekleri(905).map((g) => g.govde)], [[{ status: 2 }], [{ status: 4 }]]);
    await durumYap(id, 'verildi', null, sonra(6));
    await tur(6);
    assert.deepEqual(durumIstekleri(905).map((g) => g.govde), [{ status: 4 }, { status: 1 }]);
    await durumYap(id, 'red', null, sonra(7));
    await tur(7);
    assert.deepEqual(durumIstekleri(905).at(-1)?.govde, { status: 2 });
    assert.equal(durumIstekleri(904).length, 1, 'eski sürüm zaten 2');
  });

  test('TD-5 siparişe dönmüş teklifin durumu geri çekilmez', async () => {
    const id = await teklif(906, sonra(8));
    await durumYap(id, 'kabul', 1, sonra(8));
    await tur(8);
    const sip = (await yaz<{ id: number }>('/siparisler/ekle', {
      firmaId, musteriSiparisNo: null, siparisTarihi: '2026-12-20', termin: '2026-12-30', kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: mamulNo, miktar: '3', birimFiyat: '50', termin: null, aciklama: null }],
    })).id;
    await ortam.sahip.sorgu("UPDATE siparisler_teklif SET durum = 'siparis', siparis_id = $2 WHERE id = $1", [id, sip]);
    const once = durumIstekleri(906).length;
    await tur(9);
    assert.equal(durumIstekleri(906).length, once);
  });

  test('TD-6 sonucu bilinmeyen gönderim kendiliğinden yinelenmez; Logo\'da teklif yoksa (404) neden yazılır ve yeniden denenir', async () => {
    const belirsiz = await teklif(907, sonra(10));
    sahte.ekUclar.unshift((i, yanit) => { if (i.yol !== '/api/SalesOffer/907/status') return false; yanit(500, { success: false, logicalRef: 0, error: 'ORN kesinti', validate: null }); return true; });
    await durumYap(belirsiz, 'kabul', 1, sonra(10));
    const yok = await teklif(908, sonra(10));
    veri.teklifler.delete(908);
    await durumYap(yok, 'kabul', 1, sonra(10));
    await tur(10);
    const b = await sira(belirsiz);
    assert.deepEqual([b?.gonderilen, b?.gonderiliyor], [null, 4]);
    assert.match(b?.hata ?? '', /./);
    const y = await sira(yok);
    assert.deepEqual([y?.gonderilen, y?.gonderiliyor], [null, null]);
    assert.match(y?.hata ?? '', /not found/i);
    const istek907 = sahte.istekler.filter((i) => i.yol === '/api/SalesOffer/907/status').length;
    await tur(11);
    assert.equal(sahte.istekler.filter((i) => i.yol === '/api/SalesOffer/907/status').length, istek907, 'belirsiz yinelenmez');
    assert.equal(durumIstekleri(908).length, 2, '404 sonraki turda yeniden denenir');
  });

  test('TD-7 Logo\'da durum CORE\'un son gönderdiğinden farklıysa (ayna) yazılmaz, çakışma nedeni kalır; Logo zaten istenendeyse istek atılmaz', async () => {
    const cakisan = await teklif(909, sonra(12));
    const ayni = await teklif(910, sonra(12));
    for (const [ref, d] of [[909, 4], [910, 2]] as const) {
      await ortam.sahip.sorgu(
        `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, ilk_gorulme, son_deneme, alinma, logo_durumu)
         VALUES ('satis-teklifi', 1, 1, $1, $2, '2026-12-20', 'bagli', 1, 'ORN-TK', now(), now(), NULL, $3)`, [ref, `ORN-TK-${String(ref)}`, d]);
    }
    await durumYap(cakisan, 'red', null, sonra(12));
    await durumYap(ayni, 'red', null, sonra(12));
    await tur(12);
    assert.equal(durumIstekleri(909).length, 0);
    assert.equal((await sira(cakisan))?.hata, teklifDurumuCakismasi(4, 1));
    assert.equal(durumIstekleri(910).length, 0);
    assert.deepEqual([(await sira(ayni))?.gonderilen, (await sira(ayni))?.hata], [2, null]);
  });

  test('TD-8 eşzamanlı iki tur aynı satırı iki kez göndermez', async () => {
    const id = await teklif(911, sonra(13));
    await durumYap(id, 'kabul', 1, sonra(13));
    await Promise.all([tur(13), tur(13)]);
    assert.equal(durumIstekleri(911).length, 1);
    assert.equal((await sira(id))?.gonderilen, 4);
  });

  test('TD-9 ayırma açıkken (işlem bitmeden) ikinci ayırma o satırı almaz ve beklemez (Risk 4)', async () => {
    const id = await teklif(912, sonra(14));
    await durumYap(id, 'kabul', 1, sonra(14));
    const esik = sonra(-60);
    const [a, b] = await ortam.vt.tx(async (dbA) => {
      const ilk = await logoyaGidecekTeklifDurumlari(dbA, esik, { simdi: sonra(14), sinir: 20 });
      const ikinci = await ortam.vt.tx((dbB) => logoyaGidecekTeklifDurumlari(dbB, esik, { simdi: sonra(14), sinir: 20 }));
      return [ilk, ikinci];
    });
    assert.ok(a.some((x) => x.logoKayitNo === 912));
    assert.deepEqual(b.map((x) => x.logoKayitNo), [], 'ilk ayırmanın kilitlediği satırlar (yeniden denenen 908, 909 dahil) atlanır');
  });
  test('TD-10 turda sınırdan çok satır varsa yalnız gönderilenler işaretlenir; kalanlar sonraki turda gider (Risk A-1)', async () => {
    const idler: number[] = [];
    for (let i = 0; i < 21; i += 1) {
      const id = await teklif(1000 + i, sonra(20));
      await durumYap(id, 'kabul', 1, sonra(20));
      idler.push(id);
    }
    await tur(20);
    await tur(21);
    for (const id of idler) assert.equal((await sira(id))?.gonderilen, 4, `teklif ${String(id)}`);
  });

  test('TD-11 istekten önce okunmuş ayna Logo durumu sayılmaz: 4 gönderildi, ayna 1 kaldı, kabul geri alınınca 1 gider (Risk A-2)', async () => {
    const id = await teklif(913, sonra(22));
    await ortam.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, ilk_gorulme, son_deneme, alinma, logo_durumu, logo_durum_okuma)
       VALUES ('satis-teklifi', 1, 1, 913, 'ORN-TK-913', '2026-12-20', 'bagli', 1, 'ORN-TK', now(), now(), NULL, 1, $1)`, [sonra(22)]);
    await durumYap(id, 'kabul', 1, sonra(23));
    await tur(23);
    assert.deepEqual(durumIstekleri(913).map((g) => g.govde), [{ status: 4 }]);
    await durumYap(id, 'verildi', null, sonra(24));
    await tur(24);
    assert.deepEqual(durumIstekleri(913).map((g) => g.govde), [{ status: 4 }, { status: 1 }]);
    assert.deepEqual([(await sira(id))?.gonderilen, (await sira(id))?.hata], [1, null]);
    await ortam.sahip.sorgu("UPDATE logo_ayna SET logo_durumu = 1, logo_durum_okuma = $1 WHERE tur = 'satis-teklifi' AND logo_kayit_no = 913", [sonra(25)]);
    await durumYap(id, 'kabul', 1, sonra(26));
    await tur(26);
    assert.deepEqual(durumIstekleri(913).at(-1)?.govde, { status: 4 }, 'istekten sonra okunan ayna geçerli, beklenenle aynı');
  });
  test('TD-12 çakışma turu istek zamanı yazmaz: Logo\'da elle 4, CORE 2 istiyor; ikinci turda da istek atılmaz (Risk A-2)', async () => {
    const id = await teklif(914, sonra(27));
    await ortam.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, ilk_gorulme, son_deneme, alinma, logo_durumu, logo_durum_okuma)
       VALUES ('satis-teklifi', 1, 1, 914, 'ORN-TK-914', '2026-12-20', 'bagli', 1, 'ORN-TK', now(), now(), NULL, 4, $1)`, [sonra(27)]);
    await durumYap(id, 'red', null, sonra(28));
    await tur(28);
    await tur(29);
    assert.equal(durumIstekleri(914).length, 0);
    assert.equal((await sira(id))?.hata, teklifDurumuCakismasi(4, 1));
  });
});
