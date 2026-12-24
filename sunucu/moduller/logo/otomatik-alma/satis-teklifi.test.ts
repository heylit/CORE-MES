import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { surumVer } from '../../siparisler/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { sahteBelgeIcerigiKur } from '../sahte-belge-icerigi.ts';
import type { SahteBelgeIcerigi } from '../sahte-belge-icerigi.ts';
import { sahteDegisenlerKur } from '../sahte-degisenler.ts';
import type { SahteDegisenler } from '../sahte-degisenler.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { LOGODAN_OTOMATIK_ALINDI, belgeRozetleri } from '../servis.ts';
import { CORE_A_AL_ILETILERI, SATIS_TEKLIFI_ILETILERI, logoTeklifiDegerlendir } from './kurallar.ts';
import { SATIS_TEKLIFI_TURU } from './satis-teklifi.ts';
import { coreaAl, turuCalistir } from './servis.ts';

// 4422 D4 (SENKRON S4): Logo satış teklifinin otomatik alınması. Köprü 127.0.0.1'deki sahte yardımcıdır (SalesOffer/list 4419 S5,
// Document/teklif 4172-6); Logo'ya yazma isteği çıkmaz. Saat sabittir. Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

const kalem = (ref: number, code: string, ek: object = {}) => ({
  logicalRef: ref, code, name: `ORN kalem ${String(ref)}`, amount: 4, unitCode: 'ADET', price: 25, total: 100, vatRate: 20, meetAmount: 0, orderNo: null, ...ek,
});
const baslik = (ref: number, number: string, ek: object = {}) => ({
  logicalRef: ref, number, date: '2026-11-28', arpCode: 'ORN-C-TK', arpName: 'ORN alici', currencyType: 0, netAmount: 100, status: 1, cancelled: false,
  modifiedAt: '2026-11-28T10:00:00.000+03:00', ...ek,
});
const icerik = (ref: number, number: string, lines: object[], ek: object = {}) => ({
  type: 'teklif', logicalRef: ref, number, docNumber: null, date: '2026-11-28', cancelled: false, arpCode: 'ORN-C-TK', arpName: 'ORN alici',
  paymentPlanCode: null, projectCode: null, currencyType: 0, rate: 0, grossTotal: 100, totalDiscounts: 0, totalVat: 20, netTotal: 100, lines, ...ek,
});

