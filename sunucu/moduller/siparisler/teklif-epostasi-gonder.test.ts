import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import type { TeklifEpostasiGecmisiCevabi, TeklifEpostasiGovdesi, TeklifEpostasiHazirligiCevabi } from '#paylasilan/sozlesme/siparisler-teklif-epostasi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';

const PAROLA = 'dogru-parola-1';
const ANAHTAR = Buffer.alloc(32, 7).toString('base64');

// 4516 a (D2), 4519 a: satış teklifi kişinin kendi hesabıyla belge e-postası kuyruğuna girer. Satışta yazan kişi kendi hesabını açar;
// gönderim siparisler.yaz ve fiyat görmeyi ister; özellik kapalıyken 409; arşivdeki teklif 409. Posta gönderimi bildirim testlerinde.
describe('siparisler teklif e-postası gönderimi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', satis: '', operator: '' };
  let sayac = 0;
  let teklif: TeklifAyrintisi;
  const eskiOrtam = { ...process.env };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const giris = async (kullaniciAdi: string): Promise<string> => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const id = await o().vt.tx(async (db) => {
      const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
      for (const r of k.roller) if (r.id !== rol?.id) await rolAl(db, yoneticiId, yeni, r.id);
      return yeni;
    });
    const im = await o().sahip.tek<{ id: number }>('SELECT id FROM is_merkezi ORDER BY id LIMIT 1');
    await o().sahip.sorgu(
      `INSERT INTO ik_personel (kimlik, ad, soyad, kisi_id, is_merkezi_id, eposta, olusturan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'Ad', 'Deneme', $2, $3, $4, $5, $5)`, [`dnm_tep_${String(++sayac)}`, id, im?.id, `${kullaniciAdi}@ornek.local`, yoneticiId]);
    return giris(kullaniciAdi);
  }
  // Rol matrisinde olmayan işlem birleşimleri için geçici rol (yalnız bu işlemler).
  async function islemliKisi(kullaniciAdi: string, islemler: readonly string[]): Promise<string> {
    const gecici = await o().sahip.tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]);
    for (const islem of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici?.id, islem]);
    await o().vt.tx(async (db) => {
      const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, gecici?.id ?? 0);
      await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
    });
    return giris(kullaniciAdi);
  }
  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  const tamam = (r: LightMyRequestResponse): LightMyRequestResponse => { assert.equal(r.statusCode, 200, r.body); return r; };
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
  const yol = () => `/siparisler/teklifler/${String(teklif.id)}/eposta`;
  const hazirlik = async (cerez = c.satis) => tamam(await oku(cerez, `${yol()}?surumNo=1`)).json<TeklifEpostasiHazirligiCevabi>();
  const govdeKur = async (h: TeklifEpostasiHazirligiCevabi, ek: Partial<TeklifEpostasiGovdesi> = {}): Promise<TeklifEpostasiGovdesi> => ({
    surumNo: 1, kime: h.kime ?? '', cc: h.cc, konu: h.konu, metin: h.metin,
    belge: { ozet: await yukle(c.satis, await pdf(`ORN teklif ${randomUUID()}`)), ad: `${teklif.no}-S1.pdf` }, sablonEkleri: [], yuklenenler: [], ...ek,
  });

  before(async () => {
    Object.assign(process.env, {
      TMIV2_POSTA_SUNUCUSU: '127.0.0.1:2525', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'starttls',
      TMIV2_POSTA_HESAP_ANAHTARI: ANAHTAR,
    });
    kablola();
    ortam = await testVeritabaniKur('siparisler_teklif_epostasi_gonder');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await giris('yonetici');
    await ortam.sahip.sorgu("INSERT INTO is_merkezi (kod, ad) VALUES ('TTEP', 'Deneme Merkezi')");
    c.satis = await rolluKisi('satis', 'satis');
    c.operator = await rolluKisi('operator', 'operator');
    tamam(await gonder(c.yonetici, '/ayarlar/bildirim.eposta-kipi/degistir', { deger: 'kurum-ici' }));
    const firma = tamam(await gonder(c.yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'ORN Müşteri G', tur: 'musteri', ePosta: 'alim@orn-g.example' }));
    const t = tamam(await gonder(c.yonetici, '/siparisler/teklifler/ekle', {
      firmaId: firma.json<{ firma: { id: number } }>().firma.id, baslik: 'Gönderim denemesi', istenenTarih: null, aciklama: null,
      satirlar: [{ malzemeNo: null, tanim: 'ORN parça', miktar: '3' }],
    })).json<TeklifAyrintisi>();
    teklif = tamam(await gonder(c.yonetici, `/siparisler/teklifler/${String(t.id)}/surum-ver`, {
      surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]?.id, birimFiyat: '100' }], iskontoOrani: '0',
    })).json<TeklifAyrintisi>();
  });
  after(async () => {
    process.env = eskiOrtam;
    await app?.close();
    await ortam?.kaldir();
  });

  test('özellik kapalıyken pencere nedeni gösterir, gönder 409; işlemsiz rol gönder ve geçmişte 403', async () => {
    const h = await hazirlik();
    assert.equal(h.acik, false);
    assert.ok(h.engel !== null);
    assert.equal((await gonder(c.satis, `${yol()}/gonder`, await govdeKur(h))).statusCode, 409);
    assert.equal((await gonder(c.operator, `${yol()}/gonder`, await govdeKur(h))).statusCode, 403);
    assert.equal((await oku(c.operator, `${yol()}/gecmis`)).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/api${yol()}/gecmis` })).statusCode, 401);
  });

  test('4519 a: satışta yazan kişi kendi e-posta hesabını açar; hesap yokken engel Profilim\'i gösterir', async () => {
    tamam(await gonder(c.yonetici, '/ayarlar/bildirim.belge-epostasi/degistir', { deger: true }));
    const h = await hazirlik();
    assert.deepEqual([h.acik, h.hesapVar, h.engel?.includes('Profilim')], [true, false, true]);
    assert.equal(tamam(await oku(c.satis, '/bildirimler/posta-hesabim')).json<{ adres: string | null }>().adres, 'satis@ornek.local');
    tamam(await gonder(c.satis, '/bildirimler/posta-hesabim/kaydet', { parola: 'ORN-kisi-parolasi-1' }));
    assert.equal((await gonder(c.operator, '/bildirimler/posta-hesabim/kaydet', { parola: 'ORN-kisi-parolasi-2' })).statusCode, 403);
    assert.equal((await hazirlik()).engel, null);
  });

  test('gönderim kuyruğa girer: Kime pencereden, ekler PDF ve yüklenen dosya, geçmiş teklif başına; geçici bağ kalmaz', async () => {
    const h = await hazirlik();
    const ek = await yukle(c.satis, await pdf('ORN ek'));
    const g = await govdeKur(h, { kime: 'baska@orn-g.example', cc: ['mudur@ornek.local'], yuklenenler: [{ ozet: ek, ad: 'ORN-ek.pdf' }] });
    const sonuc = tamam(await gonder(c.satis, `${yol()}/gonder`, g)).json<TeklifEpostasiGecmisiCevabi>();
    assert.equal(sonuc.gonderimler.length, 1);
    const s = sonuc.gonderimler[0];
    assert.deepEqual(s && [s.kime, s.durum, s.firma, s.belgeNo, s.cc], ['baska@orn-g.example', 'bekliyor', 'ORN Müşteri G', `${teklif.no} · Sürüm 1`, ['mudur@ornek.local']]);
    assert.deepEqual(s?.ekler.map((e) => e.ad), [`${teklif.no}-S1.pdf`, 'ORN-ek.pdf']);
    const satir = await o().sahip.tek<{ belge_turu: string; belge_kaydi: string; belge_surumu: number; pdf_ozeti: string }>(
      'SELECT belge_turu, belge_kaydi, belge_surumu, pdf_ozeti FROM bildirim_belge_gonderimi ORDER BY id DESC LIMIT 1');
    assert.deepEqual(satir && [satir.belge_turu, satir.belge_kaydi, satir.belge_surumu, satir.pdf_ozeti], ['satis-teklifi', `teklif:${String(teklif.id)}`, 1, g.belge.ozet]);
    const bag = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM dosya_bagi WHERE kayit LIKE 'teklif-eposta:%'");
    assert.equal(bag?.n, 0);
    const gecmis = tamam(await oku(c.satis, `${yol()}/gecmis`)).json<TeklifEpostasiGecmisiCevabi>();
    assert.equal(gecmis.gonderimler.length, 1);
    // CC şirket dışı olamaz (belge e-postası kuralı aynen).
    assert.equal((await gonder(c.satis, `${yol()}/gonder`, await govdeKur(h, { cc: ['disari@orn-g.example'] }))).statusCode, 400);
  });

  test('fiyatı gören ama satışta yazmayan kişide engel yazılı; satışta yazan ama fiyatı görmeyen kişi gönderemez (403)', async () => {
    const okuyan = await islemliKisi('fiyatokuyan', ['siparisler.oku', 'siparisler.fiyat-oku']);
    assert.equal((await hazirlik(okuyan)).engel, 'Teklifi yalnız satışta yazan kişi gönderir.');
    const yazan = await islemliKisi('fiyatsizyazan', ['siparisler.oku', 'siparisler.yaz']);
    assert.equal((await gonder(yazan, `${yol()}/gonder`, await govdeKur(await hazirlik()))).statusCode, 403);
  });

  test('arşivdeki teklif gönderilmez (409)', async () => {
    const h = await hazirlik();
    const g = await govdeKur(h);
    const guncel = tamam(await oku(c.yonetici, `/siparisler/teklifler/${String(teklif.id)}`)).json<TeklifAyrintisi>();
    tamam(await gonder(c.yonetici, `/siparisler/teklifler/${String(teklif.id)}/arsivle`, { surum: guncel.surum, neden: 'deneme' }));
    assert.equal((await gonder(c.satis, `${yol()}/gonder`, g)).statusCode, 409);
  });
});
