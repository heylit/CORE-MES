import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { LogoAynaAlCevabi } from '#paylasilan/sozlesme/logo.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { acikSiparisEslesmesi, acikTeklifEslesmesi, taslakSiparisAc } from '../../siparisler/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSatisSiparisiKur } from '../sahte-satis-siparisi.ts';
import type { SahteSatisVerisi } from '../sahte-satis-siparisi.ts';
import { LOGODAN_ALMA_ILETILERI } from '../logodan-alma-kurallari.ts';
import { CORE_A_AL_ILETILERI, SATIS_SIPARISI_ILETILERI, gecmisFisMi, olasiEslesmeReddi } from './kurallar.ts';
import { SATIS_SIPARISI_TURU } from './satis-siparisi.ts';
import { coreaAl, turuCalistir } from './servis.ts';

// 4515 D3a (soru 1 a): senkron anahtarından önceki tarihli satış siparişi aynaya başlıkla girer (içerik okunmaz) ve satırdaki "CORE'a al"
// ile kişi adına alınır; çift sayım koruması ve olası eşleşme onayı (R1). Köprü 127.0.0.1'deki sahte yardımcıdır. Saat sabittir
// (anahtarın açılma zamanı ayar satırına elle yazılır). Veri uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const sonra = (dk: number): Date => new Date(SIMDI.getTime() + dk * 60_000);

const satir = (ref: number, code: string, ek: object = {}) => ({
  logicalRef: ref, lineNo: 1, type: 0, code, unitCode: 'ADET', quantity: 10, shippedQuantity: 0, closed: false, cancelled: false,
  price: 100, total: 1000, vatRate: 20, dueDate: '2026-12-20', dispatches: [], ...ek,
});
const siparis = (ref: number, number: string, date: string, lines: object[], ek: object = {}) => ({
  logicalRef: ref, number, date, docode: null, customerOrderNo: `ORN-PO-${String(ref)}`, arpCode: 'ORN-C-CA', status: 4, cancelled: false,
  currencyType: 0, rate: 0, grossTotal: 1000, totalDiscounts: 0, totalVat: 200, netTotal: 1000, currencyNet: 0, sourceIndex: 0,
  paymentPlan: null, project: null, modifiedAt: `${date}T10:00:00.000+03:00`, lines, ...ek,
});

test('CA-K1 geçmiş fiş: anahtarın açıldığı tesis gününden önce; olası eşleşme yalnız adayın numarası onaylanınca geçer', () => {
  assert.equal(gecmisFisMi('2026-10-31', '2026-11-01'), true);
  assert.equal(gecmisFisMi('2026-11-01', '2026-11-01'), false);
  assert.equal(olasiEslesmeReddi(null, null), null);
  assert.equal(olasiEslesmeReddi('SS-2026-001', null), 'SS-2026-001');
  assert.equal(olasiEslesmeReddi('SS-2026-001', 'SS-2026-002'), 'SS-2026-001');
  assert.equal(olasiEslesmeReddi('SS-2026-001', ' ss-2026-001 '), null, 'boşluk ve harf büyüklüğü fark etmez');
});

interface Ayna { durum: string; nedenler: string[]; core_id: number | null; core_no: string | null; satirlar: unknown[] }