describe('4422 D4 kurallar: Logo teklifinden CORE teklif taslağı', () => {
  const kartlar = new Map([['ORN-K-1', { no: 7, aktif: true, birim: 'adet' }], ['ORN-K-2', { no: 8, aktif: true, birim: 'kg' }], ['ORN-K-3', { no: 9, aktif: false, birim: 'adet' }]]);
  const b = { firmaVar: true, firmaEksigi: null, kartlar, paraBirimi: 'TRY', paraEksigi: null };
  const k = (kod: string | null, ek: object = {}) => ({ kod, ad: 'ORN ad', miktar: '4', birim: 'ADET', fiyat: '30', tutar: '100', kdvOrani: '20', ...ek });

  test('TK-K1 kartlı kalem kartla; birimi farklı ya da pasif kartlı ve kodsuz kalem tanım satırı (Logo birimi tanımda); fiyat tutar / miktar', () => {
    const d = logoTeklifiDegerlendir({ no: 'ORN-TK-1', iptal: false, dovizTuru: null, satirlar: [k('ORN-K-1'), k('ORN-K-2'), k('ORN-K-3'), k(null, { ad: null })] }, b);
    assert.deepEqual(d.eksikler, []);
    assert.deepEqual(d.taslak?.satirlar.map((x) => [x.malzemeNo, x.tanim]), [
      [7, 'ORN-K-1 · ORN ad'], [null, 'ORN-K-2 · ORN ad (ADET)'], [null, 'ORN-K-3 · ORN ad (ADET)'], [null, '4. kalem (ADET)'],
    ]);
    assert.deepEqual(d.taslak?.birimFiyatlar, ['25', '25', '25', '25'], 'satır iskontosu fiyata girer: 100 / 4');
    assert.equal(d.taslak?.kdvOrani, '20');
  });
  test('TK-K2 farklı KDV oranlı sürüm oransız; iptal, kalemsiz, firmasız, miktarsız teklif alınmaz ve nedenleri yazar', () => {
    assert.equal(logoTeklifiDegerlendir({ no: null, iptal: false, dovizTuru: null, satirlar: [k('ORN-K-1'), k('ORN-K-1', { kdvOrani: '10' })] }, b).taslak?.kdvOrani, null);
    const iptal = logoTeklifiDegerlendir({ no: null, iptal: true, dovizTuru: null, satirlar: [] }, { ...b, firmaVar: false, firmaEksigi: 'ORN firma yok' });
    assert.equal(iptal.taslak, null);
    assert.deepEqual(iptal.eksikler, [SATIS_TEKLIFI_ILETILERI.iptal, 'ORN firma yok', SATIS_TEKLIFI_ILETILERI.kalemYok]);
    const miktarsiz = logoTeklifiDegerlendir({ no: null, iptal: false, dovizTuru: null, satirlar: [k('ORN-K-1', { miktar: '0' })] }, b);
    assert.deepEqual([miktarsiz.taslak, miktarsiz.kalemEksikleri], [null, [SATIS_TEKLIFI_ILETILERI.miktar(1)]]);
  });
  test('TK-K3 (4464) dövizli teklifte birim fiyat Logo döviz fiyatı; TL teklifte döviz fiyatı kullanılmaz; döviz fiyatı yoksa ya da satır dövizi farklıysa kalem eksik', () => {
    const usd = { ...b, paraBirimi: 'USD' };
    const t = (ek: object, para = usd) => logoTeklifiDegerlendir({ no: 'ORN-TK-U', iptal: false, dovizTuru: 1, satirlar: [k('ORN-K-1', { fiyat: '455.25', tutar: '1821', ...ek })] }, para);
    const d = t({ dovizFiyati: '12.5', dovizTuru: 1 });
    assert.deepEqual([d.eksikler, d.taslak?.birimFiyatlar, d.taslak?.paraBirimi], [[], ['12.5'], 'USD']);
    assert.deepEqual(t({ dovizFiyati: '12.5', dovizTuru: 1 }, b).taslak?.birimFiyatlar, ['455.25'], 'TL teklifte tutar / miktar');
    assert.deepEqual(t({ dovizFiyati: '12.123456789', dovizTuru: 0 }).taslak?.birimFiyatlar, ['12.1235'], 'satır PRCURR 0 belge dövizi; dört ondalık');
    assert.deepEqual(t({ satirKuru: '36.42' }).taslak?.birimFiyatlar, ['12.5'], 'PRPRICE yok: PRICE / satır kuru (EkoTigerAPI teklif okuması)');
    const kurlu = logoTeklifiDegerlendir({ no: 'ORN-TK-U', iptal: false, dovizTuru: 1, kur: '36.42', satirlar: [k('ORN-K-1', { fiyat: '455.25' })] }, usd);
    assert.deepEqual(kurlu.taslak?.birimFiyatlar, ['12.5'], 'satır kuru yoksa belge kuru');
    for (const [ek, ileti] of [[{}, /USD birim fiyatı okunamadı/], [{ dovizFiyati: '12.5', dovizTuru: 20 }, /fiyat dövizi belgenin dövizinden \(USD\) farklı/]] as const) {
      const e = t(ek);
      assert.equal(e.taslak, null);
      assert.match(e.kalemEksikleri[0] ?? '', ileti);
    }
  });
});

interface Ayna { durum: string; nedenler: string[]; core_id: number | null; core_no: string | null; donem: number; satirlar: { eksik: string | null }[] }

