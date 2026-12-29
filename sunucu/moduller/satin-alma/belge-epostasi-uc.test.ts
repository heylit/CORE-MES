import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import { isiBirKezCalistir, modulIsleriniKesfet } from '#cekirdek/zamanlayici.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import type { BelgeEpostasiGecmisiCevabi, BelgeEpostasiHazirligiCevabi, BelgeEpostasiTaslagiCevabi, SatinAlmaBelgesiKagidiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { eksikBelgeEngeli } from './belge-epostasi.ts';
import { hatirlatmaTalepleriOku, teklifIstegiGonderildi } from './sorgular.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4425 E6 (KURGU Testler T1, T4, T9; Risk k1, k2): pencere ucu Kime'yi gövdeden ya da firma kartından alır (4452), belgeyi sunucuda üretir, gönderimi kuyruğa
// alır; talep dosyası yalnız o talepten. Posta gönderimi E3 testinde; burada kuyruk satırı ve geçmiş.
const PAROLA = 'dogru-parola-1';
const ANAHTAR = Buffer.alloc(32, 9).toString('base64');
const PDF = Buffer.from('%PDF-1.7\nORN ek\n%%EOF');
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('belge e-postası penceresi uçları 4425 E6 (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let firmaAdressiz = 0;
  let KATALOG = '';
  let sayac = 0;
  const eskiOrtam = { ...process.env };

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
  async function personel(kisiId: number, eposta: string): Promise<void> {
    const im = await ortam!.sahip.tek<{ id: number }>('SELECT id FROM is_merkezi ORDER BY id LIMIT 1');
    await ortam!.sahip.sorgu(
      `INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, is_merkezi_id, eposta, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $5, $5)`, [`dnm_bep_${String(++sayac)}`, kisiId, im?.id, eposta, yoneticiId]);
  }
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    await personel(kisi[kullaniciAdi], `${kullaniciAdi}@ornek.local`);
    return giris(kullaniciAdi);
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: 'ORN Ø20x1000', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: false, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });
  const ozetOf = (b: Buffer) => createHash('sha256').update(b).digest('hex');
  async function yukle(cerez: string, icerik: Buffer): Promise<string> {
    const ozet = ozetOf(icerik);
    tamam(await istek(cerez, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
    return ozet;
  }
  const yol = (t: Talep, tur: string) => `/satin-alma-talepleri/${t.id}/belge-epostasi/${tur}`;
  const hazirlik = (cerez: string, t: Talep, tur: string, firmaId: number) => istek(cerez, 'GET', `${yol(t, tur)}?firmaId=${String(firmaId)}`);
  const gonder = (cerez: string, t: Talep, tur: string, g: Record<string, unknown>) => istek(cerez, 'POST', `${yol(t, tur)}/gonder`, g);
  const gonderimGovdesi = (h: BelgeEpostasiHazirligiCevabi, firmaId: number, ek: Record<string, unknown> = {}) => ({
    firmaId, surum: h.surum, cc: h.cc, konu: h.konu, metin: h.metin, sablonEkleri: [], talepDosyalari: [], yuklenenler: [], ...ek,
  });

  // Teklif A, B ve adressiz firmadan istenmiş, karar A, müdür onaylı; talep açılırken bir çizim bağlanır (talep dosyası).
  async function onayli(cizim: Buffer, ekFirmalar: number[] = []): Promise<{ t: Talep; k1: string; a: string; cizimOzeti: string }> {
    const g: TalepGovdesi = {
      id: randomUUID(), baslik: 'ORN e-posta talebi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const cizimOzeti = await yukle(c.talep, cizim);
    tamam(await istek(c.talep, 'POST', `/satin-alma-talepleri/${t.id}/cizim-bagla`, { ozet: cizimOzeti, dosyaAdi: 'ORN-cizim.pdf' }));
    const simdiki = t;
    const [k1] = simdiki.kalemler.map((k) => k.id) as [string];
    const a = teklif(firmaA, 'ORN Tedarik A', [[k1, '10']]);
    const istekler = [firmaA, firmaB, firmaAdressiz, ...ekFirmalar].map((firmaId) => ({ firmaId, gonderim: '2026-11-01', sonTarih: '2026-11-10' }));
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(simdiki), durum: 'degerlendirme', teklifIstekleri: istekler, teklifler: [a] }));
    const onayda = tamam<Talep>(await kaydet(c.sa, {
      ...govde(deg), durum: 'onayda', teklifIstekleri: istekler, teklifler: [a],
      karar: { mod: 'tek', teklifId: a.id, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-07', ogrenilenler: '', sabitKurlar: [], siparisler: [] },
    }));
    const son = tamam<Talep>(await kaydet(c.mudur, { ...govde(onayda), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    return { t: son, k1, a: a.id, cizimOzeti };
  }

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:2525', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'starttls',
      TMIV2_POSTA_HESAP_ANAHTARI: ANAHTAR,
    });
    kablola();
    ortam = await testVeritabaniKur('satin_alma_belge_eposta');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    await ortam.sahip.sorgu("INSERT INTO is_merkezi (kod, ad) VALUES ('TBEP', 'Deneme Merkezi')");
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    const firmaAc = async (ad: string, ePosta: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci', ePosta })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A', 'teklif@orn-a.example');
    firmaB = await firmaAc('ORN Tedarik B', 'teklif@orn-b.example');
    firmaAdressiz = await firmaAc('ORN Tedarik C', '');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-be-1/kaydet', {
      kayit: { id: 'sa-be-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-BEP-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-be-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const malzeme = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-BEP-00001')).malzemeler.find((m) => m.kod === 'HM-BEP-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: malzeme, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
    tamam(await istek(c.yonetici, 'POST', '/ayarlar/bildirim.eposta-kipi/degistir', { deger: 'kurum-ici' }));
  });
  after(async () => {
    process.env = eskiOrtam;
    await app?.close();
    await ortam?.kaldir();
  });

  test('4441 a madde 4: açılış ekrandaki kâğıt için oturumdaki kişinin iş adresini ve firmanın cari kodunu (Logo cari kodu, yoksa firma kodu) verir', async () => {
    await ortam!.sahip.sorgu("UPDATE musteri_tedarikci_firma SET logo_cari_kodu = 'ORN-CARI-A' WHERE id = $1", [firmaA]);
    const a = tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis'));
    assert.equal(a.kullanici.eposta, 'satinalma@ornek.local');
    assert.equal(a.tedarikciler.find((x) => x.firmaId === firmaA)?.cariKodu, 'ORN-CARI-A');
    await ortam!.sahip.sorgu('UPDATE musteri_tedarikci_firma SET logo_cari_kodu = NULL WHERE id = $1', [firmaA]);
    const kod = (await ortam!.sahip.tek<{ kod: string | null }>('SELECT kod FROM musteri_tedarikci_firma WHERE id = $1', [firmaA]))!.kod;
    const b = tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis'));
    assert.equal(b.tedarikciler.find((x) => x.firmaId === firmaA)?.cariKodu, kod || null);
  });

  test('T4, T9: özellik kapalıyken pencere nedeni gösterir, gönder 409; talep eden (kalite) üç uçta 403, oturumsuz 401', async () => {
    const { t } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 1\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    assert.deepEqual([h.acik, h.hesapVar, h.kime], [false, false, 'teklif@orn-a.example']);
    assert.ok(h.engel !== null);
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA))).statusCode, 409);
    assert.equal((await hazirlik(c.talep, t, 'teklif-talebi', firmaA)).statusCode, 403);
    assert.equal((await istek(c.talep, 'GET', `${yol(t, 'teklif-talebi')}/gecmis?firmaId=${String(firmaA)}`)).statusCode, 403);
    assert.equal((await gonder(c.talep, t, 'teklif-talebi', gonderimGovdesi(h, firmaA))).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/api${yol(t, 'teklif-talebi')}?firmaId=${String(firmaA)}` })).statusCode, 401);
    tamam(await istek(c.yonetici, 'POST', '/ayarlar/bildirim.belge-epostasi/degistir', { deger: true }));
    const h2 = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    assert.deepEqual([h2.acik, h2.hesapVar, h2.engel?.includes('Profilim')], [true, false, true]);
    tamam(await istek(c.sa, 'POST', '/bildirimler/posta-hesabim/kaydet', { parola: 'ORN-kisi-parolasi-1' }));
  });

  test('T1: kime firma kartından dolu gelir, konu RFQ ile dolu; gönderim kuyruğa girer, geçmişte görünür; gövdede kime yoksa kart adresi (4452)', async () => {
    const { t, cizimOzeti } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 2\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    assert.equal(h.engel, null);
    assert.deepEqual([h.firma, h.kime, h.belge?.no], ['ORN Tedarik A', 'teklif@orn-a.example', t.rfqNo ?? t.no]);
    // 4441 madde 9: CC gönderenin kendi iş adresiyle dolu; ek adı referans biçiminde.
    assert.deepEqual(h.cc, ['satinalma@ornek.local']);
    assert.equal(h.belge?.ad, `Teklif-Talep-Formu-${t.rfqNo ?? t.no}.pdf`);
    assert.ok(h.konu.includes(t.rfqNo ?? t.no), h.konu);
    assert.deepEqual(h.talepDosyalari.map((d) => d.ozet), [cizimOzeti]);
    const yuklenen = await yukle(c.sa, PDF);
    const sonuc = tamam<BelgeEpostasiGecmisiCevabi>(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA, {
      cc: ['mudur@ornek.local'], talepDosyalari: [cizimOzeti], yuklenenler: [{ ozet: yuklenen, ad: 'ORN-ek.pdf' }],
    })));
    assert.equal(sonuc.gonderimler.length, 1);
    const s = sonuc.gonderimler[0]!;
    assert.deepEqual([s.kime, s.durum, s.firma], ['teklif@orn-a.example', 'bekliyor', 'ORN Tedarik A']);
    assert.deepEqual(s.ekler.map((e) => e.ad), [h.belge?.ad, 'ORN-cizim.pdf', 'ORN-ek.pdf']);
    assert.deepEqual(s.cc, ['mudur@ornek.local']);
    // Yüklenen dosyanın geçici bağı gönderimden sonra kalmaz (içerik gönderim satırına kopyalanmıştır).
    const bag = await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM dosya_bagi WHERE kayit LIKE 'belge-eposta:%'");
    assert.equal(bag?.n, 0);
    const gecmis = tamam<BelgeEpostasiGecmisiCevabi>(await istek(c.sa, 'GET', `${yol(t, 'teklif-talebi')}/gecmis?firmaId=${String(firmaA)}`));
    assert.equal(gecmis.gonderimler.length, 1);
    const baskaFirma = tamam<BelgeEpostasiGecmisiCevabi>(await istek(c.sa, 'GET', `${yol(t, 'teklif-talebi')}/gecmis?firmaId=${String(firmaB)}`));
    assert.equal(baskaFirma.gonderimler.length, 0);
    // 4517 a: gönderilen belge talebin Ortak Dosyalar "Satın alma" klasörüne de yazılır (tedarikçi adıyla); hazırlık (GET) yazmaz.
    const ortak = await ortam!.sahip.sorgu<{ ad: string }>(
      `SELECT d.ad FROM ortak_dosyalar_dosya d JOIN ortak_dosyalar_klasor k ON k.id = d.klasor_id
       WHERE k.kaynak_tur = 'satin-alma-talebi' AND k.kaynak_anahtar = $1`, [t.id]);
    assert.deepEqual(ortak.map((x) => x.ad), [`Teklif-Talep-Formu-${t.rfqNo ?? t.no} - ORN Tedarik A.pdf`]);
  });

  test('4452: gövdedeki Kime kullanılır ve deftere yazılır; geçersiz Kime 400; CC dış adresi yine reddedilir', async () => {
    const { t } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 6\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    for (const kime of ['satis@orn-x.example\r\nRCPT TO:<y@orn.example>', 'iki@@orn-x.example', 'a@orn-x.example, b@orn-x.example', '']) {
      assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA, { kime }))).statusCode, 400, kime);
    }
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA, { kime: 'satis@orn-x.example', cc: ['dis@orn-y.example'] }))).statusCode, 400);
    const sonuc = tamam<BelgeEpostasiGecmisiCevabi>(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA, { kime: ' Satis@ORN-x.example ', cc: ['satis@orn-x.example', 'mudur@ornek.local'] })));
    assert.deepEqual(sonuc.gonderimler.map((g) => [g.kime, g.cc]), [['satis@orn-x.example', ['mudur@ornek.local']]]);
  });

  test('Risk k1: sürüm eskiyse 409; firma adresi yoksa pencere engelsiz, Kime yazılmadan gönder 400, yazılınca girer; Sipariş Emri sipariş verilmeden gönderilemez', async () => {
    const { t } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 3\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA, { surum: h.surum - 1 }))).statusCode, 409);
    const adressiz = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaAdressiz));
    assert.deepEqual([adressiz.kime, adressiz.engel], [null, null]);
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(adressiz, firmaAdressiz))).statusCode, 400);
    tamam(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(adressiz, firmaAdressiz, { kime: 'teklif@orn-adressiz.example' })));
    const se = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'siparis-emri', firmaA));
    assert.deepEqual([se.belge, se.engel !== null], [null, true]);
    assert.equal((await gonder(c.sa, t, 'siparis-emri', gonderimGovdesi(se, firmaA, { surum: t.surum }))).statusCode, 409);
  });

  test('Risk k2: başka talebin dosyası ve yüklenmemiş dosya eklenemez; kuyruğa bir şey girmez', async () => {
    const birinci = await onayli(Buffer.from('%PDF-1.7\nORN cizim 4\n%%EOF'));
    const ikinci = await onayli(Buffer.from('%PDF-1.7\nORN cizim 5\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, ikinci.t, 'teklif-talebi', firmaA));
    const r = await gonder(c.sa, ikinci.t, 'teklif-talebi', gonderimGovdesi(h, firmaA, { talepDosyalari: [birinci.cizimOzeti] }));
    assert.equal(r.statusCode, 400, r.body);
    const yok = ozetOf(Buffer.from('ORN yuklenmemis'));
    assert.equal((await gonder(c.sa, ikinci.t, 'teklif-talebi', gonderimGovdesi(h, firmaA, { yuklenenler: [{ ozet: yok, ad: 'x.pdf' }] }))).statusCode, 400);
    const gecmis = tamam<BelgeEpostasiGecmisiCevabi>(await istek(c.sa, 'GET', `${yol(ikinci.t, 'teklif-talebi')}/gecmis?firmaId=${String(firmaA)}`));
    assert.equal(gecmis.gonderimler.length, 0);
  });

  test('E-posta programında aç: taslak (.eml) belge PDF\'i ve seçili eklerle gelir, X-Unsent taşır; kuyruğa ve deftere bir şey girmez; yazamayan 403', async () => {
    const { t, cizimOzeti } = await onayli(Buffer.from('%PDF-1.7\nORN cizim taslak\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    const yuklenen = await yukle(c.sa, PDF);
    const g = gonderimGovdesi(h, firmaA, { cc: ['mudur@ornek.local'], talepDosyalari: [cizimOzeti], yuklenenler: [{ ozet: yuklenen, ad: 'ORN-ek.pdf' }] });
    const r = tamam<BelgeEpostasiTaslagiCevabi>(await istek(c.sa, 'POST', `${yol(t, 'teklif-talebi')}/taslak`, g));
    assert.equal(r.ad, `Teklif-Talep-Formu-${t.rfqNo ?? t.no}.eml`);
    const eml = Buffer.from(r.veri, 'base64').toString('utf8');
    assert.match(eml, /^X-Unsent: 1$/m);
    assert.match(eml, /^To: .*<teklif@orn-a\.example>$/m);
    assert.match(eml, /^Cc: <mudur@ornek\.local>$/m);
    assert.match(eml, /^From: .*<satinalma@ornek\.local>$/m);
    assert.doesNotMatch(eml, /^Auto-Submitted:/m);
    const ekler = [...eml.matchAll(/Content-Disposition: attachment; filename="([^"]+)"/g)].map((x) => x[1]);
    assert.deepEqual(ekler, [h.belge?.ad, 'ORN-cizim.pdf', 'ORN-ek.pdf']);
    assert.ok(eml.includes(PDF.toString('base64')));
    const gecmis = tamam<BelgeEpostasiGecmisiCevabi>(await istek(c.sa, 'GET', `${yol(t, 'teklif-talebi')}/gecmis?firmaId=${String(firmaA)}`));
    assert.equal(gecmis.gonderimler.length, 0);
    const bag = await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM dosya_bagi WHERE kayit LIKE 'belge-eposta:%'");
    assert.equal(bag?.n, 0);
    // 4517 a: taslaktaki belge Ortak Dosyalar'a da yazılır; ikinci taslak yeni sürüm açmaz.
    tamam<BelgeEpostasiTaslagiCevabi>(await istek(c.sa, 'POST', `${yol(t, 'teklif-talebi')}/taslak`, g));
    const ortak = await ortam!.sahip.sorgu<{ ad: string; surum: number }>(
      `SELECT d.ad, (SELECT count(*)::int FROM ortak_dosyalar_surum s WHERE s.dosya_id = d.id) AS surum
         FROM ortak_dosyalar_dosya d JOIN ortak_dosyalar_klasor k ON k.id = d.klasor_id
        WHERE k.kaynak_tur = 'satin-alma-talebi' AND k.kaynak_anahtar = $1`, [t.id]);
    assert.deepEqual(ortak, [{ ad: `Teklif-Talep-Formu-${t.rfqNo ?? t.no} - ORN Tedarik A.pdf`, surum: 1 }]);
    assert.equal((await istek(c.talep, 'POST', `${yol(t, 'teklif-talebi')}/taslak`, gonderimGovdesi(h, firmaA))).statusCode, 403);
    assert.equal((await istek(c.sa, 'POST', `${yol(t, 'teklif-talebi')}/taslak`, gonderimGovdesi(h, firmaA, { kime: 'iki@@orn-x.example' }))).statusCode, 400);
  });

  test('4441 referans 2b: Sipariş Emri e-postasında şartname sipariş başına seçilir; seçilmezse ek yalnız sipariş sayfası, seçilirse arkasında şartname', async () => {
    const { t, k1, a } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 2b\n%%EOF'));
    const verilen = tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
      siparisler: [{ teklifId: a, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: 'ORN Depo 1', tedarikciNotu: '', icNot: '' }],
      paylar: [{ kalemId: k1, teklifId: a, miktar: '10', birimFiyat: '10', beklenenTeslim: null, notlar: '' }], gerekce: '', surum: t.surum,
    }));
    const belge = await PDFDocument.create();
    for (let i = 0; i < 3; i++) belge.addPage();
    const ozet = await yukle(c.sa, Buffer.from(await belge.save()));
    tamam(await istek(c.sa, 'POST', '/satin-alma-siparis-emri-sartnamesi/bagla', { ozet, dosyaAdi: 'ORN Genel Şartname.pdf' }));
    try {
      const se = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, verilen, 'siparis-emri', firmaA));
      assert.deepEqual([se.engel, se.sartname?.ad, se.sartname?.sayfa], [null, 'ORN Genel Şartname.pdf', 3]);
      // Geçmiş her gönderimi döner; belge eki her satırın ilk ekidir.
      const ekBoyutlari = async (g: Record<string, unknown>) => {
        const r = tamam<BelgeEpostasiGecmisiCevabi>(await gonder(c.sa, verilen, 'siparis-emri', gonderimGovdesi(se, firmaA, g)));
        return r.gonderimler.map((x) => x.ekler[0]!.boyut).sort((x, y) => x - y);
      };
      assert.deepEqual(await ekBoyutlari({ sartname: false }), [se.belge?.boyut]);
      // Şartnameli dosya başka bir PDF'tir (birleştirilip yeniden yazılır; boyutu küçük de olabilir): ikinci ek şartnamesiz belgeden farklı.
      const iki = await ekBoyutlari({});
      assert.ok(iki.length === 2 && iki.includes(se.belge?.boyut ?? -1) && iki[0] !== iki[1], JSON.stringify([iki, se.belge?.boyut]));
    } finally {
      tamam(await istek(c.sa, 'POST', `/satin-alma-siparis-emri-sartnamesi/${ozet}/kaldir`, {}));
    }
  });

  test('4763: Logo\'da satırı kalan siparişin emri "EKSİK BELGE" basılır ve gönderilmez; satır girince ikisi de kalkar', async () => {
    const { t, k1, a } = await onayli(Buffer.from('%PDF-1.7\nORN cizim eksik\n%%EOF'));
    const verilen = tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
      siparisler: [{ teklifId: a, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: 'ORN Depo 1', tedarikciNotu: '', icNot: '' }],
      paylar: [{ kalemId: k1, teklifId: a, miktar: '10', birimFiyat: '10', beklenenTeslim: null, notlar: '' }], gerekce: '', surum: t.surum,
    }));
    const siparisId = verilen.karar!.siparisler[0]!.id!;
    const kalem = (kod: string, eksik: string | null) => ({ kod, ad: `ORN ${kod}`, miktar: '1', birim: 'adet', birimFiyat: null, tutar: null, eksik });
    await ortam!.sahip.sorgu(
      `INSERT INTO logo_ayna (tur, firma, donem, logo_kayit_no, logo_no, tarih, durum, core_id, core_no, eksik_satir, nedenler, satirlar, son_deneme, ilk_gorulme, alinma)
       VALUES ('satin-alma-siparisi', 1, 1, 990763, 'ORN-LSA-763', '2026-11-22', 'alindi', $1, 'ORN-SA-763', 2, '{}', $2::jsonb, now(), now(), now())`,
      [siparisId, JSON.stringify([kalem('ORN-1', null), kalem('ORN-2', 'CORE\'da yok'), kalem('ORN-3', 'Eklenmeyi bekliyor')])]);
    const kagit = async () => tamam<SatinAlmaBelgesiKagidiCevabi>(await istek(c.sa, 'GET', `/satin-alma-talepleri/${verilen.id}/belgeler/siparis-emri/kagit?firmaId=${String(firmaA)}`)).kagit;
    const eksikli = await kagit();
    assert.equal(eksikli.baslik, 'EKSİK BELGE · SATINALMA SİPARİŞ EMRİ');
    assert.match(JSON.stringify(eksikli.giris), /EKSİK BELGE: Logo'dan eksik geldi \(2 satır\), tedarikçiye gönderilmez\./);
    const se = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, verilen, 'siparis-emri', firmaA));
    assert.equal(se.engel, eksikBelgeEngeli(2));
    const r = await gonder(c.sa, verilen, 'siparis-emri', gonderimGovdesi(se, firmaA, {}));
    assert.deepEqual([r.statusCode, r.body.includes(eksikBelgeEngeli(2))], [409, true], r.body);
    await ortam!.sahip.sorgu("UPDATE logo_ayna SET eksik_satir = 0 WHERE tur = 'satin-alma-siparisi' AND logo_kayit_no = 990763");
    assert.equal((await kagit()).baslik, 'SATINALMA SİPARİŞ EMRİ');
    assert.equal(tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, verilen, 'siparis-emri', firmaA)).engel, null);
  });

  test('Risk E5b notu: iptal edilmiş talebin belgesi ve iptali istenmiş siparişin Sipariş Emri gönderilmez (pencere nedeni, gönder 409)', async () => {
    const { t, k1, a } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 6\n%%EOF'));
    const verilen = tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
      siparisler: [{ teklifId: a, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: 'ORN Depo 1', tedarikciNotu: '', icNot: '' }],
      paylar: [{ kalemId: k1, teklifId: a, miktar: '10', birimFiyat: '10', beklenenTeslim: null, notlar: '' }], gerekce: '', surum: t.surum,
    }));
    const se = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, verilen, 'siparis-emri', firmaA));
    assert.equal(se.engel, null);
    // Logo'ya gitmiş siparişin iptal isteği (Logo bağlantısı testte yok): Logo'ya gitmiş sayılır, talep iptalinin yazdığı alan işaretlenir.
    await ortam!.sahip.sorgu(`UPDATE satin_alma_siparis SET logo_gonderim_durumu = 'gonderildi', logo_kayit_no = 'ORN-LOGO-1', logo_gonderim_zamani = now(),
      logo_hata = NULL, logo_iptal_durumu = 'bekliyor' WHERE talep_id = $1`, [verilen.id]);
    const iptalli = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, verilen, 'siparis-emri', firmaA));
    assert.equal(iptalli.engel, 'Bu siparişin iptali istenmiş; Sipariş Emri gönderilemez.');
    assert.equal((await gonder(c.sa, verilen, 'siparis-emri', gonderimGovdesi(se, firmaA))).statusCode, 409);

    const ikinci = await onayli(Buffer.from('%PDF-1.7\nORN cizim 7\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, ikinci.t, 'teklif-talebi', firmaA));
    const iptal = tamam<Talep>(await kaydet(c.sa, { ...govde(ikinci.t), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
    const ih = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, iptal, 'teklif-talebi', firmaA));
    assert.equal(ih.engel, 'Talep iptal edilmiş; belgesi gönderilemez.');
    assert.equal((await gonder(c.sa, iptal, 'teklif-talebi', gonderimGovdesi(h, firmaA, { surum: iptal.surum }))).statusCode, 409);
    for (const x of [verilen, iptal]) {
      const tur = x === verilen ? 'siparis-emri' : 'teklif-talebi';
      const g = tamam<BelgeEpostasiGecmisiCevabi>(await istek(c.sa, 'GET', `${yol(x, tur)}/gecmis?firmaId=${String(firmaA)}`));
      assert.equal(g.gonderimler.length, 0);
    }
  });

  test('şablon: sabit ek seçilince gönderime girer, bilinmeyen ek 400; {son gün} gün.ay.yıl; yer tutucudaki satır sonu konuda boşluk olur', async () => {
    const sablonYolu = '/bildirimler/eposta/belge-sablonlari/teklif-talebi';
    tamam(await istek(c.yonetici, 'POST', `${sablonYolu}/degistir`, { konu: 'ORN Teklif {RFQ no} {tedarikçi}', metin: 'Son gün {son gün}.', cc: [], surum: null }));
    const ekOzeti = await yukle(c.yonetici, Buffer.from('%PDF-1.7\nORN genel sartlar\n%%EOF'));
    tamam(await istek(c.yonetici, 'POST', `${sablonYolu}/ekler/ekle`, { ozet: ekOzeti, ad: 'ORN Genel Şartlar.pdf' }));
    const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Tedarik\nD', tur: 'tedarikci', ePosta: 'teklif@orn-d.example' })).firma;
    tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
    const { t } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 8\n%%EOF'), [f.id]);
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', f.id));
    assert.equal(h.konu, `ORN Teklif ${t.rfqNo ?? ''} ORN Tedarik D`);
    assert.equal(h.metin, 'Son gün 10.11.2026.');
    assert.deepEqual(h.sablonEkleri.map((e) => [e.ozet, e.ad]), [[ekOzeti, 'ORN Genel Şartlar.pdf']]);
    const yok = ozetOf(Buffer.from('ORN sablonda olmayan ek'));
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, f.id, { sablonEkleri: [yok] }))).statusCode, 400);
    const gecmis = () => istek(c.sa, 'GET', `${yol(t, 'teklif-talebi')}/gecmis?firmaId=${String(f.id)}`);
    assert.equal(tamam<BelgeEpostasiGecmisiCevabi>(await gecmis()).gonderimler.length, 0);
    const sonuc = tamam<BelgeEpostasiGecmisiCevabi>(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, f.id, { sablonEkleri: [ekOzeti] })));
    assert.deepEqual(sonuc.gonderimler.map((x) => [x.ekler.map((e) => e.ad), x.cc]), [[[h.belge?.ad, 'ORN Genel Şartlar.pdf'], ['satinalma@ornek.local']]]);
  });

  // 4450: tedarikçi eklemek teklif istemek değildir; gönderim form indirilince ya da e-posta kuyruğa alınınca yazılır.
  async function eklenmis(): Promise<Talep> {
    const g = {
      id: randomUUID(), baslik: 'ORN eklenen tedarikçi', birim: null, kategori: 'Kalite', talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10')], teklifIstekleri: [], teklifler: [], karar: null, onaylar: [],
      hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const istekler = [firmaA, firmaB, firmaAdressiz].map((firmaId) => ({ firmaId, gonderim: null, sonTarih: '2026-11-10' }));
    return tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'teklif_isteniyor', teklifIstekleri: istekler }));
  }
  const gonderimler = async (talepId: string): Promise<Record<number, string | null>> => Object.fromEntries((await ortam!.sahip.sorgu<{ firma_id: number; gonderim: string | null }>(
    "SELECT firma_id, to_char(gonderim, 'YYYY-MM-DD') AS gonderim FROM satin_alma_teklif_istegi WHERE talep_id = $1", [talepId])).map((r) => [r.firma_id, r.gonderim]));
  const kuyruk = async (talepId: string, firmaId: number): Promise<number> =>
    (await istek(c.sa, 'GET', `/satin-alma-talepleri/${talepId}/belge-epostasi/teklif-talebi/gecmis?firmaId=${String(firmaId)}`)).json<BelgeEpostasiGecmisiCevabi>().gonderimler.length;

  test('4450 (T8, T10): göç boş gönderimi kabul eder, tekrar koşusu hata vermez; eklenen firma sorulmamıştır, RFQ no yine verilir', async () => {
    const t = await eklenmis();
    assert.ok(t.rfqNo !== null && t.rfqNo !== undefined);
    assert.deepEqual(t.teklifIstekleri.map((r) => r.gonderim), [null, null, null]);
    assert.deepEqual(await gonderimler(t.id), { [firmaA]: null, [firmaB]: null, [firmaAdressiz]: null });
    // Göçün tek komutu yeniden koşulunca hata vermez (sütun zaten boş kabul ediyor).
    await ortam!.sahip.sorgu('ALTER TABLE satin_alma_teklif_istegi ALTER COLUMN gonderim DROP NOT NULL');
    const { t: eski } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 4450-8\n%%EOF'));
    assert.deepEqual(Object.values(await gonderimler(eski.id)), ['2026-11-01', '2026-11-01', '2026-11-01']);
  });

  test('4450 (T1, T2, T3, T14): e-posta kuyruğa alınınca yalnız o firma bugün sorulur; ikinci e-posta ve eski kopya kaydı ilk tarihi değiştirmez', async () => {
    const t = await eklenmis();
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    tamam(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA)));
    // Gün sunucunun tesis günüdür; burada yalnız dolduğu ve öteki firmaların boş kaldığı ölçülür (saate bağlı test yok).
    const ilk = await gonderimler(t.id);
    assert.match(ilk[firmaA] ?? '', /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual([ilk[firmaB], ilk[firmaAdressiz]], [null, null]);
    // İlk tarih başka güne alınır; ikinci e-posta onu değiştirmez.
    await ortam!.sahip.sorgu('UPDATE satin_alma_teklif_istegi SET gonderim = $3 WHERE talep_id = $1 AND firma_id = $2', [t.id, firmaA, '2026-11-02']);
    tamam(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA)));
    assert.equal((await gonderimler(t.id))[firmaA], '2026-11-02');
    // E-postadan önce okunmuş kopya (A boş) kaydedilir; yeni tarihli kopya da ilk tarihi ezmez.
    const kayit = tamam<Talep>(await kaydet(c.sa, { ...govde(t), notlar: 'ORN eski kopya' }));
    assert.equal((await gonderimler(t.id))[firmaA], '2026-11-02');
    assert.equal(kayit.teklifIstekleri.find((r) => r.firmaId === firmaA)?.gonderim, '2026-11-02');
    const yeniTarih = kayit.teklifIstekleri.map((r) => ({ ...r, gonderim: '2026-11-20' }));
    tamam(await kaydet(c.sa, { ...govde(kayit), teklifIstekleri: yeniTarih }));
    assert.deepEqual(await gonderimler(t.id), { [firmaA]: '2026-11-02', [firmaB]: '2026-11-20', [firmaAdressiz]: '2026-11-20' });
  });

  test('4508 D2: seçimli isteğe e-posta gider ve kalem satırının gönderimini yazar; kalemi kalmamış seçimli isteğe pencere nedeni, gönder 409, kuyruk ve gönderim yok', async () => {
    const t0 = await eklenmis();
    const k1 = t0.kalemler[0]!.id;
    const t = tamam<Talep>(await kaydet(c.sa, { ...govde(t0), teklifIstekleri: t0.teklifIstekleri.map((r) => (r.firmaId === firmaA ? { ...r, kalemIdleri: [k1] } : r)) }));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    tamam(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA)));
    const satir = await ortam!.sahip.tek<{ g: string | null }>(
      "SELECT to_char(gonderim, 'YYYY-MM-DD') AS g FROM satin_alma_teklif_istegi_kalemi WHERE talep_id = $1 AND firma_id = $2 AND kalem_id = $3", [t.id, firmaA, k1]);
    assert.equal(satir!.g, (await gonderimler(t.id))[firmaA]);
    const t2 = tamam<Talep>(await kaydet(c.sa, { ...govde(t), teklifIstekleri: t.teklifIstekleri.map((r) => (r.firmaId === firmaB ? { ...r, kalemIdleri: [k1] } : r)) }));
    await ortam!.sahip.sorgu('DELETE FROM satin_alma_teklif_istegi_kalemi WHERE talep_id = $1 AND firma_id = $2', [t.id, firmaB]);
    const hb = await hazirlik(c.sa, t2, 'teklif-talebi', firmaB);
    assert.equal(hb.statusCode, 200, hb.body);
    assert.match(hb.body, /istenen kalem kalmadı/);
    const r = await gonder(c.sa, t2, 'teklif-talebi', { ...gonderimGovdesi(h, firmaB), surum: t2.surum });
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.body, /istenen kalem kalmadı/);
    assert.deepEqual([(await gonderimler(t.id))[firmaB], await kuyruk(t.id, firmaB)], [null, 0]);
  });

  test('4450 (T1, T4): kuyruğa alınamayan e-posta gönderim yazmaz (Kime yok; talep iptal); yazamayan kişinin kaydı 403, gönderim değişmez', async () => {
    const t = await eklenmis();
    const adressiz = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaAdressiz));
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(adressiz, firmaAdressiz))).statusCode, 400);
    assert.deepEqual([(await gonderimler(t.id))[firmaAdressiz], await kuyruk(t.id, firmaAdressiz)], [null, 0]);
    const yazamayan = await kaydet(c.talep, { ...govde(t), teklifIstekleri: t.teklifIstekleri.map((r) => ({ ...r, gonderim: '2026-11-20' })) });
    assert.equal(yazamayan.statusCode, 403);
    assert.deepEqual(Object.values(await gonderimler(t.id)), [null, null, null]);
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaB));
    const iptal = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
    assert.equal((await gonder(c.sa, iptal, 'teklif-talebi', gonderimGovdesi(h, firmaB, { surum: iptal.surum }))).statusCode, 409);
    assert.deepEqual([(await gonderimler(t.id))[firmaB], await kuyruk(t.id, firmaB)], [null, 0]);
    // 4517: kuyruğa alınamayan e-postanın belgesi Ortak Dosyalar'a da yazılmaz (işlem geri döner).
    assert.equal((await ortam!.sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM ortak_dosyalar_klasor WHERE kaynak_tur = 'satin-alma-talebi' AND kaynak_anahtar = $1", [t.id]))?.n, 0);
  });

  test('4450 (Test bakışı 1): kayıtta son cevap tarihi yeni değere geçer; gönderim aynı kalır', async () => {
    const t = await eklenmis();
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    tamam(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA)));
    const once = await gonderimler(t.id);
    tamam(await kaydet(c.sa, { ...govde(t), teklifIstekleri: t.teklifIstekleri.map((r) => ({ ...r, sonTarih: r.firmaId === firmaB ? '2026-11-24' : '2026-11-18' })) }));
    const sonTarihler = Object.fromEntries((await ortam!.sahip.sorgu<{ firma_id: number; son_tarih: string }>(
      "SELECT firma_id, to_char(son_tarih, 'YYYY-MM-DD') AS son_tarih FROM satin_alma_teklif_istegi WHERE talep_id = $1", [t.id])).map((r) => [r.firma_id, r.son_tarih]));
    assert.deepEqual(sonTarihler, { [firmaA]: '2026-11-18', [firmaB]: '2026-11-24', [firmaAdressiz]: '2026-11-18' });
    assert.deepEqual(await gonderimler(t.id), once);
  });

  // 4517 Risk 2: Ortak Dosyalar kaydındaki beklenmeyen hata (burada bağ tablosunda zorlanan hata) gönderimi geri döndürmez; iz açılamayan listesinde.
  test('4517 Risk 2: kayıt tarafında hata gönderimi durdurmaz; gönderim kalır, açılamayan satırı yazılır', async () => {
    const { t } = await onayli(Buffer.from('%PDF-1.7\nORN cizim r2\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    // Talepte daha önce yazılamamış (bekleyen) bir dosya var: belge yazımı düşünce zincir onu taşımaya devam eder (Test 2).
    const bekleyenOzet = await yukle(c.sa, Buffer.from('%PDF-1.7\nORN bekleyen proforma\n%%EOF'));
    await ortam!.sahip.sorgu(
      `INSERT INTO ortak_dosyalar_acilamayan (kaynak_tur, kaynak_anahtar, neden, zincir, kisi_id) VALUES ('satin-alma-talebi', $1, 'ORN önceki ret', $2::jsonb, $3)`,
      [t.id, JSON.stringify({ tur: 'satin-alma-talebi', talep: { id: t.id, no: t.no }, dosyalar: [{ ad: 'Proforma - ORN bekleyen.pdf', ozet: bekleyenOzet }] }), kisi.satinalma]);
    await ortam!.sahip.sorgu(`CREATE FUNCTION ornek_bag_reddi() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.kayit LIKE 'ortak-belge:%' THEN RAISE EXCEPTION 'ORN zorlanan hata'; END IF; RETURN NEW; END $$`);
    await ortam!.sahip.sorgu('CREATE TRIGGER ornek_bag_reddi BEFORE INSERT ON dosya_bagi FOR EACH ROW EXECUTE FUNCTION ornek_bag_reddi()');
    try {
      const sonuc = tamam<BelgeEpostasiGecmisiCevabi>(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA)));
      assert.equal(sonuc.gonderimler.length, 1);
      const taslak = await istek(c.sa, 'POST', `${yol(t, 'teklif-talebi')}/taslak`, gonderimGovdesi(h, firmaA));
      assert.equal(taslak.statusCode, 200, taslak.body);
    } finally {
      await ortam!.sahip.sorgu('DROP TRIGGER ornek_bag_reddi ON dosya_bagi');
      await ortam!.sahip.sorgu('DROP FUNCTION ornek_bag_reddi()');
    }
    const gecmis = tamam<BelgeEpostasiGecmisiCevabi>(await istek(c.sa, 'GET', `${yol(t, 'teklif-talebi')}/gecmis?firmaId=${String(firmaA)}`));
    assert.equal(gecmis.gonderimler.length, 1);
    const satir = await ortam!.sahip.tek<{ neden: string; no: string }>(
      "SELECT neden, zincir->'talep'->>'no' AS no FROM ortak_dosyalar_acilamayan WHERE kaynak_tur = 'satin-alma-talebi' AND kaynak_anahtar = $1", [t.id]);
    assert.ok(satir?.neden.includes('ORN zorlanan hata'), satir?.neden);
    assert.equal(satir?.no, t.no);
    const zincir = await ortam!.sahip.tek<{ ozetler: string[] }>(
      "SELECT ARRAY(SELECT d->>'ozet' FROM jsonb_array_elements(zincir->'dosyalar') d) AS ozetler FROM ortak_dosyalar_acilamayan WHERE kaynak_anahtar = $1", [t.id]);
    assert.deepEqual(zincir?.ozetler, [bekleyenOzet]);
    const dosyalar = await ortam!.sahip.tek<{ n: number }>(
      `SELECT count(*)::int AS n FROM ortak_dosyalar_dosya d JOIN ortak_dosyalar_klasor k ON k.id = d.klasor_id WHERE k.kaynak_anahtar = $1`, [t.id]);
    assert.equal(dosyalar?.n, 0);
    // Yönetici yeniden dener (klasör açılır, satır kalkar); kişi belgeyi yeniden gönderince ya da indirince belge yazılır.
    tamam(await istek(c.yonetici, 'POST', `/ortak-dosyalar/ayarlar/acilamayan/satin-alma-talebi/${t.id}/yeniden-dene`, {}));
    assert.equal(await ortam!.sahip.tek('SELECT 1 FROM ortak_dosyalar_acilamayan WHERE kaynak_anahtar = $1', [t.id]), null);
    const yazilan = await ortam!.sahip.sorgu<{ ad: string }>(
      `SELECT d.ad FROM ortak_dosyalar_dosya d JOIN ortak_dosyalar_klasor k ON k.id = d.klasor_id WHERE k.kaynak_anahtar = $1`, [t.id]);
    assert.deepEqual(yazilan.map((x) => x.ad), ['Proforma - ORN bekleyen.pdf']);
  });

  // 4517 Risk 1: klasöre yazılamayan belgenin içeriği bağlı kalır; sahipsiz temizliği silmez, yeniden dene belgeyi yazar.
  test('4517 Risk 1: klasöre yazılamayan belge temizlikten sonra da yeniden denenince yazılır', async () => {
    const { t } = await onayli(Buffer.from('%PDF-1.7\nORN cizim r1\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    await ortam!.sahip.sorgu(`CREATE FUNCTION ornek_dosya_reddi() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ORN klasor reddi', CONSTRAINT = 'ornek_reddi'; END $$`);
    await ortam!.sahip.sorgu('CREATE TRIGGER ornek_dosya_reddi BEFORE INSERT ON ortak_dosyalar_dosya FOR EACH ROW EXECUTE FUNCTION ornek_dosya_reddi()');
    try {
      tamam(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA)));
    } finally {
      await ortam!.sahip.sorgu('DROP TRIGGER ornek_dosya_reddi ON ortak_dosyalar_dosya');
      await ortam!.sahip.sorgu('DROP FUNCTION ornek_dosya_reddi()');
    }
    const satir = await ortam!.sahip.tek<{ ozet: string }>(
      "SELECT zincir->'dosyalar'->0->>'ozet' AS ozet FROM ortak_dosyalar_acilamayan WHERE kaynak_tur = 'satin-alma-talebi' AND kaynak_anahtar = $1", [t.id]);
    assert.ok(satir?.ozet);
    // Sahipsiz temizliği (7 gün): süresi dolmuş sayılsın diye bağsız zamanı geriye alınır; bağlı içerik silinmez. Dosya modülünün
    // zamanlanmış işi çekirdeğin iş keşfiyle koşar (başka modülün servisi ithal edilmez).
    await ortam!.sahip.sorgu("UPDATE dosya SET bagsiz_zaman = now() - interval '8 days' WHERE ozet = $1", [satir.ozet]);
    const temizlik = (await modulIsleriniKesfet()).find((i) => i.ad === 'dosya-temizlik');
    assert.ok(temizlik, 'dosya-temizlik işi bulunamadı');
    assert.equal(await isiBirKezCalistir(vt(), temizlik), 'tamam');
    assert.ok(await ortam!.sahip.tek('SELECT 1 FROM dosya WHERE ozet = $1', [satir.ozet]));
    tamam(await istek(c.yonetici, 'POST', `/ortak-dosyalar/ayarlar/acilamayan/satin-alma-talebi/${t.id}/yeniden-dene`, {}));
    const ortak = await ortam!.sahip.sorgu<{ ad: string }>(
      `SELECT d.ad FROM ortak_dosyalar_dosya d JOIN ortak_dosyalar_klasor k ON k.id = d.klasor_id WHERE k.kaynak_anahtar = $1`, [t.id]);
    assert.deepEqual(ortak.map((x) => x.ad), [`Teklif-Talep-Formu-${t.rfqNo ?? t.no} - ORN Tedarik A.pdf`]);
  });

  test('4450 (T6): firma tablodan kaldırılınca istek satırı silinir, kalanların gönderimi kalır', async () => {
    const t = await eklenmis();
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    tamam(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA)));
    tamam(await kaydet(c.sa, { ...govde(t), teklifIstekleri: t.teklifIstekleri.filter((r) => r.firmaId !== firmaB) }));
    const kalan = await gonderimler(t.id);
    assert.deepEqual(Object.keys(kalan).map(Number).sort((a, b) => a - b), [firmaA, firmaAdressiz].sort((a, b) => a - b));
    assert.deepEqual([kalan[firmaA] !== null, kalan[firmaAdressiz]], [true, null]);
  });

  test('4450 (Risk U1): e-posta yazımı bitmeden başlayan eski kopya kaydı beklenir; kayıt gönderimi silmez', async () => {
    const t = await eklenmis();
    let birak: () => void = () => undefined;
    const tutuluyor = new Promise<void>((r) => { birak = r; });
    let kilitli: () => void = () => undefined;
    const kilitAlindi = new Promise<void>((r) => { kilitli = r; });
    const eposta = ortam!.vt.tx(async (db) => {
      await teklifIstegiGonderildi(db, t.id, firmaA, '2026-11-03');
      kilitli();
      await tutuluyor;
    });
    await kilitAlindi;
    const kayit = kaydet(c.sa, { ...govde(t), notlar: 'ORN eşzamanlı' });
    await new Promise((r) => setTimeout(r, 100));
    birak();
    await eposta;
    tamam<Talep>(await kayit);
    assert.equal((await gonderimler(t.id))[firmaA], '2026-11-03');
  });

  test('4450 (Risk U2): yalnız eklenmiş istek hatırlatmaya istek sayılmaz; sorulan sayılır', async () => {
    const t = await eklenmis();
    const oku = async () => (await ortam!.vt.tx((db) => hatirlatmaTalepleriOku(db))).find((r) => r.talepId === t.id)!;
    const once = await oku();
    assert.deepEqual([once.teklifIstegiVar, once.istekler.length], [false, 0]);
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    tamam(await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA)));
    const sonra = await oku();
    assert.deepEqual([sonra.teklifIstegiVar, sonra.istekler.map((r) => r.firmaId)], [true, [firmaA]]);
  });
});
