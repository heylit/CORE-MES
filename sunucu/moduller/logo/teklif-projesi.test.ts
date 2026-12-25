import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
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
  logoyaGidecekProjeler, teklifLogoProjeKodu, teklifProjeBeklemesi,
} from '../siparisler/disari.ts';
import type { LogoProjeHedefi } from '../siparisler/disari.ts';
import { kopruIstemcisiKur } from './kopru.ts';
import type { KopruIstemcisi } from './kopru.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';
import { SATIS_PROJE_BEKLEME_MS } from './kurallar.ts';
import { belgeRozetleri, satisTuru, yeniSurecBellegi } from './servis.ts';
import type { SatisKaynagi, SatisTurOrtami } from './servis.ts';
import { TEKLIF_PROJESI_KAPALI, TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS, teklifProjesiTuru } from './teklif-projesi.ts';

// 4636 B: teklif önce projesiyle Logo'ya gider; proje bekletirse projesiz gider ve kod sonradan aynı teklife yazılır. Ağ yalnız 127.0.0.1'deki sahte
// köprü; saat sabittir (turlar SIMDI'den ileri verilir). Veri uydurmadır (ORN).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-01-20T09:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

describe('4636 B: teklifin projesi Logo\'ya (gerçek PostgreSQL)', () => {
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
  // Müşteriye verilmiş teklif (4612: kaydedilince başlık projesi açılır); sırası ve projesi döner.
  const teklif = async (): Promise<{ teklifId: number; sira: number; projeId: number; projeKodu: string }> => {
    const t = await yaz<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId, baslik: 'ORN proje teklifi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamulNo, tanim: 'ORN parça', miktar: '3' }],
    });
    await yaz(`/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
    const r = (await ortam.sahip.tek<{ sira: number; proje_id: number; kod: string }>(
      `SELECT g.id AS sira, t.proje_id, p.kod FROM siparisler_logo_gonderim g JOIN siparisler_teklif t ON t.id = g.teklif_id JOIN projeler_proje p ON p.id = t.proje_id
        WHERE g.tur = 'teklif' AND g.teklif_id = $1`, [t.id]))!;
    return { teklifId: t.id, sira: r.sira, projeId: r.proje_id, projeKodu: r.kod };
  };
  const projeLogoda = (projeId: number) => ortam.vt.sorgu(
    `INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, logo_kayit_no) VALUES ('proje', $1, now(), 'gonderildi', $2)
     ON CONFLICT DO NOTHING`, [projeId, String((refSayac += 1))]);
  const ortami = (dk: number, kurulum: Date | null = null): SatisTurOrtami => ({
    kopru: kopru(), bellek: yeniSurecBellegi(), saat: () => sonra(dk), kaynak, projeKurulumu: { son: kurulum },
  });
  // Niyet ve gönderim iki turdur; bekleyen teklifte istek çıkmaz.
  const gonder = async (dk: number, kurulum: Date | null = null): Promise<void> => {
    const o = ortami(dk, kurulum);
    await satisTuru(ortam.vt, o);
    await satisTuru(ortam.vt, o);
  };
  const addRich = (no: string) => sahte.istekler.filter((i) => i.yontem === 'POST' && i.yol === '/api/SalesOffer/AddRich' && (i.govde as { number?: string }).number === no);
  const projeIstekleri = (ref: number) => sahte.istekler.filter((i) => i.yol === `/api/SalesOffer/${String(ref)}/project`);
  const sira = (id: number) => ortam.sahip.tek<{ no: string; ref: number | null; kod: string | null; hata: string | null; sonraki: Date | null; bekleme: Date | null; gonderiliyor: string | null }>(
    `SELECT t.no, g.logo_kayit_no::int AS ref, g.logo_proje_kodu AS kod, g.logo_proje_hata AS hata, g.logo_proje_sonraki AS sonraki, g.logo_proje_bekleme AS bekleme,
            g.logo_proje_gonderiliyor AS gonderiliyor
       FROM siparisler_logo_gonderim g JOIN siparisler_teklif t ON t.id = g.teklif_id WHERE g.id = $1`, [id]);

  before(async () => {
    ortam = await testVeritabaniKur('logoteklifprojesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'tp-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'tp-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TP-', 0) ON CONFLICT DO NOTHING");
    mamulNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tp-1', 'mamul', 'TP-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'tp-1', com: { ad: 'ORN mamul', birim: 'adet' } }), yoneticiId]))!.no;
    firmaId = (await yaz<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad: 'ORN proje firma', tur: 'musteri', logoCariKodu: 'ORN-C-TP' })).firma.id;
    sahte = await sahteKopruAc();
    sahte.satisMusterileri.add('ORN-C-TP');
    for (const a of ['logo.baglanti', 'logo.satis-gonderimi', 'logo.satis-teklifi-gonderimi', 'logo.proje-gonderimi']) await ayar(a, true);
    // Satır kartı Logo'da bilinir (3313).
    const ilk = await teklif();
    const [g] = await ortam.vt.tx((db) => logoyaGidecekSatisTeklifleri(db, 10));
    await ortam.vt.sorgu("INSERT INTO logo_malzeme_karti (logical_ref, kod, aktif, son_okuma) VALUES (889001, $1, true, now())", [g!.satirlar[0]!.stokKodu]);
    await ortam.sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'gonderilmeyecek' WHERE id = $1", [ilk.sira]);
  });
  after(async () => { await sahte?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('TB-1 proje Logo\'da: teklif proje koduyla gider, Logo\'daki kod sırada yazılı; sonradan yazma istek atmaz', async () => {
    sahte.teklifProjeAlani = true;
    const t = await teklif();
    await projeLogoda(t.projeId);
    await gonder(0);
    const s = await sira(t.sira);
    assert.equal((addRich(s!.no)[0]?.govde as { projectCode?: string }).projectCode, t.projeKodu);
    assert.equal(s?.kod, t.projeKodu);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(1));
    assert.equal(projeIstekleri(s!.ref!).length, 0);
  });

  test('TB-2 yardımcıda proje kartı kurulu değil: teklif beklemeden projesiz gider; proje açılınca aynı teklife kod yazılır, ikinci teklif açılmaz', async () => {
    sahte.teklifProjeAlani = true;
    const t = await teklif();
    await gonder(2, sonra(1));
    const s = await sira(t.sira);
    assert.equal(addRich(s!.no).length, 1);
    assert.equal((addRich(s!.no)[0]?.govde as { projectCode?: string }).projectCode, undefined);
    assert.equal(s?.kod, null);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(3));
    assert.equal(projeIstekleri(s!.ref!).length, 0, 'proje Logo\'da değilken yazılmaz');
    await projeLogoda(t.projeId);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(4));
    assert.deepEqual(projeIstekleri(s!.ref!).map((i) => i.govde), [{ projectCode: t.projeKodu, expectedProjectCode: null }]);
    assert.equal((await sira(t.sira))?.kod, t.projeKodu);
    assert.equal(addRich(s!.no).length, 1, 'yeni teklif açılmaz');
  });

  test('TB-3 Logo projeyi reddetti (durdu): teklif projesiz gider', async () => {
    const t = await teklif();
    await ortam.vt.sorgu(`INSERT INTO logo_giden (belge_turu, belge_no, son_deneme, son_sonuc, son_hata) VALUES ('proje', $1, now(), 'reddedildi', 'ORN ret')`, [t.projeId]);
    await gonder(5);
    const s = await sira(t.sira);
    assert.equal(addRich(s!.no).length, 1);
    assert.equal(s?.kod, null);
  });

  test('TB-4 proje Logo\'da değil: teklif bekler, ilk bekleme kalıcı; süre dolunca projesiz gider', async () => {
    const t = await teklif();
    await gonder(10);
    let s = await sira(t.sira);
    assert.equal(addRich(s!.no).length, 0, 'bekler');
    assert.equal(s?.bekleme?.toISOString(), sonra(10).toISOString());
    await gonder(15);
    assert.equal(addRich(s!.no).length, 0, 'süre dolmadı');
    assert.equal((await sira(t.sira))?.bekleme?.toISOString(), sonra(10).toISOString(), 'ilk an değişmez');
    await gonder(10 + SATIS_PROJE_BEKLEME_MS / 60_000);
    s = await sira(t.sira);
    assert.equal(addRich(s!.no).length, 1);
    assert.equal((addRich(s!.no)[0]?.govde as { projectCode?: string }).projectCode, undefined);
  });

  test('TB-5 eski yardımcı: kod gider ama yankılanmaz, teklif projesiz sayılır; proje ucu 501 ise bekleme kalıcı, süre dolmadan sorulmaz', async () => {
    sahte.teklifProjeAlani = false;
    const t = await teklif();
    await projeLogoda(t.projeId);
    await gonder(30);
    const s = await sira(t.sira);
    assert.equal((addRich(s!.no)[0]?.govde as { projectCode?: string }).projectCode, t.projeKodu);
    assert.equal(s?.kod, null);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(31));
    assert.equal(projeIstekleri(s!.ref!).length, 1);
    const b = await sira(t.sira);
    assert.equal(b?.sonraki?.toISOString(), new Date(sonra(31).getTime() + TEKLIF_PROJESI_KURULUM_BEKLEMESI_MS).toISOString());
    assert.match(b?.hata ?? '', /ölçülmedi/);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(35));
    assert.equal(projeIstekleri(s!.ref!).length, 1, 'beklemede sorulmaz');
    sahte.teklifProjeAlani = true;
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(42));
    assert.equal(projeIstekleri(s!.ref!).length, 2);
    assert.equal((await sira(t.sira))?.kod, t.projeKodu);
  });

  test('TB-6 siparişe dönmüş teklife ve eski sürüme yazılmaz; TB-7 CORE\'da proje değişince yeni kod beklenen eskiyle yazılır', async () => {
    sahte.teklifProjeAlani = true;
    const donen = await teklif();
    await gonder(50, sonra(49));
    const sip = (await yaz<{ id: number }>('/siparisler/ekle', {
      firmaId, musteriSiparisNo: null, siparisTarihi: '2026-12-20', termin: '2026-12-30', kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: mamulNo, miktar: '3', birimFiyat: '50', termin: null, aciklama: null }],
    })).id;
    await ortam.sahip.sorgu("UPDATE siparisler_teklif SET durum = 'siparis', kabul_surumu = 1, siparis_id = $2, not_metni = COALESCE(not_metni, 'ORN not') WHERE id = $1",
      [donen.teklifId, sip]);
    await projeLogoda(donen.projeId);
    const d = await sira(donen.sira);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(51));
    assert.equal(projeIstekleri(d!.ref!).length, 0, 'siparişe dönmüş');

    const t = await teklif();
    await projeLogoda(t.projeId);
    await gonder(52);
    const s = await sira(t.sira);
    assert.equal(s?.kod, t.projeKodu);
    const yeni = (await ortam.sahip.tek<{ id: number; kod: string }>(
      `INSERT INTO projeler_proje (kod, ad, firma_id, durum, olusturan_id) SELECT kod || '.B', ad || ' B', firma_id, durum, olusturan_id FROM projeler_proje WHERE id = $1 RETURNING id, kod`,
      [t.projeId]))!;
    await ortam.sahip.sorgu('UPDATE siparisler_teklif SET proje_id = $2 WHERE id = $1', [t.teklifId, yeni.id]);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(53));
    assert.equal(projeIstekleri(s!.ref!).length, 0, 'yeni proje Logo\'da değil');
    await projeLogoda(yeni.id);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(54));
    assert.deepEqual(projeIstekleri(s!.ref!).map((i) => i.govde), [{ projectCode: yeni.kod, expectedProjectCode: t.projeKodu }]);
    assert.equal((await sira(t.sira))?.kod, yeni.kod);
  });

  test('TB-8 Logo\'da kod elle değişmişse yazılmaz, neden kalır (Risk R1); TB-9 sonucu bilinmeyen yazma 30 dakika sonra yeniden denenir (5147)', async () => {
    sahte.teklifProjeAlani = true;
    const t = await teklif();
    await gonder(60, sonra(59));
    const s = await sira(t.sira);
    sahte.teklifProjeleri.set(s!.ref!, 'ORN-ELLE');
    await projeLogoda(t.projeId);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(61));
    assert.equal(sahte.teklifProjeleri.get(s!.ref!), 'ORN-ELLE');
    const r = await sira(t.sira);
    assert.deepEqual([r?.kod, r?.gonderiliyor], [null, null]);
    assert.match(r?.hata ?? '', /elle değişmiş/);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(62));
    assert.equal(projeIstekleri(s!.ref!).length, 1, 'ret sonrası her dakika sorulmaz');

    const b = await teklif();
    await gonder(62, sonra(61));
    await projeLogoda(b.projeId);
    const belirsiz: KopruIstemcisi = { ...kopru(), satisTeklifiProjesiYaz: () => Promise.resolve({ tur: 'belirsiz', ileti: 'ORN cevap kayboldu' }) };
    await teklifProjesiTuru(ortam.vt, belirsiz, () => sonra(63));
    const x = await sira(b.sira);
    assert.equal(x?.gonderiliyor, b.projeKodu);
    const once = projeIstekleri(x!.ref!).length;
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(64));
    assert.equal(projeIstekleri(x!.ref!).length, once, 'süre dolmadan yinelenmez');
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(94));
    assert.deepEqual([(await sira(b.sira))?.kod, projeIstekleri(x!.ref!).length], [b.projeKodu, once + 1]);
  });

  test('TB-10 proje kartı gönderimi kapalıyken teklif projesiz gider ve kod sonradan yazılmaz', async () => {
    sahte.teklifProjeAlani = true;
    await ayar('logo.proje-gonderimi', false);
    try {
      const t = await teklif();
      await projeLogoda(t.projeId);
      await gonder(70);
      const s = await sira(t.sira);
      assert.equal((addRich(s!.no)[0]?.govde as { projectCode?: string }).projectCode, undefined);
      assert.deepEqual(await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(71)), { durum: 'bekliyor', neden: TEKLIF_PROJESI_KAPALI });
      assert.equal(projeIstekleri(s!.ref!).length, 0);
    } finally {
      await ayar('logo.proje-gonderimi', true);
    }
  });
  test('TB-11 CORE\'da başlık projesi kaldırılırsa Logo\'daki kod silinmez (R3); yeni sürüm verilmiş teklifin eski sürümüne yazılmaz', async () => {
    sahte.teklifProjeAlani = true;
    const t = await teklif();
    await projeLogoda(t.projeId);
    await gonder(80);
    const s = await sira(t.sira);
    assert.equal(s?.kod, t.projeKodu);
    await ortam.sahip.sorgu('UPDATE siparisler_teklif SET proje_id = NULL WHERE id = $1', [t.teklifId]);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(81));
    assert.equal(projeIstekleri(s!.ref!).length, 0);
    assert.equal(sahte.teklifProjeleri.get(s!.ref!), t.projeKodu);

    const e = await teklif();
    await gonder(82, sonra(81));
    const eski = await sira(e.sira);
    await ortam.sahip.sorgu(`INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, olusturan_id, olusturma) SELECT teklif_id, 2, olusturan_id, now()
      FROM siparisler_teklif_surumu WHERE teklif_id = $1 AND surum_no = 1`, [e.teklifId]);
    await projeLogoda(e.projeId);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(83));
    assert.equal(projeIstekleri(eski!.ref!).length, 0, 'eski sürüm');
  });
  test('TB-12 yardımcı projeyi Logo\'da bulamayıp teklifi reddederse teklif aynı turda projesiz gider; ret döngüsü yok (Risk B)', async () => {
    sahte.teklifProjeAlani = true;
    const t = await teklif();
    await projeLogoda(t.projeId);
    sahte.logodaOlmayanProjeler.add(t.projeKodu);
    try {
      await gonder(90);
      const s = await sira(t.sira);
      assert.deepEqual(addRich(s!.no).map((i) => (i.govde as { projectCode?: string }).projectCode), [t.projeKodu, undefined]);
      assert.notEqual(s?.ref, null, 'teklif Logo\'da');
      assert.equal(s?.kod, null, 'projesiz');
    } finally {
      sahte.logodaOlmayanProjeler.clear();
    }
  });
  test('TB-14 rozet: projesi bekleyen teklifte not var, kod yazılınca kalkar (5126)', async () => {
    sahte.teklifProjeAlani = true;
    const not = async (id: number) => (await ortam.vt.tx((db) => belgeRozetleri(db, 'teklif', [id], sonra(95)))).durumlar.map((d) => [d.durum, d.projeNotu]);
    const t = await teklif();
    await gonder(92, sonra(91));
    assert.deepEqual(await not(t.teklifId), [['logoda', { metin: `Projesi (${t.projeKodu}) Logo'da henüz yok; açılınca kodu buraya kendiliğinden yazılır.`, sorun: false }]]);
    await projeLogoda(t.projeId);
    await teklifProjesiTuru(ortam.vt, kopru(), () => sonra(93));
    assert.equal((await sira(t.sira))?.kod, t.projeKodu);
    assert.deepEqual(await not(t.teklifId), [['logoda', undefined]]);
  });
  test('TB-13 ayırma tur sınırında durur, kalanı sonraki ayırma alır; açık ayırmanın kilitlediği satırı ikinci ayırma almaz (son test: satırlar gönderimde kalır)', async () => {
    const idler = new Set<number>();
    for (let i = 0; i < 21; i += 1) {
      const t = await teklif();
      await ortam.sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'gonderildi', logo_kayit_no = $2, gonderildi = now() WHERE id = $1", [t.sira, String(9000 + i)]);
      idler.add(t.sira);
    }
    const hedef: LogoProjeHedefi = (adaylar) => Promise.resolve(adaylar.map((a) => ({ ...a, kod: 'ORN.TB13' })));
    const [a, b] = await ortam.vt.tx(async (dbA) => {
      const ilk = await logoyaGidecekProjeler(dbA, 'teklif', sonra(100), hedef, 20);
      const ikinci = await ortam.vt.tx((dbB) => logoyaGidecekProjeler(dbB, 'teklif', sonra(100), hedef, 20));
      return [ilk, ikinci];
    });
    assert.equal(a.length, 20, 'ilk ayırma sınırda durur');
    assert.deepEqual(a.filter((x) => b.some((y) => y.id === x.id)), [], 'kilitli satır ikinci ayırmaya girmez');
    const alinan = new Set([...a, ...b].map((x) => x.id));
    for (let tur = 0; tur < 5; tur += 1) {
      const c = await ortam.vt.tx((db) => logoyaGidecekProjeler(db, 'teklif', sonra(101), hedef, 20));
      if (c.length === 0) break;
      for (const x of c) { assert.equal(alinan.has(x.id), false, 'iki kez alınmaz'); alinan.add(x.id); }
    }
    for (const id of idler) assert.equal(alinan.has(id), true, `sıra ${String(id)} bir turda alınır`);
  });
});
