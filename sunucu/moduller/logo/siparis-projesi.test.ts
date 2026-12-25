import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { modulAyariDegistir } from '../ayarlar/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import {
  logoyaGidecekSatisSiparisleri, logoyaGidecekSatisTeklifleri, satisSiparisiLogoSonucu, satisTeklifiLogoSonucu, satisTeklifiLogoyaGonderilmeyecek,
  logoSirasiniGeriAl, logoyaGidecekProjeler, siparisLogoProjeKodu, siparisProjeBeklemesi, teklifLogoProjeKodu, teklifProjeBeklemesi,
} from '../siparisler/disari.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import type { KopruIstemcisi } from './kopru.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { PROJE_CEVAPSIZ_MS, SATIS_PROJE_BEKLEME_MS, belgeProjeNotu } from './kurallar.ts';
import { belgeRozetleri, satisTuru, yeniSurecBellegi } from './servis.ts';
import type { SatisKaynagi, SatisTurOrtami, TxAcan } from './servis.ts';
import { SIPARIS_PROJESI_RET_BEKLEMESI_MS, TEKLIF_PROJESI_KAPALI, TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS, teklifProjesiTuru } from './teklif-projesi.ts';

// 5126: proje Logo'da yokken satış siparişi durmaz; projesiz gider, proje açılınca kodu aynı siparişe yazılır. Ağ yalnız 127.0.0.1'deki sahte
// köprü; saat sabittir (turlar SIMDI'den ileri verilir). Veri uydurmadır (ORN).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-01-20T09:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

