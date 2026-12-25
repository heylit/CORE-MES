import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Proje } from '#paylasilan/sozlesme/projeler.ts';
import type { SiparisAyrintisi, SiparisDonusumCevabi, SiparisListesiCevabi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { BirlesikSiparisCevabi, BirlesikTeklifCevabi, LogoBekleyenBelge, TeklifListeSatiri } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { ISLEMLER } from '#paylasilan/islemler.ts';
import { logodanSiparisGovdesi, teklifEkleGovdesi } from '#paylasilan/sozlesme/siparisler.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { logodanSiparisAc, logodanTeklifAc, logoKaydinaBagla } from './logodan-alma.ts';
import { eslesenBelgeler } from './liste-arama.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';

// 5045: sipariş ve teklif listesinde arama ile satır ayrıntıları (gerçek PostgreSQL, gerçek giriş). Veri uydurmadır (ORN-, Deneme).
describe('siparisler liste araması (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let sayac = 0;
  let isikFirma = 0;
  let oburFirma = 0;
  let flans = 0;
  let mil = 0;
  let baslikProjesi: Proje;
  let kalemProjesi: Proje;
  let a: SiparisAyrintisi;
  let b: SiparisAyrintisi;
  let t: TeklifAyrintisi;
  let u: TeklifAyrintisi;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const gonder = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  async function tamam<T>(istek: Promise<LightMyRequestResponse>): Promise<T> {
    const c = await istek;
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }
  async function girisYap(islemler: readonly string[] | null): Promise<string> {
    const kullaniciAdi = `liste-arama-${(sayac += 1)}`;
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kişi', kullaniciAdi, parola: PAROLA }));
    if (islemler === null) yoneticiId = id;
    else {
      const rol = await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`liste_arama_${sayac}`]);
      await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol!.id, islemler]);
      const yon = await o().sahip.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      await o().vt.tx(async (db) => { await rolAta(db, yoneticiId, id, rol!.id); await rolAl(db, yoneticiId, id, yon!.id); });
    }
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return String(c.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function kart(ad: string): Promise<number> {
    const kimlik = `ls-ara-${(sayac += 1)}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'LSA-', $2, 'aktif', $3, $4, $4) RETURNING no`, [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad, birim: 'adet' } }), yoneticiId]))!.no;
  }
  const kod = async (no: number): Promise<string> => (await o().sahip.tek<{ stok_kodu: string }>('SELECT stok_kodu FROM malzeme_katalog_karti WHERE no = $1', [no]))!.stok_kodu;
  const firma = async (ad: string): Promise<number> => (await tamam<{ firma: { id: number } }>(gonder('/musteri-tedarikci/firmalar/ekle', { ad, tur: 'musteri' }))).firma.id;
  const siparisAc = (firmaId: number, degisen: Record<string, unknown>): Promise<SiparisAyrintisi> => tamam(gonder('/siparisler/ekle', {
    firmaId, musteriSiparisNo: null, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-15'), kdvOrani: '20', odemeKosulu: null, aciklama: null, ...degisen,
  }));
  const kalem = (malzemeNo: number, ek: Record<string, unknown> = {}) => ({ malzemeNo, miktar: '4', birimFiyat: '2.5', termin: null, aciklama: null, ...ek });
  const teklifAc = (firmaId: number, degisen: Record<string, unknown>): Promise<TeklifAyrintisi> =>
    tamam(gonder('/siparisler/teklifler/ekle', { firmaId, istenenTarih: null, aciklama: null, ...degisen }));
  const komut = (x: TeklifAyrintisi, yol: string, govde: Record<string, unknown>): Promise<TeklifAyrintisi> =>
    tamam(gonder(`/siparisler/teklifler/${x.id}/${yol}`, { surum: x.surum, ...govde }));

  const siparisler = (sorgu: Record<string, string>, cerez = yonetici): Promise<BirlesikSiparisCevabi> =>
    tamam(oku(cerez, `/siparisler/birlesik?${new URLSearchParams(sorgu).toString()}`));
  const teklifler = (sorgu: Record<string, string>, cerez = yonetici): Promise<BirlesikTeklifCevabi> =>
    tamam(oku(cerez, `/siparisler/teklifler/birlesik?${new URLSearchParams(sorgu).toString()}`));
  const bulunan = (c: BirlesikSiparisCevabi | BirlesikTeklifCevabi): number[] => c.satirlar.flatMap((s) => (s.kaynak === 'core' ? [s.id] : [])).sort((x, y) => x - y);
  const siparisAra = async (ara: string, ek: Record<string, string> = {}): Promise<number[]> => bulunan(await siparisler({ ara, ...ek }));
  const teklifAra = async (ara: string, ek: Record<string, string> = {}): Promise<number[]> => bulunan(await teklifler({ ara, ...ek }));
  const teklifSatiri = async (id: number, cerez = yonetici): Promise<TeklifListeSatiri> => {
    const s = (await teklifler({ sayfaBoyu: '200' }, cerez)).satirlar.find((x) => x.kaynak === 'core' && x.id === id);
    assert.ok(s?.kaynak === 'core');
    return s;
  };

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_liste_arama');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = await girisYap(null);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('LSA-', 0) ON CONFLICT (onek) DO NOTHING");
    flans = await kart('Deneme  çelik flanş');
    mil = await kart('Deneme uzun mil');
    isikFirma = await firma('Deneme Işık Atölyesi');
    oburFirma = await firma('Deneme Öbür Firma');
    const proje = (ad: string): Promise<Proje> => tamam(gonder('/projeler', { ad, kategori: 'PRJ', firmaId: isikFirma }));
    baslikProjesi = await proje('Deneme gövde hattı');
    kalemProjesi = await proje('Deneme kapak hattı');
    a = await siparisAc(isikFirma, { musteriSiparisNo: 'ORN_PO%77', satirlar: [kalem(flans), kalem(mil)] });
    b = await siparisAc(oburFirma, { musteriSiparisNo: 'ORN-PO-88', satirlar: [kalem(mil)] });
    // Kayıtta kendiliğinden açılan projeler kaldırılır: aranan proje yalnız burada verilendir.
    await ortam.sahip.sorgu('UPDATE siparisler_siparis_satiri SET proje_id = NULL WHERE siparis_id = ANY($1::int[])', [[a.id, b.id]]);
    await ortam.sahip.sorgu('UPDATE siparisler_siparis SET proje_id = NULL WHERE id = $1', [b.id]);
    await ortam.sahip.sorgu('UPDATE siparisler_siparis SET proje_id = $2 WHERE id = $1', [a.id, baslikProjesi.id]);
    await ortam.sahip.sorgu('UPDATE siparisler_siparis_satiri SET proje_id = $2 WHERE siparis_id = $1 AND malzeme_no = $3', [a.id, kalemProjesi.id, mil]);
    t = await teklifAc(isikFirma, {
      baslik: 'Deneme braket talebi', projeId: baslikProjesi.id,
      satirlar: [{ malzemeNo: flans, tanim: 'Deneme ön braket', miktar: '10' }, { malzemeNo: null, tanim: 'Deneme arka braket', miktar: '5', projeId: kalemProjesi.id }],
    });
    u = await teklifAc(oburFirma, { baslik: 'Deneme öbür talep', satirlar: [{ malzemeNo: null, tanim: 'Deneme takoz', miktar: '1' }] });
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('T1-T3 sipariş: numara, müşteri sipariş no, firma, kalemdeki malzemenin kodu ve adı, başlık ve kalem projesinin kodu ve adı', async () => {
    for (const ara of [a.no, 'po%77', 'ışık atölye', await kod(flans), 'çelik flanş', `${await kod(flans)} deneme çelik`, baslikProjesi.kod, 'gövde hattı', kalemProjesi.kod, 'kapak hattı']) {
      assert.deepEqual(await siparisAra(ara), [a.id], ara);
    }
    assert.deepEqual(await siparisAra('uzun mil'), [a.id, b.id]);
    assert.deepEqual(await siparisAra('orn-po-88'), [b.id]);
    assert.deepEqual(await siparisAra('ORN-YOK'), []);
  });

  test('T1-T3 teklif: numara, konu, firma, malzeme, kartsız kalemin tanımı ve proje', async () => {
    for (const ara of [t.no, 'braket talebi', 'Işık', await kod(flans), 'celik flans', 'arka braket', baslikProjesi.kod, 'kapak hattı']) {
      assert.deepEqual(await teklifAra(ara), [t.id], ara);
    }
    assert.deepEqual(await teklifAra('takoz'), [u.id]);
  });

  test('T4 Türkçe harf, büyük-küçük ve boşluk farkı aramayı bozmaz; % ve _ düz karakterdir; boş arama süzmez', async () => {
    for (const ara of ['CELIK FLANS', 'ÇELİK   FLANŞ', '  isik ATOLYESI ']) assert.deepEqual(await siparisAra(ara), [a.id], ara);
    for (const [ara, id] of [['OBUR TALEP', u.id], ['ÖN BRAKET', t.id]] as const) assert.deepEqual(await teklifAra(ara), [id], ara);
    assert.deepEqual(await siparisAra('%'), [a.id]);
    assert.deepEqual(await siparisAra('_'), [a.id]);
    assert.deepEqual(await teklifAra('%'), []);
    assert.deepEqual(await siparisAra('   '), [a.id, b.id]);
  });

  test('T5 arama durum, firma ve arşiv süzgeciyle birlikte daralır; toplam ve sayfalama aramaya göredir; düz liste aynı kuralla arar', async () => {
    assert.deepEqual(await siparisAra('uzun mil', { firmaId: String(oburFirma) }), [b.id]);
    assert.deepEqual(await siparisAra('uzun mil', { durum: 'onayli' }), []);
    assert.deepEqual(await siparisAra('uzun mil', { arsiv: 'evet' }), []);
    const sayfa = await siparisler({ ara: 'uzun mil', sayfaBoyu: '1', sayfa: '2' });
    assert.deepEqual([sayfa.toplam, sayfa.satirlar.length], [2, 1]);
    const duz = await tamam<SiparisListesiCevabi>(oku(yonetici, `/siparisler?ara=${encodeURIComponent('çelik flanş')}`));
    assert.deepEqual([duz.toplam, duz.satirlar.map((s) => s.id)], [1, [a.id]]);
    const duzTeklif = await tamam<{ toplam: number }>(oku(yonetici, `/siparisler/teklifler?ara=${encodeURIComponent('çelik flanş')}`));
    assert.equal(duzTeklif.toplam, 1);
  });

  test('T6 deneme işaretli sipariş malzemesiyle de bulunmaz', async () => {
    const gizli = await siparisAc(oburFirma, { satirlar: [kalem(flans)] });
    await o().sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('siparis', $1, $2)", [String(gizli.id), yoneticiId]);
    assert.deepEqual(await siparisAra('çelik flanş'), [a.id]);
  });

  test('T7 ve T8 yetki: okuma işlemi olmayan arayamaz (403); fiyat işlemi olmayan aynı kayıtları bulur, tutarı null gelir', async () => {
    const yetkisiz = await girisYap(['malzemeler.oku', 'projeler.oku', 'siparisler.fiyat-oku']);
    for (const yol of ['/siparisler/birlesik', '/siparisler', '/siparisler/teklifler/birlesik', '/siparisler/teklifler']) {
      assert.equal((await oku(yetkisiz, `${yol}?ara=flans`)).statusCode, 403, yol);
    }
    const fiyatsiz = await girisYap(['siparisler.oku']);
    const s = await siparisler({ ara: 'çelik flanş' }, fiyatsiz);
    assert.deepEqual(bulunan(s), [a.id]);
    assert.ok(s.satirlar[0]?.kaynak === 'core');
    assert.deepEqual(s.satirlar[0].kalemler?.map((k) => [k.birimFiyat, k.tutar]), [[null, null], [null, null]]);
    let f = await teklifAc(isikFirma, { baslik: 'Deneme fiyatlı', satirlar: [{ malzemeNo: null, tanim: 'Deneme kama', miktar: '3' }] });
    f = await komut(f, 'surum-ver', { fiyatlar: [{ satirId: f.satirlar[0]!.id, birimFiyat: '10' }] });
    assert.deepEqual([(await teklifSatiri(f.id)).tutar, (await teklifSatiri(f.id, fiyatsiz)).tutar], ['30.00', null]);
  });

  test('sipariş satırı başlık projesini ve kaleminkini taşır; projesiz sipariş ve kalem null (T10)', async () => {
    const satirlar = (await siparisler({})).satirlar.filter((s) => s.kaynak === 'core');
    const ilk = satirlar.find((s) => s.id === a.id);
    assert.deepEqual([ilk?.proje?.kod, ilk?.kalemler?.map((k) => k.proje?.kod ?? null)], [baslikProjesi.kod, [null, kalemProjesi.kod]]);
    const obur = satirlar.find((s) => s.id === b.id);
    assert.deepEqual([obur?.proje ?? null, obur?.kalemler?.map((k) => k.proje)], [null, [null]]);
  });

  test('teklif satırı: kalemler, proje ve boş alanlar (T10); tutar iskontolu ve kabul edilen sürümün; siparişin numaraları görünür ve aranır', async () => {
    const yeni = await teklifSatiri(t.id);
    assert.deepEqual(yeni.kalemler?.map((k) => [k.sira, k.malzemeKodu, k.malzemeAdi, k.tanim, k.miktar, k.proje?.kod]), [
      [1, await kod(flans), 'Deneme  çelik flanş', 'Deneme ön braket', '10.000', baslikProjesi.kod], [2, null, null, 'Deneme arka braket', '5.000', kalemProjesi.kod]]);
    assert.deepEqual([yeni.tutar, yeni.tutarSurumNo, yeni.musteriRfqNo, yeni.siparisNo, yeni.musteriSiparisNo], [null, null, null, null, null]);

    let k = await teklifAc(oburFirma, { baslik: 'Deneme dönüşen', satirlar: [{ malzemeNo: mil, tanim: 'Deneme mil', miktar: '10' }] });
    const fiyatlar = (birimFiyat: string) => [{ satirId: k.satirlar[0]!.id, birimFiyat }];
    k = await komut(k, 'surum-ver', { fiyatlar: fiyatlar('10'), iskontoOrani: '5' });
    k = await komut(k, 'surum-ver', { fiyatlar: fiyatlar('12') });
    assert.deepEqual([(await teklifSatiri(k.id)).tutar, (await teklifSatiri(k.id)).tutarSurumNo], ['120.00', 2]);
    k = await komut(k, 'kabul', { surumNo: 1 });
    assert.deepEqual([(await teklifSatiri(k.id)).tutar, (await teklifSatiri(k.id)).tutarSurumNo], ['95.00', 1]);
    const d = await tamam<SiparisDonusumCevabi>(gonder(`/siparisler/teklifler/${k.id}/siparise-donustur`, {
      surum: k.surum, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-20'), kdvOrani: '20', musteriSiparisNo: 'ORN-PO-99',
    }));
    const siparisNo = (await tamam<SiparisAyrintisi>(oku(yonetici, `/siparisler/${d.siparisId}`))).no;
    const son = await teklifSatiri(k.id);
    assert.deepEqual([son.siparisNo, son.musteriSiparisNo], [siparisNo, 'ORN-PO-99']);
    assert.deepEqual(await teklifAra('orn-po-99'), [k.id]);
    assert.deepEqual(await teklifAra(siparisNo), [k.id]);
  });

  test('T1-T3 teklif: kendi RFQ\'sunun iki numarası, yalnız başlıktaki proje, çift boşluklu tanım ve firma kodu', async () => {
    const proje = await tamam<Proje>(gonder('/projeler', { ad: 'Deneme salt başlık', kategori: 'PRJ', firmaId: isikFirma }));
    const k = await teklifAc(isikFirma, { baslik: 'Deneme bağlı', satirlar: [{ malzemeNo: null, tanim: 'Deneme  oluklu  boru', miktar: '1' }] });
    const r = await tamam<{ id: number; no: string }>(gonder('/siparisler/rfq/ekle', { firmaId: isikFirma, musteriRfqNo: 'ORN-MRFQ-5', konu: 'Deneme istek', kalemler: [{ tanim: 'Deneme', miktar: '1' }] }));
    await o().sahip.sorgu('UPDATE siparisler_teklif SET rfq_id = $2, proje_id = $3 WHERE id = $1', [k.id, r.id, proje.id]);
    await o().sahip.sorgu('UPDATE siparisler_teklif_satiri SET proje_id = NULL WHERE teklif_id = $1', [k.id]);
    for (const ara of [r.no, 'orn-mrfq-5', 'salt başlık', proje.kod, 'oluklu boru', 'Deneme  oluklu  boru']) assert.deepEqual(await teklifAra(ara), [k.id], ara);
    await o().sahip.sorgu("UPDATE musteri_tedarikci_firma SET kod = 'ORN-F-77' WHERE id = $1", [oburFirma]);
    for (const ara of ['orn-f-77', 'ORN-F-77 deneme öbür']) { const s = await siparisAra(ara); assert.deepEqual([s.includes(b.id), s.includes(a.id)], [true, false], ara); }
    assert.ok((await teklifAra('orn-f-77')).includes(u.id));
  });

  test('T9 teklifin yalnız geçerli kalemleri aranır ve listelenir; eski sürümün kalemi bulunmaz', async () => {
    let k = await teklifAc(isikFirma, { baslik: 'Deneme kalemi değişen', satirlar: [{ malzemeNo: null, tanim: 'Deneme eski yatak', miktar: '1' }] });
    k = await komut(k, 'surum-ver', { fiyatlar: [{ satirId: k.satirlar[0]!.id, birimFiyat: '1' }] });
    k = await komut(k, 'duzenle', {
      istenenTarih: null, aciklama: null, kosullar: {}, satirlar: [{ malzemeNo: null, tanim: 'Deneme yeni yatak', miktar: '1', birimFiyat: '2' }],
    });
    assert.deepEqual((await teklifSatiri(k.id)).kalemler?.map((x) => x.tanim), ['Deneme yeni yatak']);
    assert.deepEqual([await teklifAra('eski yatak'), await teklifAra('yeni yatak')], [[], [k.id]]);
  });

  test('K1-K4 (5050) Logo\'dan alınan sipariş ve teklif listede ve kaydın içinde işaretli; CORE\'da açılıp sonradan Logo kaydına bağlanan CORE kalır; süzgeç ikisini ayırır', async () => {
    const kisi = { id: yoneticiId, ad: 'Deneme Kişi', islemler: [...ISLEMLER] };
    const govde = { firmaId: oburFirma, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-15'), kdvOrani: '20', satirlar: [kalem(mil)] };
    const alinan = (await o().vt.tx((db) => logodanSiparisAc(db, kisi, {
      siparis: logodanSiparisGovdesi.parse({ ...govde, musteriSiparisNo: 'ORN-KY-1' }), logoKayitNo: '9101', satirKayitNolari: [91011], onayla: false }))).siparis;
    const bagli = await siparisAc(oburFirma, { musteriSiparisNo: 'ORN-KY-2', satirlar: [kalem(mil)] });
    await o().vt.tx((db) => logoKaydinaBagla(db, bagli.id, { firmaId: oburFirma, logoKayitNo: '9102', yer: { firma: 1, donem: 1 } }));
    const duz = await siparisAc(oburFirma, { musteriSiparisNo: 'ORN-KY-3', satirlar: [kalem(mil)] });
    const isaret = new Map((await siparisler({ ara: 'orn-ky' })).satirlar.flatMap((x) => (x.kaynak === 'core' ? [[x.id, x.logodanAlindi] as const] : [])));
    assert.deepEqual([alinan, bagli, duz].map((x) => isaret.get(x.id)), [true, false, false]);
    assert.deepEqual([await siparisAra('orn-ky', { kaynak: 'logo' }), await siparisAra('orn-ky', { kaynak: 'core' })], [[alinan.id], [bagli.id, duz.id]]);
    assert.equal((await siparisler({ ara: 'orn-ky', kaynak: 'core' })).toplam, 2);
    for (const [x, beklenen] of [[alinan, true], [bagli, false], [duz, false]] as const) {
      assert.equal((await tamam<SiparisAyrintisi>(oku(yonetici, `/siparisler/${x.id}`))).logodanAlindi, beklenen);
    }

    const teklifGovdesi = (baslik: string) => ({ baslik, satirlar: [{ malzemeNo: null, tanim: 'Deneme', miktar: '1' }] });
    const at = (await o().vt.tx((db) => logodanTeklifAc(db, kisi, {
      teklif: teklifEkleGovdesi.parse({ firmaId: oburFirma, ...teklifGovdesi('Deneme kaynakça bir') }), birimFiyatlar: ['5'], kdvOrani: '20', gecerlilik: null, aciklama: null,
      logoKayitNo: '9201', satirKayitNolari: [92011] }))).teklif;
    const ct = await teklifAc(oburFirma, teklifGovdesi('Deneme kaynakça iki'));
    assert.deepEqual([(await teklifSatiri(at.id)).logodanAlindi, (await teklifSatiri(ct.id)).logodanAlindi], [true, false]);
    assert.deepEqual([await teklifAra('kaynakça', { kaynak: 'logo' }), await teklifAra('kaynakça', { kaynak: 'core' })], [[at.id], [ct.id]]);
    for (const [x, beklenen] of [[at, true], [ct, false]] as const) {
      assert.equal((await tamam<TeklifAyrintisi>(oku(yonetici, `/siparisler/teklifler/${x.id}`))).logodanAlindi, beklenen);
    }
    assert.equal((await oku(yonetici, '/siparisler/birlesik?kaynak=baska')).statusCode, 400);
  });

  test('4814 yeni sütunlar düz ve birleşik listede aynı sıralanır; boş değer iki yönde de sonda; tutar kabul edilen sürümündür ve fiyat işlemi ister', async () => {
    const f = await firma('Deneme Sıra Firması');
    const proje = (ad: string): Promise<Proje> => tamam(gonder('/projeler', { ad, kategori: 'PRJ', firmaId: f }));
    const [zimba, cizgi] = [await proje('Deneme Zımba'), await proje('Deneme Çizgi')];
    const kisi = { id: yoneticiId, ad: 'Deneme Kişi', islemler: [...ISLEMLER] };
    const s1 = (await o().vt.tx((db) => logodanSiparisAc(db, kisi, {
      siparis: logodanSiparisGovdesi.parse({ firmaId: f, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-15'), kdvOrani: '20', musteriSiparisNo: 'ORN-S-10', satirlar: [kalem(mil)] }),
      logoKayitNo: '9301', satirKayitNolari: [93011], onayla: false }))).siparis;
    const s2 = await siparisAc(f, { musteriSiparisNo: 'ORN-S-2', satirlar: [kalem(mil)] });
    const s3 = await siparisAc(f, { satirlar: [kalem(mil)] });
    for (const [x, p, odeme, aciklama] of [[s1, zimba.id, 'Peşin', 'Çelik'], [s2, cizgi.id, null, 'Zımba'], [s3, null, '30 gün', 'Cam']] as const) {
      await o().sahip.sorgu('UPDATE siparisler_siparis SET proje_id = $2, odeme_kosulu = $3, aciklama = $4 WHERE id = $1', [x.id, p, odeme, aciklama]);
    }
    // Teklifler ayrı firmadadır: siparişe dönüşenler sipariş sırasına karışmaz.
    const g = await firma('Deneme Sıra Teklif');
    const teklifi = (ad: string) => teklifAc(g, { baslik: ad, satirlar: [{ malzemeNo: mil, tanim: 'Deneme', miktar: '1' }] });
    const [ilk, t3, orta] = [await teklifi('Deneme bir'), await teklifi('Deneme üç'), await teklifi('Deneme iki')];
    const ver = (x: TeklifAyrintisi, fiyat: string) => komut(x, 'surum-ver', { fiyatlar: [{ satirId: x.satirlar[0]!.id, birimFiyat: fiyat }] });
    const donustur = async (x: TeklifAyrintisi, no: string): Promise<TeklifAyrintisi> => {
      await tamam(gonder(`/siparisler/teklifler/${x.id}/siparise-donustur`, { surum: x.surum, siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-20'), kdvOrani: '20', musteriSiparisNo: no }));
      return x;
    };
    const t1 = await donustur(await komut(await ver(ilk, '90'), 'kabul', { surumNo: 1 }), 'ORN-S-10');
    // Fiyatı düşen sürüm onay ister (4935).
    const t2 = await donustur(await komut(await komut(await ver(await ver(orta, '1200'), '5'), 'iskonto-onayla', {}), 'kabul', { surumNo: 1 }), 'ORN-S-2');
    const rfq = async (no: string) => (await tamam<{ id: number }>(gonder('/siparisler/rfq/ekle', { firmaId: g, musteriRfqNo: no, konu: 'Deneme', kalemler: [{ tanim: 'Deneme', miktar: '1' }] }))).id;
    for (const [x, p, r] of [[t1, zimba.id, await rfq('ORN-R-10')], [t2, cizgi.id, await rfq('ORN-R-2')], [t3, null, null]] as const) {
      await o().sahip.sorgu('UPDATE siparisler_teklif SET proje_id = $2, rfq_id = $3 WHERE id = $1', [x.id, p, r]);
    }

    const sira = async (yol: string, firmaId: number, adlar: ReadonlyMap<number, number>, sirala: string, yon: string): Promise<(number | undefined)[]> =>
      (await tamam<{ satirlar: { id: number }[] }>(oku(yonetici, `${yol}?firmaId=${firmaId}&sirala=${sirala}&yon=${yon}`))).satirlar.map((x) => adlar.get(x.id));
    const siparisSirasi = new Map([[s1.id, 1], [s2.id, 2], [s3.id, 3]]);
    const teklifSirasi = new Map([[t1.id, 1], [t2.id, 2], [t3.id, 3]]);
    for (const [yollar, firmaId, adlar, beklenen] of [
      [['/siparisler', '/siparisler/birlesik'], f, siparisSirasi, {
        musteriSiparisNo: [[2, 1, 3], [1, 2, 3]], proje: [[2, 1, 3], [1, 2, 3]], odemeKosulu: [[3, 1, 2], [1, 3, 2]], aciklama: [[3, 1, 2], [2, 1, 3]], kaynak: [[2, 3, 1], [1, 3, 2]],
      }],
      [['/siparisler/teklifler', '/siparisler/teklifler/birlesik'], g, teklifSirasi, {
        tutar: [[1, 2, 3], [2, 1, 3]], proje: [[2, 1, 3], [1, 2, 3]], siparis: [[1, 2, 3], [2, 1, 3]], musteriSiparisNo: [[2, 1, 3], [1, 2, 3]], musteriRfqNo: [[2, 1, 3], [1, 2, 3]],
      }],
    ] as const) {
      for (const yol of yollar) {
        for (const [alan, [artan, azalan]] of Object.entries(beklenen)) {
          assert.deepEqual([await sira(yol, firmaId, adlar, alan, 'artan'), await sira(yol, firmaId, adlar, alan, 'azalan')], [artan, azalan], `${yol} ${alan}`);
        }
      }
    }
    const fiyatsiz = await girisYap(['siparisler.oku']);
    for (const yol of ['/siparisler/teklifler', '/siparisler/teklifler/birlesik']) assert.equal((await oku(fiyatsiz, `${yol}?sirala=tutar`)).statusCode, 403, yol);
  });

  test('T12 CORE\'a girmemiş Logo belgesi aynı kuralla aranır; CORE firmasının adı da', () => {
    const belge = {
      no: 'ORN-SS-1', logoNo: 'ORN-LG-1', cariKodu: 'ORN-C-1', cariAdi: 'Deneme cari', coreFirma: { id: 1, ad: 'Deneme Işık' }, musteriSiparisNo: 'ORN-PO-5',
      kalemler: [{ kod: 'ORN-K-1', ad: 'Çelik pim' }],
    } as unknown as LogoBekleyenBelge;
    for (const ara of [undefined, '', 'orn-ss-1', 'lg-1', 'c-1 deneme', 'IŞIK', 'po-5', 'ORN-K-1 celik']) assert.equal(eslesenBelgeler([belge], ara).length, 1, ara);
    assert.equal(eslesenBelgeler([belge], 'yok').length, 0);
  });
});