describe('4422 D4: Logo satış teklifi otomatik alma, sahte köprüyle (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let liste: SahteDegisenler;
  let belgeler: SahteBelgeIcerigi;
  let yoneticiId = 0;
  let acanId = 0;
  let kartKodu = '';
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const tur = (kisiId: number, simdi: Date) => turuCalistir(ortam.vt, istemci(), SATIS_TEKLIFI_TURU, kisiId, ACILMA, simdi);
  const ekle = (ref: number, no: string, lines: object[], ek: { baslik?: object; icerik?: object } = {}) => {
    liste.basliklar['satis-teklifi'].push(baslik(ref, no, ek.baslik));
    belgeler.belgeler.push(icerik(ref, no, lines, ek.icerik));
  };
  const ayna = (ref: number) => ortam.sahip.tek<Ayna>(
    "SELECT durum, nedenler, core_id, core_no, donem, satirlar FROM logo_ayna WHERE tur = 'satis-teklifi' AND logo_kayit_no = $1", [ref]);

  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<number> {
    const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_tk_${kullaniciAdi.replace(/-/g, '_')}`]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    return ortam.vt.tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `ORN Kisi ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, rol.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu.id);
      return id;
    });
  }

  before(async () => {
    ortam = await testVeritabaniKur('logootomatikteklif');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'tk-yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'tk-yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    const cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    acanId = await kisi('tk-acan', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TK-', 0) ON CONFLICT DO NOTHING");
    await sahip.sorgu(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tk-1', 'mamul', 'TK-', 1, 'aktif', $1, $2, $2)`, [JSON.stringify({ id: 'tk-1', com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId]);
    kartKodu = (await sahip.tek<{ stok_kodu: string }>("SELECT stok_kodu FROM malzeme_katalog_karti WHERE kimlik = 'tk-1'"))!.stok_kodu;
    const firma = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: cerez, 'istek-kimligi': randomUUID() },
      payload: { ad: 'ORN alici', tur: 'musteri', logoCariKodu: 'ORN-C-TK' },
    });
    assert.equal(firma.statusCode, 200, firma.body);
    kopru = await sahteKopruAc();
    liste = sahteDegisenlerKur(kopru);
    belgeler = sahteBelgeIcerigiKur(kopru);
    ekle(401, 'ORN-TK-1', [kalem(4011, kartKodu), kalem(4012, 'ORN-YOK-9', { total: 90 })]);
    ekle(402, 'ORN-TK-2', [kalem(4021, kartKodu)], { baslik: { arpCode: 'ORN-C-YOK' }, icerik: { arpCode: 'ORN-C-YOK' } });
    ekle(403, 'ORN-TK-3', [kalem(4031, kartKodu)], { baslik: { cancelled: true }, icerik: { cancelled: true } });
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('TK-1 eşleşen teklif "verildi" açılır: tek sürüm Logo fiyatlarıyla, kartlı ve tanım satırı; Logo sırası alındı; denetim; liste rozeti', async () => {
    await tur(acanId, SIMDI);
    const a = await ayna(401);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    assert.equal(a.donem, 1, 'firma tablosu: dönem sabit');
    // 4552: kartsız kalem teklifi durdurmadı ama listede "kart yok" bilgisini taşır (satırdan CORE'a alınabilsin).
    assert.deepEqual(a.satirlar.map((k) => k.eksik), [null, SATIS_TEKLIFI_ILETILERI.kartYokTanim]);
    const t = await ortam.sahip.tek<{ durum: string; firma: number; olusturan: number }>(
      'SELECT durum, firma_id AS firma, olusturan_id AS olusturan FROM siparisler_teklif WHERE id = $1', [a.core_id]);
    assert.deepEqual([t?.durum, t?.olusturan], ['verildi', acanId]);
    const satirlar = await ortam.sahip.sorgu<{ malzeme: boolean; tanim: string; fiyat: string }>(
      `SELECT s.malzeme_no IS NOT NULL AS malzeme, s.tanim, f.birim_fiyat::text AS fiyat FROM siparisler_teklif_satiri s
         JOIN siparisler_teklif_fiyati f ON f.satir_id = s.id WHERE s.teklif_id = $1 ORDER BY s.sira`, [a.core_id]);
    assert.deepEqual(satirlar.map((x) => [x.malzeme, x.tanim, Number(x.fiyat)]), [[true, `${kartKodu} · ORN kalem 4011`, 25], [false, 'ORN-YOK-9 · ORN kalem 4012 (ADET)', 22.5]]);
    const sira = await ortam.sahip.sorgu<{ durum: string; logo_kayit_no: string; logodan_alindi: boolean }>(
      "SELECT durum, logo_kayit_no, logodan_alindi FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1", [a.core_id]);
    assert.deepEqual(sira, [{ durum: 'gonderildi', logo_kayit_no: '401', logodan_alindi: true }], 'Logo gönderim kuyruğuna girmez');
    const iz = await ortam.sahip.tek<{ kisi_id: number; govde: { kaynak: string } }>(
      "SELECT kisi_id, govde FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'teklifId' = $1", [String(a.core_id)]);
    assert.deepEqual([iz?.kisi_id, iz?.govde.kaynak], [acanId, 'Logo otomatik alma']);
    const rozet = await ortam.vt.tx((db) => belgeRozetleri(db, 'teklif', [a.core_id!], SIMDI));
    assert.deepEqual(rozet.durumlar.map((d) => [d.durum, d.neden]), [['logoda', LOGODAN_OTOMATIK_ALINDI]]);
  });

  test('TK-2 firması CORE\'da olmayan ve iptal teklif açılmaz, nedeni yazar', async () => {
    const a2 = await ayna(402);
    assert.equal(a2?.durum, 'salt');
    assert.ok(a2.nedenler.some((n) => n.includes('ORN-C-YOK')), JSON.stringify(a2.nedenler));
    const a3 = await ayna(403);
    assert.equal(a3?.durum, 'iptal');
    assert.ok(a3.nedenler.includes(SATIS_TEKLIFI_ILETILERI.iptal));
  });

  test('TK-3 Logo\'dan alınan teklife CORE\'da verilen yeni sürüm Logo\'ya ikinci teklif olarak gitmez', async () => {
    const a = (await ayna(401))!;
    const yonetici: Kullanici = { id: yoneticiId, ad: 'ORN Yonetici', islemler: [...ISLEMLER] };
    const t = await ortam.sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_teklif WHERE id = $1', [a.core_id]);
    const satirlar = await ortam.sahip.sorgu<{ id: number }>('SELECT id FROM siparisler_teklif_satiri WHERE teklif_id = $1 ORDER BY sira', [a.core_id]);
    await ortam.vt.tx((db) => surumVer(db, yonetici, a.core_id!, {
      surum: t!.surum, fiyatlar: satirlar.map((x) => ({ satirId: x.id, birimFiyat: '30' })), iskontoOrani: '0', kdvOrani: '20', teslimGun: null,
      odemeKosulu: null, gecerlilik: null, aciklama: null, terminTarihi: null, gerekce: null, planTaslagi: null,
    }));
    const siralar = await ortam.sahip.sorgu<{ surum_no: number; durum: string }>(
      "SELECT surum_no, durum FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1 ORDER BY surum_no", [a.core_id]);
    assert.deepEqual(siralar, [{ surum_no: 1, durum: 'gonderildi' }, { surum_no: 2, durum: 'gonderilmeyecek' }]);
  });

  test('TK-4 numarası (belge no, küçük harf) CORE\'daki bir teklifin numarası olan Logo teklifi "bekliyor"', async () => {
    const coreNo = (await ayna(401))!.core_no!;
    ekle(404, 'ORN-TK-4', [kalem(4041, kartKodu)], { icerik: { docNumber: coreNo.toLowerCase() } });
    await tur(acanId, sonra(5));
    const a = await ayna(404);
    assert.equal(a?.durum, 'bekliyor');
    assert.deepEqual(a.nedenler, [SATIS_TEKLIFI_ILETILERI.numaraCoreda]);
  });

  test('TK-5 Logo\'ya yazma isteği yok; CORE\'a bağlı teklif yeniden okunmaz; imleç en büyük kayıt numarasında', async () => {
    const icerikIstekleri = () => kopru.istekler.filter((i) => i.yol === '/api/Document/teklif/401').length;
    const once = icerikIstekleri();
    await ortam.sahip.sorgu("DELETE FROM logo_ayna WHERE tur = 'satis-teklifi' AND logo_kayit_no = 401");
    await tur(acanId, sonra(10));
    assert.equal((await ayna(401))?.durum, 'bagli', 'Logo bağı olan teklif alınmaz, aynada "bagli" (4428)');
    assert.equal(icerikIstekleri(), once);
    assert.deepEqual(kopru.istekler.filter((i) => i.yontem !== 'GET'), []);
    const imlec = await ortam.sahip.tek<{ son_ref: string; son_hata: string | null }>("SELECT son_ref::text, son_hata FROM logo_ayna_imlec WHERE tur = 'satis-teklifi'");
    assert.deepEqual(imlec, { son_ref: '404', son_hata: null });
  });

  test('DE-7 (4428) Logo firması değişince aynı kayıt numaralı başka teklif alınır; teklif bağı ve alınan sıra firmayla yazılır', async () => {
    assert.deepEqual(await ortam.sahip.tek("SELECT logo_firma, logo_donem FROM logo_giden WHERE belge_turu = 'siparisler-teklifi' AND logo_kayit_no = '401'"),
      { logo_firma: 1, logo_donem: null });
    liste.firma = 2;
    liste.basliklar['satis-teklifi'].length = 0;
    belgeler.belgeler.length = 0;
    ekle(401, 'ORN-TK-F2-1', [kalem(24011, kartKodu)]);
    await tur(acanId, sonra(60));
    const a = await ortam.sahip.tek<{ durum: string; core_no: string | null }>(
      "SELECT durum, core_no FROM logo_ayna WHERE tur = 'satis-teklifi' AND logo_kayit_no = 401 AND firma = 2");
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    const sira = await ortam.sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND logodan_alindi AND logo_kayit_no = '401' AND logo_firma = 2 AND logo_donem IS NULL");
    assert.equal(sira?.n, 1);
  });

  test('TK-6 (4464) dövizli teklif Logo döviz fiyatıyla açılır (PRPRICE, yoksa PRICE / satır kuru); okunamayan salt kalır, sonraki turda yeni iz ve ayna satırı yazılmaz', async () => {
    const usd = { baslik: { currencyType: 1 }, icerik: { currencyType: 1, rate: 36.42 } };
    ekle(501, 'ORN-TK-USD-1', [kalem(5011, kartKodu, { price: 455.25, total: 1821, currencyPrice: 12.5, currencyType: 1 })], usd);
    ekle(502, 'ORN-TK-USD-2', [kalem(5021, kartKodu, { price: 455.25, total: 1821 })], { baslik: { currencyType: 1 }, icerik: { currencyType: 1, rate: 0 } });
    ekle(503, 'ORN-TK-USD-3', [kalem(5031, kartKodu, { price: 455.25, total: 1821, currencyPrice: 0, lineRate: 40 })], usd);
    ekle(504, 'ORN-TK-USD-4', [kalem(5041, kartKodu, { price: 455.25, total: 1821 })], usd);
    const izSayisi = async () => (await ortam.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_kaydi WHERE yol = '/is/logo-senkron'"))!.n;
    await tur(acanId, sonra(120));
    const a = await ayna(501);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    const t = await ortam.sahip.tek<{ para: string; fiyat: string }>(
      `SELECT t.para_birimi AS para, f.birim_fiyat::text AS fiyat FROM siparisler_teklif t JOIN siparisler_teklif_satiri s ON s.teklif_id = t.id
         JOIN siparisler_teklif_fiyati f ON f.satir_id = s.id WHERE t.id = $1`, [a.core_id]);
    assert.deepEqual([t?.para, Number(t?.fiyat)], ['USD', 12.5], 'TL fiyat (455.25) değil');
    const a3 = await ayna(503);
    assert.equal(a3?.durum, 'alindi', JSON.stringify(a3));
    const f3 = await ortam.sahip.tek<{ fiyat: string }>(
      `SELECT f.birim_fiyat::text AS fiyat FROM siparisler_teklif_satiri s JOIN siparisler_teklif_fiyati f ON f.satir_id = s.id WHERE s.teklif_id = $1`, [a3.core_id]);
    assert.equal(Number(f3?.fiyat), 11.3813, 'PRPRICE 0: 455.25 / satır kuru 40');
    const a4 = await ayna(504);
    assert.equal(a4?.durum, 'alindi', JSON.stringify(a4));
    const f4 = await ortam.sahip.tek<{ fiyat: string }>(
      `SELECT f.birim_fiyat::text AS fiyat FROM siparisler_teklif_satiri s JOIN siparisler_teklif_fiyati f ON f.satir_id = s.id WHERE s.teklif_id = $1`, [a4.core_id]);
    assert.equal(Number(f4?.fiyat), 12.5, 'PRPRICE ve satır kuru yok: 455.25 / belge kuru 36.42');
    const e = await ayna(502);
    assert.equal(e?.durum, 'salt');
    assert.match(e.nedenler.join(' | '), /USD birim fiyatı okunamadı/);
    const once = await izSayisi();
    await tur(acanId, sonra(240));
    const e2 = await ayna(502);
    assert.deepEqual([e2?.durum, e2?.nedenler], ['salt', e.nedenler]);
    assert.equal(await izSayisi(), once, 'yeniden değerlendirme iz yazmaz');
    const n = await ortam.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM logo_ayna WHERE tur = 'satis-teklifi' AND logo_kayit_no = 502");
    assert.equal(n?.n, 1);
  });

  test('TK-7 (4515) anahtardan önceki teklif başlıkla "CORE\'a al" bekler; aynı firmanın açık teklifinde aynı kart ve miktar varsa onaysız alınmaz, onayla alınır', async () => {
    ekle(601, 'ORN-TK-G1', [kalem(6011, kartKodu)], { baslik: { date: '2026-10-05' }, icerik: { date: '2026-10-05' } });
    await ortam.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ('logo.satis-teklifi-otomatik-alma', 'true'::jsonb, $1, $2)
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`,
      [acanId, ACILMA]);
    const icerikIstegi = () => kopru.istekler.filter((i) => i.yol === '/api/Document/teklif/601').length;
    await tur(acanId, sonra(300));
    const a = await ayna(601);
    assert.deepEqual([a?.durum, a?.nedenler, a?.satirlar, a?.core_id], ['salt', [CORE_A_AL_ILETILERI.gecmis], [], null]);
    assert.equal(icerikIstegi(), 0, 'geçmiş teklifin içeriği turda okunmaz');
    // Önceki testlerde Logo'dan alınan teklifler CORE'da açık: aynı kart, miktar 4.
    const adaylar = (await ortam.sahip.sorgu<{ core_no: string }>(
      "SELECT core_no FROM logo_ayna WHERE tur = 'satis-teklifi' AND durum = 'alindi' AND core_no IS NOT NULL")).map((x) => x.core_no);
    const al = (onay: string | null) => ortam.vt.tx(async (db) => {
      try {
        return await coreaAl(db, istemci(), 'satis-teklifi', 601, { kisiId: acanId, onay, simdi: sonra(301) });
      } catch (e) {
        if (e instanceof UygulamaHatasi && e.yazilarKalir) return e;
        throw e;
      }
    });
    const ret = await al(null);
    assert.ok(ret instanceof UygulamaHatasi);
    const aday = (ret.ayrinti as { olasiEslesme: string }).olasiEslesme;
    assert.ok(adaylar.includes(aday), `${aday} / ${adaylar.join(',')}`);
    assert.equal(icerikIstegi(), 1);
    assert.ok((await al('TK-0000-999')) instanceof UygulamaHatasi, 'başka numarayla alınmaz');
    const tamam = await al(aday);
    assert.ok(!(tamam instanceof UygulamaHatasi), tamam instanceof UygulamaHatasi ? tamam.message : '');
    const b = await ayna(601);
    assert.deepEqual([b?.durum, b?.core_no], ['alindi', tamam.coreNo]);
    const t = await ortam.sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_teklif WHERE id = $1', [tamam.coreId]);
    assert.equal(t?.durum, 'verildi');
  });

  test('TK-8 (4935) bedelsiz kalemli Logo teklifi gerekçe sorulmadan alınır; fiyat 0 kalır', async () => {
    ekle(701, 'ORN-TK-B1', [kalem(7011, kartKodu, { amount: 7, price: 0, total: 0 })]);
    await tur(acanId, sonra(400));
    const a = await ayna(701);
    assert.equal(a?.durum, 'alindi', JSON.stringify(a));
    const f = await ortam.sahip.tek<{ fiyat: string }>(
      'SELECT f.birim_fiyat::text AS fiyat FROM siparisler_teklif_satiri s JOIN siparisler_teklif_fiyati f ON f.satir_id = s.id WHERE s.teklif_id = $1', [a.core_id]);
    assert.equal(Number(f?.fiyat), 0);
  });
});
