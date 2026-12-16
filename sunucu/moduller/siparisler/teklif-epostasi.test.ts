import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { TeklifEpostasiGovdesi, TeklifEpostasiHazirligiCevabi, TeklifEpostasiTaslagiCevabi } from '#paylasilan/sozlesme/siparisler-teklif-epostasi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4516 a: satış teklifinin e-postası. Hazırlık müşteri kartındaki adresi ve Satış teklifi şablonunu doldurur; taslak (.eml) teklif PDF'ini
// ve seçili ekleri taşır, kuyruğa girmez. Fiyatı görmeyen rol ikisini de kullanamaz; arşivdeki teklifin e-postası çıkmaz.
describe('siparisler teklif e-postası (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let satis = '';
  let operator = '';
  let sayac = 0;
  let teklif: TeklifAyrintisi;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `tepos-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  const tamam = (c: LightMyRequestResponse): LightMyRequestResponse => { assert.equal(c.statusCode, 200, c.body); return c; };
  const yukle = async (cerez: string, icerik: Buffer): Promise<string> => {
    const ozet = createHash('sha256').update(icerik).digest('hex');
    tamam(await gonder(cerez, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
    return ozet;
  };
  const pdf = async (yazi: string): Promise<Buffer> => {
    const b = await PDFDocument.create();
    b.addPage().drawText(yazi);
    return Buffer.from(await b.save());
  };
  const hazirlik = async (cerez = satis): Promise<TeklifEpostasiHazirligiCevabi> =>
    tamam(await oku(cerez, `/siparisler/teklifler/${teklif.id}/eposta?surumNo=1`)).json<TeklifEpostasiHazirligiCevabi>();

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_teklif_epostasi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    satis = (await girisYap('satis')).cerez;
    operator = (await girisYap('operator')).cerez;
    const firma = tamam(await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri E-posta', tur: 'musteri', ePosta: 'satinalma@ornek.local' }));
    const firmaId = firma.json<{ firma: { id: number } }>().firma.id;
    teklif = tamam(await gonder(yonetici, '/siparisler/teklifler/ekle', {
      firmaId, baslik: 'E-posta denemesi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: null, tanim: 'ORN parça', miktar: '2' }],
    })).json<TeklifAyrintisi>();
    teklif = tamam(await gonder(yonetici, `/siparisler/teklifler/${teklif.id}/surum-ver`, {
      surum: teklif.surum, fiyatlar: [{ satirId: teklif.satirlar[0]?.id, birimFiyat: '100' }], iskontoOrani: '0',
    })).json<TeklifAyrintisi>();
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('hazırlık: Kime müşteri kartından, konu ve metin Satış teklifi şablonundan dolu gelir', async () => {
    const h = await hazirlik();
    assert.equal(h.kime, 'satinalma@ornek.local');
    assert.equal(h.firma, 'ORN Müşteri E-posta');
    assert.equal(h.konu, `Teklif - ${teklif.no} · Sürüm 1`);
    assert.match(h.metin, /^Sayın ORN Müşteri E-posta,/);
    assert.ok(h.metin.includes(`${teklif.no} · Sürüm 1 numaralı teklifimiz ektedir`), h.metin);
    assert.ok(!h.metin.includes('{'), 'doldurulmamış yer tutucu kalmamalı');
    // Geçerlilik tarihi verilmemiş teklifte o cümle metinden düşer; boş tarihli cümle gitmez.
    assert.ok(!h.metin.includes('tarihine kadar geçerlidir'), h.metin);
    assert.deepEqual(h.sablonEkleri, []);
    // Test ortamında belge e-postası kapalıdır: sistemden gönderim engelli, neden yazılı.
    assert.equal(h.acik, false);
    assert.ok(h.engel);
  });

  test('yetki: fiyatı görmeyen rol hazırlığı ve taslağı alamaz; girişsiz 401; olmayan sürüm 404', async () => {
    assert.equal((await oku(operator, `/siparisler/teklifler/${teklif.id}/eposta?surumNo=1`)).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/api/siparisler/teklifler/${teklif.id}/eposta?surumNo=1` })).statusCode, 401);
    assert.equal((await oku(satis, `/siparisler/teklifler/${teklif.id}/eposta?surumNo=9`)).statusCode, 404);
    assert.equal((await oku(satis, '/siparisler/teklifler/999999/eposta?surumNo=1')).statusCode, 404);
    const govde: TeklifEpostasiGovdesi = {
      surumNo: 1, kime: 'a@ornek.local', cc: [], konu: 'K', metin: '', belge: { ozet: 'a'.repeat(64), ad: 'x.pdf' }, sablonEkleri: [], yuklenenler: [],
    };
    assert.equal((await gonder(operator, `/siparisler/teklifler/${teklif.id}/eposta/taslak`, govde)).statusCode, 403);
  });

  test('taslak: .eml teklif PDF\'i ve yüklenen eki taşır; başkasının yüklediği dosya ve PDF olmayan belge reddedilir', async () => {
    const h = await hazirlik();
    const belge = await yukle(satis, await pdf('ORN teklif formu'));
    const ek = await yukle(satis, await pdf('ORN ek belge'));
    const govde: TeklifEpostasiGovdesi = {
      surumNo: 1, kime: h.kime ?? '', cc: ['mudur@ornek.local'], konu: h.konu, metin: h.metin,
      belge: { ozet: belge, ad: `${teklif.no}-S1.pdf` }, sablonEkleri: [], yuklenenler: [{ ozet: ek, ad: 'ORN-ek.pdf' }],
    };
    const t = tamam(await gonder(satis, `/siparisler/teklifler/${teklif.id}/eposta/taslak`, govde)).json<TeklifEpostasiTaslagiCevabi>();
    assert.equal(t.ad, `${teklif.no}-S1.eml`);
    const eml = Buffer.from(t.veri, 'base64').toString('utf8');
    assert.match(eml, /^To: .*<satinalma@ornek\.local>\r?$/m);
    assert.match(eml, /^Cc: <mudur@ornek\.local>\r?$/m);
    assert.match(eml, /^X-Unsent: 1\r?$/m);
    assert.ok(eml.includes(`${teklif.no}-S1.pdf`), 'teklif PDF eki adıyla');
    assert.ok(eml.includes('ORN-ek.pdf'), 'yüklenen ek adıyla');
    // Geçici bağ kalmaz: dosya hiçbir kayda bağlı değildir.
    const bag = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM dosya_bagi WHERE kayit LIKE 'teklif-eposta:%'");
    assert.equal(bag?.n, 0);

    const baskasi = await yukle(yonetici, await pdf('ORN baskasinin dosyasi'));
    assert.notEqual((await gonder(satis, `/siparisler/teklifler/${teklif.id}/eposta/taslak`, { ...govde, belge: { ozet: baskasi, ad: 'x.pdf' } })).statusCode, 200);
    const png = await yukle(satis, Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
    assert.notEqual((await gonder(satis, `/siparisler/teklifler/${teklif.id}/eposta/taslak`, { ...govde, belge: { ozet: png, ad: 'x.pdf' } })).statusCode, 200);
    assert.equal((await gonder(satis, `/siparisler/teklifler/${teklif.id}/eposta/taslak`, { ...govde, konu: ' ' })).statusCode, 400);
  });

  test('şablon: müşteri adındaki satır sonu konuda boşluk olur; şablon eki seçilince .eml\'e girer, bilinmeyen ek 400', async () => {
    const sablonYolu = '/bildirimler/eposta/belge-sablonlari/satis-teklifi';
    tamam(await gonder(yonetici, `${sablonYolu}/degistir`, { konu: 'ORN Teklif {teklif no} {müşteri}', metin: 'Sayın {müşteri}.', cc: [], surum: null }));
    const ekOzeti = await yukle(yonetici, await pdf('ORN satis sartlari'));
    tamam(await gonder(yonetici, `${sablonYolu}/ekler/ekle`, { ozet: ekOzeti, ad: 'ORN Satış Şartları.pdf' }));
    const f = tamam(await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri\nB', tur: 'musteri', ePosta: 'alim@orn-b.example' })).json<{ firma: { id: number } }>().firma;
    let t = tamam(await gonder(yonetici, '/siparisler/teklifler/ekle', {
      firmaId: f.id, baslik: 'Şablon eki denemesi', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: null, tanim: 'ORN parça', miktar: '1' }],
    })).json<TeklifAyrintisi>();
    t = tamam(await gonder(yonetici, `/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]?.id, birimFiyat: '5' }], iskontoOrani: '0' })).json<TeklifAyrintisi>();
    const h = tamam(await oku(satis, `/siparisler/teklifler/${t.id}/eposta?surumNo=1`)).json<TeklifEpostasiHazirligiCevabi>();
    assert.equal(h.konu, `ORN Teklif ${t.no} · Sürüm 1 ORN Müşteri B`);
    assert.deepEqual(h.sablonEkleri.map((e) => [e.ozet, e.ad]), [[ekOzeti, 'ORN Satış Şartları.pdf']]);
    const belge = await yukle(satis, await pdf('ORN teklif formu B'));
    const govde: TeklifEpostasiGovdesi = {
      surumNo: 1, kime: h.kime ?? '', cc: [], konu: h.konu, metin: h.metin, belge: { ozet: belge, ad: `${t.no}-S1.pdf` }, sablonEkleri: [ekOzeti], yuklenenler: [],
    };
    const yol = `/siparisler/teklifler/${t.id}/eposta/taslak`;
    const eml = Buffer.from(tamam(await gonder(satis, yol, govde)).json<TeklifEpostasiTaslagiCevabi>().veri, 'base64').toString('utf8');
    assert.ok(eml.includes(`filename*=UTF-8''ORN%20Sat`), 'şablon eki adıyla');
    const yok = createHash('sha256').update('ORN sablonda olmayan ek').digest('hex');
    assert.equal((await gonder(satis, yol, { ...govde, sablonEkleri: [yok] })).statusCode, 400);
  });

  test('arşivdeki teklifin taslağı çıkmaz (409)', async () => {
    const belge = await yukle(satis, await pdf('ORN arsiv denemesi'));
    const g = tamam(await gonder(yonetici, `/siparisler/teklifler/${teklif.id}/arsivle`, { surum: teklif.surum, neden: 'deneme' })).json<TeklifAyrintisi>();
    assert.ok(g.arsiv);
    const govde: TeklifEpostasiGovdesi = {
      surumNo: 1, kime: 'satinalma@ornek.local', cc: [], konu: 'K', metin: '', belge: { ozet: belge, ad: 'x.pdf' }, sablonEkleri: [], yuklenenler: [],
    };
    assert.equal((await gonder(satis, `/siparisler/teklifler/${teklif.id}/eposta/taslak`, govde)).statusCode, 409);
  });
});