describe('5126: satış siparişinin projesi Logo\'ya (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let sahte: SahteKopru;
  let yoneticiId = 0;
  let mamulNo = 0;
  let firmaId = 0;
  let cerez = '';
  let refSayac = 7000;
  const kaynak: SatisKaynagi = {
    teklifGidecekler: logoyaGidecekSatisTeklifleri, teklifSonucu: satisTeklifiLogoSonucu, teklifGonderilmeyecek: satisTeklifiLogoyaGonderilmeyecek,
    siparisGidecekler: logoyaGidecekSatisSiparisleri, siparisSonucu: satisSiparisiLogoSonucu, teklifProjeBeklemesi, teklifProjeKodu: teklifLogoProjeKodu,
    siparisProjeBeklemesi, siparisProjeKodu: siparisLogoProjeKodu,
  };
  const kopru = (): KopruIstemcisi => kopruIstemcisiKur({ adres: sahte.adres, anahtar: sahte.anahtar }, { yardimciSurumDurumu: () => 'ayni' });
  const ayar = async (a: string, deger: boolean): Promise<void> => {
    await ortam.vt.tx((db) => modulAyariDegistir(db, yoneticiId, a as Parameters<typeof modulAyariDegistir>[2], deger, !deger, { modul: 'logo', yetki: 'ayarlar.yaz', yol: '/test' }));
  };
  const yaz = async <T>(yol: string, govde: unknown): Promise<T> => {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, payload: govde as object });
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json() as T;
  };
  // Onaylı sipariş: teklif verilir, kabul edilir, siparişe dönüşür; projesi teklifinkidir (4612).
  const siparis = async (): Promise<{ siparisId: number; no: string; sira: number; projeId: number; projeKodu: string }> => {
    let t = await yaz<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId, baslik: 'ORN proje siparişi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'ORN parça', miktar: '3' }],
    });
    t = await yaz(`/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
    t = await yaz(`/siparisler/teklifler/${String(t.id)}/kabul`, { surum: t.surum, surumNo: 1 });
    const d = await yaz<{ siparisId: number }>(`/siparisler/teklifler/${String(t.id)}/siparise-donustur`, {
      surum: t.surum, siparisTarihi: '2026-01-19', termin: '2026-02-20', kdvOrani: '20', musteriSiparisNo: `ORN-M-${String(t.id)}`,
    });
    const surum = (await ortam.sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [d.siparisId]))!.surum;
    await yaz(`/siparisler/${String(d.siparisId)}/onayla`, { surum });
    return (await ortam.sahip.tek<{ siparisId: number; no: string; sira: number; projeId: number; projeKodu: string }>(
      `SELECT s.id AS "siparisId", s.no, g.id AS sira, s.proje_id AS "projeId", p.kod AS "projeKodu" FROM siparisler_siparis s
         JOIN siparisler_logo_gonderim g ON g.tur = 'siparis' AND g.siparis_id = s.id JOIN projeler_proje p ON p.id = s.proje_id WHERE s.id = $1`, [d.siparisId]))!;
  };
  const projeLogoda = (projeId: number) => ortam.vt.sorgu(
    `INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ('proje', $1, now(), 'gonderildi', $2)
     ON CONFLICT DO NOTHING`, [projeId, String((refSayac += 1))]);
  // Teklif ve sipariş ikişer turda (niyet, gönderim) gider; proje beklenirken istek çıkmaz.
  const gonder = async (dk: number, kurulum: Date | null = null): Promise<void> => {
    const o: SatisTurOrtami = { kopru: kopru(), bellek: yeniSurecBellegi(), saat: () => sonra(dk), kaynak, projeKurulumu: { son: kurulum } };
    for (let i = 0; i < 4; i += 1) await satisTuru(ortam.vt, o);
  };
  const acmalar = (no: string) => sahte.istekler
    .filter((i) => i.yontem === 'POST' && (i.yol.endsWith('/toOrder') || i.yol === '/api/SalesOrder/AddRich') && (i.govde as { number?: string }).number === no)
    .map((i) => (i.govde as { projectCode?: string }).projectCode ?? null);
  const projeIstekleri = (ref: number) => sahte.istekler.filter((i) => i.yol === `/api/SalesOrder/${String(ref)}/project`).map((i) => i.govde);
  const projeTuru = (dk: number, k: KopruIstemcisi = kopru()) => teklifProjesiTuru(ortam.vt, k, () => sonra(dk));
  const sira = async (id: number) => (await ortam.sahip.tek<{ siraHatasi: string | null; ref: number | null; kod: string | null; hata: string | null; sonraki: Date | null; bekleme: Date | null; gonderiliyor: string | null }>(
    `SELECT hata AS "siraHatasi", logo_kayit_no::int AS ref, logo_proje_kodu AS kod, logo_proje_hata AS hata, logo_proje_sonraki AS sonraki, logo_proje_bekleme AS bekleme,
            logo_proje_gonderiliyor AS gonderiliyor FROM siparisler_logo_gonderim WHERE id = $1`, [id]))!;
  const KURULUM_YOK = sonra(-1);
  // Projesiz gitmiş, projesi şimdi Logo'da açılmış sipariş.
  const projesizGitmis = async (dk: number) => {
    const s = await siparis();
    await gonder(dk, KURULUM_YOK);
    const ref = (await sira(s.sira)).ref!;
    await projeLogoda(s.projeId);
    return { ...s, ref };
  };

  before(async () => {
    ortam = await testVeritabaniKur('logosiparisprojesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'sp-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'sp-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SP-', 0) ON CONFLICT DO NOTHING");
    mamulNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sp-1', 'mamul', 'SP-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'sp-1', com: { ad: 'ORN mamul', birim: 'adet' } }), yoneticiId]))!.no;
    firmaId = (await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: 'ORN proje firma', tur: 'musteri', logoCariKodu: 'ORN-C-SP' })).firma.id;
    sahte = await sahteKopruAc();
    sahte.satisMusterileri.add('ORN-C-SP');
    for (const a of ['logo.baglanti', 'logo.satis-gonderimi', 'logo.satis-teklifi-gonderimi', 'logo.proje-gonderimi']) await ayar(a, true);
    // Satır kartı Logo'da bilinir (3313).
    await ortam.vt.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, aktif, son_okuma) VALUES (889001, 'SP-00001', true, now())");
  });
  after(async () => { await sahte?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('SP-1 yardımcıda proje kartı kurulu değil: sipariş beklemeden projesiz gider; proje açılınca aynı siparişe kod bir kez yazılır, ikinci sipariş açılmaz', async () => {
    const s = await siparis();
    await gonder(0, KURULUM_YOK);
    const g = await sira(s.sira);
    assert.deepEqual(acmalar(s.no), [null]);
    assert.deepEqual([g.kod, g.bekleme === null], [null, false], 'projesiz gittiği yazılı');
    await projeTuru(1);
    assert.deepEqual(projeIstekleri(g.ref!), [], 'proje Logo\'da değilken yazılmaz');
    await projeLogoda(s.projeId);
    await projeTuru(2);
    await projeTuru(3);
    assert.deepEqual(projeIstekleri(g.ref!), [{ number: s.no, projectCode: s.projeKodu, expectedProjectCode: null }]);
    assert.equal(sahte.siparisProjeleri.get(g.ref!), s.projeKodu);
    assert.equal((await sira(s.sira)).kod, s.projeKodu);
    assert.equal(acmalar(s.no).length, 1);
  });

  test('SP-2 proje yalnız sıradaysa sipariş en çok 10 dakika bekler; ilk bekleme kalıcıdır, süre dolunca projesiz gider', async () => {
    const s = await siparis();
    await gonder(10, KURULUM_YOK);
    const q = await siparis();
    await ortam.sahip.sorgu("UPDATE siparisler_logo_gonderim SET logo_proje_bekleme = $2 WHERE tur = 'teklif' AND teklif_id = (SELECT teklif_id FROM siparisler_logo_gonderim WHERE id = $1)",
      [q.sira, sonra(-60)]);
    await gonder(20);
    assert.deepEqual(acmalar(q.no), [], 'bekler');
    assert.match((await sira(q.sira)).siraHatasi ?? '', /en geç 10 dakika içinde projesiz gider/);
    assert.equal((await sira(q.sira)).bekleme?.toISOString(), sonra(20).toISOString());
    await gonder(29);
    assert.deepEqual(acmalar(q.no), []);
    await gonder(20 + SATIS_PROJE_BEKLEME_MS / 60_000);
    assert.deepEqual(acmalar(q.no), [null]);
    assert.equal((await sira(q.sira)).bekleme?.toISOString(), sonra(20).toISOString(), 'ilk an değişmez');
    assert.deepEqual(acmalar(s.no), [null]);
  });

  test('SP-3 Logo projeyi reddetti (durdu): sipariş beklemeden projesiz gider', async () => {
    const s = await siparis();
    await ortam.vt.sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, son_hata) VALUES ('proje', $1, now(), 'reddedildi', 'ORN ret')`, [s.projeId]);
    await gonder(40);
    assert.deepEqual(acmalar(s.no), [null]);
  });

  test('SP-4 proje Logo\'da: sipariş kodla gider, sonradan istek yok; CORE\'da proje değişince yeni kod beklenen eskiyle yazılır', async () => {
    const s = await siparis();
    await projeLogoda(s.projeId);
    await gonder(50);
    const g = await sira(s.sira);
    assert.deepEqual(acmalar(s.no), [s.projeKodu]);
    assert.equal(g.kod, s.projeKodu);
    await projeTuru(51);
    assert.deepEqual(projeIstekleri(g.ref!), []);
    const yeni = (await ortam.sahip.tek<{ id: number; kod: string }>(
      `INSERT INTO projeler_proje (kod, ad, firma_id, durum, olusturan_id) SELECT kod || '.B', ad || ' B', firma_id, durum, olusturan_id FROM projeler_proje WHERE id = $1 RETURNING id, kod`,
      [s.projeId]))!;
    await projeLogoda(yeni.id);
    await ortam.sahip.sorgu('UPDATE siparisler_siparis SET proje_id = $2 WHERE id = $1', [s.siparisId, yeni.id]);
    await projeTuru(52);
    assert.deepEqual(projeIstekleri(g.ref!), [{ number: s.no, projectCode: yeni.kod, expectedProjectCode: s.projeKodu }]);
    assert.equal((await sira(s.sira)).kod, yeni.kod);
  });

  test('SP-5 yardımcı projeyi Logo\'da bulamazsa sipariş aynı turda projesiz gider, durmaz; kod sonradan yazılır', async () => {
    const s = await siparis();
    await projeLogoda(s.projeId);
    sahte.logodaOlmayanProjeler.add(s.projeKodu);
    try {
      await gonder(60);
    } finally {
      sahte.logodaOlmayanProjeler.clear();
    }
    const g = await sira(s.sira);
    assert.deepEqual(acmalar(s.no), [s.projeKodu, null]);
    assert.equal(g.kod, null);
    await projeTuru(61);
    assert.equal((await sira(s.sira)).kod, s.projeKodu);
  });

  test('SP-6 eski yardımcı (uç yok): sipariş yine gider; kod yazımı 10 dakikada bir denenir, yardımcı yenilenince yazılır', async () => {
    const s = await projesizGitmis(70);
    sahte.siparisProjeUcu = false;
    try {
      await projeTuru(71);
      await projeTuru(75);
    } finally {
      sahte.siparisProjeUcu = true;
    }
    assert.equal(projeIstekleri(s.ref).length, 1, 'beklemede sorulmaz');
    const g = await sira(s.sira);
    assert.deepEqual([g.kod, g.gonderiliyor, g.sonraki?.toISOString()], [null, null, new Date(sonra(71).getTime() + TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS).toISOString()]);
    await projeTuru(82);
    assert.equal((await sira(s.sira)).kod, s.projeKodu);
  });

  test('SP-7 sevk edilmiş ya da projesi Logo\'da elle değişmiş siparişe yazılmaz; neden kalır, günde bir denenir', async () => {
    const sevkli = await projesizGitmis(90);
    const elle = await projesizGitmis(90);
    sahte.sevkliSiparisler.add(sevkli.ref);
    sahte.siparisProjeleri.set(elle.ref, 'ORN-ELLE');
    await projeTuru(91);
    await projeTuru(200);
    assert.deepEqual([projeIstekleri(sevkli.ref).length, projeIstekleri(elle.ref).length], [1, 1]);
    assert.deepEqual([sahte.siparisProjeleri.get(sevkli.ref), sahte.siparisProjeleri.get(elle.ref)], [null, 'ORN-ELLE']);
    const g = await sira(sevkli.sira);
    assert.match(g.hata ?? '', /sevk edilmiş/);
    assert.equal(g.sonraki?.toISOString(), new Date(sonra(91).getTime() + SIPARIS_PROJESI_RET_BEKLEMESI_MS).toISOString());
    assert.match((await sira(elle.sira)).hata ?? '', /elle değişmiş/);
    await projeTuru(91 + SIPARIS_PROJESI_RET_BEKLEMESI_MS / 60_000);
    assert.equal(projeIstekleri(sevkli.ref).length, 2);
  });

  test('SP-8 cevabı kaybolan yazma 30 dakika dolmadan yinelenmez', async () => {
    const s = await projesizGitmis(210);
    await projeTuru(211, { ...kopru(), satisSiparisiProjesiYaz: () => Promise.resolve({ tur: 'belirsiz', ileti: 'ORN cevap kayboldu' }) });
    assert.equal((await sira(s.sira)).gonderiliyor, s.projeKodu);
    await projeTuru(240);
    assert.deepEqual(projeIstekleri(s.ref), []);
    await projeTuru(242);
    assert.equal((await sira(s.sira)).kod, s.projeKodu, 'süre dolunca yazılır (5147)');
  });

  test('SP-9 bu kuraldan önce gitmiş, Logo\'dan alınmış ve iptal edilmiş siparişe istek çıkmaz', async () => {
    const eski = await projesizGitmis(310);
    const alinan = await projesizGitmis(310);
    const iptal = await projesizGitmis(310);
    await ortam.sahip.sorgu('UPDATE siparisler_logo_gonderim SET logo_proje_bekleme = NULL WHERE id = $1', [eski.sira]);
    await ortam.sahip.sorgu('UPDATE siparisler_logo_gonderim SET logodan_alindi = true, teklif_id = NULL, surum_no = NULL WHERE id = $1', [alinan.sira]);
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'iptal', iptal_nedeni = 'ORN neden' WHERE id = $1", [iptal.siparisId]);
    await projeTuru(311);
    for (const s of [eski, alinan, iptal]) assert.deepEqual(projeIstekleri(s.ref), []);
  });

  test('SP-10 proje kartı gönderimi kapalıyken sipariş projesiz gider ve kod sonradan yazılmaz', async () => {
    await ayar('logo.proje-gonderimi', false);
    try {
      const s = await projesizGitmis(320);
      assert.deepEqual(acmalar(s.no), [null]);
      assert.deepEqual(await projeTuru(321), { durum: 'bekliyor', neden: TEKLIF_PROJESI_KAPALI });
      assert.deepEqual(projeIstekleri(s.ref), []);
    } finally {
      await ayar('logo.proje-gonderimi', true);
    }
  });

  test('SP-11 Logo\'daki kayıt numarası başka siparişinse (dönem değişmiş) o siparişe yazılmaz', async () => {
    const s = await projesizGitmis(330);
    const kayit = sahte.satisSiparisleri.get(s.no)!;
    sahte.satisSiparisleri.delete(s.no);
    sahte.satisSiparisleri.set('ORN-BASKA', kayit);
    await projeTuru(331);
    assert.equal(sahte.siparisProjeleri.get(s.ref), null);
    assert.equal((await sira(s.sira)).kod, null);
  });

  test('SP-12 teklifi gönderilmeyen (teklifsiz) sipariş de projesiz gider, kod sonradan yazılır', async () => {
    const s = await siparis();
    await ortam.sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'gonderilmeyecek' WHERE tur = 'teklif' AND teklif_id = (SELECT teklif_id FROM siparisler_logo_gonderim WHERE id = $1)", [s.sira]);
    await ayar('logo.teklifsiz-satis-siparisi-gonderimi', true);
    try {
      await gonder(340, KURULUM_YOK);
    } finally {
      await ayar('logo.teklifsiz-satis-siparisi-gonderimi', false);
    }
    assert.deepEqual(acmalar(s.no), [null]);
    await projeLogoda(s.projeId);
    await projeTuru(341);
    assert.equal((await sira(s.sira)).kod, s.projeKodu);
  });

  test('SP-13 cevabı kaybolan ilk gönderim elle bağlanınca da kod yazılır: sipariş "eskiden gitmiş" sayılmaz', async () => {
    const s = await siparis();
    const k: KopruIstemcisi = { ...kopru(), satisSiparisiAc: () => Promise.resolve({ tur: 'belirsiz', ileti: 'ORN cevap kayboldu' }) };
    const o: SatisTurOrtami = { kopru: k, bellek: yeniSurecBellegi(), saat: () => sonra(360), kaynak, projeKurulumu: { son: KURULUM_YOK } };
    for (let i = 0; i < 4; i += 1) await satisTuru(ortam.vt, o);
    assert.equal((await sira(s.sira)).ref, null, 'cevap gelmedi');
    const ref = (refSayac += 1) + 50_000;
    // Kişi Logo'da açılmış siparişi arayıp bağlar (elle-bag.ts belgeBagla aynı sonucu yazar).
    await ortam.vt.tx((db) => satisSiparisiLogoSonucu(db, s.sira, { kayitNo: String(ref), satirlar: [] }));
    await projeLogoda(s.projeId);
    const yazilan: unknown[] = [];
    await projeTuru(361, { ...kopru(), satisSiparisiProjesiYaz: (r, g) => { yazilan.push([r, g]); return Promise.resolve({ tur: 'basarili', logicalRef: r, projeKodu: g.projectCode }); } });
    assert.deepEqual(yazilan, [[ref, { number: s.no, projectCode: s.projeKodu, expectedProjectCode: null }]]);
    assert.equal((await sira(s.sira)).kod, s.projeKodu);
  });

  test('SP-14 işi bitmiş sipariş çoğalınca turun sorgusu artmaz ve satırı kilitlenmez; kapanan siparişe yazılmaz', async () => {
    const say = async (dk: number): Promise<number> => {
      let n = 0;
      const vt: TxAcan = { tx: (f) => ortam.vt.tx((db) => f(new Proxy(db, {
        get: (h, ad, alici) => {
          const d: unknown = Reflect.get(h, ad, alici);
          if (typeof d !== 'function') return d;
          return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); };
        },
      }))) };
      await teklifProjesiTuru(vt, kopru(), () => sonra(dk));
      return n;
    };
    const biten = [await projesizGitmis(370)];
    await projeTuru(371);
    const once = await say(372);
    for (let i = 0; i < 5; i += 1) biten.push(await projesizGitmis(373));
    await projeTuru(374);
    for (const b of biten) assert.equal((await sira(b.sira)).kod, b.projeKodu);
    assert.equal(await say(375), once);

    const kapanan = await projesizGitmis(376);
    const yazilacak = await projesizGitmis(376);
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'kapandi' WHERE id = $1", [kapanan.siparisId]);
    const alinan = await ortam.vt.tx(async (db) => {
      const x = await logoyaGidecekProjeler(db, 'siparis', sonra(377), (adaylar) => Promise.resolve(adaylar.map((a) => {
        const b = [...biten, kapanan, yazilacak].find((y) => y.projeId === a.projeId);
        return { ...a, kod: b?.projeKodu ?? 'ORN.HEDEF' };
      })), 20);
      // Başka bağlantı biten siparişin satırını beklemeden kilitleyebilir.
      await ortam.sahip.sorgu('SELECT 1 FROM siparisler_logo_gonderim WHERE id = $1 FOR UPDATE NOWAIT', [biten[0]!.sira]);
      return x.map((y) => y.id);
    });
    assert.equal(alinan.includes(yazilacak.sira), true);
    assert.deepEqual([...biten, kapanan].filter((b) => alinan.includes(b.sira)), []);
  });

  test('SP-15 başlığında projesi olmayan sipariş tek bağlı projesiyle bulunur; bağlı proje birden çoksa yazılmaz', async () => {
    const tek = await projesizGitmis(380);
    const cok = await projesizGitmis(380);
    const baslikProjesiniSil = (id: number) => ortam.sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE siparisler_siparis DISABLE TRIGGER USER');
      await db.sorgu('UPDATE siparisler_siparis SET proje_id = NULL WHERE id = $1', [id]);
      await db.sorgu('ALTER TABLE siparisler_siparis ENABLE TRIGGER USER');
    });
    await baslikProjesiniSil(tek.siparisId);
    await baslikProjesiniSil(cok.siparisId);
    await ortam.sahip.sorgu('INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ana) VALUES ($1, $2, false)', [tek.projeId, cok.siparisId]);
    await projeTuru(381);
    assert.deepEqual(projeIstekleri(tek.ref).map((g) => (g as { projectCode: string }).projectCode), [tek.projeKodu]);
    assert.deepEqual(projeIstekleri(cok.ref), []);
  });

  test('SP-16 geçici ret (Logo hatası ya da proje Logo\'da yok) 10 dakika bekler', async () => {
    for (const [i, ileti] of ['Post: ORN kayıt kullanımda', 'Proje ORN Logo\'da yok; önce proje kartı açılmalı.'].entries()) {
      const dk = 383 + i * 3;
      const s = await projesizGitmis(dk);
      await projeTuru(dk + 1, { ...kopru(), satisSiparisiProjesiYaz: () => Promise.resolve({ tur: 'reddedildi', ileti }) });
      const g = await sira(s.sira);
      assert.deepEqual([g.hata, g.sonraki?.toISOString()], [ileti, new Date(sonra(dk + 1).getTime() + TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS).toISOString()]);
    }
  });

  test('SP-18 rozet: projesi bekleyen siparişte not var, kod yazılınca kalkar; yazılamayan ve cevabı kaybolan nedenini söyler; ayar kapalıyken not yok', async () => {
    const not = async (id: number) => (await ortam.vt.tx((db) => belgeRozetleri(db, 'satis-siparisi', [id], sonra(400)))).durumlar.map((d) => [d.durum, d.projeNotu]);
    const s = await siparis();
    await gonder(392, KURULUM_YOK);
    assert.deepEqual(await not(s.siparisId), [['logoda', { metin: `Projesi (${s.projeKodu}) Logo'da henüz yok; açılınca kodu buraya kendiliğinden yazılır.`, sorun: false }]]);
    for (const a of ['logo.proje-gonderimi', 'logo.satis-gonderimi']) {
      await ayar(a, false);
      try { assert.deepEqual(await not(s.siparisId), [['logoda', undefined]]); } finally { await ayar(a, true); }
    }
    await projeLogoda(s.projeId);
    assert.deepEqual(await not(s.siparisId), [['logoda', { metin: `Proje kodu (${s.projeKodu}) Logo'ya birazdan yazılır.`, sorun: false }]]);
    const ref = (await sira(s.sira)).ref!;
    sahte.sevkliSiparisler.add(ref);
    await projeTuru(393);
    const [[, ret]] = await not(s.siparisId) as [[string, { metin: string; sorun: boolean }]];
    assert.match(ret.metin, /yazılamadı: .*sevk edilmiş/);
    assert.equal(ret.sorun, true);
    sahte.sevkliSiparisler.delete(ref);
    await projeTuru(393 + SIPARIS_PROJESI_RET_BEKLEMESI_MS / 60_000);
    assert.equal((await sira(s.sira)).kod, s.projeKodu);
    assert.deepEqual(await not(s.siparisId), [['logoda', undefined]]);
    const k = await projesizGitmis(394);
    await projeTuru(395, { ...kopru(), satisSiparisiProjesiYaz: () => Promise.resolve({ tur: 'belirsiz', ileti: 'ORN cevap kayboldu' }) });
    const [[, kayip]] = await not(k.siparisId) as [[string, { metin: string; sorun: boolean }]];
    assert.match(kayip.metin, /cevap gelmedi/);
    assert.equal(kayip.sorun, true);
  });

  test('SP-19 rozet: Logo\'da kapanmış siparişte bekleme notu yok; yarım kalan gönderim süresi dolunca uyarır, yeniden denemede eski neden görünmez', async () => {
    const not = async (id: number, z: Date) => (await ortam.vt.tx((db) => belgeRozetleri(db, 'satis-siparisi', [id], z))).durumlar[0]?.projeNotu;
    const s = await siparis();
    await gonder(2000, KURULUM_YOK);
    const satir = (kapali: boolean) => JSON.stringify([{ ref: 1, kod: 'SP-00001', miktar: '3', sevkEdilen: '0', kapali, iptal: false, onayDurumu: 4 }]);
    await ortam.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, ilk_gorulme, son_deneme, logo_durumu, logo_satir_durumlari, logo_durum_okuma)
       SELECT 'satis-siparisi', 1, 1, logo_kayit_no::int, $2, '2026-01-19', 'bagli', $1, $2, $3, $3, 4, $4::jsonb, $3 FROM siparisler_logo_gonderim WHERE id = $5`,
      [s.siparisId, s.no, sonra(2000), satir(false), s.sira]);
    assert.match((await not(s.siparisId, sonra(2001)))?.metin ?? '', /henüz yok/);
    await ortam.sahip.sorgu('UPDATE logo_ayna SET logo_satir_durumlari = $2::jsonb WHERE core_id = $1', [s.siparisId, satir(true)]);
    assert.equal(await not(s.siparisId, sonra(2001)), undefined);
    await ortam.sahip.sorgu('DELETE FROM logo_ayna WHERE core_id = $1', [s.siparisId]);
    // Ret almış siparişin ikinci denemesi: sunucu istek sürerken kapanır, sonuç yazılmaz.
    await projeLogoda(s.projeId);
    const ref = (await sira(s.sira)).ref!;
    sahte.sevkliSiparisler.add(ref);
    await projeTuru(2002);
    assert.match((await not(s.siparisId, sonra(2003)))?.metin ?? '', /yazılamadı/);
    const tekrar = new Date(sonra(2002).getTime() + SIPARIS_PROJESI_RET_BEKLEMESI_MS);
    const alinan = await ortam.vt.tx((db) => logoyaGidecekProjeler(db, 'siparis', tekrar, (a) => Promise.resolve(a.map((x) => ({ ...x, kod: s.projeKodu }))), 20));
    assert.ok(alinan.some((x) => x.id === s.sira));
    assert.deepEqual(await not(s.siparisId, tekrar), { metin: `Proje kodu (${s.projeKodu}) Logo'ya yazılıyor.`, sorun: false });
    const eski = await not(s.siparisId, new Date(tekrar.getTime() + PROJE_CEVAPSIZ_MS));
    assert.match(eski?.metin ?? '', /cevap gelmedi/);
    assert.equal(eski?.sorun, true);
  });

  test('SP-20 not kuralı: iptal, silinmiş ve kapanmış belgede bekleme sözü yok; sevki başlamışta elle yazılacağı söylenir', () => {
    const p = { kod: 'ORN-P', projeLogoda: false, bilinen: null, gonderiliyor: null, hata: null, sonIstek: null };
    for (const hal of ['iptal', 'yok', 'kapandi'] as const) {
      assert.equal(belgeProjeNotu({ ...p, hal }, SIMDI), null);
      assert.equal(belgeProjeNotu({ ...p, hal, projeLogoda: true, hata: 'ORN ret' }, SIMDI)?.sorun, true);
    }
    assert.match(belgeProjeNotu({ ...p, hal: 'kismi' }, SIMDI)?.metin ?? '', /Logo'da elle yazın/);
    // 5147: proje eski hâline dönse de gönderimde kalan kod uyarır; ne zaman bakılacağı projenin Logo'da açık olmasına bağlıdır.
    const kalan = { ...p, hal: null, bilinen: 'ORN-P', gonderiliyor: 'ORN-B', hata: 'ORN kayıp' };
    assert.match(belgeProjeNotu({ ...kalan, projeLogoda: true }, SIMDI)?.metin ?? '', /\(ORN-B\).*Yarım saatte bir yeniden/);
    assert.match(belgeProjeNotu(kalan, SIMDI)?.metin ?? '', /Projesi Logo'da açılınca yeniden/);
    for (const hal of [null, 'acik', 'sevk-edilemez'] as const) assert.match(belgeProjeNotu({ ...p, hal }, SIMDI)?.metin ?? '', /kendiliğinden yazılır/);
  });

  // 5147: sonucu bilinmeyen yazma yarım saat sonra yeniden denenir. Saatler önceki testlerin en ilerisinden sonradır.
  describe('5147 yeniden deneme', () => {
    const kayip = (ulasir: boolean): KopruIstemcisi => ({
      ...kopru(), satisSiparisiProjesiYaz: async (ref, g) => {
        if (ulasir) await kopru().satisSiparisiProjesiYaz(ref, g);
        return { tur: 'belirsiz', ileti: 'ORN cevap kayboldu' };
      },
    });
    const istekZamani = async (id: number) => (await ortam.sahip.tek<{ z: Date | null }>('SELECT logo_proje_istek AS z FROM siparisler_logo_gonderim WHERE id = $1', [id]))!.z?.getTime() ?? null;
    // Gönderimde kalmış, son isteği `dk` anında olan sipariş.
    const kalan = async (dk: number, bilinen: string | null = null, neden: string | null = null) => {
      const s = await projesizGitmis(dk);
      await ortam.sahip.sorgu(`UPDATE siparisler_logo_gonderim SET logo_proje_kodu = $2, logo_proje_gonderiliyor = $3, logo_proje_istek = $4, logo_proje_hata = $5 WHERE id = $1`, [s.sira, bilinen, s.projeKodu, sonra(dk), neden]);
      return s;
    };
    const projeyiDegistir = (siparisId: number, projeId: number) => ortam.sahip.sorgu('UPDATE siparisler_siparis SET proje_id = $2 WHERE id = $1', [siparisId, projeId]);
    // Önceki testlerden kalan satırlar sırayı doldurmasın.
    beforeEach(() => ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'kapandi' WHERE durum = 'onayli'"));

    test('YD-1 yazma ulaşmış, cevabı kaybolmuş: 30 dakikadan önce istek yok, sonra bir istekle uyarı kalkar', async () => {
      const s = await projesizGitmis(10_000);
      await projeTuru(10_001, kayip(true));
      const not = async (dk: number) => (await ortam.vt.tx((db) => belgeRozetleri(db, 'satis-siparisi', [s.siparisId], sonra(dk)))).durumlar[0]?.projeNotu;
      assert.match((await not(10_002))?.metin ?? '', /Yarım saatte bir yeniden bakılır/);
      await projeTuru(10_030);
      assert.equal(projeIstekleri(s.ref).length, 1);
      await projeTuru(10_031);
      assert.equal(projeIstekleri(s.ref).length, 2);
      const g = await sira(s.sira);
      assert.deepEqual([g.kod, g.gonderiliyor, g.hata], [s.projeKodu, null, null]);
      assert.equal(await not(10_032), undefined);
    });

    test('YD-4 arada Logo\'da elle değişmiş koda dokunulmaz, neden yazılır', async () => {
      const s = await kalan(10_100);
      sahte.siparisProjeleri.set(s.ref, 'ORN-ELLE');
      await projeTuru(10_131);
      const g = await sira(s.sira);
      assert.equal(sahte.siparisProjeleri.get(s.ref), 'ORN-ELLE');
      assert.deepEqual([g.kod, g.gonderiliyor], [null, null]);
      assert.match(g.hata ?? '', /elle değişmiş/);
    });

    test('YD-5, YD-9 arada proje değişmiş (eskisine dönmüş olsa da): önce gönderimde kalan kod doğrulanır, sonraki tur bugünkü kod yazılır', async () => {
      const yeni = await projesizGitmis(10_190);
      await projeTuru(10_191);
      const a = await kalan(10_200);
      const b = await kalan(10_200, yeni.projeKodu);
      sahte.siparisProjeleri.set(a.ref, a.projeKodu);
      sahte.siparisProjeleri.set(b.ref, b.projeKodu);
      for (const s of [a, b]) await projeyiDegistir(s.siparisId, yeni.projeId);
      // Yeniden deneme anında yardımcı kapalı, sonra kurulmamış: gönderimdeki kod unutulmaz, kalan satır o tur denenmez.
      for (const [dk, cevap] of [[10_231, { tur: 'ulasilamadi', ileti: 'ORN kapalı' }], [10_262, { tur: 'kurulum-bekliyor', ileti: 'ORN kurulmamış' }], [10_293, { tur: 'yetkisiz', ileti: 'ORN anahtar' }]] as const) {
        const cagri: number[] = [];
        await projeTuru(dk, { ...kopru(), satisSiparisiProjesiYaz: (ref) => { cagri.push(ref); return Promise.resolve(cevap); } });
        assert.ok(cagri.length === 1 && [a.ref, b.ref].includes(cagri[0]!), cevap.tur);
        for (const s of [a, b]) assert.equal((await sira(s.sira)).gonderiliyor, s.projeKodu, cevap.tur);
      }
      await projeTuru(10_330);
      assert.deepEqual([(await sira(a.sira)).kod, (await sira(b.sira)).kod], [a.projeKodu, b.projeKodu]);
      await projeTuru(10_331);
      for (const s of [a, b]) assert.deepEqual([(await sira(s.sira)).kod, sahte.siparisProjeleri.get(s.ref)], [yeni.projeKodu, yeni.projeKodu]);
    });

    test('YD-6, YD-10 iptal, bağı kaldırılmış ve bugünkü projesi Logo\'da açılmamış siparişe istek gitmez; istek saati boş kalan alınır', async () => {
      const iptal = await kalan(10_300);
      const kopuk = await kalan(10_300);
      const kapali = await kalan(10_300);
      const bos = await kalan(10_300);
      // Aynı turda projesi açık daha yeni satır da var: kapalı projeli satır onunla birlikte alınmasın.
      const acik = await kalan(10_301);
      const acilmamis = await siparis();
      await gonder(10_300, KURULUM_YOK);
      await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'iptal', iptal_nedeni = 'ORN' WHERE id = $1", [iptal.siparisId]);
      await ortam.vt.tx((db) => logoSirasiniGeriAl(db, 'siparis', kopuk.sira));
      await projeyiDegistir(kapali.siparisId, acilmamis.projeId);
      await ortam.sahip.sorgu('UPDATE siparisler_logo_gonderim SET logo_proje_istek = NULL WHERE id = $1', [bos.sira]);
      await projeTuru(10_400);
      for (const s of [iptal, kopuk, kapali]) assert.deepEqual(projeIstekleri(s.ref), [], s.no);
      for (const s of [bos, acik]) assert.equal((await sira(s.sira)).kod, s.projeKodu);
      // Geri alınan sıra kuyrukta kalıp sonraki testlerin gönderimini tutmasın.
      await ortam.sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'gonderildi', logo_kayit_no = $2, gonderildi = now() WHERE id = $1", [kopuk.sira, String(kopuk.ref)]);
      await projeLogoda(acilmamis.projeId);
      await projeTuru(10_401);
      assert.equal((await sira(kapali.sira)).kod, kapali.projeKodu);
    });

    test('YD-7 istek saati turun başından değil isteğin hemen öncesinden yazılır', async () => {
      const l = [await projesizGitmis(10_500), await projesizGitmis(10_500), await projesizGitmis(10_500)];
      let dk = 10_501;
      const yavas: KopruIstemcisi = { ...kopru(), satisSiparisiProjesiYaz: () => { dk += 15; return Promise.resolve({ tur: 'belirsiz', ileti: 'ORN cevap kayboldu' }); } };
      await teklifProjesiTuru(ortam.vt, yavas, () => sonra(dk));
      const z = await Promise.all(l.map((s) => istekZamani(s.sira)));
      assert.deepEqual(z, [10_501, 10_516, 10_531].map((x) => sonra(x).getTime()));
      await projeTuru(10_542);
      assert.deepEqual(await Promise.all(l.map(async (s) => (await sira(s.sira)).kod)), [l[0]!.projeKodu, null, null], 'yalnız süresi dolan denenir');
      await projeTuru(10_562);
    });

    test('YD-8 yardımcı takılıyken sıra kapanmaz: önce yeni satır, turda en çok üç deneme, ilk cevapsızda durur, on dakika ara verilir', async () => {
      const l = [];
      for (let i = 0; i < 5; i += 1) l.push(await kalan(10_600 + i));
      const cagri: number[] = [];
      const takili: KopruIstemcisi = { ...kopru(), satisSiparisiProjesiYaz: (ref) => { cagri.push(ref); return Promise.resolve({ tur: 'belirsiz', ileti: 'ORN takıldı' }); } };
      await projeTuru(10_700, takili);
      assert.deepEqual(cagri, [l[0]!.ref]);
      assert.equal(await istekZamani(l[1]!.sira), sonra(10_601).getTime(), 'bırakılanın saati değişmez');
      await projeTuru(10_705, takili);
      assert.equal(cagri.length, 1, 'ara dolmadan denenmez');
      const yeni = await projesizGitmis(10_710);
      await projeTuru(10_711, takili);
      assert.deepEqual(cagri.slice(1), [yeni.ref], 'yeni satır cevapsızsa eskiler o tur denenmez');
      const sira3: number[] = [];
      await projeTuru(10_722, { ...kopru(), satisSiparisiProjesiYaz: (ref, g) => { sira3.push(ref); return kopru().satisSiparisiProjesiYaz(ref, g); } });
      assert.deepEqual(sira3, l.slice(1, 4).map((s) => s.ref));
      await projeTuru(10_760);
      for (const s of [...l, yeni]) assert.equal((await sira(s.sira)).kod, s.projeKodu);
    });

    test('YD-11 eski proje Logo\'da silinmişse ret gelir, sonraki deneme bugünkü kodla olur', async () => {
      const yeni = await projesizGitmis(10_800);
      const s = await kalan(10_800);
      await projeyiDegistir(s.siparisId, yeni.projeId);
      await projeTuru(10_831, { ...kopru(), satisSiparisiProjesiYaz: (ref, g) => (g.projectCode === s.projeKodu
        ? Promise.resolve({ tur: 'reddedildi', ileti: `${s.projeKodu} projesi Logo'da yok` }) : kopru().satisSiparisiProjesiYaz(ref, g)) });
      assert.equal((await sira(s.sira)).gonderiliyor, null);
      await projeTuru(10_842);
      assert.equal((await sira(s.sira)).kod, yeni.projeKodu);
    });
  });

  test('5147 en eski satır iki türün arasından seçilir: cevapsız kalan teklifler siparişi bekletmez', async () => {
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'kapandi' WHERE durum = 'onayli'");
    const s = await projesizGitmis(11_000);
    const t = await yaz<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId, baslik: 'ORN teklif', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'ORN parça', miktar: '3' }],
    });
    await yaz(`/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
    const ts = (await ortam.sahip.tek<{ id: number; projeId: number }>(
      `SELECT g.id, b.proje_id AS "projeId" FROM siparisler_logo_gonderim g JOIN siparisler_teklif b ON b.id = g.teklif_id WHERE g.tur = 'teklif' AND b.id = $1`, [t.id]))!;
    await projeLogoda(ts.projeId);
    await ortam.sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'gonderildi', logo_kayit_no = '990001', gonderildi = now() WHERE id = $1", [ts.id]);
    for (const [id, dk] of [[s.sira, 11_001], [ts.id, 11_002]] as const) {
      await ortam.sahip.sorgu("UPDATE siparisler_logo_gonderim SET logo_proje_gonderiliyor = 'ORN.K', logo_proje_istek = $2 WHERE id = $1", [id, sonra(dk)]);
    }
    const cagri: string[] = [];
    const cevapsiz = (ad: string) => () => { cagri.push(ad); return Promise.resolve({ tur: 'belirsiz' as const, ileti: 'ORN' }); };
    const k: KopruIstemcisi = { ...kopru(), satisSiparisiProjesiYaz: cevapsiz('siparis'), satisTeklifiProjesiYaz: cevapsiz('teklif') };
    await projeTuru(11_040, k);
    await projeTuru(11_051, k);
    assert.deepEqual(cagri, ['siparis', 'teklif']);
  });

  // Son test: sırası geri alınan sipariş kuyrukta kalır (giden kaydını elle bağ kaldırma siler).
  test('SP-17 Logo bağı kaldırılınca proje bilgisi de silinir: eski kaydın kodu yeni kayda taşınmaz', async () => {
    const s = await projesizGitmis(396);
    await projeTuru(397);
    assert.equal(await ortam.vt.tx((db) => logoSirasiniGeriAl(db, 'siparis', s.sira)), true);
    const g = await sira(s.sira);
    assert.deepEqual([g.ref, g.kod, g.bekleme], [null, null, null]);
  });
});
