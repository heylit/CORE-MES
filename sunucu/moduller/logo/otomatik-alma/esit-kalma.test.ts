import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoAynaAlCevabi, LogoOtomatikAlmaTuru } from '#paylasilan/sozlesme/logo.ts';
import type { LogoBagAdaylariCevabi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { sahteBelgeIcerigiKur } from '../sahte-belge-icerigi.ts';
import type { SahteBelgeIcerigi } from '../sahte-belge-icerigi.ts';
import { sahteDegisenlerKur } from '../sahte-degisenler.ts';
import type { SahteDegisenler } from '../sahte-degisenler.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { sahteSatinAlmaSiparisiKur } from '../sahte-satin-alma-siparisi.ts';
import type { SahteSatinAlma } from '../sahte-satin-alma-siparisi.ts';
import { sahteSatisSiparisiKur } from '../sahte-satis-siparisi.ts';
import type { SahteSatisVerisi } from '../sahte-satis-siparisi.ts';
import { LOGO_IPTAL_ILETILERI } from './fark-kurallari.ts';
import { CIFT_SAYIM_ILETILERI, SATIS_SIPARISI_ILETILERI } from './kurallar.ts';
import { SATIN_ALMA_SIPARISI_TURU } from './satin-alma-siparisi.ts';
import { SATIS_SIPARISI_TURU } from './satis-siparisi.ts';
import { turuCalistir } from './servis.ts';

// 4763 S5: sipariş olmuş belge Logo'da değişince, iptal edilince ya da silinince CORE siparişi ezilmez; çift sayım şüphesinde karar kişinindir.
// Köprü 127.0.0.1'deki sahte yardımcıdır. Saat sabittir (turlar ileri verilir). Veri uydurmadır (ORN-, EK-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const GUN = 24 * 60;
const CARI = 'ORN-C-EK';
const TEDARIKCI = 'ORN-T-EK';
const ONAYLI_ENGELI = 'sipariş onaylı; iptaline CORE\'da karar verilir.';
interface Satir { ref: number; kod: string; miktar?: number; fiyat?: number; termin?: string | null }

describe('4763 S5: Logo ile eşit kalma ve çift sayım kararı (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let satis: SahteSatisVerisi;
  let alis: SahteSatinAlma;
  let belge: SahteBelgeIcerigi;
  let degisen: SahteDegisenler;
  let acanId = 0;
  let kod = '';
  let mamul = '';
  let dakika = 0;
  const cerez = new Map<string, string>();

  // Her tur bir öncekinden sonra koşar; değişme zamanı da turla ilerler.
  const an = (): Date => new Date(SIMDI.getTime() + dakika * 60_000);
  const tur = async (t: LogoOtomatikAlmaTuru, ileri = 5): Promise<void> => {
    dakika += ileri;
    const k = t === 'satis-siparisi' ? SATIS_SIPARISI_TURU : SATIN_ALMA_SIPARISI_TURU;
    await turuCalistir(ortam.vt, kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 }), k, acanId, ACILMA, an());
  };
  const degisti = (t: 'satis-siparisi' | 'satin-alma-siparisi', ref: number, ek: object = {}): void => {
    const c = t === 'satis-siparisi' ? CARI : TEDARIKCI;
    degisen.basliklar[t].push({
      logicalRef: ref, number: `ORN-EK-${String(ref)}`, date: '2026-11-25', arpCode: c, arpName: null, currencyType: 0, netAmount: 1000, status: 4, cancelled: false,
      modifiedAt: new Date(an().getTime() + 60_000).toISOString(), ...ek,
    });
  };
  const satisSatiri = (x: Satir) => ({
    logicalRef: x.ref, lineNo: 1, type: 0, code: x.kod, unitCode: 'ADET', quantity: x.miktar ?? 10, shippedQuantity: 0, closed: false, cancelled: false,
    price: x.fiyat ?? 100, total: 1000, vatRate: 20, dueDate: x.termin === undefined ? '2026-12-20' : x.termin, dispatches: [],
  });
  const satisEkle = (ref: number, satirlar: Satir[], ek: object = {}): Record<string, unknown> => {
    const o: Record<string, unknown> = {
      logicalRef: ref, number: `ORN-EK-${String(ref)}`, date: '2026-11-25', docode: null, customerOrderNo: `ORN-PO-${String(ref)}`, arpCode: CARI, status: 4, cancelled: false,
      currencyType: 0, rate: 0, grossTotal: 1000, totalDiscounts: 0, totalVat: 200, netTotal: 1000, currencyNet: 0, sourceIndex: 0, paymentPlan: null, project: null,
      modifiedAt: '2026-11-25T10:00:00.000+03:00', lines: satirlar.map(satisSatiri), ...ek,
    };
    satis.siparisler.push(o);
    return o;
  };
  const alisSil = (ref: number): void => {
    for (const d of [alis.basliklar, belge.belgeler]) { const i = d.findIndex((x) => x['logicalRef'] === ref); if (i >= 0) d.splice(i, 1); }
  };
  // Seçilen CORE belgesinin gönderimi (ilk ya da yinelenen) sürerken bağlama reddedilir; sonucu bilinmeden bitince açılır.
  const gonderimSururken = async (belgeTuru: string, no: number, bagla: () => ReturnType<typeof iste>): Promise<void> => {
    await ortam.sahip.sorgu("INSERT INTO logo_giden (belge_turu, belge_no, islem, niyet_zamani) VALUES ($1, $2, 'gonder', $3)", [belgeTuru, no, SIMDI]);
    const kapali = async () => {
      const r = await bagla();
      assert.deepEqual([r.statusCode, r.json<{ mesaj: string }>().mesaj], [409, CIFT_SAYIM_ILETILERI.gonderiliyor]);
    };
    const denemeBitti = (an: Date) => ortam.sahip.sorgu(
      "UPDATE logo_giden SET son_sonuc = 'belirsiz', son_deneme = $3, son_hata = 'ORN' WHERE belge_turu = $1 AND belge_no = $2", [belgeTuru, no, an]);
    await kapali();
    await denemeBitti(new Date(SIMDI.getTime() - 60_000));
    await kapali();
    await denemeBitti(SIMDI);
  };
  const alisYaz = (ref: number, satirlar: Satir[], ek: object = {}): void => {
    alisSil(ref);
    const ortak = { logicalRef: ref, number: `ORN-EK-${String(ref)}`, date: '2026-11-25', arpCode: TEDARIKCI, cancelled: false, currencyType: 0, status: 4, ...ek };
    alis.basliklar.push({ ...ortak, grossTotal: 1000, netTotal: 1200 });
    belge.belgeler.push({
      type: 'satin-alma-siparisi', ...ortak, docNumber: null, arpName: 'ORN tedarikci', paymentPlanCode: null, projectCode: null, rate: 0, grossTotal: 1000, totalDiscounts: 0,
      totalVat: 200, netTotal: 1200,
      lines: satirlar.map((x) => ({ logicalRef: x.ref, code: x.kod, name: 'ORN mil', amount: x.miktar ?? 10, unitCode: 'adet', price: x.fiyat ?? 100, total: 1000, vatRate: 20, meetAmount: 0, lineType: 0 })),
    });
    kopru.disSiparisler.set(ortak.number, {
      logicalRef: ref, number: ortak.number, date: ortak.date, arpCode: TEDARIKCI, currencyType: 0, rate: 0, status: 4, cancelled: false,
      lines: satirlar.map((x) => ({ logicalRef: x.ref, type: 0, code: x.kod, name: 'ORN mil', quantity: x.miktar ?? 10, unitCode: 'adet', price: x.fiyat ?? 100, currencyPrice: null, vatRate: 20,
        dueDate: x.termin === undefined ? '2026-12-20' : x.termin, description: null, closed: false })),
    } as never);
  };
  interface Ayna { durum: string; core_id: number; core_no: string; nedenler: string[]; ayrilan_no: string | null; yok: boolean; uyari: string | null; farklar: { alan: string; eski: string | null; yeni: string | null }[]; onaylayan: number | null; eski: boolean }
  const ayna = async (t: LogoOtomatikAlmaTuru, ref: number): Promise<Ayna> => (await ortam.sahip.tek<Ayna>(
    `SELECT durum, core_id, core_no, nedenler, ayrilan_no, logoda_yok AS yok, logo_iptal_uyarisi AS uyari, logo_farklari AS farklar, cift_sayim_onaylayan AS onaylayan, icerik_eski AS eski
       FROM logo_ayna WHERE tur = $1 AND logo_kayit_no = $2`, [t, ref]))!;
  const farki = async (t: LogoOtomatikAlmaTuru, ref: number) => (await ayna(t, ref)).farklar.map((f) => [f.alan, f.eski, f.yeni]);
  const siparis = async (ref: number) => (await ortam.sahip.tek<{ id: number; durum: string; termin: string | null; surum: number; neden: string | null; musteri_no: string | null; aciklama: string | null }>(
    'SELECT id, durum, termin::text, surum, iptal_nedeni AS neden, musteri_siparis_no AS musteri_no, aciklama FROM siparisler_siparis WHERE id = $1', [(await ayna('satis-siparisi', ref)).core_id]))!;
  const kalemler = async (ref: number) => ortam.sahip.sorgu<{ miktar: string; fiyat: string | null; termin: string | null }>(
    'SELECT miktar::float8::text AS miktar, birim_fiyat::float8::text AS fiyat, termin::text FROM siparisler_siparis_satiri WHERE siparis_id = $1 ORDER BY sira', [(await ayna('satis-siparisi', ref)).core_id]);
  const alim = async (ref: number) => (await ortam.sahip.tek<{ id: number; talep_id: string; talep: string; termin: string | null; satirlar: (string | null)[]; logo_iptal: string | null; neden: string }>(
    `SELECT p.id, p.talep_id, t.durum AS talep, p.beklenen_teslim::text AS termin, p.logo_iptal_durumu AS logo_iptal, t.iptal_nedeni AS neden,
            ARRAY(SELECT s.beklenen_teslim::text FROM satin_alma_siparis_satiri s WHERE s.talep_id = p.talep_id ORDER BY s.id) AS satirlar
       FROM satin_alma_siparis p JOIN satin_alma_talep t ON t.id = p.talep_id WHERE p.id = $1`, [(await ayna('satin-alma-siparisi', ref)).core_id]))!;
  const iste = (kim: string, yontem: 'GET' | 'POST', yol: string, payload: object = {}) => app.inject({
    method: yontem, url: `/api/logo/ayna/${yol}`, headers: { cookie: cerez.get(kim) ?? '', 'istek-kimligi': randomUUID() }, ...(yontem === 'POST' ? { payload } : {}),
  });

  before(async () => {
    ortam = await testVeritabaniKur('logoesitkalma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'ek-yonetici', parola: PAROLA }));
    const giris = async (ad: string): Promise<void> => {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      cerez.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    };
    await giris('ek-yonetici');
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const kisi = async (ad: string, islemler: string[]): Promise<number> => {
      const rol = await ortam.vt.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad.replaceAll('-', '_')}`]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol!.id, i]);
      const id = await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `ORN Kisi ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, yoneticiId, k, rol!.id);
        await rolAl(db, yoneticiId, k, yoneticiRolu!.id);
        return k;
      });
      await giris(ad);
      return id;
    };
    acanId = await kisi('ek-acan', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku', 'satin-alma.oku', 'satin-alma.yaz']);
    await kisi('ek-fiyatsiz', ['siparisler.oku', 'siparisler.yaz']);
    await kisi('ek-satin-alma-okur', ['siparisler.oku', 'siparisler.yaz', 'satin-alma.oku']);
    await kisi('ek-okur', ['siparisler.oku', 'siparisler.fiyat-oku', 'satin-alma.oku']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EK-', 0) ON CONFLICT DO NOTHING");
    const kart = async (sira: number, tur: string): Promise<string> => (await sahip.tek<{ stok_kodu: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($3, $4, 'EK-', $5, 'aktif', $1, $2, $2) RETURNING stok_kodu`,
      [JSON.stringify({ id: `ek-${String(sira)}`, com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId, `ek-${String(sira)}`, tur, sira]))!.stok_kodu;
    [kod, mamul] = [await kart(1, 'hammadde'), await kart(2, 'mamul')];
    for (const [ad, turu, logoCariKodu] of [['ORN alici', 'musteri', CARI], ['ORN alici iki', 'musteri', 'ORN-C-E2'], ['ORN tedarikci', 'tedarikci', TEDARIKCI]]) {
      const f = await app.inject({
        method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: cerez.get('ek-yonetici') ?? '', 'istek-kimligi': randomUUID() }, payload: { ad, tur: turu, logoCariKodu },
      });
      assert.equal(f.statusCode, 200, f.body);
    }
    kopru = await sahteKopruAc();
    satis = sahteSatisSiparisiKur(kopru);
    alis = sahteSatinAlmaSiparisiKur(kopru);
    belge = sahteBelgeIcerigiKur(kopru);
    degisen = sahteDegisenlerKur(kopru);
    for (const anahtar of ['logo.baglanti', 'logo.satis-siparisi-otomatik-alma', 'logo.satin-alma-siparisi-otomatik-alma']) {
      await sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ($1, 'true'::jsonb, $2, $3)
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`, [anahtar, acanId, ACILMA]);
    }
    // Listede hep duran belge: boş liste silinme sayılmaz.
    satisEkle(700, [{ ref: 7001, kod: mamul }]);
    alisYaz(800, [{ ref: 8001, kod }]);
    await tur('satis-siparisi');
    await tur('satin-alma-siparisi');
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  const eksik = async (kim: string, t: string, id: number) => (await iste(kim, 'GET', `${t}/siparis/${String(id)}/eksik`)).json<SiparisinLogoEksigiCevabi>();

  test('EK-1 Logo\'da miktar ve fiyat değişince sipariş değişmez, fark yazılır; fiyatı görmeyen değeri görmez; "Gördüm" farkı kapatır', async () => {
    const o = satisEkle(701, [{ ref: 7011, kod: mamul }]);
    await tur('satis-siparisi');
    const once = [await siparis(701), await kalemler(701)];
    o['lines'] = [satisSatiri({ ref: 7011, kod: mamul, miktar: 12, fiyat: 90 })];
    degisti('satis-siparisi', 701);
    await tur('satis-siparisi');
    assert.deepEqual([await siparis(701), await kalemler(701)], once, 'sipariş aynen durur');
    assert.deepEqual(await farki('satis-siparisi', 701), [['miktar', '10', '12'], ['fiyat', '100', '90']]);
    const id = (once[0] as { id: number }).id;
    const gorur = (await eksik('ek-acan', 'satis-siparisi', id));
    assert.deepEqual([gorur.eksik, gorur.fark?.farklar.map((f) => [f.kod, f.alan, f.eski, f.yeni])], [null, [[mamul, 'miktar', '10', '12'], [mamul, 'fiyat', '100', '90']]]);
    assert.deepEqual((await eksik('ek-fiyatsiz', 'satis-siparisi', id)).fark?.farklar.map((f) => [f.alan, f.eski, f.yeni]), [['miktar', '10', '12'], ['fiyat', null, null]]);
    // Ekran açıkken belge yeniden değişti: eski anla kapatılmaz.
    o['lines'] = [satisSatiri({ ref: 7011, kod: mamul, miktar: 14, fiyat: 90 })];
    degisti('satis-siparisi', 701);
    await tur('satis-siparisi');
    const yol = `satis-siparisi/siparis/${String(id)}/fark-goruldu`;
    const eski = await iste('ek-acan', 'POST', yol, { okuma: gorur.fark!.okuma });
    assert.deepEqual([eski.statusCode, eski.json<{ mesaj: string }>().mesaj], [409, CIFT_SAYIM_ILETILERI.farkDegisti]);
    const yeni = (await eksik('ek-acan', 'satis-siparisi', id)).fark!;
    assert.deepEqual(yeni.farklar.map((f) => f.yeni), ['14', '90']);
    assert.equal((await iste('ek-okur', 'POST', yol, { okuma: yeni.okuma })).statusCode, 403);
    const tamam = await iste('ek-acan', 'POST', yol, { okuma: yeni.okuma });
    assert.deepEqual([tamam.statusCode, tamam.json()], [200, { fark: null, eksik: null }]);
    assert.deepEqual([await siparis(701), await kalemler(701)], once);
  });

  test('EK-2 Logo\'da sonradan girilen termin taslağın boş terminine yazılır; dolu termin ve onaylı sipariş değişmez, farkı görünür', async () => {
    const [a, b, c] = [
      satisEkle(711, [{ ref: 7111, kod: mamul, termin: null }]), satisEkle(712, [{ ref: 7121, kod: mamul, termin: '2026-12-20' }]), satisEkle(713, [{ ref: 7131, kod: mamul, termin: null }]),
    ];
    await tur('satis-siparisi');
    assert.deepEqual([(await siparis(711)).termin, (await kalemler(711))[0]?.termin], [null, null]);
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'onayli', onaylayan_id = $2, onay_zamani = now() WHERE id = $1", [(await siparis(713)).id, acanId]);
    for (const [o, ref] of [[a, 711], [b, 712], [c, 713]] as const) {
      o['lines'] = [satisSatiri({ ref: ref * 10 + 1, kod: mamul, termin: '2027-01-15' })];
      degisti('satis-siparisi', ref);
    }
    await tur('satis-siparisi');
    assert.deepEqual([(await siparis(711)).termin, (await kalemler(711))[0]?.termin, await farki('satis-siparisi', 711)], ['2027-01-15', '2027-01-15', []]);
    assert.deepEqual([(await kalemler(712))[0]?.termin, await farki('satis-siparisi', 712)], ['2026-12-20', [['termin', '2026-12-20', '2027-01-15']]]);
    assert.deepEqual([(await kalemler(713))[0]?.termin, await farki('satis-siparisi', 713)], [null, [['termin', null, '2027-01-15']]]);
  });

  test('EK-3 Logo\'da iptal: bağsız taslak iptal olur; onaylı sipariş kalır ve uyarı verir, iptal Logo\'da geri alınınca uyarı kalkar', async () => {
    const [a, b] = [satisEkle(721, [{ ref: 7211, kod: mamul }]), satisEkle(722, [{ ref: 7221, kod: mamul }])];
    await tur('satis-siparisi');
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'onayli', onaylayan_id = $2, onay_zamani = now() WHERE id = $1", [(await siparis(722)).id, acanId]);
    for (const [o, ref] of [[a, 721], [b, 722]] as const) { o['cancelled'] = true; degisti('satis-siparisi', ref, { cancelled: true }); }
    await tur('satis-siparisi');
    const s1 = await siparis(721);
    assert.deepEqual([s1.durum, s1.neden, (await ayna('satis-siparisi', 721)).uyari], ['iptal', LOGO_IPTAL_ILETILERI.iptal, null]);
    const uyari = LOGO_IPTAL_ILETILERI.kaldi('satis-siparisi', LOGO_IPTAL_ILETILERI.iptal, ONAYLI_ENGELI);
    assert.deepEqual([(await siparis(722)).durum, (await ayna('satis-siparisi', 722)).uyari], ['onayli', uyari]);
    assert.equal((await eksik('ek-okur', 'satis-siparisi', (await siparis(722)).id)).fark?.iptal, uyari);
    b['cancelled'] = false;
    degisti('satis-siparisi', 722);
    await tur('satis-siparisi');
    assert.equal((await ayna('satis-siparisi', 722)).uyari, null);
    const iz = await ortam.sahip.tek<{ kisi_id: number }>("SELECT kisi_id FROM denetim_kaydi WHERE yol = '/is/logo-senkron' AND govde->>'islem' = 'iptal' AND govde->>'siparisId' = $1", [String(s1.id)]);
    assert.equal(iz?.kisi_id, acanId, 'senkronu açan kişi adına, iziyle');
  });

  test('EK-4 Logo\'da silinme günlük tam okumada görülür; listede eksik gelen ama Logo\'da duran belgenin siparişine dokunulmaz', async () => {
    for (const ref of [731, 732, 733, 734]) satisEkle(ref, [{ ref: ref * 10 + 1, kod: mamul }]);
    await tur('satis-siparisi');
    await ortam.sahip.sorgu("UPDATE siparisler_siparis SET durum = 'onayli', onaylayan_id = $2, onay_zamani = now() WHERE id = $1", [(await siparis(732)).id, acanId]);
    const cikar = (ref: number) => satis.siparisler.splice(satis.siparisler.findIndex((o) => o['logicalRef'] === ref), 1)[0]!;
    cikar(731); cikar(732);
    // 733 listeye düşmez (tarihi okuma aralığının dışında döner) ama içeriği Logo'da durur.
    const o733 = satis.siparisler.find((o) => o['logicalRef'] === 733)!;
    o733['date'] = '1999-01-01';
    // 734 de listeye düşmez ve içeriği okunamaz (aynı numarada iki kayıt): okunamayan belge silinmiş sayılmaz.
    const o734 = satis.siparisler.find((o) => o['logicalRef'] === 734)!;
    o734['date'] = '1999-01-01';
    const ikiz = { ...o734, logicalRef: 7349 };
    satis.siparisler.push(ikiz);
    await tur('satis-siparisi');
    assert.equal((await siparis(731)).durum, 'taslak', 'artımlı turda silinme aranmaz');
    await tur('satis-siparisi', GUN + 1);
    assert.deepEqual([(await siparis(731)).durum, (await siparis(731)).neden, (await ayna('satis-siparisi', 731)).yok], ['iptal', LOGO_IPTAL_ILETILERI.silindi, true]);
    assert.deepEqual([(await siparis(732)).durum, (await ayna('satis-siparisi', 732)).uyari],
      ['onayli', LOGO_IPTAL_ILETILERI.kaldi('satis-siparisi', LOGO_IPTAL_ILETILERI.silindi, ONAYLI_ENGELI)]);
    assert.deepEqual([(await siparis(733)).durum, (await ayna('satis-siparisi', 733)).yok, (await ayna('satis-siparisi', 733)).uyari], ['taslak', false, null]);
    assert.deepEqual([(await siparis(734)).durum, (await ayna('satis-siparisi', 734)).yok, (await ayna('satis-siparisi', 734)).uyari], ['taslak', false, null]);
    const icerikIstegi = () => kopru.istekler.filter((i) => i.yol === '/api/SalesOrder/ORN-EK-732/content').length;
    const once = icerikIstegi();
    await tur('satis-siparisi', GUN + 1);
    assert.equal(icerikIstegi(), once, 'silindiği yazılan belge her gün yeniden sorulmaz');
    satis.siparisler.splice(satis.siparisler.indexOf(ikiz), 1);
    o733['date'] = '2026-11-25';
    o734['date'] = '2026-11-25';
  });

  test('EK-5 değişen belgenin içeriği o tur okunamazsa sonraki tur yeniden okunur ve fark yazılır', async () => {
    const o = satisEkle(741, [{ ref: 7411, kod: mamul }]);
    await tur('satis-siparisi');
    o['lines'] = [satisSatiri({ ref: 7411, kod: mamul, miktar: 6 })];
    const kopya = { ...o, logicalRef: 7419 };
    satis.siparisler.push(kopya);
    degisti('satis-siparisi', 741);
    satis.siparisler.splice(satis.siparisler.indexOf(kopya), 1);
    o['number'] = 'ORN-EK-BASKA';
    await tur('satis-siparisi');
    assert.deepEqual([(await ayna('satis-siparisi', 741)).eski, await farki('satis-siparisi', 741)], [true, []]);
    o['number'] = 'ORN-EK-741';
    await tur('satis-siparisi');
    assert.deepEqual([(await ayna('satis-siparisi', 741)).eski, await farki('satis-siparisi', 741)], [false, [['miktar', '10', '6']]]);
    assert.deepEqual((await kalemler(741)).map((k) => k.miktar), ['10']);
  });

  test('EK-6 çift sayım şüphesi: "yeni sipariş olarak al" kişiyle yazılır, kullanılmış müşteri numarası boş kalır; yetkisiz ve şüphesiz belge reddedilir', async () => {
    satisEkle(751, [{ ref: 7511, kod: mamul }]);
    satisEkle(752, [{ ref: 7521, kod: mamul }, { ref: 7522, kod: 'ORN-YOK-9' }], { customerOrderNo: 'ORN-PO-751' });
    await tur('satis-siparisi');
    const once = await ayna('satis-siparisi', 752);
    assert.deepEqual([once.durum, once.ayrilan_no], ['bekliyor', null]);
    assert.equal((await iste('ek-okur', 'POST', 'satis-siparisi/752/yeni-siparis')).statusCode, 403);
    assert.equal((await iste('ek-fiyatsiz', 'POST', 'satis-siparisi/752/yeni-siparis')).statusCode, 403);
    const r = await iste('ek-acan', 'POST', 'satis-siparisi/752/yeni-siparis');
    assert.equal(r.statusCode, 200, r.body);
    const c = r.json<LogoAynaAlCevabi>();
    const a = await ayna('satis-siparisi', 752);
    assert.deepEqual([a.durum, a.core_id, a.core_no, a.onaylayan], ['alindi', c.coreId, c.coreNo, acanId]);
    const s = await siparis(752);
    assert.deepEqual([s.durum, s.musteri_no], ['taslak', null]);
    assert.ok(s.aciklama?.includes(CIFT_SAYIM_ILETILERI.musteriNoBos('ORN-PO-751', (await ayna('satis-siparisi', 751)).core_no)), s.aciklama ?? '');
    const iki = await iste('ek-acan', 'POST', 'satis-siparisi/752/yeni-siparis');
    assert.equal(iki.statusCode, 409);
    assert.equal((await iste('ek-acan', 'POST', 'satis-siparisi/9999/yeni-siparis')).statusCode, 404);
    // Şüpheli olmayan bekleyen belge (öneri) bu yolla alınmaz.
    satisEkle(754, [{ ref: 7541, kod: mamul }], { status: 1 });
    await tur('satis-siparisi');
    for (const [yol, govde] of [['yeni-siparis', {}], ['bagla', { siparisId: c.coreId }]] as const) {
      const ret = await iste('ek-acan', 'POST', `satis-siparisi/754/${yol}`, govde);
      assert.deepEqual([ret.statusCode, ret.json<{ mesaj: string }>().mesaj], [409, CIFT_SAYIM_ILETILERI.supheYok]);
    }
    // Firması eksik belgede karar kalır: numara ayrılır, sonraki değerlendirme şüpheyi yeniden sormaz.
    satisEkle(753, [{ ref: 7531, kod: mamul }], { docode: c.coreNo, status: 1 });
    await tur('satis-siparisi');
    assert.deepEqual((await ayna('satis-siparisi', 753)).nedenler, [SATIS_SIPARISI_ILETILERI.numaraCoreda]);
    const b = (await iste('ek-acan', 'POST', 'satis-siparisi/753/yeni-siparis')).json<LogoAynaAlCevabi>();
    assert.deepEqual([b.coreId, b.nedenler], [null, [SATIS_SIPARISI_ILETILERI.oneri]]);
    satis.siparisler.find((o) => o['logicalRef'] === 753)!['status'] = 4;
    degisti('satis-siparisi', 753);
    await tur('satis-siparisi', 31);
    assert.deepEqual([(await ayna('satis-siparisi', 753)).durum, (await ayna('satis-siparisi', 753)).core_no], ['alindi', b.coreNo]);
  });

  test('EK-7 "var olanla bağla": yalnız aynı firmanın Logo kaydı olmayan siparişi; bağlanan belge ikinci sipariş açmaz, sipariş değişmez', async () => {
    const siparisAc = async (firma: string) => ortam.sahip.tek<{ id: number; no: string }>(
      `INSERT INTO siparisler_siparis (no, firma_id, siparis_tarihi, termin, para_birimi, kdv_orani, durum, olusturan_id, guncelleyen_id)
       SELECT $1, f.id, '2026-11-20', '2026-12-20', 'TRY', 20, 'taslak', $2, $2 FROM musteri_tedarikci_firma f WHERE f.ad = $3 RETURNING id, no`, [`ORN-CORE-${firma.length}`, acanId, firma]);
    const [ayni, baska] = [(await siparisAc('ORN alici'))!, (await siparisAc('ORN alici iki'))!];
    satisEkle(761, [{ ref: 7611, kod: mamul }], { docode: ayni.no });
    satisEkle(762, [{ ref: 7621, kod: mamul }], { docode: ayni.no });
    await tur('satis-siparisi');
    assert.equal((await ayna('satis-siparisi', 761)).durum, 'bekliyor');
    assert.equal((await iste('ek-okur', 'GET', 'satis-siparisi/761/bag-adaylari')).statusCode, 403);
    const adaylar = (await iste('ek-acan', 'GET', 'satis-siparisi/761/bag-adaylari')).json<LogoBagAdaylariCevabi>().adaylar;
    assert.deepEqual(adaylar.map((x) => x.siparisId), [ayni.id], 'başka firmanın ve Logo kaydı olanların hiçbiri aday değil');
    assert.equal((await iste('ek-acan', 'POST', 'satis-siparisi/761/bagla', { siparisId: baska.id })).statusCode, 409);
    const sayi = async () => (await ortam.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_siparis'))!.n;
    const once = await sayi();
    assert.equal((await iste('ek-fiyatsiz', 'POST', 'satis-siparisi/761/bagla', { siparisId: 1 })).statusCode, 403);
    // Sipariş onaylanıp sırasına girmiş: gönderimi sürerken bağlanmaz.
    const teklifId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_teklif (no, firma_id, baslik, olusturan_id) SELECT 'ORN-TK-761', firma_id, 'ORN teklif', $2 FROM siparisler_siparis WHERE id = $1 RETURNING id`, [ayni.id, acanId]))!.id;
    await ortam.sahip.sorgu('INSERT INTO siparisler_teklif_surumu (teklif_id, surum_no, olusturan_id) VALUES ($1, 1, $2)', [teklifId, acanId]);
    const sira = (await ortam.sahip.tek<{ id: number }>("INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, siparis_id) VALUES ('siparis', $1, 1, $2) RETURNING id", [teklifId, ayni.id]))!;
    await gonderimSururken('siparisler-siparisi', sira.id, () => iste('ek-acan', 'POST', 'satis-siparisi/761/bagla', { siparisId: ayni.id }));
    assert.equal((await ayna('satis-siparisi', 761)).durum, 'bekliyor');
    const r = await iste('ek-acan', 'POST', 'satis-siparisi/761/bagla', { siparisId: ayni.id });
    assert.deepEqual([r.statusCode, r.json()], [200, { coreId: ayni.id, coreNo: ayni.no }]);
    const a = await ayna('satis-siparisi', 761);
    assert.deepEqual([a.durum, a.core_id, a.onaylayan], ['bagli', ayni.id, acanId]);
    assert.equal((await iste('ek-acan', 'POST', 'satis-siparisi/762/bagla', { siparisId: ayni.id })).statusCode, 409, 'bağlı siparişe ikinci belge bağlanmaz');
    await tur('satis-siparisi', 31);
    assert.deepEqual([await sayi(), (await ayna('satis-siparisi', 761)).durum], [once, 'bagli']);
  });

  test('EK-8 satın alma: fark yazılır, boş termin satıra ve siparişe dolar; kalem, miktar ve fiyat değişmez', async () => {
    alisYaz(811, [{ ref: 8111, kod, termin: null }]);
    await tur('satin-alma-siparisi');
    assert.deepEqual([(await alim(811)).termin, (await alim(811)).satirlar], [null, [null]]);
    alisYaz(811, [{ ref: 8111, kod, miktar: 8, fiyat: 110, termin: '2027-01-10' }]);
    degisti('satin-alma-siparisi', 811);
    await tur('satin-alma-siparisi');
    const p = await alim(811);
    assert.deepEqual([p.termin, p.satirlar, await farki('satin-alma-siparisi', 811)], ['2027-01-10', ['2027-01-10'], [['miktar', '10', '8'], ['fiyat', '100', '110']]]);
    const satir = await ortam.sahip.tek<{ m: string; f: string }>(
      'SELECT s.miktar::float8::text AS m, t.birim_fiyat::float8::text AS f FROM satin_alma_siparis_satiri s JOIN satin_alma_teklif_satiri t USING (talep_id, teklif_id, kalem_id) WHERE s.talep_id = $1', [p.talep_id]);
    assert.deepEqual(satir, { m: '10', f: '100' });
    // Satın almayı okuyan ama yazamayan kişi uyarıyı görür, kapatamaz.
    const uyari = (await eksik('ek-acan', 'satin-alma-siparisi', p.id)).fark!;
    assert.equal((await iste('ek-satin-alma-okur', 'POST', `satin-alma-siparisi/siparis/${String(p.id)}/fark-goruldu`, { okuma: uyari.okuma })).statusCode, 403);
    // Terminlerin okunamadığı turda bilinen terminler ezilmez: sonraki turda değişen termin yine fark olur.
    alisYaz(811, [{ ref: 8111, kod, miktar: 8, fiyat: 110, termin: '2027-02-20' }]);
    const dis = kopru.disSiparisler.get('ORN-EK-811')!;
    kopru.disSiparisler.delete('ORN-EK-811');
    degisti('satin-alma-siparisi', 811);
    await tur('satin-alma-siparisi');
    assert.deepEqual((await farki('satin-alma-siparisi', 811)).map(([alan]) => alan), ['miktar', 'fiyat']);
    kopru.disSiparisler.set('ORN-EK-811', dis);
    degisti('satin-alma-siparisi', 811);
    await tur('satin-alma-siparisi');
    assert.deepEqual((await farki('satin-alma-siparisi', 811)).at(-1), ['termin', '2027-01-10', '2027-02-20']);
    // Belge yine değişti ama içeriği o tur okunamadı. O sırada açılan ekran, sonraki turda bulunan farkı "Gördüm" ile kapatamaz.
    alisYaz(811, [{ ref: 8111, kod, miktar: 3, fiyat: 250, termin: '2027-02-20' }]);
    const okunmaz = belge.belgeler.find((x) => x['logicalRef'] === 811)!;
    const satirlar = okunmaz['lines'];
    okunmaz['lines'] = 'bozuk';
    degisti('satin-alma-siparisi', 811);
    await tur('satin-alma-siparisi');
    const acikEkran = (await eksik('ek-acan', 'satin-alma-siparisi', p.id)).fark!;
    assert.deepEqual([(await ayna('satin-alma-siparisi', 811)).eski, acikEkran.farklar[0]?.yeni], [true, '8']);
    okunmaz['lines'] = satirlar;
    await tur('satin-alma-siparisi');
    const goruldu = (okuma: string) => iste('ek-acan', 'POST', `satin-alma-siparisi/siparis/${String(p.id)}/fark-goruldu`, { okuma });
    const gec = await goruldu(acikEkran.okuma);
    assert.deepEqual([gec.statusCode, gec.json<{ mesaj: string }>().mesaj], [409, CIFT_SAYIM_ILETILERI.farkDegisti]);
    const son = (await eksik('ek-acan', 'satin-alma-siparisi', p.id)).fark!;
    assert.deepEqual(son.farklar.slice(0, 2).map((f) => [f.alan, f.yeni]), [['miktar', '3'], ['fiyat', '250']]);
    // Logo'da değişen yoksa okuma anı durur: açık ekran arada bir tur dönse de kapatabilir.
    await tur('satin-alma-siparisi');
    assert.deepEqual([(await goruldu(son.okuma)).statusCode, await farki('satin-alma-siparisi', 811)], [200, []]);
  });

  test('EK-11 Logo\'da sonradan girilen termin ödeme planını yeniler; kapatılmış ya da teslim alınmış siparişin termini dolmaz, fark kalır', async () => {
    const refler = [871, 872, 873];
    for (const ref of refler) alisYaz(ref, [{ ref: ref * 10 + 1, kod, termin: null }]);
    await tur('satin-alma-siparisi');
    const [acik, kapali, gelmis] = [await alim(871), await alim(872), await alim(873)];
    await ortam.sahip.sorgu("UPDATE satin_alma_siparis SET logo_kapatma_durumu = 'bekliyor' WHERE id = $1", [kapali.id]);
    await ortam.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'teslim_alindi' WHERE id = $1", [gelmis.talep_id]);
    const vadeler = async () => (await ortam.sahip.sorgu<{ vade: string }>('SELECT vade::text FROM finans_siparis_odemesi WHERE satin_alma_talep_id = $1', [acik.talep_id])).map((x) => x.vade);
    const once = await vadeler();
    for (const ref of refler) {
      alisYaz(ref, [{ ref: ref * 10 + 1, kod, termin: '2027-03-10' }]);
      degisti('satin-alma-siparisi', ref);
    }
    await tur('satin-alma-siparisi');
    assert.deepEqual([(await alim(871)).satirlar, (await alim(872)).satirlar, (await alim(873)).satirlar], [['2027-03-10'], [null], [null]]);
    assert.deepEqual([await farki('satin-alma-siparisi', 871), await farki('satin-alma-siparisi', 872), await farki('satin-alma-siparisi', 873)],
      [[], [['termin', null, '2027-03-10']], [['termin', null, '2027-03-10']]]);
    assert.equal(once.length, 1);
    assert.notDeepEqual(await vadeler(), once);
  });

  test('EK-9 satın alma: Logo\'da iptal ya da silinen siparişten mal kabulü olmayan iptal olur, olan kalır ve uyarır; Logo\'ya iptal yazılmaz', async () => {
    for (const ref of [821, 822, 823]) alisYaz(ref, [{ ref: ref * 10 + 1, kod }]);
    await tur('satin-alma-siparisi');
    const [a, b] = [await alim(821), await alim(822)];
    await ortam.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'teslim_alindi' WHERE id = $1", [b.talep_id]);
    for (const ref of [821, 822]) { alisYaz(ref, [{ ref: ref * 10 + 1, kod }], { cancelled: true }); degisti('satin-alma-siparisi', ref, { cancelled: true }); }
    await tur('satin-alma-siparisi');
    const son = await alim(821);
    assert.deepEqual([son.talep, son.neden, son.logo_iptal, (await ayna('satin-alma-siparisi', 821)).uyari], ['iptal', LOGO_IPTAL_ILETILERI.iptal, null, null]);
    assert.equal((await alim(822)).talep, 'teslim_alindi');
    assert.match((await ayna('satin-alma-siparisi', 822)).uyari ?? '', /iptal edilmedi/);
    alisSil(823);
    await tur('satin-alma-siparisi', GUN + 1);
    assert.deepEqual([(await alim(823)).talep, (await alim(823)).neden, (await ayna('satin-alma-siparisi', 823)).yok], ['iptal', LOGO_IPTAL_ILETILERI.silindi, true]);
    assert.equal((await alim(a.id === 0 ? 821 : 800)).talep, 'siparis_verildi', 'öteki sipariş durur');
    assert.deepEqual(kopru.istekler.filter((i) => i.yontem !== 'GET'), []);
  });

  test('EK-10 satın alma: çift sayım şüphesinde var olan siparişe bağlanır; bağlanan sipariş ikinci kez aday olmaz', async () => {
    alisYaz(831, [{ ref: 8311, kod }]);
    await tur('satin-alma-siparisi');
    const p = await alim(831);
    const no = (await ayna('satin-alma-siparisi', 831)).core_no;
    // CORE'da elle verilmiş, Logo kaydı olmayan sipariş hali.
    alisSil(831);
    await ortam.sahip.sorgu("DELETE FROM logo_ayna WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = 831");
    await ortam.sahip.sorgu('UPDATE satin_alma_siparis SET logodan_alindi = false, logo_kayit_no = NULL, logo_gonderim_durumu = NULL, logo_gonderim_zamani = NULL WHERE id = $1', [p.id]);
    alisYaz(832, [{ ref: 8321, kod }]);
    belge.belgeler.find((x) => x['logicalRef'] === 832)!['docNumber'] = no;
    await tur('satin-alma-siparisi');
    assert.equal((await ayna('satin-alma-siparisi', 832)).durum, 'bekliyor');
    const adaylar = async () => { const r = await iste('ek-acan', 'GET', 'satin-alma-siparisi/832/bag-adaylari'); assert.equal(r.statusCode, 200, r.body); return r.json<LogoBagAdaylariCevabi>().adaylar; };
    assert.deepEqual((await adaylar()).map((x) => [x.siparisId, x.no]), [[p.id, no]]);
    for (const [yontem, yol] of [['GET', 'bag-adaylari'], ['POST', 'bagla'], ['POST', 'yeni-siparis']] as const) {
      assert.equal((await iste('ek-fiyatsiz', yontem, `satin-alma-siparisi/832/${yol}`, { siparisId: p.id })).statusCode, 403, yol);
    }
    await gonderimSururken('siparis', p.id, () => iste('ek-acan', 'POST', 'satin-alma-siparisi/832/bagla', { siparisId: p.id }));
    assert.equal((await ortam.sahip.tek<{ kayit: string | null }>('SELECT logo_kayit_no AS kayit FROM satin_alma_siparis WHERE id = $1', [p.id]))!.kayit, null);
    const r = await iste('ek-acan', 'POST', 'satin-alma-siparisi/832/bagla', { siparisId: p.id });
    assert.deepEqual([r.statusCode, r.json()], [200, { coreId: p.id, coreNo: no }]);
    assert.deepEqual([(await ayna('satin-alma-siparisi', 832)).durum, (await ayna('satin-alma-siparisi', 832)).core_id], ['bagli', p.id]);
    const son = await ortam.sahip.tek<{ kayit: string; durum: string }>('SELECT logo_kayit_no AS kayit, logo_gonderim_durumu AS durum FROM satin_alma_siparis WHERE id = $1', [p.id]);
    assert.deepEqual(son, { kayit: '832', durum: 'gonderildi' });
    await tur('satin-alma-siparisi', 31);
    assert.equal((await ayna('satin-alma-siparisi', 832)).durum, 'bagli');
    // Kişi "yeni sipariş olarak al" derse aynı şüphe yeniden sorulmaz, ayrı sipariş açılır.
    alisYaz(833, [{ ref: 8331, kod }]);
    belge.belgeler.find((x) => x['logicalRef'] === 833)!['docNumber'] = no;
    await tur('satin-alma-siparisi');
    assert.equal((await ayna('satin-alma-siparisi', 833)).durum, 'bekliyor');
    assert.equal((await iste('ek-acan', 'POST', 'satin-alma-siparisi/833/bagla', { siparisId: p.id })).statusCode, 409, 'Logo kaydı olan siparişe ikinci belge bağlanmaz');
    const y = await iste('ek-acan', 'POST', 'satin-alma-siparisi/833/yeni-siparis');
    assert.equal(y.statusCode, 200, y.body);
    assert.notEqual(y.json<LogoAynaAlCevabi>().coreId, p.id);
    assert.deepEqual([(await ayna('satin-alma-siparisi', 833)).durum, (await alim(833)).talep], ['alindi', 'siparis_verildi']);
  });
});
