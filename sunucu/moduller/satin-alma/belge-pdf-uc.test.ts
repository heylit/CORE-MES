import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { SartnameCevabi } from '#paylasilan/sozlesme/rota.ts';
import type { MalzemeSecenekleriCevabi, SartnameEkiCevabi, Talep, TalepGovdesi, Tedarikci, TeklifIstekFormuCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import { BELGE_EK_TOPLAM_EN_COK, SARTNAME_EKI_AZAMI_BAYT, SARTNAME_EKI_AZAMI_SAYFA, SARTNAME_METNI_EN_COK } from '#paylasilan/sozlesme/belge-eposta-sabitleri.ts';
import type { BelgeEpostasiHazirligiCevabi, SatinAlmaBelgesiKagidiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import { satinAlmaBelgeDosyaAdi, siparisEmriKagidi, siparisEmriToplami, teklifTalebiKagidi } from '#paylasilan/satin-alma-belgeleri.ts';
import { satinAlmaFormGorunumu } from '#paylasilan/satin-alma-form-pdf.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { satinAlmaBelgesi } from './disari.ts';
import { siparisEmriGirdisi, teklifTalebiGirdisi } from './belge-pdf.ts';
import { varsayilanOdemePlani } from './kurallar.ts';
import { talepOku } from './servis.ts';
import { siparisOdemeKosullari } from './sorgular.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4425 E5 (Risk k1): e-postaya eklenen belge sunucuda üretilir; sürüm, "yalnız o tedarikçinin siparişi" ve yetki sunucuda.
// 1x1 PNG (tarayıcının yeniden çizdiği biçim) ve 1x1 WebP; logo ayarı ikisini de kabul eder.
const PNG_LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
const WEBP_LOGO = 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==';
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satın alma belgesi PDF ucu 4425 E5 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '', finans: '', yazar: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let firmaC = 0;
  let KATALOG = '';

  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: 'ORN Ø20x1000', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][], ek: Record<string, unknown> = {}) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '10',
    nakliye: '40', digerMasraf: '0', teslimSekli: '', nakliyeDahil: false, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })), ...ek,
  });
  const pdfAdresi = (t: Talep, tur: string, firmaId: number, surum?: number) =>
    `/satin-alma-talepleri/${t.id}/belgeler/${tur}/pdf?firmaId=${String(firmaId)}${surum === undefined ? '' : `&surum=${String(surum)}`}`;
  const pdfAc = async (r: Cevap) => {
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.headers['content-type'], 'application/pdf');
    return PDFDocument.load(r.rawPayload);
  };

  // Teklif A ve B firmasından istenmiş, karar A (K1 10 x 10 TL, K2 4 x 5 TL, iskonto %10, nakliye 40 TL dahil değil), müdür onaylı.
  async function onayli(ekA: Record<string, unknown> = {}, kademe: { esik: string; birimFiyat: string }[] = []): Promise<{ t: Talep; k1: string; k2: string; a: string; b: string }> {
    const g: TalepGovdesi = {
      id: randomUUID(), baslik: 'ORN belge talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const a = teklif(firmaA, 'ORN Tedarik A', [[k1, '10'], [k2, '5']], ekA);
    if (kademe.length > 0) a.fiyatlar = a.fiyatlar.map((f) => (f.kalemId === k1 ? { ...f, basamaklar: kademe } : f));
    const b = teklif(firmaB, 'ORN Tedarik B', [[k1, '12'], [k2, '5']]);
    const istekler = [{ firmaId: firmaA, gonderim: '2026-11-01', sonTarih: '2026-11-10' }, { firmaId: firmaB, gonderim: '2026-11-01', sonTarih: null }];
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifIstekleri: istekler, teklifler: [a, b] }));
    const onayda = tamam<Talep>(await kaydet(c.sa, {
      ...govde(deg), durum: 'onayda', teklifIstekleri: istekler, teklifler: [a, b],
      karar: { mod: 'tek', teklifId: a.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    const son = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    return { t: son, k1, k2, a: a.id, b: b.id };
  }
  // Teklif istenmiş, değerlendirmede (kilitsiz) talep.
  async function istenmis(): Promise<{ t: Talep; k1: string; k2: string }> {
    const g = {
      id: randomUUID(), baslik: 'ORN form talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const [k1, k2] = t.kalemler.map((k) => k.id) as [string, string];
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'teklif_isteniyor', teklifIstekleri: [{ firmaId: firmaA, gonderim: '2026-11-01', sonTarih: '2026-11-10' }] }));
    return { t: deg, k1, k2 };
  }
  const formYaz = (cerez: string, t: Talep, kalemler: unknown[], surum = t.surum) =>
    istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/form-kalemleri`, { kalemler, surum });

  const siparisVer = async (t: Talep, teklifId: string, paylar: [string, string, string][], ek: object = {}) => tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
    siparisler: [{ teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: 'ORN Depo 1', tedarikciNotu: 'ORN teyit', icNot: 'ORN iç', ...ek }],
    paylar: paylar.map(([kalemId, miktar, birimFiyat]) => ({ kalemId, teklifId, miktar, birimFiyat, beklenenTeslim: null, notlar: '' })), gerekce: '', surum: t.surum,
  }));

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_belge_pdf');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    c.finans = await rolluKisi('finans', 'muhasebe_finans');
    // Satın alma yazarı ama ayar yetkisi yok (yerleşik rollerde bu ayrım yok): şartnameyi görür, değiştiremez.
    await vt().tx(async (db) => {
      const r = await db.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('gecici_sa_yazar', 'Geçici satın alma yazarı') RETURNING id");
      await db.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'sayfa.satin-alma'), ($1, 'satin-alma.oku'), ($1, 'satin-alma.yaz'), ($1, 'satin-alma.fiyat-oku')", [r?.id]);
    });
    c.yazar = await rolluKisi('sayazar', 'gecici_sa_yazar');
    const firmaAc = async (ad: string, ePosta: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci', ePosta })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A', 'teklif@orn-a.example');
    firmaB = await firmaAc('ORN Tedarik B', 'teklif@orn-b.example');
    firmaC = await firmaAc('ORN Tedarik C', 'teklif@orn-c.example');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-bp-1/kaydet', {
      kayit: { id: 'sa-bp-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-BPD-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-bp-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const malzeme = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-BPD-00001')).malzemeler.find((m) => m.kod === 'HM-BPD-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: malzeme, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('T9: belge ucu satın almada yazmayı ister; talep eden (kalite) 403, oturumsuz 401', async () => {
    const { t } = await onayli();
    assert.equal((await istek(c.talep, 'GET', pdfAdresi(t, 'teklif-talebi', firmaA))).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/api${pdfAdresi(t, 'teklif-talebi', firmaA)}` })).statusCode, 401);
  });

  test('Teklif Talep Formu: yalnız teklif istenen firmaya; RFQ no başlıkta, istenmeyen firma 404, olmayan talep 404', async () => {
    const { t } = await onayli();
    const belge = await pdfAc(await istek(c.sa, 'GET', pdfAdresi(t, 'teklif-talebi', firmaA)));
    assert.ok(belge.getPageCount() >= 1);
    assert.ok((belge.getTitle() ?? '').endsWith(` ${t.rfqNo ?? t.no}`), belge.getTitle());
    assert.equal((await istek(c.sa, 'GET', pdfAdresi(t, 'teklif-talebi', firmaC))).statusCode, 404);
    assert.equal((await istek(c.sa, 'GET', pdfAdresi({ ...t, id: randomUUID() }, 'teklif-talebi', firmaA))).statusCode, 404);
  });

  test('Risk k1: Sipariş Emri sipariş verilmeden 409; verilince o firmanın siparişiyle üretilir; siparişi olmayan firma 409; eski sürüm 409', async () => {
    const { t, k1, k2, a } = await onayli();
    assert.equal((await istek(c.sa, 'GET', pdfAdresi(t, 'siparis-emri', firmaA))).statusCode, 409);
    const verilen = await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const no = verilen.karar!.siparisler[0]!.no!;
    const belge = await pdfAc(await istek(c.sa, 'GET', pdfAdresi(verilen, 'siparis-emri', firmaA, verilen.surum)));
    assert.equal(belge.getTitle(), `Satınalma Sipariş Emri ${no}`);
    assert.equal((await istek(c.sa, 'GET', pdfAdresi(verilen, 'siparis-emri', firmaB))).statusCode, 409);
    assert.equal((await istek(c.sa, 'GET', pdfAdresi(verilen, 'siparis-emri', firmaA, verilen.surum - 1))).statusCode, 409);
  });

  test('4517 a: GET PDF hiçbir şey yazmaz; kaydet komutu belgeyi talebin Ortak Dosyalar klasörüne tedarikçi adıyla yazar, aynı belge yeni sürüm açmaz; yetkisiz 403; hata belgesi yazmaz', async () => {
    const { t, k1, k2, a } = await onayli();
    const satirlar = () => vt().tx((db) => db.sorgu<{ ad: string; surum: number }>(
      `SELECT d.ad, (SELECT count(*)::int FROM ortak_dosyalar_surum s WHERE s.dosya_id = d.id) AS surum
       FROM ortak_dosyalar_dosya d JOIN ortak_dosyalar_klasor k ON k.id = d.klasor_id
       WHERE k.kaynak_tur = 'satin-alma-talebi' AND k.kaynak_anahtar = $1 ORDER BY d.ad`, [t.id]));
    const kaydetKomutu = (cerez: string, tur: string, firmaId: number | null) =>
      istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/belgeler/${tur}/ortak-dosyaya-kaydet`, { firmaId });
    await pdfAc(await istek(c.sa, 'GET', pdfAdresi(t, 'teklif-talebi', firmaA)));
    tamam(await istek(c.sa, 'GET', pdfAdresi(t, 'teklif-talebi', firmaA).replace('/pdf?', '/kagit?')));
    assert.deepEqual(await satirlar(), []);
    assert.deepEqual(tamam(await kaydetKomutu(c.sa, 'teklif-talebi', firmaA)), { kaydedildi: true });
    assert.deepEqual(tamam(await kaydetKomutu(c.sa, 'teklif-talebi', firmaA)), { kaydedildi: true });
    tamam(await kaydetKomutu(c.sa, 'teklif-talebi', firmaB));
    const tf = satinAlmaBelgeDosyaAdi('teklif-talebi', t.rfqNo ?? t.no).replace(/\.pdf$/, '');
    assert.deepEqual(await satirlar(), [{ ad: `${tf} - ORN Tedarik A.pdf`, surum: 1 }, { ad: `${tf} - ORN Tedarik B.pdf`, surum: 1 }]);
    // 4532 genel form (firmasız) de yazılır: tedarikçi adı eklenmez, ikinci kayıt yeni sürüm açmaz; firmasız Sipariş Emri 400.
    tamam(await kaydetKomutu(c.sa, 'teklif-talebi', null));
    tamam(await kaydetKomutu(c.sa, 'teklif-talebi', null));
    const genelAd = satinAlmaBelgeDosyaAdi('teklif-talebi', t.rfqNo ?? t.no, true);
    assert.deepEqual((await satirlar()).find((x) => x.ad === genelAd), { ad: genelAd, surum: 1 });
    assert.equal((await kaydetKomutu(c.sa, 'siparis-emri', null)).statusCode, 400);
    // 4551: yan panelin metinleriyle indirilen form aynı metinlerle yazılır; farklı metin yeni sürüm, aynı metin yeni sürüm değil.
    const panelli = () => istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/belgeler/teklif-talebi/ortak-dosyaya-kaydet`, { firmaId: firmaA, taslak: { giris: 'ORN panel girişi' } });
    tamam(await panelli());
    tamam(await panelli());
    assert.deepEqual((await satirlar()).find((x) => x.ad === `${tf} - ORN Tedarik A.pdf`), { ad: `${tf} - ORN Tedarik A.pdf`, surum: 2 });
    assert.equal((await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/belgeler/teklif-talebi/ortak-dosyaya-kaydet`, { firmaId: firmaA, taslak: { genelSartlar: Array(11).fill('x') } })).statusCode, 400);
    assert.equal((await kaydetKomutu(c.talep, 'teklif-talebi', firmaA)).statusCode, 403);
    // Sipariş verilmeden Sipariş Emri üretilemez: komut 409, klasöre bir şey yazılmaz.
    assert.equal((await kaydetKomutu(c.sa, 'siparis-emri', firmaA)).statusCode, 409);
    const verilen = await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    tamam(await kaydetKomutu(c.sa, 'siparis-emri', firmaA));
    const no = verilen.karar!.siparisler[0]!.no!;
    assert.ok((await satirlar()).some((x) => x.ad === `Satınalma Sipariş Emri ${no} - ORN Tedarik A.pdf` && x.surum === 1));
  });

  test('4441 referans 2b: şartname PDF\'i Sipariş Emri\'nin arkasına eklenir (teklif formuna değil, sipariş başına kapatılır); yenisi eskisinin yerine geçer; okunamayan ve sayfa sınırını aşan 422; kaldırılınca tek; değiştirme ayar yetkisi', async () => {
    // Risk U1: şartnameli Sipariş Emri PDF'i e-posta ek toplamına pay bırakır.
    assert.ok(SARTNAME_EKI_AZAMI_BAYT <= BELGE_EK_TOPLAM_EN_COK / 2);
    const sartname = async (sayfa: number) => { const d = await PDFDocument.create(); for (let i = 0; i < sayfa; i++) d.addPage(); return Buffer.from(await d.save()); };
    const yukleAs = async (cerez: string, icerik: Buffer) => {
      const ozet = createHash('sha256').update(icerik).digest('hex');
      tamam(await istek(cerez, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
      return ozet;
    };
    const yukle = (icerik: Buffer) => yukleAs(c.sa, icerik);
    const YOL = '/satin-alma-siparis-emri-sartnamesi';
    const bagla = (cerez: string, ozet: string) => istek(cerez, 'POST', `${YOL}/bagla`, { ozet, dosyaAdi: 'ORN Genel Şartname.pdf' });
    const { t, k1, k2, a } = await onayli();
    const verilen = await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const sayfa = async (tur: string, ek = '') => (await pdfAc(await istek(c.sa, 'GET', `${pdfAdresi(verilen, tur, firmaA)}${ek}`))).getPageCount();
    const [emir, form] = [await sayfa('siparis-emri'), await sayfa('teklif-talebi')];
    assert.deepEqual(tamam<SartnameEkiCevabi>(await istek(c.sa, 'GET', YOL)), { dosya: null, form: null });
    const o1 = await yukle(await sartname(3));
    assert.equal((await bagla(c.talep, o1)).statusCode, 403);
    assert.equal((await istek(c.talep, 'GET', YOL)).statusCode, 403);
    const b1 = tamam<SartnameEkiCevabi>(await bagla(c.sa, o1));
    assert.deepEqual([b1.dosya?.ozet, b1.dosya?.ad, b1.dosya?.sayfa], [o1, 'ORN Genel Şartname.pdf', 3]);
    assert.deepEqual([await sayfa('siparis-emri'), await sayfa('teklif-talebi')], [emir + 3, form]);
    // Sipariş başına seçim: "Şartnameyi ekle" kapalıysa Sipariş Emri tek başına.
    assert.equal(await sayfa('siparis-emri', '&sartname=hayir'), emir);
    const d = await istek(c.sa, 'GET', `${YOL}/${o1}/dosya`);
    assert.equal(d.statusCode, 200);
    // E-posta penceresi: belge boyutu şartnamesiz, şartname ayrı satırda (ad, sayfa); teklif formunda şartname yok.
    const hazirlik = (tur: string) => istek(c.sa, 'GET', `/satin-alma-talepleri/${verilen.id}/belge-epostasi/${tur}?firmaId=${String(firmaA)}`);
    const he = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik('siparis-emri'));
    assert.deepEqual([he.sartname?.ad, he.sartname?.sayfa], ['ORN Genel Şartname.pdf', 3]);
    assert.equal(he.belge?.boyut, (await istek(c.sa, 'GET', `${pdfAdresi(verilen, 'siparis-emri', firmaA)}&sartname=hayir`)).rawPayload.length);
    assert.equal(tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik('teklif-talebi')).sartname, null);
    // Yazar (ayarsız) yüklü şartnameyi görür; bağlayamaz, kaldıramaz, dosyayı ayrıca açamaz; bağ değişmez.
    assert.equal(tamam<SartnameEkiCevabi>(await istek(c.yazar, 'GET', YOL)).dosya?.ozet, o1);
    assert.equal((await istek(c.yazar, 'GET', `${YOL}/${o1}/dosya`)).statusCode, 403);
    assert.equal((await bagla(c.yazar, await yukleAs(c.yazar, await sartname(1)))).statusCode, 403);
    assert.equal((await istek(c.yazar, 'POST', `${YOL}/${o1}/kaldir`, {})).statusCode, 403);
    assert.equal(tamam<SartnameEkiCevabi>(await istek(c.sa, 'GET', YOL)).dosya?.ozet, o1);
    // Sayfa sınırını bir aşan PDF bağlanmaz (422), önceki bağ yerinde kalır.
    const fazla = await bagla(c.sa, await yukle(await sartname(SARTNAME_EKI_AZAMI_SAYFA + 1)));
    assert.equal(fazla.statusCode, 422, fazla.body);
    assert.equal(tamam<SartnameEkiCevabi>(await istek(c.sa, 'GET', YOL)).dosya?.ozet, o1);
    assert.equal(await sayfa('siparis-emri'), emir + 3);
    const o2 = await yukle(await sartname(2));
    assert.deepEqual(tamam<SartnameEkiCevabi>(await bagla(c.sa, o2)).dosya?.sayfa, 2);
    assert.equal(await sayfa('siparis-emri'), emir + 2);
    assert.equal((await istek(c.sa, 'GET', `${YOL}/${o1}/dosya`)).statusCode, 404);
    const bozuk = await bagla(c.sa, await yukle(Buffer.from('%PDF-1.4\n%ORN bozuk dosya\n')));
    assert.equal(bozuk.statusCode, 422, bozuk.body);
    assert.equal(tamam<SartnameEkiCevabi>(await istek(c.sa, 'GET', YOL)).dosya?.ozet, o2);
    assert.equal(tamam<SartnameEkiCevabi>(await istek(c.sa, 'POST', `${YOL}/${o2}/kaldir`, {})).dosya, null);
    assert.equal(await sayfa('siparis-emri'), emir);
  });

  test('dışa açık üretim: sha256 PDF baytlarınındır; yer tutucu değerleri ve dosya adı belgeden', async () => {
    const { t, k1, k2, a } = await onayli();
    const verilen = await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const kullanici = { id: kisi.satinalma!, ad: 'Deneme satinalma', islemler: ['satin-alma.yaz'] } as const satisfies Kullanici;
    const b = await vt().tx((db) => satinAlmaBelgesi(db, kullanici, { tur: 'siparis-emri', talepId: t.id, firmaId: firmaA, surum: null }));
    assert.equal(b.sha256, createHash('sha256').update(b.pdf).digest('hex'));
    assert.equal(b.surum, verilen.surum);
    assert.equal(b.degerler.siparisNo, verilen.karar!.siparisler[0]!.no);
    assert.equal(b.degerler.tedarikci, 'ORN Tedarik A');
    assert.equal(b.dosyaAdi, `Satınalma Sipariş Emri ${b.no}.pdf`);
    const tf = await vt().tx((db) => satinAlmaBelgesi(db, kullanici, { tur: 'teklif-talebi', talepId: t.id, firmaId: firmaA, surum: null }));
    assert.deepEqual([tf.degerler.sonGun, tf.degerler.siparisNo], ['2026-11-10', null]);
  });

  test('fiyat kuralı: fiyat görmeyen kullanıcı (yalnız satin-alma.oku) Sipariş Emri alamaz (403), Teklif Talep Formu üretilir', async () => {
    const { t, k1, k2, a } = await onayli();
    await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const okuyan = { id: kisi.satinalma!, ad: 'Deneme okuyan', islemler: ['satin-alma.oku'] } as const satisfies Kullanici;
    await assert.rejects(
      vt().tx((db) => satinAlmaBelgesi(db, okuyan, { tur: 'siparis-emri', talepId: t.id, firmaId: firmaA, surum: null })),
      (e: unknown) => (e as { kod?: string }).kod === 'YETKI_YOK',
    );
    const tf = await vt().tx((db) => satinAlmaBelgesi(db, okuyan, { tur: 'teklif-talebi', talepId: t.id, firmaId: firmaA, surum: null }));
    assert.ok(tf.pdf.length > 0);
  });

  test('4441 a madde 7: form kalem bilgisi yazılır, talepte döner, sürüm artar, PDF girdisine geçer; boş değer temizler, talep kaydı korur', async () => {
    const { t, k1, k2 } = await istenmis();
    const y = tamam<Talep>(await formYaz(c.sa, t, [{ kalemId: k1, istenenTeslim: '2026-12-20', aciklama: '  ORN uçları pahlı  ' }, { kalemId: k2, istenenTeslim: null, aciklama: '' }]));
    assert.equal(y.surum, t.surum + 1);
    assert.deepEqual(y.kalemFormBilgileri, [{ kalemId: k1, istenenTeslim: '2026-12-20', aciklama: 'ORN uçları pahlı' }]);
    const kurum = { unvan: 'ORN Kurum', adres: '', telefon: '', eposta: '', vergi: '' };
    const icerik = { baslik: 'TEKLİF TALEP FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' };
    const g = teklifTalebiGirdisi((await vt().tx((db) => talepOku(db, t.id)))!, firmaA, icerik, kurum, { ad: 'ORN Tedarik A', eposta: '', kod: '' }, { ad: '', eposta: '' });
    assert.deepEqual(g.kalemler.map((x) => [x.istenenTeslim ?? null, x.ek.at(-1) === 'ORN uçları pahlı']), [['2026-12-20', true], [null, false]]);
    // Talebin kendi kaydı (kalemleri yeniden yazan) form bilgisini silmez.
    const k = tamam<Talep>(await kaydet(c.sa, { ...govde(y), baslik: 'ORN form talebi 2' }));
    assert.deepEqual(k.kalemFormBilgileri, y.kalemFormBilgileri);
    const temiz = tamam<Talep>(await formYaz(c.sa, k, [{ kalemId: k1, istenenTeslim: null, aciklama: ' ' }]));
    assert.deepEqual(temiz.kalemFormBilgileri, []);
  });

  test('4508 D2: form her firmaya yalnız istenen kalemleri taşır (başka firma adı yok); eski istek bütün kalemler; kalemi kalmamış seçimli isteğe PDF 409', async () => {
    const { t, k1, k2 } = await istenmis();
    const s = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [
      { firmaId: firmaA, gonderim: '2026-11-01', sonTarih: '2026-11-10' }, { firmaId: firmaB, gonderim: null, sonTarih: null, kalemIdleri: [k2] }] }));
    const kurum = { unvan: 'ORN Kurum', adres: '', telefon: '', eposta: '', vergi: '' };
    const icerik = { baslik: 'TEKLİF TALEP FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' };
    const okunan = (await vt().tx((db) => talepOku(db, s.id)))!;
    const girdi = (firmaId: number, ad: string) => teklifTalebiGirdisi(okunan, firmaId, icerik, kurum, { ad, eposta: '', kod: '' }, { ad: '', eposta: '' });
    assert.deepEqual(girdi(firmaA, 'ORN Tedarik A').kalemler.map((x) => x.ad), ['ORN-MIL-20', 'ORN-PUL-8']);
    const gb = girdi(firmaB, 'ORN Tedarik B');
    assert.deepEqual(gb.kalemler.map((x) => x.ad), ['ORN-PUL-8']);
    assert.ok(!JSON.stringify(gb).includes('ORN Tedarik A') && !JSON.stringify(gb).includes('ORN-MIL-20'), 'B formunda A ve A\'nın kalemi yok');
    assert.equal((await istek(c.sa, 'GET', `/satin-alma-talepleri/${s.id}/belgeler/teklif-talebi/pdf?firmaId=${String(firmaB)}`)).statusCode, 200);
    void k1;
    // Kalemi kalmamış seçimli istek (bir sonraki kayıtta temizlenir): form ve e-posta gitmez.
    await ortam!.sahip.sorgu('DELETE FROM satin_alma_teklif_istegi_kalemi WHERE talep_id = $1 AND firma_id = $2', [s.id, firmaB]);
    const bos = await istek(c.sa, 'GET', `/satin-alma-talepleri/${s.id}/belgeler/teklif-talebi/pdf?firmaId=${String(firmaB)}`);
    assert.equal(bos.statusCode, 409, bos.body);
    assert.match(bos.body, /istenen kalem kalmadı/);
  });

  test('4532: firmasız genel Teklif Talep Formu bütün kalemleri taşır, firma adı yok, Tedarikçi kutusu elle doldurulur; Sipariş Emri firmasız 400; yetki aynı', async () => {
    const { t, k2 } = await istenmis();
    const s = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: [
      { firmaId: firmaA, gonderim: '2026-11-01', sonTarih: '2026-11-10' }, { firmaId: firmaB, gonderim: null, sonTarih: null, kalemIdleri: [k2] }] }));
    const adres = (tur: string, son: 'pdf' | 'kagit') => `/satin-alma-talepleri/${s.id}/belgeler/${tur}/${son}`;
    const r = await istek(c.sa, 'GET', adres('teklif-talebi', 'pdf'));
    const pdf = await pdfAc(r);
    assert.match(String(r.headers['content-disposition']), /Genel-Teklif-Talep-Formu-/);
    assert.equal(pdf.getTitle(), `Genel Satın Alma Teklif Talep Formu ${s.rfqNo ?? s.no}`);
    const k = tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', adres('teklif-talebi', 'kagit')));
    assert.equal(k.kagit.baslik, 'TEKLİF TALEP FORMU');
    assert.equal(k.kagit.kunye[2]?.[1], '');
    const ilk = k.kagit.giris[0];
    assert.ok(ilk?.tur === 'kutular');
    assert.deepEqual(ilk.kutular[0]?.ogeler, [{ tur: 'form', satirlar: [{ etiket: 'Firma adı' }, { etiket: 'Yetkili' }, { etiket: 'Telefon' }, { etiket: 'E-posta' }] }]);
    const kalemAdlari = k.kagit.satirlar.flatMap((x) => (typeof x.hucreler[1] === 'object' ? [x.hucreler[1].ad] : []));
    assert.deepEqual(kalemAdlari, ['ORN-MIL-20', 'ORN-PUL-8']);
    assert.ok(!JSON.stringify(k).includes('ORN Tedarik'), 'genel formda firma adı yok');
    // Teklif isteği hiç olmayan taslak talepte de basılır (kayıtsız tedarikçiden fiyat RFQ'dan önce de alınır).
    const taslak = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', {
      id: randomUUID(), baslik: 'ORN genel form talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-30', '2')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    }));
    assert.equal((await istek(c.sa, 'GET', `/satin-alma-talepleri/${taslak.id}/belgeler/teklif-talebi/pdf`)).statusCode, 200);
    const sip = await istek(c.sa, 'GET', adres('siparis-emri', 'pdf'));
    assert.equal(sip.statusCode, 400, sip.body);
    assert.match(sip.body, /Sipariş Emri için tedarikçi seçin/);
    assert.equal((await istek(c.talep, 'GET', adres('teklif-talebi', 'pdf'))).statusCode, 403);
    assert.equal((await istek(c.finans, 'GET', adres('teklif-talebi', 'kagit'))).statusCode, 403);
  });

  test('4441 a madde 7: yazma yetkisi (kalite ve yalnız okuyan finans 403), eski sürüm 409, talepte olmayan kalem 400, kilitli talepte 422 ve yazılmaz', async () => {
    const { t, k1 } = await istenmis();
    const satir = [{ kalemId: k1, istenenTeslim: '2026-12-20', aciklama: 'ORN' }];
    assert.equal((await formYaz(c.talep, t, satir)).statusCode, 403);
    // Finans satın almayı okur (açılış 200) ama yazamaz: okuma yetkisi form bilgisini yazdırmaz.
    assert.equal((await istek(c.finans, 'GET', '/satin-alma-acilis')).statusCode, 200);
    assert.equal((await formYaz(c.finans, t, satir)).statusCode, 403);
    assert.deepEqual((await vt().tx((db) => talepOku(db, t.id)))!.kalemFormBilgileri, []);
    assert.equal((await formYaz(c.sa, t, satir, t.surum - 1)).statusCode, 409);
    const yok = await formYaz(c.sa, t, [...satir, { kalemId: randomUUID(), istenenTeslim: null, aciklama: 'x' }]);
    assert.equal(yok.statusCode, 400, yok.body);
    assert.deepEqual((await vt().tx((db) => talepOku(db, t.id)))!.kalemFormBilgileri, []);
    const { t: kilitli, k1: kk } = await onayli();
    const r = await formYaz(c.sa, kilitli, [{ kalemId: kk, istenenTeslim: '2026-12-20', aciklama: 'ORN' }]);
    assert.equal(r.statusCode, 422, r.body);
    assert.deepEqual((await vt().tx((db) => talepOku(db, kilitli.id)))!.kalemFormBilgileri, []);
    // Kısıt: boş ya da 500'den uzun açıklama veritabanına yazılmaz; geçerli değer yazılır.
    const yaz = (a: string) => ortam!.sahip.sorgu('UPDATE satin_alma_talep_kalemi SET form_aciklama = $3 WHERE talep_id = $1 AND id = $2', [t.id, k1, a]);
    await assert.rejects(yaz(' '), /satin_alma_kalem_form_aciklama/);
    await assert.rejects(yaz('x'.repeat(501)), /satin_alma_kalem_form_aciklama/);
    await yaz('ORN');
  });

  test('Sipariş Emri girdisi kayıttan: net fiyat iskontolu, iki satır miktarıyla, nakliye yalnız fiyata dahil değilse', async () => {
    const ayar = { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '20', sartname: '', genelSartlar: [] };
    const kurum = { unvan: 'ORN Kurum', eposta: 'satin@orn.example' };
    const ted = { ad: 'ORN Tedarik A', eposta: 'teklif@orn-a.example' };
    const girdi = async (ekA: Record<string, unknown>) => {
      const { t, k1, k2, a } = await onayli(ekA);
      await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
      const kayit = (await vt().tx((db) => talepOku(db, t.id)))!;
      return siparisEmriGirdisi(kayit, firmaA, ayar, kurum, ted);
    };
    const g = await girdi({});
    assert.deepEqual(g.kalemler.map((x) => [x.ad, x.miktar, x.net]), [['ORN-MIL-20', 10, 9], ['ORN-PUL-8', 4, 4.5]]);
    assert.equal(g.nakliye, 40);
    assert.equal((await girdi({ nakliyeDahil: true })).nakliye, null);
  });

  test('5634: Sipariş Emri\'nde kartlı kalemin stok kodu tanımından önce yazar; kartsız kalemde yalnız tanım', async () => {
    const ayar = { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '20', sartname: '', genelSartlar: [] };
    const { t, k1, k2, a } = await onayli();
    await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const ham = (await vt().tx((db) => talepOku(db, t.id)))!;
    const kayit = { ...ham, kalemler: ham.kalemler.map((x) => ({ ...x, ozellik: 'ORN tanım' })), siparisOzellikleri: [{ kalemId: k1, teklifId: ham.karar!.siparisler[0]!.teklifId, kalite: 'ORN-K', durum: null, islem: null, olcu: null, aciklama: null, ayrinti: [], kod: 'ORN-KOD-1', ad: 'ORN kart adı', kayitsiz: false }] };
    const g = siparisEmriGirdisi(kayit, firmaA, ayar, { unvan: 'ORN Kurum', eposta: '' }, { ad: 'ORN', eposta: '' });
    assert.deepEqual(g.kalemler.map((x) => [x.ad, x.kod]), [['ORN-MIL-20', 'ORN-KOD-1 · ORN tanım'], ['ORN-PUL-8', 'ORN tanım']]);
    assert.equal(g.kalemler[0]!.ek[0], 'ORN-K');
    assert.match(JSON.stringify(siparisEmriKagidi(g, ayar, null)), /ORN-KOD-1 · ORN tanım/);
  });

  test('5258: kademeli kalem Sipariş Emri\'ne sipariş miktarının kademesiyle yazılır; eşiğin altında taban fiyat', async () => {
    const ayar = { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '20', sartname: '', genelSartlar: [] };
    const net = async (esikler: { esik: string; birimFiyat: string }[]) => {
      const { t, k1, k2, a } = await onayli({}, esikler);
      await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
      const kayit = (await vt().tx((db) => talepOku(db, t.id)))!;
      return siparisEmriGirdisi(kayit, firmaA, ayar, { unvan: 'ORN Kurum', eposta: '' }, { ad: 'ORN', eposta: '' }).kalemler.map((x) => [x.miktar, x.net]);
    };
    assert.deepEqual(await net([{ esik: '5', birimFiyat: '8' }, { esik: '10', birimFiyat: '6' }, { esik: '50', birimFiyat: '4' }]), [[10, 5.4], [4, 4.5]]);
    assert.deepEqual(await net([{ esik: '11', birimFiyat: '8' }]), [[10, 9], [4, 4.5]]);
  });

  test('5257: Sipariş Emri\'nin genel toplamı siparişin ödeme planıyla kuruşu kuruşuna aynı', async () => {
    const ayar = { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '20', sartname: '', genelSartlar: [] };
    // 10 x 8,02 ve 4 x 5, %12,34 iskonto: 70,30332 -> 70,30 ve 17,532 -> 17,53; yuvarlanmadan toplansa ara toplam 1 kuruş fazla çıkardı.
    const { t, k1, k2, a } = await onayli({ iskontoYuzdesi: '12.34' }, [{ esik: '5', birimFiyat: '8.02' }]);
    await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const kayit = (await vt().tx((db) => talepOku(db, t.id)))!;
    const belge = siparisEmriToplami(siparisEmriGirdisi(kayit, firmaA, ayar, { unvan: 'ORN Kurum', eposta: '' }, { ad: 'ORN', eposta: '' }));
    assert.deepEqual([belge.ara, belge.kdv, belge.genel], [127.83, 25.57, 153.4]);
    const kosul = (await vt().tx((db) => siparisOdemeKosullari(db, t.id))).find((x) => x.teklifId === a)!;
    assert.equal(kosul.toplam, '127.83');
    const plan = varsayilanOdemePlani(kosul, '2026-11-22', '20');
    assert.equal(plan.reduce((x, y) => x + Math.round(Number(y.tutar) * 100), 0), 15340);
  });

  test('4921: Sipariş Emri KDV oranı: siparişte seçilen, yoksa finansın sipariş günündeki genel oranı, o da yoksa şablondaki', async () => {
    const { t, k1, k2, a } = await onayli();
    await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const oku = async () => (await vt().tx((db) => talepOku(db, t.id)))!;
    const oran = (kayit: Talep) => siparisEmriGirdisi(kayit, firmaA, { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '18', sartname: '', genelSartlar: [] },
      { unvan: 'ORN Kurum', eposta: '' }, { ad: 'ORN Tedarik A', eposta: '' }).kdvOrani;
    const kayit = await oku();
    const siparis = kayit.karar!.siparisler[0]!;
    assert.equal(siparis.kdvOrani ?? null, null);
    assert.equal(siparis.genelKdvOrani, '20');
    assert.equal(oran(kayit), 20);
    const degisen = (ek: object): Talep => ({ ...kayit, karar: { ...kayit.karar!, siparisler: [{ ...siparis, ...ek }] } });
    assert.equal(oran(degisen({ kdvOrani: '10' })), 10);
    assert.equal(oran(degisen({ genelKdvOrani: null })), 18);
    // Oran sipariş gününe göredir: ertesi gün başlayan yeni genel oran verilmiş siparişi değiştirmez, o gün başlayan değiştirir.
    const gun = siparis.siparisTarihi;
    const yaz = (fark: number) => ortam!.sahip.sorgu(`INSERT INTO finans_kdv_orani (oran, gecerlilik_baslangic) VALUES (25, $1::date + $2::int)`, [gun, fark]);
    await yaz(1);
    try {
      assert.equal(oran(await oku()), 20);
      await ortam!.sahip.sorgu('DELETE FROM finans_kdv_orani WHERE oran = 25');
      await yaz(0);
      assert.equal(oran(await oku()), 25);
    } finally {
      await ortam!.sahip.sorgu('DELETE FROM finans_kdv_orani WHERE oran = 25');
    }
  });

  test('5580: siparişte seçilen tedarikçi adresi kâğıtta ve PDF modelinde yazar; seçilmeyende boştur', async () => {
    const adres = async (ek: object) => {
      const { t, k1, k2, a } = await onayli();
      const v = await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']], ek);
      const govdeMetni = (await istek(c.sa, 'GET', pdfAdresi(v, 'siparis-emri', firmaA).replace('/pdf?', '/kagit?'))).body;
      const model = siparisEmriGirdisi(v, firmaA, { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', teslimYeri: '', kdvOrani: '20', sartname: '', genelSartlar: [] },
        { unvan: 'ORN Kurum', eposta: '' }, { ad: 'ORN Tedarik A', eposta: '' });
      return [govdeMetni.includes('ORN Fatura Sok. 2'), model.tedarikci.adres];
    };
    assert.deepEqual(await adres({ tedarikciAdresi: 'ORN Fatura Sok. 2, ORN İl' }), [true, 'ORN Fatura Sok. 2, ORN İl']);
    assert.deepEqual(await adres({}), [false, '']);
  });

  test('4581: Formlar\'da şartname metni yazılınca şartname aynı form düzeninde Sipariş Emri\'nin arkasına basılır (yüklü PDF yerine); seçim kapalıysa yok; kâğıt ucu ve e-posta penceresi aynı; metin silinince yüklü PDF döner', async () => {
    const YOL = '/satin-alma-siparis-emri-sartnamesi';
    const FORM = '/satin-alma-teklif-istek-formu';
    const { t, k1, k2, a } = await onayli();
    const verilen = await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const pdfAl = async (ek = '') => pdfAc(await istek(c.sa, 'GET', `${pdfAdresi(verilen, 'siparis-emri', firmaA)}${ek}`));
    const emir = (await pdfAl()).getPageCount();
    // Yüklü şartname PDF'i (1 sayfa; üretilen şartname en az 2): metin yokken o eklenir.
    const bos = await PDFDocument.create(); bos.addPage();
    const icerik = Buffer.from(await bos.save());
    const ozet = createHash('sha256').update(icerik).digest('hex');
    tamam(await istek(c.sa, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
    tamam(await istek(c.sa, 'POST', `${YOL}/bagla`, { ozet, dosyaAdi: 'ORN Şartname.pdf' }));
    assert.equal((await pdfAl()).getPageCount(), emir + 1);
    const formYaz = async (sartnameFormu: unknown) => {
      const f = tamam<TeklifIstekFormuCevabi>(await istek(c.sa, 'GET', FORM));
      return istek(c.sa, 'POST', `${FORM}/kaydet`, { icerik: { ...f.icerik, sartnameFormu }, surum: f.surum });
    };
    const maddeler = Array.from({ length: 14 }, (_, i) => `${String(i + 1)}- ORN MADDE ${String(i + 1)}\n${'ORN şartname cümlesi uzun bir paragraf olarak yazılır. '.repeat(9)}\n${'ORN ikinci paragraf. '.repeat(12)}`);
    const metin = ['** ORN giriş cümlesi; SATICI {FIRMA_KISA}’ye bildirir, sözleşme {FIRMA} ile yapılır.', ...maddeler].join('\n');
    const yazim = await formYaz({ baslik: '', dokNo: 'ORN-SRT-001', revTarihi: '01.12.2026', revNo: '01', bolum: 'ORN Bölüm', kisaAd: 'ORN-K', metin });
    assert.equal(yazim.statusCode, 200, yazim.body);
    const durum = tamam<SartnameEkiCevabi>(await istek(c.sa, 'GET', YOL));
    assert.equal(durum.dosya?.ozet, ozet);
    assert.equal(durum.form?.ad, 'GENEL SATINALMA ŞARTNAMESİ');
    const n = durum.form?.sayfa ?? 0;
    assert.ok(n >= 2, `şartname ${String(n)} sayfa`);
    // Yazar (ayarsız) da formun varlığını okur (pencerede "Şartnameyi ekle").
    assert.equal(tamam<SartnameEkiCevabi>(await istek(c.yazar, 'GET', YOL)).form?.sayfa, n);
    const ekli = await pdfAl();
    assert.equal(ekli.getPageCount(), emir + n);
    assert.equal((await pdfAl('&sartname=hayir')).getPageCount(), emir);
    // Kâğıt ucu: şartnamenin kâğıdı (aynı çizici) ayrı gelir; bantta kendi doküman no'su ve revizyonu, künyede bölüm, tablo yok.
    const k = tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', pdfAdresi(verilen, 'siparis-emri', firmaA).replace('/pdf?', '/kagit?')));
    assert.ok(k.sartname);
    assert.deepEqual([k.sartname.baslik, k.sartname.bant.dokNo, k.sartname.bant.revNo, k.sartname.kunye, k.sartname.sutunlar.length], ['GENEL SATINALMA ŞARTNAMESİ', 'ORN-SRT-001', '01', [['Bölüm', 'ORN Bölüm']], 0]);
    assert.equal((await satinAlmaFormGorunumu({ ...k.sartname, logo: null }, await formYaziTipleri())).sayfalar.length, n);
    // Yer tutucular firma bilgisinden (formların ortak unvanı; boşsa "kurum") ve şartnamenin kısa adından dolar; kayıtlı metin değişmez.
    const unvan = tamam<TeklifIstekFormuCevabi>(await istek(c.sa, 'GET', FORM)).kurum.unvan.trim() || 'kurum';
    const ilk = k.sartname.alt[0];
    assert.equal(ilk?.tur === 'paragraf' ? ilk.parcalar[0]?.metin : null, `ORN giriş cümlesi; SATICI ORN-K’ye bildirir, sözleşme ${unvan} ile yapılır.`);
    assert.equal(tamam<TeklifIstekFormuCevabi>(await istek(c.sa, 'GET', FORM)).icerik.sartnameFormu?.metin, metin.trim());
    // E-posta penceresi şartname satırı üretilen formdur.
    const he = tamam<BelgeEpostasiHazirligiCevabi>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${verilen.id}/belge-epostasi/siparis-emri?firmaId=${String(firmaA)}`));
    assert.deepEqual([he.sartname?.ad, he.sartname?.sayfa], ['GENEL SATINALMA ŞARTNAMESİ', n]);
    // Teklif formunun kâğıdında şartname yok.
    assert.equal(tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', pdfAdresi(verilen, 'teklif-talebi', firmaA).replace('/pdf?', '/kagit?'))).sartname, null);
    // Ortak Dosyalar sürümü (4517) içerik anahtarına bağlıdır: şartname metni değişince Sipariş Emri "aynı belge" sayılmaz (yeni sürüm);
    // şartnamesiz istekte anahtar şartnameden bağımsızdır.
    const kullanici = { id: kisi.satinalma!, ad: 'Deneme satinalma', islemler: ['satin-alma.yaz'] } as const satisfies Kullanici;
    const anahtar = async (sartname: boolean) => (await vt().tx((db) => satinAlmaBelgesi(db, kullanici, { tur: 'siparis-emri', talepId: verilen.id, firmaId: firmaA, surum: null, sartname }))).icerikAnahtari;
    const [ilkAnahtar, ilkSartnamesiz] = [await anahtar(true), await anahtar(false)];
    assert.equal(await anahtar(true), ilkAnahtar);
    assert.equal((await formYaz({ baslik: '', dokNo: 'ORN-SRT-001', revTarihi: '01.12.2026', revNo: '01', bolum: 'ORN Bölüm', kisaAd: 'ORN-K', metin: `${metin}\nORN eklenen madde.` })).statusCode, 200);
    assert.notEqual(await anahtar(true), ilkAnahtar);
    assert.equal(await anahtar(false), ilkSartnamesiz);
    // Sınırı aşan metin kaydedilmez (400); metin silinince yüklü PDF yeniden eklenir.
    assert.equal((await formYaz({ baslik: '', dokNo: '', revTarihi: '', revNo: '', bolum: '', metin: 'x'.repeat(SARTNAME_METNI_EN_COK + 1) })).statusCode, 400);
    assert.equal((await formYaz({ baslik: '', dokNo: '', revTarihi: '', revNo: '', bolum: '', metin: '  ' })).statusCode, 200);
    assert.equal(tamam<SartnameEkiCevabi>(await istek(c.sa, 'GET', YOL)).form, null);
    assert.equal((await pdfAl()).getPageCount(), emir + 1);
    tamam(await istek(c.sa, 'POST', `${YOL}/${ozet}/kaldir`, {}));
  });

  test('4441 D8: kâğıt ucu PDF\'in modelini verir (ekran = PDF): yetki ve kurallar PDF ucuyla aynı, belge adı ve sayfa sayısı PDF\'le aynı, logo yoksa null', async () => {
    const { t } = await onayli();
    const kagitAdresi = (tur: string, firma: number) => pdfAdresi(t, tur, firma).replace('/pdf?', '/kagit?');
    assert.equal((await istek(c.talep, 'GET', kagitAdresi('teklif-talebi', firmaA))).statusCode, 403);
    // Yalnız satin-alma.oku taşıyan (finans) da almaz: kâğıt PDF'le aynı yetkidedir (satin-alma.yaz).
    assert.equal((await istek(c.finans, 'GET', '/satin-alma-acilis')).statusCode, 200);
    assert.equal((await istek(c.finans, 'GET', kagitAdresi('teklif-talebi', firmaA))).statusCode, 403);
    assert.equal((await istek(c.sa, 'GET', kagitAdresi('teklif-talebi', firmaC))).statusCode, 404);
    assert.equal((await istek(c.sa, 'GET', kagitAdresi('siparis-emri', firmaA))).statusCode, 409);
    const k = tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', kagitAdresi('teklif-talebi', firmaA)));
    const pdf = await pdfAc(await istek(c.sa, 'GET', pdfAdresi(t, 'teklif-talebi', firmaA)));
    assert.equal(k.kagit.belgeAdi, pdf.getTitle());
    assert.equal(k.kagit.kunye[0]?.[1], t.rfqNo ?? t.no);
    assert.equal(k.logo, null);
    const g = await satinAlmaFormGorunumu({ ...k.kagit, logo: null }, await formYaziTipleri());
    assert.equal(g.sayfalar.length, pdf.getPageCount());
    // Logo PDF'e gömülebilen biçimdeyse (PNG, JPEG) kâğıda gelir; gömülemeyen (WebP) PDF'te de yoktur, kâğıtta da null. Bugün yükleme
    // yalnız PNG alır; WebP eski kayıttan kalabilir (ayar okuması onu da verir), bu yüzden satıra doğrudan yazılır.
    const logoYaz = (logo: string) => vt().tx((db) => db.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('kabuk.logo', $1::jsonb, (SELECT min(id) FROM kisi)) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(logo)]));
    try {
      await logoYaz(PNG_LOGO);
      assert.equal(tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', kagitAdresi('teklif-talebi', firmaA))).logo, PNG_LOGO);
      await logoYaz(WEBP_LOGO);
      assert.deepEqual(tamam<{ logo: string | null }>(await istek(c.sa, 'GET', '/kurum-logosu')).logo, WEBP_LOGO);
      assert.equal(tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', kagitAdresi('teklif-talebi', firmaA))).logo, null);
    } finally {
      await vt().tx((db) => db.sorgu("DELETE FROM ayar WHERE anahtar = 'kabuk.logo'"));
    }
  });

  test('4441 D8, 4550: teklif formunda kalem altında Açıklama 1-3 satır satır, özellik satırı (açıklamasız) ve not; alternatif ve dipnot yok; kod yerinde kart kodu; fason kalemde yalnız işlem', async () => {
    const { t, k1, k2 } = await istenmis();
    const ham = (await vt().tx((db) => talepOku(db, t.id)))!;
    const kurum = { unvan: 'ORN Kurum', adres: '', telefon: '', eposta: '', vergi: '' };
    const icerik = { baslik: 'TEKLİF TALEP FORMU', giris: '', istenenler: [], kapanis: '', imza1: '', imza2: '', alt: '' };
    const k1Adi = ham.kalemler.find((x) => x.id === k1)!.ad;
    const ozellik = {
      kalemId: k1, kalite: 'ORN-K1', durum: null, islem: 'ORN-I', olcu: 'Ø20', aciklama: `${k1Adi}, ORN ikinci`,
      ayrinti: [{ ad: 'Açıklama', deger: `${k1Adi}, ORN ikinci` }, { ad: 'Sertlik', deger: 'ORN 30 HRC' }, { ad: 'Kalite', deger: 'ORN tekrar' }],
      aciklamalar: [k1Adi, 'ORN ikinci', 'ORN üçüncü'], kod: 'ORN-KOD-1',
    };
    const fason = { isEmriId: 1, uretimEmriId: null, emirNo: 'ORN-E-1', opNo: 20, adim: 'ORN taşlama', firmaId: null, firmaAdi: 'ORN fason firma' };
    const g = teklifTalebiGirdisi(
      { ...ham, kalemOzellikleri: [ozellik], kalemAlternatifleri: [{ kalemId: k1, kartlar: [{ setId: 1, ad: 'ORN Alt A', tur: 'ust', ozet: 'ORN özet' }] }], kalemBaglari: [{ kalemId: k2, uygulanan: null, fason }] },
      firmaA, icerik, kurum, { ad: 'ORN Tedarik A', eposta: '', kod: '' }, { ad: '', eposta: '' },
    );
    const k1Ozelligi = ham.kalemler.find((x) => x.id === k1)!.ozellik;
    assert.equal(g.kalemler[0]!.kod, 'ORN-KOD-1');
    assert.deepEqual(g.kalemler[0]!.ek, [
      ...(k1Ozelligi ? [k1Ozelligi] : []), 'Açıklama 2: ORN ikinci', 'Açıklama 3: ORN üçüncü', 'Malzeme özellikleri: ORN-K1 · işlem ORN-I · Ø20 · Sertlik: ORN 30 HRC',
    ]);
    assert.deepEqual(g.kalemler[1]!.ek, ['İşlem: Op 20 ORN taşlama']);
    assert.equal(g.kalemler[1]!.kod, ham.kalemler.find((x) => x.id === k2)!.ozellik);
    const kagit = teklifTalebiKagidi(g, { dokNo: '', revTarihi: '', revNo: '', gizlilik: '', uyari: '', genelSartlar: [] }, null);
    assert.equal(JSON.stringify(kagit).includes('lternatif'), false);
  });

  test('5314: Sipariş Emri ve Teklif Talep Formu fason kalemin iş emrine sabitlenen şartnamesini basar; sonradan yayınlanan sürüm basılmaz; talep eden metni almaz', async () => {
    const vtSahip = ortam!.sahip;
    const sart = async (kod: string, ad: string) => {
      const kat = tamam<{ kategoriler: { id: number }[] }>(await istek(c.yonetici, 'GET', '/rota/sartnameler')).kategoriler[0]!.id;
      const e = tamam<SartnameCevabi>(await istek(c.yonetici, 'POST', '/rota/sartnameler/ekle', { kod, kategoriId: kat, ad, kapsam: 'fason', musteriFirmaId: null, musteriBelgeNo: null })).sartname;
      return { id: e.id, surum: e.surum };
    };
    const yayinla = async (s: { id: number; surum: number }, belge: string) => {
      const p = { anahtar: 'kalinlik', ad: 'Kalınlık', tur: 'aralik', birim: 'µm', secenekler: null, varsayilan: [1, 2], ipucu: null, zorunlu: false, adimdaDegisir: true };
      const k = tamam<SartnameCevabi>(await istek(c.yonetici, 'POST', `/rota/sartnameler/${String(s.id)}/taslak-kaydet`,
        { surum: s.surum, parametreler: [p], atiflar: [], istenenBelgeler: [belge], terminalNotu: 'ORN-GIZLI terminal', degisiklikNotu: 'ORN-GIZLI değişiklik' })).sartname;
      return tamam<SartnameCevabi>(await istek(c.yonetici, 'POST', `/rota/sartnameler/${String(s.id)}/yayinla`, { surum: k.surum })).sartname;
    };
    const y1 = await yayinla(await sart('ORN-KPL', 'ORN kaplama'), 'ORN belge 1');
    const z1 = await yayinla(await sart('ORN-ISL', 'ORN ısıl işlem'), 'ORN fırın kaydı');
    const { t, k1, k2, a } = await onayli();
    const yalin = tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', pdfAdresi(t, 'teklif-talebi', firmaA).replace('/pdf?', '/kagit?'))).kagit;
    const im = (await vtSahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNM', 'ORN merkez') RETURNING id"))!.id;
    const ist = (await vtSahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ('ORNI', 'ORN istasyon', $1, true) RETURNING id", [im]))!.id;
    const emir = (await vtSahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('ORN-P', 'ORN parça', 10, $1, $2, 'planli') RETURNING id", [ist, yoneticiId]))!.id;
    const tip = (await vtSahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    const isEmri = async (sira: number, surumId: number, kalemId: string) => {
      const id = (await vtSahip.tek<{ id: number }>("INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id, termin_gun) VALUES ($1, $2, $3, $4, 'ORN fason', $5, 4) RETURNING id",
        [emir, sira, sira * 10, tip, firmaA]))!.id;
      await vtSahip.sorgu('INSERT INTO rota_is_emri_sartnamesi (is_emri_id, sira, surum_id, degerler, sabitleyen_kisi_id) VALUES ($1, 1, $2, $3::jsonb, $4)', [id, surumId, JSON.stringify({ kalinlik: [10, 15] }), yoneticiId]);
      await vtSahip.sorgu('UPDATE satin_alma_talep_kalemi SET is_emri_id = $2 WHERE id = $1', [kalemId, id]);
    };
    const yururlukte = (s: SartnameCevabi['sartname']) => s.surumler.find((x) => x.durum === 'yururlukte')!.id;
    // Kalemlerin iş emirleri ters sırada açılır: ayrıntı iş emrinin değil kalemin sırasını izler.
    await isEmri(1, yururlukte(z1), k2);
    await isEmri(2, yururlukte(y1), k1);
    const yeni = tamam<SartnameCevabi>(await istek(c.yonetici, 'POST', `/rota/sartnameler/${String(y1.id)}/surum-ac`, { surum: y1.surum })).sartname;
    const y2 = await yayinla(yeni, 'ORN belge 2');
    assert.equal(y2.surumler.find((x) => x.durum === 'yururlukte')!.surumNo, 2);

    const kagit = async (x: Talep, tur: string) => tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', pdfAdresi(x, tur, firmaA).replace('/pdf?', '/kagit?'))).kagit;
    const beklenen = [['Kalem 1 şartnamesi: ORN-KPL ORN kaplama, sürüm 1', 'Kalınlık: 10–15 µm'], [undefined, 'İstenen belge: ORN belge 1'],
      ['Kalem 2 şartnamesi: ORN-ISL ORN ısıl işlem, sürüm 1', 'Kalınlık: 10–15 µm'], [undefined, 'İstenen belge: ORN fırın kaydı']];
    const ustteki = (alt: SatinAlmaBelgesiKagidiCevabi['kagit']['alt']) => alt.slice(0, 4).map((b) => (b.tur === 'paragraf' ? [b.baslik, b.parcalar[0]!.metin] : [b.tur]));
    const form = await kagit(t, 'teklif-talebi');
    assert.deepEqual(ustteki(form.alt), beklenen);
    // Ekrandaki kâğıt bu cevaptan çizilir: yeni sayfadaki başlık da cevapta gelmezse kâğıt PDF'ten ayrılır.
    assert.deepEqual(form.alt.slice(0, 4).map((b) => (b.tur === 'paragraf' ? b.devamBasligi : null)),
      [undefined, 'Kalem 1 şartnamesi: ORN-KPL ORN kaplama, sürüm 1 (devamı)', undefined, 'Kalem 2 şartnamesi: ORN-ISL ORN ısıl işlem, sürüm 1 (devamı)']);
    assert.deepEqual(form.alt.slice(4), yalin.alt);
    const verilen = await siparisVer(t, a, [[k1, '10', '10'], [k2, '4', '5']]);
    const siparis = await kagit(verilen, 'siparis-emri');
    assert.deepEqual(ustteki(siparis.alt), beklenen);
    assert.equal(siparis.alt[4]!.tur, 'kutular');
    assert.deepEqual(siparis.satirlar.map((x) => (x.hucreler[1] as { ek: readonly string[] }).ek.filter((m) => m.startsWith('Şartname'))),
      [['Şartname: ORN-KPL ORN kaplama, sürüm 1 (tablonun altında)'], ['Şartname: ORN-ISL ORN ısıl işlem, sürüm 1 (tablonun altında)']]);
    await pdfAc(await istek(c.sa, 'GET', pdfAdresi(verilen, 'siparis-emri', firmaA)));
    assert.doesNotMatch(JSON.stringify([form, siparis]), /GIZLI/);
    // Bir adımda birden çok şartname olur (kaplama ve ardından hidrojen giderme): ikisi de sırasıyla kendi kaleminde basılır.
    await vtSahip.sorgu("INSERT INTO rota_is_emri_sartnamesi (is_emri_id, sira, surum_id, degerler, sabitleyen_kisi_id) SELECT is_emri_id, 2, $2, '{}'::jsonb, $3 FROM satin_alma_talep_kalemi WHERE id = $1",
      [k1, yururlukte(z1), yoneticiId]);
    assert.deepEqual((await kagit(verilen, 'siparis-emri')).alt.flatMap((x) => (x.tur === 'paragraf' && x.baslik?.startsWith('Kalem ') ? [x.baslik] : [])),
      ['Kalem 1 şartnamesi: ORN-KPL ORN kaplama, sürüm 1', 'Kalem 1 şartnamesi: ORN-ISL ORN ısıl işlem, sürüm 1', 'Kalem 2 şartnamesi: ORN-ISL ORN ısıl işlem, sürüm 1']);

    // Ekrandaki kâğıt aynı metni talep verisinden alır; talep edenin verisinde yoktur.
    const acilis = tamam<{ talepler: Talep[] }>(await istek(c.sa, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === t.id);
    assert.match(JSON.stringify(acilis?.kalemBaglari), /ORN belge 1/);
    const taleplerim = await istek(c.talep, 'GET', '/satin-alma-taleplerim');
    assert.equal(taleplerim.statusCode, 200, taleplerim.body);
    assert.ok(taleplerim.body.includes(t.id));
    assert.doesNotMatch(taleplerim.body, /ORN belge 1|ORN-KPL/);
  });
});
