import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoAynaAlCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { BirlesikTeklifCevabi, LogoBagAdaylariCevabi, LogoBekleyenlerCevabi, SiparisinLogoEksigiCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { LOGODAN_TALEP_ILETILERI } from '../../satin-alma/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import { LOGODAN_TALEP_ILETILERI_KURAL, SATIN_ALMA_TALEBI_ILETILERI } from '../logodan-talep-alma-kurallari.ts';
import { sahteBelgeIcerigiKur } from '../sahte-belge-icerigi.ts';
import type { SahteBelgeIcerigi } from '../sahte-belge-icerigi.ts';
import { sahteDegisenlerKur } from '../sahte-degisenler.ts';
import type { SahteDegisenler } from '../sahte-degisenler.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { LOGO_IPTAL_ILETILERI } from './fark-kurallari.ts';
import { CIFT_SAYIM_ILETILERI, SATIR_BEKLIYOR, SATIS_TEKLIFI_ILETILERI } from './kurallar.ts';
import { SATIN_ALMA_TALEBI_TURU } from './satin-alma-talebi.ts';
import { SATIS_TEKLIFI_TURU } from './satis-teklifi.ts';
import { turuCalistir } from './servis.ts';

// 4763 S6: eksik Logo talebi ve teklifi de CORE'da numarasıyla görünür, eksiği giderilince açılır, sonra Logo ile eşit kalır. Köprü
// 127.0.0.1'deki sahte yardımcıdır. Saat sabittir (turlar ileri verilir). Veri uydurmadır (ORN-, TT-).
const PAROLA = 'dogru-parola-1';
const SIMDI = new Date('2026-12-12T09:00:00.000Z');
const ACILMA = new Date('2026-11-01T06:00:00.000Z');
const TARIH = '2026-11-28';
const CARI = 'ORN-C-TT';
type Tur = 'satin-alma-talebi' | 'satis-teklifi';
interface Satir { ref: number; kod: string | null; miktar?: number; fiyat?: number | null; tur?: number; ek?: object }

describe('4763 S6: eksik Logo talebi ve teklifi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let belge: SahteBelgeIcerigi;
  let degisen: SahteDegisenler;
  const talepListesi: Record<string, unknown>[] = [];
  let acanId = 0;
  let yoneticiId = 0;
  let kod = '';
  let mamul = '';
  let kartSirasi = 1;
  let dakika = 0;
  const cerez = new Map<string, string>();

  const an = (): Date => new Date(SIMDI.getTime() + dakika * 60_000);
  const tur = async (t: Tur, ileri = 5): Promise<void> => {
    dakika += ileri;
    await turuCalistir(ortam.vt, kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 }),
      t === 'satis-teklifi' ? SATIS_TEKLIFI_TURU : SATIN_ALMA_TALEBI_TURU, acanId, ACILMA, an());
  };
  const belgeler = (t: Tur) => (t === 'satis-teklifi' ? degisen.basliklar['satis-teklifi'] : talepListesi);
  const sil = (t: Tur, ref: number): void => {
    for (const d of [belgeler(t), belge.belgeler]) { const i = d.findIndex((x) => x['logicalRef'] === ref); if (i >= 0) d.splice(i, 1); }
  };
  // Belgeyi Logo'ya yazar; var olanın yerine geçer. Değişen talep "değişenler" ucunda, değişen teklif aynı listede yeni değişme zamanıyla döner.
  const yaz = (t: Tur, ref: number, satirlar: Satir[], ek: Record<string, unknown> = {}): void => {
    const varMi = belgeler(t).some((x) => x['logicalRef'] === ref);
    sil(t, ref);
    const no = `ORN-TT-${String(ref)}`;
    const degisme = varMi ? new Date(an().getTime() + 60_000).toISOString() : '2026-11-28T10:00:00.000+03:00';
    const baslik = { logicalRef: ref, number: no, date: TARIH, arpCode: CARI, arpName: 'ORN alici', currencyType: 0, netAmount: 100, status: 1, cancelled: false, modifiedAt: degisme, ...ek };
    if (t === 'satis-teklifi') degisen.basliklar['satis-teklifi'].push(baslik);
    else {
      talepListesi.push({ logicalRef: ref, number: baslik.number, date: TARIH, status: 1, projectCode: null, lineCount: satirlar.length, totalAmount: 10 });
      if (varMi) degisen.basliklar['satin-alma-talebi'].push({ ...baslik, arpCode: null, arpName: null });
    }
    belge.belgeler.push({
      type: t === 'satis-teklifi' ? 'teklif' : 'talep', docNumber: null, paymentPlanCode: null, projectCode: null, rate: 0, grossTotal: 100, totalDiscounts: 0, totalVat: 20, netTotal: 100,
      lineTypeKnown: true, ...baslik,
      lines: satirlar.map((x) => ({
        logicalRef: x.ref, code: x.kod, name: 'ORN kalem', amount: x.miktar ?? 4, unitCode: 'ADET', price: x.fiyat === undefined ? 25 : x.fiyat,
        total: x.fiyat === null ? null : (x.miktar ?? 4) * (x.fiyat ?? 25), vatRate: 20, meetAmount: 0, orderNo: null, lineType: x.tur ?? 0, ...x.ek,
      })),
    });
  };
  interface Ayna {
    durum: string; nedenler: string[]; core_id: number | null; core_no: string | null; ayrilan: string | null; eksik: number; uyari: string | null; onaylayan: number | null;
    satirlar: { eksik: string | null }[]; farklar: { alan: string; eski: string | null; yeni: string | null }[];
  }
  const ayna = async (t: Tur, ref: number): Promise<Ayna> => (await ortam.sahip.tek<Ayna>(
    `SELECT durum, nedenler, core_id, core_no, ayrilan_no AS ayrilan, eksik_satir AS eksik, satirlar, logo_farklari AS farklar, logo_iptal_uyarisi AS uyari, cift_sayim_onaylayan AS onaylayan
       FROM logo_ayna WHERE tur = $1 AND logo_kayit_no = $2`, [t, ref]))!;
  const farki = async (t: Tur, ref: number) => (await ayna(t, ref)).farklar.map((f) => [f.alan, f.eski, f.yeni]);
  const talep = async (sayiId: number | null) => (await ortam.sahip.tek<{ id: string; no: string; durum: string; neden: string; kalemler: [string, string | null][] }>(
    `SELECT t.id, t.no, t.durum, t.iptal_nedeni AS neden,
            (SELECT coalesce(jsonb_agg(jsonb_build_array(k.miktar::float8::text, k.logo_satir_ref) ORDER BY k.sira), '[]') FROM satin_alma_talep_kalemi k WHERE k.talep_id = t.id) AS kalemler
       FROM satin_alma_talep t WHERE t.sayi_id = $1`, [sayiId]))!;
  const hareketler = (sayiId: number | null) => ortam.sahip.sorgu<{ metin: string; kisi: number | null }>(
    'SELECT h.metin, h.kisi_id AS kisi FROM satin_alma_hareket h JOIN satin_alma_talep t ON t.id = h.talep_id WHERE t.sayi_id = $1', [sayiId]);
  const teklif = async (id: number | null) => (await ortam.sahip.tek<{ no: string; durum: string; fiyatlar: string[] }>(
    `SELECT t.no, t.durum, ARRAY(SELECT f.birim_fiyat::float8::text FROM siparisler_teklif_satiri s JOIN siparisler_teklif_fiyati f ON f.satir_id = s.id
        WHERE s.teklif_id = t.id ORDER BY s.sira) AS fiyatlar FROM siparisler_teklif t WHERE t.id = $1`, [id]))!;
  const iste = (kim: string, yontem: 'GET' | 'POST', yol: string, payload: object = {}) => app.inject({
    method: yontem, url: `/api/logo/ayna/${yol}`, headers: { cookie: cerez.get(kim) ?? '', 'istek-kimligi': randomUUID() }, ...(yontem === 'POST' ? { payload } : {}),
  });
  // Seçilen CORE belgesinin gönderimi sürerken bağlama reddedilir; sonucu bilinmeden bitince açılır.
  const gonderimSururken = async (belgeTuru: string, no: number, yol: string, siparisId: number): Promise<void> => {
    await ortam.sahip.sorgu("INSERT INTO logo_giden (belge_turu, belge_no, islem, niyet_zamani) VALUES ($1, $2, 'gonder', $3)", [belgeTuru, no, ACILMA]);
    const r = await iste('tt-acan', 'POST', yol, { siparisId });
    assert.deepEqual([r.statusCode, r.json<{ mesaj: string }>().mesaj], [409, CIFT_SAYIM_ILETILERI.gonderiliyor]);
    await ortam.sahip.sorgu("UPDATE logo_giden SET son_sonuc = 'belirsiz', son_deneme = $3, son_hata = 'ORN' WHERE belge_turu = $1 AND belge_no = $2", [belgeTuru, no, ACILMA]);
  };
  const gideni = (belgeTuru: string, no: number) => ortam.sahip.tek(
    'SELECT son_sonuc AS sonuc, logo_kayit_no AS ref, niyet_zamani AS niyet, elle_baglayan AS kisi FROM logo_giden WHERE belge_turu = $1 AND belge_no = $2', [belgeTuru, no]);
  const bekleyenler = async (kim: string, t: Tur) => (await iste(kim, 'GET', `${t}/bekleyenler`)).json<LogoBekleyenlerCevabi>();
  const bekleyen = async (kim: string, t: Tur, ref: number) => (await bekleyenler(kim, t)).belgeler.find((x) => x.logoKayitNo === ref);
  // Logo kodu CORE'da karşılık bulur: yeni kart, Logo koduna eşlenir.
  const karti = async (logoKodu: string): Promise<void> => {
    const stok = await kart('hammadde');
    await ortam.sahip.sorgu('INSERT INTO logo_malzeme_eslemesi (stok_kodu, logo_kodu, logo_kayit_no) VALUES ($1, $2, $3)', [stok, logoKodu, 9000 + kartSirasi]);
  };
  const kart = async (turu: string): Promise<string> => {
    const sira = kartSirasi;
    kartSirasi += 1;
    return (await ortam.sahip.tek<{ stok_kodu: string }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($3, $4, 'TT-', $5, 'aktif', $1, $2, $2) RETURNING stok_kodu`,
      [JSON.stringify({ id: `tt-${String(sira)}`, com: { ad: 'ORN mil', birim: 'adet' } }), yoneticiId, `tt-${String(sira)}`, turu, sira]))!.stok_kodu;
  };
  const firmaEkle = async (ad: string, logoCariKodu: string, turu = 'musteri'): Promise<number> => {
    const f = await app.inject({
      method: 'POST', url: '/api/musteri-tedarikci/firmalar/ekle', headers: { cookie: cerez.get('tt-yonetici') ?? '', 'istek-kimligi': randomUUID() },
      payload: { ad, tur: turu, logoCariKodu },
    });
    assert.equal(f.statusCode, 200, f.body);
    return f.json<{ firma: { id: number } }>().firma.id;
  };

  before(async () => {
    ortam = await testVeritabaniKur('logotalepteklifeksik');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Yonetici', kullaniciAdi: 'tt-yonetici', parola: PAROLA }));
    const giris = async (ad: string): Promise<void> => {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      cerez.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
    };
    await giris('tt-yonetici');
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
    acanId = await kisi('tt-acan', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku', 'satin-alma.oku', 'satin-alma.yaz']);
    await kisi('tt-fiyatsiz', ['siparisler.oku', 'siparisler.yaz', 'satin-alma.oku']);
    await kisi('tt-onaylayan', ['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku', 'siparisler.onayla', 'satin-alma.oku']);
    const { sahip } = ortam;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TT-', 0) ON CONFLICT DO NOTHING");
    [kod, mamul] = [await kart('hammadde'), await kart('mamul')];
    await firmaEkle('ORN alici', CARI);
    kopru = await sahteKopruAc();
    belge = sahteBelgeIcerigiKur(kopru);
    degisen = sahteDegisenlerKur(kopru);
    kopru.ekUclar.push((i, yanit) => {
      if (i.yontem !== 'GET' || i.yol !== '/api/DemandFiche/list') return false;
      const son = Number(i.sorgu.get('since') ?? '0');
      yanit(200, { data: talepListesi.filter((b) => Number(b['logicalRef']) > son), next: null });
      return true;
    });
    for (const [anahtar, deger] of [['logo.baglanti', 'true'], ['logo.satin-alma-talebi-otomatik-alma', 'true'], ['logo.satis-teklifi-otomatik-alma', 'true'], ['satin-alma.talep-onayi', 'false']]) {
      await sahip.sorgu(
        `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id, guncelleme) VALUES ($1, $4::jsonb, $2, $3)
         ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger, guncelleyen_kisi_id = EXCLUDED.guncelleyen_kisi_id, guncelleme = EXCLUDED.guncelleme`, [anahtar, acanId, ACILMA, deger]);
    }
    // Listede hep duran belge: boş liste silinme sayılmaz.
    yaz('satin-alma-talebi', 600, [{ ref: 6001, kod }]);
    yaz('satis-teklifi', 700, [{ ref: 7001, kod: mamul }]);
    await tur('satin-alma-talebi');
    await tur('satis-teklifi');
  });
  after(async () => { await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('TT-1 kalemlerinden biri eksik talep tam kalemiyle açılır; eksik kalem kartı gelince bir kez eklenir; malzeme olmayan satır eksik sayılmaz', async () => {
    yaz('satin-alma-talebi', 601, [{ ref: 6011, kod, miktar: 3 }, { ref: 6012, kod: 'ORN-YOK-601', miktar: 7 }, { ref: 6013, kod: null, tur: 2 }]);
    await tur('satin-alma-talebi');
    const a = await ayna('satin-alma-talebi', 601);
    assert.deepEqual([a.durum, a.eksik, a.nedenler, a.satirlar.map((k) => k.eksik)],
      ['alindi', 1, [LOGODAN_TALEP_ILETILERI_KURAL.kartYok('ORN-YOK-601')], [null, 'CORE\'da yok', 'Malzeme ya da hizmet değil']]);
    assert.deepEqual([(await talep(a.core_id)).durum, (await talep(a.core_id)).kalemler], ['taslak', [['3', '6011']]]);
    const b = await bekleyenler('tt-acan', 'satin-alma-talebi');
    assert.deepEqual([b.belgeler.some((x) => x.logoKayitNo === 601), b.eksikler.find((x) => x.siparisId === a.core_id)?.eksik.malzeme], [false, 1]);
    const ayrinti = (await iste('tt-acan', 'GET', `satin-alma-talebi/siparis/${String(a.core_id)}/eksik`)).json<SiparisinLogoEksigiCevabi>();
    assert.deepEqual(ayrinti.eksik?.satirlar.map((k) => k.kod), ['ORN-YOK-601']);
    const surum = async (): Promise<number> => (await ortam.sahip.tek<{ surum: number }>('SELECT surum FROM satin_alma_talep WHERE sayi_id = $1', [a.core_id]))!.surum;
    const once = await surum();
    await karti('ORN-YOK-601');
    await tur('satin-alma-talebi', 31);
    await tur('satin-alma-talebi', 31);
    const s = await ayna('satin-alma-talebi', 601);
    assert.deepEqual([s.eksik, s.nedenler, s.satirlar.map((k) => k.eksik), s.core_id], [0, [], [null, null, 'Malzeme ya da hizmet değil'], a.core_id]);
    // Açık ekranda kalan eski talep, eklenen kalemin üstüne yazamaz: sürüm bir kez artar.
    assert.deepEqual([(await talep(a.core_id)).kalemler, await surum()], [[['3', '6011'], ['7', '6012']], once + 1]);
    const iz = await ortam.sahip.sorgu<{ kisi: number }>("SELECT kisi_id AS kisi FROM denetim_kaydi WHERE govde->>'islem' = 'satir-ekle' AND govde->>'talepNo' = $1", [a.core_no]);
    assert.deepEqual(iz, [{ kisi: acanId }]);
    assert.equal((await hareketler(a.core_id)).filter((x) => x.metin.startsWith("Talebe Logo'daki eksik kalem eklendi") && x.kisi === acanId).length, 1);
  });

  test('TT-12 taslak talepten silinen Logo kalemi sonraki turda geri gelmez; eksik duran kalem kartı gelince eklenir', async () => {
    const satirlar = [{ ref: 6231, kod, miktar: 3 }, { ref: 6232, kod, miktar: 5 }, { ref: 6233, kod: 'ORN-YOK-623', miktar: 7 }];
    yaz('satin-alma-talebi', 623, satirlar);
    await tur('satin-alma-talebi');
    const a = await ayna('satin-alma-talebi', 623);
    assert.deepEqual([(await talep(a.core_id)).kalemler, a.eksik], [[['3', '6231'], ['5', '6232']], 1]);
    await ortam.sahip.sorgu("DELETE FROM satin_alma_talep_kalemi WHERE logo_satir_ref = '6232'");
    await tur('satin-alma-talebi', 31);
    assert.deepEqual([(await talep(a.core_id)).kalemler, (await ayna('satin-alma-talebi', 623)).satirlar.map((k) => k.eksik)], [[['3', '6231']], [null, null, 'CORE\'da yok']]);
    // Fiş Logo'da değişip yeniden okununca da silinen kalem geri gelmez; Logo'ya sonradan eklenen satır gelir.
    yaz('satin-alma-talebi', 623, [...satirlar, { ref: 6234, kod, miktar: 9 }]);
    await tur('satin-alma-talebi');
    await tur('satin-alma-talebi', 31);
    assert.deepEqual((await talep(a.core_id)).kalemler, [['3', '6231'], ['9', '6234']]);
    await ortam.sahip.sorgu("DELETE FROM satin_alma_talep_kalemi WHERE logo_satir_ref = '6234'");
    await karti('ORN-YOK-623');
    await tur('satin-alma-talebi', 31);
    assert.deepEqual([(await talep(a.core_id)).kalemler, (await ayna('satin-alma-talebi', 623)).eksik], [[['3', '6231'], ['7', '6233']], 0]);
  });

  test('TT-2 hiçbir kalemi tam olmayan talep CORE numarasıyla bekler, firma ve öneri istenmez; kart gelince aynı numarayla taslak açılır', async () => {
    yaz('satin-alma-talebi', 602, [{ ref: 6021, kod: 'ORN-YOK-602' }]);
    await tur('satin-alma-talebi');
    const a = await ayna('satin-alma-talebi', 602);
    assert.deepEqual([a.durum, a.core_id], ['salt', null]);
    assert.ok(a.ayrilan !== null);
    const b = await bekleyen('tt-acan', 'satin-alma-talebi', 602);
    assert.deepEqual([b?.no, b?.hal, b?.eksik.malzeme, b?.eksik.firma, b?.eksik.termin, b?.eksik.diger], [a.ayrilan, 'eksik', 1, false, false, false]);
    await karti('ORN-YOK-602');
    await tur('satin-alma-talebi', 31);
    const s = await ayna('satin-alma-talebi', 602);
    assert.deepEqual([s.durum, s.core_no, (await talep(s.core_id)).no, (await talep(s.core_id)).durum], ['alindi', a.ayrilan, a.ayrilan, 'taslak']);
    // Karşılanmış ve iptal fişin alınacak kalemi yoktur: numara ayrılmaz.
    yaz('satin-alma-talebi', 603, [{ ref: 6031, kod: 'ORN-YOK-603', ek: { meetAmount: 4 } }]);
    yaz('satin-alma-talebi', 604, [{ ref: 6041, kod: 'ORN-YOK-604' }], { cancelled: true });
    await tur('satin-alma-talebi');
    assert.deepEqual([(await ayna('satin-alma-talebi', 603)).ayrilan, (await ayna('satin-alma-talebi', 604)).ayrilan, (await ayna('satin-alma-talebi', 604)).durum], [null, null, 'iptal']);
    assert.deepEqual([(await bekleyen('tt-acan', 'satin-alma-talebi', 603))?.hal, (await bekleyen('tt-acan', 'satin-alma-talebi', 604))?.hal], ['alinmaz', 'iptal']);
    // Logo numarası olmayan fişin kalemi tam olsa da talep açılmaz (talep o numarayla anılır); CORE numarasıyla bekler.
    yaz('satin-alma-talebi', 620, [{ ref: 6201, kod }], { number: null });
    await tur('satin-alma-talebi');
    const n = await ayna('satin-alma-talebi', 620);
    assert.deepEqual([n.durum, n.core_id, n.ayrilan !== null, n.nedenler.length], ['salt', null, true, 1]);
    // Sıradaki numara CORE'da elle açılmış talepte kullanılmışsa bekleyen fişe verilmez.
    const kullanilan = n.ayrilan!.replace(/\d+$/, (x) => String(Number(x) + 1).padStart(x.length, '0'));
    await ortam.sahip.sorgu(
      "INSERT INTO satin_alma_talep (id, no, yil, sira, baslik, durum, talep_eden_kisi_id, acan_kisi_id) VALUES ($1, $2, 2026, 90100, 'ORN elle', 'taslak', $3, $3)", [randomUUID(), kullanilan, acanId]);
    yaz('satin-alma-talebi', 622, [{ ref: 6221, kod: 'ORN-YOK-622' }]);
    await tur('satin-alma-talebi');
    const m = await ayna('satin-alma-talebi', 622);
    assert.deepEqual([m.durum, m.ayrilan !== null, m.ayrilan === kullanilan], ['salt', true, false]);
  });

  test('TT-3 işleme alınan talebe kalem eklenmez, nedeni yazar', async () => {
    yaz('satin-alma-talebi', 605, [{ ref: 6051, kod }, { ref: 6052, kod: 'ORN-YOK-605' }]);
    await tur('satin-alma-talebi');
    const a = await ayna('satin-alma-talebi', 605);
    await ortam.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'teklif_isteniyor' WHERE sayi_id = $1", [a.core_id]);
    await karti('ORN-YOK-605');
    await tur('satin-alma-talebi', 31);
    const s = await ayna('satin-alma-talebi', 605);
    assert.deepEqual([s.eksik, s.nedenler, s.satirlar.map((k) => k.eksik)], [1, [LOGODAN_TALEP_ILETILERI.taslakDegil], [null, SATIR_BEKLIYOR]]);
    assert.deepEqual((await talep(a.core_id)).kalemler, [['4', '6051']]);
    // Satış siparişini onaylayan da satın alma yazma yetkisi olmadan talebe kalem ekleyemez.
    const ekle = async (kim: string) => (await iste(kim, 'POST', 'satin-alma-talebi/605/siparise-ekle')).statusCode;
    assert.deepEqual([await ekle('tt-onaylayan'), await ekle('tt-yonetici')], [403, 409]);
  });

  test('TT-4 alınmış talep Logo\'da değişince talep değişmez, farkı yazılır; Logo\'da iptal taslak talebi iptal eder, işlemdekinde uyarır', async () => {
    for (const ref of [606, 607]) yaz('satin-alma-talebi', ref, [{ ref: ref * 10 + 1, kod }]);
    await tur('satin-alma-talebi');
    yaz('satin-alma-talebi', 606, [{ ref: 6061, kod, miktar: 9 }]);
    await tur('satin-alma-talebi');
    const a = await ayna('satin-alma-talebi', 606);
    assert.deepEqual([await farki('satin-alma-talebi', 606), (await talep(a.core_id)).kalemler], [[['miktar', '4', '9']], [['4', '6061']]]);
    const yedi = await ayna('satin-alma-talebi', 607);
    await ortam.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'teklif_isteniyor' WHERE sayi_id = $1", [yedi.core_id]);
    yaz('satin-alma-talebi', 606, [{ ref: 6061, kod, miktar: 9 }], { cancelled: true });
    yaz('satin-alma-talebi', 607, [{ ref: 6071, kod }], { cancelled: true });
    await tur('satin-alma-talebi');
    const t = await talep(a.core_id);
    assert.deepEqual([t.durum, t.neden, (await ayna('satin-alma-talebi', 606)).uyari], ['iptal', LOGO_IPTAL_ILETILERI.iptal, null]);
    assert.deepEqual([(await talep(yedi.core_id)).durum, (await ayna('satin-alma-talebi', 607)).uyari],
      ['teklif_isteniyor', LOGO_IPTAL_ILETILERI.kaldi('satin-alma-talebi', LOGO_IPTAL_ILETILERI.iptal, LOGODAN_TALEP_ILETILERI.iptalEdilmez)]);
    const izler = await ortam.sahip.sorgu<{ no: string; kisi: number }>(
      "SELECT parametre->>'logoKayitNo' AS no, kisi_id AS kisi FROM denetim_kaydi WHERE govde->>'islem' = 'iptal' AND parametre->>'logoKayitNo' IN ('606', '607')");
    assert.deepEqual(izler, [{ no: '606', kisi: acanId }]);
    // Teklif toplanmış taslak talep iptal edilmez, uyarır. Eksik kalemin kartı iptalle aynı turda gelse de iptal fişin kalemi talebe girmez.
    yaz('satin-alma-talebi', 621, [{ ref: 6211, kod }, { ref: 6212, kod: 'ORN-YOK-621' }]);
    await tur('satin-alma-talebi');
    const teklifli = (await ayna('satin-alma-talebi', 621)).core_id;
    await ortam.sahip.sorgu(
      "INSERT INTO satin_alma_teklif (talep_id, id, teklif_tarihi, para_birimi) SELECT id, gen_random_uuid(), $2, 'TRY' FROM satin_alma_talep WHERE sayi_id = $1", [teklifli, TARIH]);
    await karti('ORN-YOK-621');
    yaz('satin-alma-talebi', 621, [{ ref: 6211, kod }, { ref: 6212, kod: 'ORN-YOK-621' }], { cancelled: true });
    await tur('satin-alma-talebi', 31);
    const i = await talep(teklifli);
    assert.deepEqual([i.durum, i.kalemler, (await ayna('satin-alma-talebi', 621)).uyari !== null], ['taslak', [['4', '6211']], true]);
  });

  test('TT-5 çift sayım şüphesindeki talep kişi kararıyla Logo kaydı olmayan talebe bağlanır ya da yeni talep olarak alınır; yazma yetkisi ister', async () => {
    const elle = async (baslik: string): Promise<{ sayi: number; no: string }> => (await ortam.sahip.tek(
      `INSERT INTO satin_alma_talep (id, no, yil, sira, baslik, durum, talep_eden_kisi_id, acan_kisi_id) VALUES ($1, $2, 2026, $3, $4, 'taslak', $5, $5) RETURNING sayi_id AS sayi, no`,
      [randomUUID(), `ORN-ELLE-${baslik}`, 90_000 + Number(baslik), baslik, acanId]))!;
    const [t1, t2] = [await elle('1'), await elle('2')];
    // Bağlanamayacaklar: iptal, başka talepte birleşen ve Logo siparişinin kendi talebi.
    const [t3, t4, t5] = [await elle('3'), await elle('4'), await elle('5')];
    await ortam.sahip.sorgu("UPDATE satin_alma_talep SET durum = 'iptal', iptal_nedeni = 'ORN' WHERE sayi_id = $1", [t3.sayi]);
    await ortam.sahip.sorgu('UPDATE satin_alma_talep SET birlesen_talep_id = (SELECT id FROM satin_alma_talep WHERE sayi_id = $2) WHERE sayi_id = $1', [t4.sayi, t1.sayi]);
    await ortam.sahip.sorgu(
      "INSERT INTO satin_alma_teklif (talep_id, id, teklif_tarihi, para_birimi) SELECT id, gen_random_uuid(), $2, 'TRY' FROM satin_alma_talep WHERE sayi_id = $1", [t5.sayi, TARIH]);
    await ortam.sahip.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) SELECT id, 'bolunmus', $2 FROM satin_alma_talep WHERE sayi_id = $1", [t5.sayi, TARIH]);
    await ortam.sahip.sorgu(
      `INSERT INTO satin_alma_siparis (talep_id, teklif_id, siparis_no, logodan_alindi, logo_kayit_no, logo_firma, logo_gonderim_durumu, logo_gonderim_zamani)
       SELECT f.talep_id, f.id, 'ORN-SAS-5', true, '9005', 1, 'gonderildi', now() FROM satin_alma_teklif f JOIN satin_alma_talep t ON t.id = f.talep_id WHERE t.sayi_id = $1`, [t5.sayi]);
    yaz('satin-alma-talebi', 608, [{ ref: 6081, kod, miktar: 21 }], { number: t1.no });
    yaz('satin-alma-talebi', 609, [{ ref: 6091, kod, miktar: 22 }], { number: t2.no });
    await tur('satin-alma-talebi');
    assert.deepEqual((await ayna('satin-alma-talebi', 608)).nedenler, [SATIN_ALMA_TALEBI_ILETILERI.numaraCoreda]);
    assert.equal((await iste('tt-fiyatsiz', 'GET', 'satin-alma-talebi/608/bag-adaylari')).statusCode, 403);
    const adaylar = (await iste('tt-acan', 'GET', 'satin-alma-talebi/608/bag-adaylari')).json<LogoBagAdaylariCevabi>().adaylar.map((x) => x.no);
    const bagli = (await ayna('satin-alma-talebi', 600)).core_no!;
    assert.deepEqual([adaylar.includes(t1.no), adaylar.includes(t2.no), adaylar.includes(bagli), [t3, t4, t5].some((x) => adaylar.includes(x.no))], [true, true, false, false]);
    const yanlis = await iste('tt-acan', 'POST', 'satin-alma-talebi/608/bagla', { siparisId: (await ayna('satin-alma-talebi', 600)).core_id });
    assert.deepEqual([yanlis.statusCode, yanlis.json<{ mesaj: string }>().mesaj], [409, LOGODAN_TALEP_ILETILERI.bagYok]);
    await gonderimSururken('talep', t1.sayi, 'satin-alma-talebi/608/bagla', t1.sayi);
    const bag = await iste('tt-acan', 'POST', 'satin-alma-talebi/608/bagla', { siparisId: t1.sayi });
    assert.equal(bag.statusCode, 200, bag.body);
    // Sonucu belirsiz gönderim kapanır: sonraki fişler artık çift sayım şüphelisi olmaz.
    assert.deepEqual(await gideni('talep', t1.sayi), { sonuc: 'zaten-vardi', ref: '608', niyet: null, kisi: acanId });
    const s = await ayna('satin-alma-talebi', 608);
    assert.deepEqual([s.durum, s.core_id, s.onaylayan], ['bagli', t1.sayi, acanId]);
    assert.deepEqual(await ortam.sahip.tek('SELECT logo_kayit_no AS ref, logo_gonderim_durumu AS durum, logo_firma AS firma FROM satin_alma_talep WHERE sayi_id = $1', [t1.sayi]),
      { ref: '608', durum: 'gonderildi', firma: 1 });
    assert.ok((await hareketler(t1.sayi)).some((x) => x.metin === LOGODAN_TALEP_ILETILERI.baglandi(t1.no, t1.no) && x.kisi === acanId));
    const yeni = await iste('tt-acan', 'POST', 'satin-alma-talebi/609/yeni-siparis');
    assert.equal(yeni.statusCode, 200, yeni.body);
    const y = yeni.json<LogoAynaAlCevabi>();
    assert.deepEqual([(await talep(y.coreId)).kalemler, y.coreNo === t2.no], [[['22', '6091']], false]);
  });

  test('TT-6 firması eksik teklif CORE numarasıyla bekler, tutarı fiyat görene görünür; firma eklenince aynı numarayla "verildi" açılır', async () => {
    yaz('satis-teklifi', 701, [{ ref: 7011, kod: mamul }, { ref: 7012, kod: 'ORN-YOK-701' }], { arpCode: 'ORN-C-701' });
    await tur('satis-teklifi');
    const a = await ayna('satis-teklifi', 701);
    assert.ok(a.ayrilan !== null);
    const b = await bekleyen('tt-acan', 'satis-teklifi', 701);
    assert.deepEqual([b?.no, b?.hal, b?.eksik.firma, b?.eksik.satir, b?.net, b?.paraBirimi, b?.kalemler[0]?.birimFiyat], [a.ayrilan, 'eksik', true, 0, '100', 'TRY', '25']);
    const gizli = await bekleyen('tt-fiyatsiz', 'satis-teklifi', 701);
    assert.deepEqual([gizli?.net, gizli?.paraBirimi, gizli?.kalemler[0]?.birimFiyat, gizli?.kalemler[0]?.tutar], [null, null, null, null]);
    await firmaEkle('ORN alici 701', 'ORN-C-701');
    await tur('satis-teklifi', 31);
    const s = await ayna('satis-teklifi', 701);
    assert.deepEqual([s.durum, s.core_no, await teklif(s.core_id)], ['alindi', a.ayrilan, { no: a.ayrilan, durum: 'verildi', fiyatlar: ['25', '25'] }]);
  });

  test('TT-7 dövizli bekleyen teklifte Logo\'nun TL tutarı döviz diye gösterilmez; fiyatı okunamayan kalem eksiktir; kalemsiz ve iptal teklif numara almaz', async () => {
    yaz('satis-teklifi', 702, [{ ref: 7021, kod: mamul, ek: { currencyPrice: 12.5, currencyType: 1 } }, { ref: 7022, kod: mamul }], { currencyType: 1 });
    yaz('satis-teklifi', 703, []);
    yaz('satis-teklifi', 704, [{ ref: 7041, kod: mamul }], { cancelled: true });
    await tur('satis-teklifi');
    const b = await bekleyen('tt-acan', 'satis-teklifi', 702);
    assert.deepEqual([b?.hal, b?.paraBirimi, b?.net, b?.kalemler.map((k) => [k.birimFiyat, k.tutar]), b?.eksik.satir], ['eksik', 'USD', null, [['12.5', null], [null, null]], 1]);
    const [kalemsiz, iptal] = [await ayna('satis-teklifi', 703), await ayna('satis-teklifi', 704)];
    assert.deepEqual([kalemsiz.durum, kalemsiz.ayrilan, iptal.durum, iptal.ayrilan], ['salt', null, 'iptal', null]);
  });

  test('TT-8 teklife giremeyen kart (hammadde) teklifi durdurmaz, tanım satırı olur; müşteri olmayan firmada teklif numarasıyla bekler', async () => {
    yaz('satis-teklifi', 720, [{ ref: 7201, kod }, { ref: 7202, kod: mamul }]);
    yaz('satis-teklifi', 721, [{ ref: 7211, kod: mamul }], { arpCode: 'ORN-T-TT' });
    await firmaEkle('ORN tedarikci', 'ORN-T-TT', 'tedarikci');
    await tur('satis-teklifi');
    const [a, f] = [await ayna('satis-teklifi', 720), await ayna('satis-teklifi', 721)];
    assert.deepEqual([a.durum, a.satirlar.map((k) => k.eksik)], ['alindi', [SATIS_TEKLIFI_ILETILERI.kartGirmezTanim, null]]);
    const kartli = await ortam.sahip.sorgu<{ kartli: boolean }>('SELECT malzeme_no IS NOT NULL AS kartli FROM siparisler_teklif_satiri WHERE teklif_id = $1 ORDER BY sira', [a.core_id]);
    assert.deepEqual(kartli.map((k) => k.kartli), [false, true]);
    assert.deepEqual([f.durum, f.ayrilan !== null, f.nedenler.length, f.nedenler[0]?.startsWith('ORN tedarikci: ')], ['salt', true, 1, true]);
  });

  test('TT-9 alınmış teklif Logo\'da değişince teklif değişmez, farkı yazılır; Logo\'da iptal ya da silinme yalnız uyarır', async () => {
    for (const ref of [705, 706]) yaz('satis-teklifi', ref, [{ ref: ref * 10 + 1, kod: mamul }]);
    await tur('satis-teklifi');
    const a = await ayna('satis-teklifi', 705);
    yaz('satis-teklifi', 705, [{ ref: 7051, kod: mamul, fiyat: 30 }, { ref: 7052, kod: mamul }], { arpCode: 'ORN-C-TT9' });
    await tur('satis-teklifi');
    assert.deepEqual([await farki('satis-teklifi', 705), await teklif(a.core_id)],
      [[['firma', CARI, 'ORN-C-TT9'], ['fiyat', '25', '30'], ['satir', null, 'eklendi']], { no: a.core_no, durum: 'verildi', fiyatlar: ['25'] }]);
    yaz('satis-teklifi', 705, [{ ref: 7051, kod: mamul, fiyat: 30 }], { cancelled: true });
    await tur('satis-teklifi');
    const uyari = (olay: string) => LOGO_IPTAL_ILETILERI.kaldi('satis-teklifi', olay, SATIS_TEKLIFI_ILETILERI.verilmis);
    assert.deepEqual([(await ayna('satis-teklifi', 705)).uyari, (await teklif(a.core_id)).durum], [uyari(LOGO_IPTAL_ILETILERI.iptal), 'verildi']);
    sil('satis-teklifi', 706);
    await tur('satis-teklifi', 25 * 60);
    assert.equal((await ayna('satis-teklifi', 706)).uyari, uyari(LOGO_IPTAL_ILETILERI.silindi));
  });

  test('TT-10 çift sayım şüphesindeki teklif aynı firmanın Logo\'ya gitmemiş teklifine bağlanır ya da yeni teklif olarak alınır; firması bağsızsa bağlanmaz', async () => {
    // CORE'da verilmiş, Logo'ya gitmemiş teklifler: Logo'dan alınanların Logo bağı çözülür.
    const refler = [707, 708, 714, 715, 716];
    const baskaFirma = await firmaEkle('ORN baska alici', 'ORN-C-TT716');
    for (const ref of refler) yaz('satis-teklifi', ref, [{ ref: ref * 10 + 1, kod: mamul }]);
    await tur('satis-teklifi');
    const [c1, c2] = [await ayna('satis-teklifi', 707), await ayna('satis-teklifi', 708)];
    for (const ref of refler) {
      const c = await ayna('satis-teklifi', ref);
      // Bağlanamayacaklar: reddedilen, arşivlenen ve başka firmanın teklifi.
      if (ref === 714) await ortam.sahip.sorgu("UPDATE siparisler_teklif SET durum = 'red', not_metni = 'ORN' WHERE id = $1", [c.core_id]);
      if (ref === 715) await ortam.sahip.sorgu("UPDATE siparisler_teklif SET arsiv_an = now(), arsivleyen_id = $2, arsiv_nedeni = 'deneme' WHERE id = $1", [c.core_id, acanId]);
      if (ref === 716) await ortam.sahip.sorgu("UPDATE siparisler_teklif SET firma_id = $2 WHERE id = $1", [c.core_id, baskaFirma]);
      await ortam.sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'bekliyor', logo_kayit_no = NULL, logodan_alindi = false, gonderildi = NULL, satir_refleri = '{}' WHERE teklif_id = $1", [c.core_id]);
      await ortam.sahip.sorgu("DELETE FROM logo_ayna WHERE tur = 'satis-teklifi' AND logo_kayit_no = $1", [ref]);
      sil('satis-teklifi', ref);
    }
    await ortam.sahip.sorgu("DELETE FROM logo_giden WHERE belge_turu = 'siparisler-teklifi'");
    yaz('satis-teklifi', 717, [{ ref: 7171, kod: mamul }], { number: c1.core_no });
    yaz('satis-teklifi', 718, [{ ref: 7181, kod: mamul }], { number: c2.core_no });
    yaz('satis-teklifi', 719, [{ ref: 7191, kod: mamul }], { number: c2.core_no, arpCode: 'ORN-C-YOK' });
    await tur('satis-teklifi');
    assert.deepEqual((await ayna('satis-teklifi', 717)).nedenler, [SATIS_TEKLIFI_ILETILERI.numaraCoreda]);
    const adaylar = async (ref: number) => (await iste('tt-acan', 'GET', `satis-teklifi/${String(ref)}/bag-adaylari`)).json<LogoBagAdaylariCevabi>().adaylar.map((x) => x.no);
    assert.deepEqual([(await adaylar(717)).sort(), await adaylar(719)], [[c1.core_no, c2.core_no].sort(), []]);
    assert.equal((await iste('tt-fiyatsiz', 'POST', 'satis-teklifi/717/bagla', { siparisId: c1.core_id })).statusCode, 403);
    const firmasiz = await iste('tt-acan', 'POST', 'satis-teklifi/719/bagla', { siparisId: c1.core_id });
    assert.deepEqual([firmasiz.statusCode, firmasiz.json<{ mesaj: string }>().mesaj], [409, CIFT_SAYIM_ILETILERI.firmaYok]);
    const sira = (await ortam.sahip.tek<{ id: number }>('SELECT id FROM siparisler_logo_gonderim WHERE teklif_id = $1', [c1.core_id]))!.id;
    await gonderimSururken('siparisler-teklifi', sira, 'satis-teklifi/717/bagla', c1.core_id!);
    const bag = await iste('tt-acan', 'POST', 'satis-teklifi/717/bagla', { siparisId: c1.core_id });
    assert.equal(bag.statusCode, 200, bag.body);
    assert.deepEqual([(await ayna('satis-teklifi', 717)).durum, (await ayna('satis-teklifi', 717)).core_id], ['bagli', c1.core_id]);
    assert.deepEqual(await ortam.sahip.tek("SELECT durum, logo_kayit_no AS ref FROM siparisler_logo_gonderim WHERE teklif_id = $1", [c1.core_id]), { durum: 'gonderildi', ref: '717' });
    assert.deepEqual(await ortam.sahip.tek("SELECT elle_baglayan AS kisi, logo_firma AS firma FROM logo_giden WHERE belge_turu = 'siparisler-teklifi' AND logo_kayit_no = '717'"),
      { kisi: acanId, firma: 1 });
    const yeni = await iste('tt-acan', 'POST', 'satis-teklifi/718/yeni-siparis');
    assert.equal(yeni.statusCode, 200, yeni.body);
    const y = yeni.json<LogoAynaAlCevabi>();
    assert.deepEqual([(await teklif(y.coreId)).durum, y.coreId === c2.core_id], ['verildi', false]);
  });

  test('TT-11 bekleyen teklif, teklifler listesinde tarihine göre teklifle aynı sıradadır; çip, sekme, arama, firma ve fiyat yetkisi süzer', async () => {
    const liste = async (kim: string, sorgu = '') => {
      const r = await app.inject({ method: 'GET', url: `/api/siparisler/teklifler/birlesik?sayfaBoyu=200${sorgu}`, headers: { cookie: cerez.get(kim) ?? '' } });
      assert.equal(r.statusCode, 200, r.body);
      return r.json<BirlesikTeklifCevabi>();
    };
    const logolar = (c: BirlesikTeklifCevabi): number[] => c.satirlar.flatMap((x) => (x.kaynak === 'logo' ? [x.logoKayitNo] : [])).sort((a, b) => a - b);
    const hepsi = await liste('tt-acan');
    assert.deepEqual(logolar(hepsi), [702, 703, 704, 719, 721]);
    assert.deepEqual([hepsi.satirlar.length, hepsi.toplam], [hepsi.toplam, hepsi.satirlar.length]);
    // Belge tarihi 28 Kasım'dır; bugün açılan tekliflerin altında, ilk sırada değil sondadır.
    assert.deepEqual(hepsi.satirlar.slice(-5).map((x) => x.kaynak), ['logo', 'logo', 'logo', 'logo', 'logo']);
    assert.deepEqual((await liste('tt-acan', '&sirala=no&yon=artan')).satirlar.map((x) => (x.kaynak === 'logo' ? x.no ?? x.logoNo : x.no)),
      (await ortam.sahip.sorgu<{ no: string }>('SELECT no FROM (SELECT unnest($1::text[]) AS no) x ORDER BY no', [hepsi.satirlar.map((x) => (x.kaynak === 'logo' ? x.no ?? x.logoNo : x.no))])).map((x) => x.no));
    assert.deepEqual(hepsi.kumeler, [{ deger: 'eksik', sayi: 4 }, { deger: 'cift-sayim', sayi: 1 }]);
    const eksik = await liste('tt-acan', '&kume=eksik');
    const degisen = [(await ayna('satis-teklifi', 705)).core_id, (await ayna('satis-teklifi', 706)).core_id].sort((a, b) => a! - b!);
    assert.deepEqual([logolar(eksik), eksik.satirlar.flatMap((x) => (x.kaynak === 'core' ? [x.id] : [])).sort((a, b) => a - b)], [[702, 721], degisen]);
    assert.deepEqual(eksik.satirlar.flatMap((x) => (x.kaynak === 'core' ? [x.eksik?.logodaDegisti] : [])), [true, true]);
    assert.deepEqual(logolar(await liste('tt-acan', '&kume=cift-sayim')), [719]);
    for (const s of ['&durum=verildi', '&arsiv=evet']) assert.deepEqual(logolar(await liste('tt-acan', s)), [], s);
    assert.deepEqual(logolar(await liste('tt-acan', '&ara=TT-702')), [702]);
    // 5050: bekleyen belge Logo'dan gelendir; CORE süzgecinde yoktur.
    assert.deepEqual([logolar(await liste('tt-acan', '&kaynak=logo')), logolar(await liste('tt-acan', '&kaynak=core'))], [[702, 703, 704, 719, 721], []]);
    const firmaId = (await bekleyen('tt-acan', 'satis-teklifi', 721))!.coreFirma!.id;
    assert.deepEqual(logolar(await liste('tt-acan', `&firmaId=${String(firmaId)}`)), [721]);
    const fiyatsiz = (await liste('tt-fiyatsiz')).satirlar.find((x) => x.kaynak === 'logo' && x.logoKayitNo === 721);
    assert.deepEqual(fiyatsiz?.kaynak === 'logo' ? [fiyatsiz.net, fiyatsiz.kalemler[0]?.birimFiyat] : null, [null, null]);
  });
});