describe('4515 D3a: geçmiş Logo satış siparişi ve "CORE\'a al" (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let veri: SahteSatisVerisi;
  let yoneticiId = 0;
  let acanId = 0;
  let alanId = 0;
  let fiyatsizId = 0;
  let firmaId = 0;
  let kartNo = 0;
  let kartKodu = '';
  let acikNo = '';
  const cerez = new Map<string, string>();
  const istemci = (): KopruIstemcisi => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const tur = (simdi: Date) => turuCalistir(ortam.vt, istemci(), SATIS_SIPARISI_TURU, acanId, ACILMA, simdi);
  const ayna = (ref: number): Promise<Ayna | null> => ortam.sahip.tek<Ayna>(
    "SELECT durum, nedenler, core_id, core_no, satirlar FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = $1", [ref]);
  const icerikIstekleri = (no: string): number => kopru.istekler.filter((i) => i.yol === `/api/SalesOrder/${no}/content`).length;
  const siparisSayisi = async (): Promise<number> => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_siparis'))!.n;
  // Uçtaki gibi: ret yazıları (yazilarKalir) transaction'da kalır, hata döner.
  async function al(ref: number, kisiId: number, onay: string | null = null): Promise<{ sonuc?: LogoAynaAlCevabi; hata?: UygulamaHatasi }> {
    let hata: UygulamaHatasi | undefined;
    const sonuc = await ortam.vt.tx(async (db) => {
      try {
        return await coreaAl(db, istemci(), 'satis-siparisi', ref, { kisiId, onay, simdi: sonra(60) });
      } catch (e) {
        if (!(e instanceof UygulamaHatasi)) throw e;
        if (!e.yazilarKalir) throw e;
        hata = e;
        return undefined;
      }
    }).catch((e: unknown) => {
      if (e instanceof UygulamaHatasi) { hata = e; return undefined; }
      throw e;
    });
    return sonuc === undefined ? { hata: hata! } : { sonuc };
  }

  async function kisi(kullaniciAdi: string, islemler: string[]): Promise<number> {
    const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_ca_${kullaniciAdi.replace(/-/g, '_')}`]);
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol kurulamadı');
    for (const islem of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol.id, islem]);
    const id = await ortam.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: `ORN Kisi ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, k, rol.id);
      await rolAl(db, yoneticiId, k, yoneticiRolu.id);
      return k;
    });
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
    return id;
  }
  const ayarYaz = (anahtar: string, kisiId: number, zaman: Date) => ortam.sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ($1, 'true'::jsonb, $2, $3)
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`,
    [anahtar, kisiId, zaman]);

  before(async () => {
    ortam = await testVeritabaniKur('logocoreaal');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'ca-yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'ca-yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez.set('ca-yonetici', String(g.headers['set-cookie']).split(';')[0] ?? '');
    acanId = await kisi('ca-acan', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    alanId = await kisi('ca-alan', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    fiyatsizId = await kisi('ca-fiyatsiz', ['siparisler.oku', 'siparisler.yaz']);
    await kisi('ca-okur', ['siparisler.oku', 'siparisler.fiyat-oku']);
    await kisi('ca-satinalma', ['satin-alma.oku', 'satin-alma.yaz']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('CA-', 0) ON CONFLICT DO NOTHING");
    const kart = await sahip.tek<{ no: number; stok_kodu: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ca-1', 'mamul', 'CA-', 1, 'aktif', $1, $2, $2) RETURNING no, stok_kodu`, [JSON.stringify({ id: 'ca-1', com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId]);
    [kartNo, kartKodu] = [kart!.no, kart!.stok_kodu];
    const firma = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: cerez.get('ca-yonetici') ?? '', 'istek-kimligi': randomUUID() },
      payload: { ad: 'ORN alici', tur: 'musteri', logoCariKodu: 'ORN-C-CA' },
    });
    assert.equal(firma.statusCode, 200, firma.body);
    firmaId = (await sahip.tek<{ id: number }>("SELECT id FROM musteri_tedarikci_firma WHERE ad = 'ORN alici'"))!.id;
    // R1 adayı: aynı firmanın açık (taslak) CORE siparişinde aynı kart, miktar 7.
    const yonetici: Kullanici = { id: yoneticiId, ad: 'ORN Yonetici', islemler: [...ISLEMLER] };
    acikNo = (await ortam.vt.tx((db) => taslakSiparisAc(db, yonetici, { firmaId, termin: '2030-12-31', satirlar: [{ malzemeNo: kartNo, miktar: '7' }] }))).no;

    kopru = await sahteKopruAc();
    veri = sahteSatisSiparisiKur(kopru);
    veri.siparisler.push(
      siparis(401, 'ORN-CA-1', '2026-10-10', [satir(4011, kartKodu, { quantity: 12 })]),
      siparis(402, 'ORN-CA-2', '2026-10-11', [satir(4021, 'ORN-YOK-9')]),
      siparis(403, 'ORN-CA-3', '2026-10-12', [satir(4031, kartKodu, { quantity: 7 })]),
      siparis(404, 'ORN-CA-4', '2026-10-13', [satir(4041, kartKodu)], { docode: acikNo }),
      siparis(405, 'ORN-CA-5', '2026-10-14', [satir(4051, kartKodu)]),
      siparis(410, 'ORN-CA-10', '2026-11-28', [satir(4101, kartKodu)]),
    );
    for (const anahtar of ['logo.baglanti', 'logo.satis-siparisi-otomatik-alma']) await ayarYaz(anahtar, acanId, ACILMA);
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('CA-1 tur geçmiş fişi başlığıyla aynaya yazar (salt, neden "CORE\'a al"), içeriğini okumaz; sonraki turda da yeniden okumaz', async () => {
    await tur(SIMDI);
    // Sahte liste from'a göre süzer: anahtardan önceki fişlerin aynada olması listenin baştan istendiğini gösterir.
    for (const ref of [401, 402, 403, 404, 405]) {
      const a = await ayna(ref);
      assert.deepEqual([a?.durum, a?.nedenler, a?.satirlar, a?.core_id], ['salt', [CORE_A_AL_ILETILERI.gecmis], [], null], String(ref));
    }
    assert.equal((await ayna(410))?.durum, 'alindi', 'anahtardan sonraki fiş kendiliğinden alınır');
    for (const no of ['ORN-CA-1', 'ORN-CA-2', 'ORN-CA-3', 'ORN-CA-4', 'ORN-CA-5']) assert.equal(icerikIstekleri(no), 0, no);
    await tur(sonra(31));
    await tur(sonra(62));
    for (const no of ['ORN-CA-1', 'ORN-CA-2', 'ORN-CA-3']) assert.equal(icerikIstekleri(no), 0, `${no} yeniden değerlendirilmez`);
    assert.equal((await ayna(401))?.durum, 'salt');
  });

  test('CA-2 "CORE\'a al": içerik şimdi okunur, sipariş alan kişi adına açılır, satır "alindi"; ikinci basış 409 ve çift kayıt yok', async () => {
    const once = await siparisSayisi();
    const r = await al(401, alanId);
    assert.ok(r.sonuc, r.hata?.message);
    assert.equal(icerikIstekleri('ORN-CA-1'), 1);
    const a = await ayna(401);
    assert.deepEqual([a?.durum, a?.core_id, a?.core_no], ['alindi', r.sonuc.coreId, r.sonuc.coreNo]);
    const c = await ortam.sahip.tek<{ durum: string; olusturan: number }>('SELECT durum, olusturan_id AS olusturan FROM siparisler_siparis WHERE id = $1', [r.sonuc.coreId]);
    assert.deepEqual(c, { durum: 'taslak', olusturan: alanId });
    const iki = await al(401, alanId);
    assert.equal(iki.hata?.kod, 'CAKISMA');
    assert.equal(iki.hata.message, CORE_A_AL_ILETILERI.zatenAlindi(r.sonuc.coreNo));
    assert.equal(await siparisSayisi(), once + 1);
  });

  test('CA-3 (4763) eksikli geçmiş fiş de alınır: sipariş açılmaz, CORE numarası ayrılır, nedeni yazılır; senkron onu artık kendisi tamamlar', async () => {
    const once = await siparisSayisi();
    const r = await al(402, alanId);
    assert.ok(r.sonuc, r.hata?.message);
    assert.equal(r.sonuc.coreId, null);
    const a = await ayna(402);
    assert.deepEqual([a?.durum, a?.nedenler, a?.satirlar.length], ['salt', [LOGODAN_ALMA_ILETILERI.kartYok('ORN-YOK-9')], 1]);
    assert.deepEqual(r.sonuc.nedenler, a?.nedenler);
    const ayrilan = await ortam.sahip.tek<{ no: string }>("SELECT ayrilan_no AS no FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = 402");
    assert.equal(r.sonuc.coreNo, ayrilan?.no);
    assert.equal(await siparisSayisi(), once);
    // İkinci basış yeni numara harcamaz: belge artık geçmiş değildir, senkronun işidir.
    assert.equal((await al(402, alanId)).hata?.message, CORE_A_AL_ILETILERI.gecmisDegil);
    veri.siparisler.find((o) => o['logicalRef'] === 402)!['lines'] = [satir(4021, kartKodu, { quantity: 3 })];
    await ortam.sahip.sorgu("UPDATE logo_ayna SET durum = 'hata' WHERE tur = 'satis-siparisi' AND logo_kayit_no = 402");
    await tur(sonra(200));
    const b = await ayna(402);
    assert.deepEqual([b?.durum, b?.core_no], ['alindi', ayrilan?.no], 'eksiği giderilince aynı numarayla açılır');
  });

  test('CA-4 R1 olası eşleşme: aynı firmanın açık siparişinde aynı kart ve miktar; onaysız ve yanlış numarayla 409, adayın numarasıyla alınır', async () => {
    const once = await siparisSayisi();
    const r = await al(403, alanId);
    assert.equal(r.hata?.kod, 'CAKISMA');
    assert.deepEqual(r.hata.ayrinti, { olasiEslesme: acikNo });
    assert.equal(r.hata.message, CORE_A_AL_ILETILERI.olasi(acikNo));
    assert.equal((await al(403, alanId, 'SS-0000-999')).hata?.kod, 'CAKISMA');
    assert.equal(await siparisSayisi(), once);
    const tamam = await al(403, alanId, acikNo);
    assert.ok(tamam.sonuc, tamam.hata?.message);
    assert.equal((await ayna(403))?.durum, 'alindi');
  });

  test('CA-4b (4763) bir satırı eksik geçmiş fiş tam satırıyla alınır; kalan satır aynada sayılır ve nedeni yazar', async () => {
    veri.siparisler.push(siparis(406, 'ORN-CA-6', '2026-10-15', [satir(4061, kartKodu, { quantity: 9 }), satir(4062, 'ORN-YOK-9')]));
    await tur(sonra(24 * 60 + 5));
    const r = await al(406, alanId);
    assert.ok(r.sonuc, r.hata?.message);
    const a = await ortam.sahip.tek<{ eksik: number; nedenler: string[] }>(
      "SELECT eksik_satir AS eksik, nedenler FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = 406");
    assert.deepEqual([a?.eksik, a?.nedenler.length], [1, 1], JSON.stringify(a));
  });

  test('CA-5 kesin eşleşme (Logo belge no CORE\'da): onay numarasıyla da alınmaz, 409 ve "bekliyor"', async () => {
    const r = await al(404, alanId, acikNo);
    assert.equal(r.hata?.kod, 'CAKISMA');
    const a = await ayna(404);
    assert.equal(a?.durum, 'bekliyor');
    assert.deepEqual(a.nedenler, [CORE_A_AL_ILETILERI.gecmis, SATIS_SIPARISI_ILETILERI.numaraCoreda]);
    assert.equal(a.core_id, null);
  });

  test('CA-6 fiyat görmeyen kişi adına açılmaz; satır kalır, sipariş yok', async () => {
    const once = await siparisSayisi();
    const r = await al(405, fiyatsizId);
    assert.ok(r.hata !== undefined);
    assert.equal(await siparisSayisi(), once);
    assert.equal((await ayna(405))?.core_id, null);
  });

  test('CA-7 anahtardan sonraki fiş, bilinmeyen satır, köprüsüz sunucu ve elle alınmayan tür reddedilir', async () => {
    assert.equal((await al(410, alanId)).hata?.message, CORE_A_AL_ILETILERI.zatenAlindi((await ayna(410))!.core_no!));
    await ortam.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, cari_kodu, cari_adi, net, para_birimi, durum, nedenler, satirlar, ilk_gorulme, son_deneme)
       SELECT tur, firma, donem, 411, 'ORN-CA-11', '2026-11-29', cari_kodu, cari_adi, net, para_birimi, 'salt', '{"ORN eksik"}', '[]'::jsonb, now(), now()
         FROM logo_ayna WHERE tur = 'satis-siparisi' AND logo_kayit_no = 410`);
    assert.equal((await al(411, alanId)).hata?.message, CORE_A_AL_ILETILERI.gecmisDegil);
    assert.equal((await al(999, alanId)).hata?.kod, 'BULUNAMADI');
    await assert.rejects(ortam.vt.tx((db) => coreaAl(db, null, 'satis-siparisi', 405, { kisiId: alanId, onay: null, simdi: SIMDI })),
      (h: unknown) => h instanceof UygulamaHatasi && h.message === CORE_A_AL_ILETILERI.kopruYok);
    await assert.rejects(ortam.vt.tx((db) => coreaAl(db, istemci(), 'tanimsiz-tur' as never, 405, { kisiId: alanId, onay: null, simdi: SIMDI })),
      (h: unknown) => h instanceof UygulamaHatasi && h.message === CORE_A_AL_ILETILERI.turYok);
  });

  test('CA-8 uç: yazma ve fiyat görme ister (satın almacı ve okur 403); geçersiz parametre 400; köprü tanımsız test sunucusunda 409', async () => {
    const iste = (kim: string, yol: string, payload: object = {}) => app.inject({
      method: 'POST', url: `/api/logo/ayna/${yol}/al`, headers: { cookie: cerez.get(kim) ?? '', 'istek-kimligi': randomUUID() }, payload,
    });
    assert.equal((await iste('ca-okur', 'satis-siparisi/405')).statusCode, 403);
    assert.equal((await iste('ca-satinalma', 'satis-siparisi/405')).statusCode, 403);
    assert.equal((await iste('ca-fiyatsiz', 'satis-siparisi/405')).statusCode, 403);
    assert.equal((await iste('ca-alan', 'satis-siparisi/0')).statusCode, 400);
    assert.equal((await iste('ca-alan', 'bilinmeyen/405')).statusCode, 400);
    const c = await iste('ca-alan', 'satis-siparisi/405', { onay: null });
    assert.equal(c.statusCode, 409, c.body);
    assert.equal(c.json<{ mesaj: string }>().mesaj, CORE_A_AL_ILETILERI.kopruYok);
  });

  test('CA-9 açık kayıt eşleşmesi: kalemlerden biri yeter, en yeni açık aday; iptal ya da arşivli sipariş aday olmaz; teklif ayrı tablodan', async () => {
    const eslesme = (miktar: string) => ortam.vt.tx((db) => acikSiparisEslesmesi(db, firmaId, [{ malzemeNo: kartNo, miktar: '1' }, { malzemeNo: kartNo, miktar }]));
    const yeni = (await ayna(403))!.core_no;
    assert.equal(await eslesme('7'), yeni, 'en yeni açık aday');
    assert.equal(await eslesme('8'), null);
    assert.equal(await ortam.vt.tx((db) => acikSiparisEslesmesi(db, firmaId, [])), null);
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'iptal', iptal_nedeni = 'ORN neden' WHERE no = $1", [yeni]);
    assert.equal(await eslesme('7'), acikNo, 'iptal aday olmaz; sıradaki açık aday gelir');
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'iptal', iptal_nedeni = 'ORN neden', arsiv_an = now(), arsivleyen_id = $2 WHERE no = $1", [acikNo, yoneticiId]);
    assert.equal(await eslesme('7'), null, 'iptal ve arşivli aday olmaz');
    assert.equal(await ortam.vt.tx((db) => acikTeklifEslesmesi(db, firmaId, [{ malzemeNo: kartNo, miktar: '7' }])), null);
  });
});
