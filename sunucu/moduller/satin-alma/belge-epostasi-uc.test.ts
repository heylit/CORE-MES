import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import type { BelgeEpostasiGecmisiCevabi, BelgeEpostasiHazirligiCevabi } from '#paylasilan/sozlesme/satin-alma-belgesi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';

// 4425 E6 (KURGU Testler T1, T4, T9; Risk k1, k2): pencere ucu kimeyi firma kartından çözer, belgeyi sunucuda üretir, gönderimi kuyruğa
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
      id: randomUUID(), baslik: 'ORN e-posta talebi', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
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
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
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

  test('T1, Risk k1: kime firma kartından, konu RFQ ile dolu; gönderim kuyruğa girer, geçmişte görünür; gövdede kime kabul edilmez', async () => {
    const { t, cizimOzeti } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 2\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    assert.equal(h.engel, null);
    assert.deepEqual([h.firma, h.kime, h.belge?.no], ['ORN Tedarik A', 'teklif@orn-a.example', t.rfqNo ?? t.no]);
    // 4441 madde 9: CC gönderenin kendi iş adresiyle dolu; ek adı referans biçiminde.
    assert.deepEqual(h.cc, ['satinalma@ornek.local']);
    assert.equal(h.belge?.ad, `Teklif-Talep-Formu-${t.rfqNo ?? t.no}.pdf`);
    assert.ok(h.konu.includes(t.rfqNo ?? t.no), h.konu);
    assert.deepEqual(h.talepDosyalari.map((d) => d.ozet), [cizimOzeti]);
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA, { kime: 'baska@orn-x.example' }))).statusCode, 400);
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
  });

  test('Risk k1: sürüm eskiyse 409; firma adresi yoksa pencere nedeni ve gönder 409; Sipariş Emri sipariş verilmeden gönderilemez', async () => {
    const { t } = await onayli(Buffer.from('%PDF-1.7\nORN cizim 3\n%%EOF'));
    const h = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaA));
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(h, firmaA, { surum: h.surum - 1 }))).statusCode, 409);
    const adressiz = tamam<BelgeEpostasiHazirligiCevabi>(await hazirlik(c.sa, t, 'teklif-talebi', firmaAdressiz));
    assert.deepEqual([adressiz.kime, adressiz.engel?.includes('firma kartına')], [null, true]);
    assert.equal((await gonder(c.sa, t, 'teklif-talebi', gonderimGovdesi(adressiz, firmaAdressiz))).statusCode, 409);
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
});
